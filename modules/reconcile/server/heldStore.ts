// His holding list as kept (db.ts's held): details of his day he told an agent at any time, in his words exactly, until
// the event each is about holds it. An item is open until then. A run places it (held.ts), or he says where it goes
// (heldAgents.ts), and the row then names its event and is the source that event shows (placedOn, placedOf): the one write
// that takes it off the open list is the one that keeps his words with the event, so there is no moment, and no failure,
// that loses them. What no event was found for stays open, with when it was last looked at, and is asked of him
// (reconcile_day).
//
// Each change an agent asks for carries its own id (held_request): the same one asked again changes nothing more and
// answers the item as it is now, and an id used for something else is refused.

import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { overwriting, transaction } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";

/** What a held item's reference as a source begins with, its number after it. */
export const HELD_REF = "held/";

/** How an item came to its event: `joined` to one of his day's, `made` the event itself from his words, or `said` by him to be that event's. */
export type HeldHow = "joined" | "made" | "said";

/** What an item says, as he told it. */
export interface HeldSaid {
  /** His words, exactly. */
  readonly words: string;
  /** The event it is about, as he named it; "" when he named none. */
  readonly about: string;
  /** The archive's day it is of (from one close to the next: 06:00, or where that morning's sleep closed it), its time on it (HH:MM, or null for none) and how that is known: said, or when he told it. */
  readonly day: string;
  readonly time: string | null;
  readonly timeBasis: "user_stated" | "message_received" | null;
  /** When his message arrived, ms, to the second. */
  readonly toldAt: number;
}

/** An item as kept. */
export interface HeldItem extends HeldSaid {
  readonly id: number;
  /** The agent he told. */
  readonly heldBy: string;
  readonly changedAt: number;
  /** When a run last looked for its event and found none, since it last changed; null for one not looked at yet. */
  readonly lookedAt: number | null;
  /** Whether an event held it and is gone since (he erased it): it may join another, but no event is made of it again. */
  readonly eventGone: boolean;
  /** Its event, how it came to it and when; null while it is open. */
  readonly placed: { readonly entry: EntryKey; readonly how: HeldHow; readonly at: number } | null;
}

export type PlacedItem = HeldItem & { readonly placed: NonNullable<HeldItem["placed"]> };

/** A source row that is an item of the list, as the store's other sources are read (store.ts's SourceRow). */
export interface HeldSource {
  readonly id: number;
  readonly day: string;
  readonly at: number;
  readonly entry: EntryKey;
  readonly source: "words";
  readonly ref: string;
  readonly role: "identity";
  readonly taken: null;
  readonly how: "held";
  readonly words: string;
}

/** Refused: what was asked of the list cannot be done, in words for the agent. */
export class HeldRefused extends Error {}

interface HeldRow { id: number; words: string; about: string; day: string; time: string | null; time_basis: HeldSaid["timeBasis"]; told_at: number; held_by: string; changed_at: number; looked_at: number | null; event_gone: number; module: string | null; origin: string | null; native_id: string | null; how: HeldHow | null; placed_at: number | null }

const itemOf = (row: HeldRow): HeldItem => ({
  id: row.id, words: row.words, about: row.about, day: row.day, time: row.time, timeBasis: row.time_basis, toldAt: row.told_at, heldBy: row.held_by, changedAt: row.changed_at, lookedAt: row.looked_at, eventGone: row.event_gone === 1,
  placed: row.module === null ? null : { entry: { module: row.module, origin: row.origin!, nativeId: row.native_id! }, how: row.how!, at: row.placed_at! },
});

const OPEN = "module IS NULL";

/** An item placed, as a source of its event: his words, exactly. Its id is the item's, below zero, so it is no other source's. */
export const sourceOfHeld = (item: PlacedItem): HeldSource => ({
  id: -item.id, day: item.day, at: item.placed.at, entry: item.placed.entry, source: "words", ref: `${HELD_REF}${item.id}`, role: "identity", taken: null, how: "held", words: `"${item.words}"`,
});

export class HeldStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  // ---- Reading ------------------------------------------------------------------------------------------------------

  private items(where: string, ...values: Array<string | number>): HeldItem[] {
    return (this.db.prepare(`SELECT * FROM held WHERE ${where} ORDER BY day, told_at, id`).all(...values) as unknown as HeldRow[]).map(itemOf);
  }

  /** Item `id`, or null for one never kept or taken off the list. */
  at(id: number): HeldItem | null {
    return this.items("id = ?", id)[0] ?? null;
  }

  /** The open items, of `day` alone when given, the earliest first. */
  open(day?: string): HeldItem[] {
    return day === undefined ? this.items(OPEN) : this.items(`${OPEN} AND day = ?`, day);
  }

  /** The items placed: those of `day`, or every one. */
  placed(day?: string): PlacedItem[] {
    return (day === undefined ? this.items(`NOT (${OPEN})`) : this.items(`NOT (${OPEN}) AND day = ?`, day)) as PlacedItem[];
  }

  /** The items that `entry` holds. */
  placedOf(entry: EntryKey): PlacedItem[] {
    return this.items("module = ? AND origin = ? AND native_id = ?", entry.module, entry.origin, entry.nativeId) as PlacedItem[];
  }

  /** The days with an open item no run has looked at since it was last changed, the earliest first. */
  daysWaiting(): string[] {
    return (this.db.prepare(`SELECT DISTINCT day FROM held WHERE ${OPEN} AND looked_at IS NULL ORDER BY day`).all() as Array<{ day: string }>).map((row) => row.day);
  }

  // ---- What he asks of it, each once by its request's id --------------------------------------------------------------

  /**
   * `work` made once for the request `request` (its id, and what it asks), in one transaction, answering the item it was
   * about as it is now (null for one since taken off) and whether it was asked before. Refused for an id used before for
   * something else. With `forGood`, what it deletes is overwritten.
   */
  private once(request: { readonly id: string; readonly asks: unknown }, at: number, work: () => number, forGood = false): { id: number; item: HeldItem | null; again: boolean } {
    const asked = createHash("sha256").update(JSON.stringify(request.asks)).digest("hex");
    const make = () =>
      transaction(this.db, () => {
        const before = this.db.prepare("SELECT item, asked FROM held_request WHERE request_id = ?").get(request.id) as { item: number; asked: string } | undefined;
        if (before && before.asked !== asked) throw new HeldRefused(`request_id ${request.id} was used before for something else: give this one an id of its own`);
        if (before) return { id: before.item, item: this.at(before.item), again: true };
        const id = work();
        this.db.prepare("INSERT INTO held_request (request_id, item, asked, at) VALUES (?, ?, ?, ?)").run(request.id, id, asked, at);
        return { id, item: this.at(id), again: false };
      });
    return forGood ? overwriting(this.db, make) : make();
  }

  /** Keeps `said` on the list, told to `heldBy`. */
  hold(request: { readonly id: string; readonly asks: unknown }, said: HeldSaid, heldBy: string, at: number) {
    return this.once(request, at, () =>
      Number(this.db
        .prepare("INSERT INTO held (words, about, day, time, time_basis, told_at, held_by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(said.words, said.about, said.day, said.time, said.timeBasis, said.toldAt, heldBy, at).lastInsertRowid));
  }

  /** The open item `id` as `said` now, to be looked at again. Refused for one that is not open. */
  change(request: { readonly id: string; readonly asks: unknown }, id: number, said: () => HeldSaid, at: number) {
    return this.once(request, at, () => {
      const item = this.at(id);
      if (item === null) throw new HeldRefused(`no item ${id} on the list`);
      if (item.placed !== null) throw new HeldRefused(`item ${id} is placed already: give \`entry\` to move it to another event`);
      const next = said();
      this.db
        .prepare("UPDATE held SET words = ?, about = ?, day = ?, time = ?, time_basis = ?, told_at = ?, changed_at = ?, looked_at = NULL, event_gone = 0 WHERE id = ?")
        .run(next.words, next.about, next.day, next.time, next.timeBasis, next.toldAt, at, id);
      return id;
    });
  }

  /** Item `id`, open or placed, given to the event at `entry` by his word. */
  say(request: { readonly id: string; readonly asks: unknown }, id: number, entry: EntryKey, at: number) {
    return this.once(request, at, () => {
      if (this.at(id) === null) throw new HeldRefused(`no item ${id} on the list`);
      this.db.prepare("UPDATE held SET module = ?, origin = ?, native_id = ?, how = 'said', placed_at = ?, changed_at = ?, event_gone = 0 WHERE id = ?").run(entry.module, entry.origin, entry.nativeId, at, at, id);
      return id;
    });
  }

  /** Takes item `id` off the list, or off its event, for good: its words deleted and overwritten. */
  remove(request: { readonly id: string; readonly asks: unknown }, id: number, at: number) {
    return this.once(request, at, () => {
      if (Number(this.db.prepare("DELETE FROM held WHERE id = ?").run(id).changes) === 0) throw new HeldRefused(`no item ${id} on the list`);
      return id;
    }, true);
  }

  // ---- What a run makes of it -----------------------------------------------------------------------------------------

  /** Keeps that `item`, open and as the run read it, is held by `entry` now; false when he changed it, placed it or took it off meanwhile. */
  place(item: HeldItem, entry: EntryKey, how: HeldHow, at: number): boolean {
    return Number(this.db
      .prepare(`UPDATE held SET module = ?, origin = ?, native_id = ?, how = ?, placed_at = ? WHERE id = ? AND ${OPEN} AND changed_at = ?`)
      .run(entry.module, entry.origin, entry.nativeId, how, at, item.id, item.changedAt).changes) > 0;
  }

  /** Keeps that `item`, open and as the run read it, was looked at and no event found for it; false as `place`. */
  looked(item: HeldItem, at: number): boolean {
    return Number(this.db.prepare(`UPDATE held SET looked_at = ? WHERE id = ? AND ${OPEN} AND changed_at = ?`).run(at, item.id, item.changedAt).changes) > 0;
  }

  /** Opens a placed item again: its event is gone, his words are not. */
  reopen(id: number): void {
    this.db.prepare("UPDATE held SET module = NULL, origin = NULL, native_id = NULL, how = NULL, placed_at = NULL, looked_at = NULL, event_gone = 1 WHERE id = ?").run(id);
  }

  /** Drops items for good, their words overwritten: he erased the events they were. */
  drop(ids: readonly number[]): void {
    if (ids.length === 0) return;
    overwriting(this.db, () => transaction(this.db, () => {
      for (const id of ids) this.db.prepare("DELETE FROM held WHERE id = ?").run(id);
    }));
  }
}
