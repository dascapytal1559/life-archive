// What the day reconcile keeps (db.ts says its tables), over the database the core opens for it. A photo attached to an
// event is a link: a source row of a photo, role attached, kept until the photo leaves his library or he takes it out;
// every other source (his journal, his words, his location, his photographs counted at a plan, a device's record, his
// sleep, a photo that timed its event) is a fact of its day, which each run makes again (keepFacts). A `photo` source
// names a photo by its id, and nothing else.
//
// A run again over a day keeps what he answered: a photo he took out is not put back, a conflict he settled is not asked
// again while the event it is about stands.

import type { DatabaseSync } from "node:sqlite";
import { transaction } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { NO_COUNTS, type ConflictAnswer, type EventKind, type JournalsRead, type Role, type RunCounts, type SourceKind } from "../wire.ts";
import { HeldStore } from "./heldStore.ts";
import type { Meal } from "./words.ts";

/** A day's run as kept. */
export interface DayRun extends RunCounts {
  readonly day: string;
  /** When it began, ms, and how long it took, s. */
  readonly at: number;
  readonly seconds: number;
  /** What it saw: worked out from its inputs as the run ended (fingerprint.ts). */
  readonly fingerprint: string;
  readonly journals: JournalsRead;
  readonly pictures: boolean;
  /** What was missing when the photo models were not on this machine, so his photos were not looked at; null when they were there, or there was no photo to look at. */
  readonly unlooked: string | null;
  readonly calls: number;
  /** Why it did not finish, in plain words; null when it did. */
  readonly error: string | null;
  /** How many runs of the day in a row failed, this one among them. */
  readonly failures: number;
  /** When a later look found its inputs unchanged (the 06:00 backstop), ms; null for none. */
  readonly checkedAt: number | null;
}

/**
 * How a photo came to its event: `matched`, the models matched it to a meal he described (or it was taken in the same sitting
 * as photos that were); `alone`, a meal photo that matched nothing he described, joined to a meal by its time; `during`,
 * taken during a workout; `inside`, taken in a plan's window at its place, or during a hangout or call; `added`, added
 * by him (before 2 December 2026, on the photos module's Meals).
 */
export type LinkHow = "matched" | "alone" | "during" | "inside" | "added";

/** A photo attached to an event. */
export interface Link {
  readonly id: number;
  readonly uuid: string;
  readonly kind: EventKind;
  readonly entry: EntryKey;
  readonly day: string;
  readonly taken: number;
  readonly how: LinkHow;
  readonly at: number;
}

/** A piece of evidence of a day other than a photo attached (its journal, a time from photos, a location visit, a plan's word). */
export interface Fact {
  readonly entry: EntryKey;
  readonly kind: EventKind;
  readonly source: SourceKind;
  readonly ref: string;
  readonly role: Role;
  /** A photo's time, for a photo that timed its event; else null. */
  readonly taken: number | null;
  /** How: "said" (his words), "inferred" (the data), "photos" (a time read from them), "recorded" (a device's record). */
  readonly how: string;
  /** In words, for the page and the agents: "his journal of 2026-12-04", "his phone 3.2 km away". */
  readonly words: string;
}

/** Any source row, as kept. */
export interface SourceRow extends Fact {
  readonly id: number;
  readonly day: string;
  readonly at: number;
}

/** An event it made: from his journal's words, or from his photos alone. */
export interface Made {
  readonly entry: EntryKey;
  readonly kind: EventKind;
  readonly day: string;
  readonly from: "journal" | "photos";
}

/** A meal he described, as a meal's conflict keeps it: which meal, its dish and food, his words, the time he gave, and his logged entry it is (null for his journal's alone). */
export interface ToldMeal {
  readonly meal: Meal;
  readonly dish: string;
  readonly food: string;
  readonly words: string;
  readonly time: string | null;
  readonly entry: EntryKey | null;
}

/** His word on a plan, as a plan's conflict keeps it: whether he went, his words, where he said them and when. */
export interface ToldPlan {
  readonly went: "yes" | "no";
  readonly words: string;
  readonly source: "journal" | "agent";
  readonly saidAt: number;
  readonly planId: number;
}

interface ConflictBase {
  readonly id: number;
  readonly day: string;
  readonly answer: ConflictAnswer | null;
  /** His words with his answer, when he gave some. */
  readonly answerWords: string | null;
  readonly at: number;
}

/** A meal of his photos alone at a meal he described that they did not match, for him to settle (conflicts.ts). */
export interface MealConflict extends ConflictBase {
  readonly kind: "meal";
  readonly told: ToldMeal;
  /** The meal of photos alone already on his calendar, or null: its photos are held from any meal until he answers. */
  readonly event: EntryKey | null;
  readonly photos: ReadonlyArray<{ readonly uuid: string; readonly taken: number }>;
  /** The meal the photos are by their time of day, and the title their own meal has ("Dinner: tuna salad?"). */
  readonly meal: Meal;
  readonly title: string;
}

/** A plan he says he went to (or missed) that the data says otherwise of (plans.ts). */
export interface PlanConflict extends ConflictBase {
  readonly kind: "plan";
  readonly told: ToldPlan;
  readonly event: EntryKey;
  readonly photos: ReadonlyArray<{ readonly uuid: string; readonly taken: number }>;
  /** The plan's title, and what the data says, in words. */
  readonly title: string;
  readonly data: string;
}

export type Conflict = MealConflict | PlanConflict;

/** A conflict a run found, before it is kept. */
export type FoundConflict = Omit<MealConflict, "id" | "answer" | "answerWords" | "at"> | Omit<PlanConflict, "id" | "answer" | "answerWords" | "at">;
export type FoundMealConflict = Extract<FoundConflict, { kind: "meal" }>;

interface SourceDbRow { id: number; module: string; origin: string; native_id: string; kind: EventKind; day: string; source: SourceKind; ref: string; role: Role; taken: number | null; how: string; words: string; at: number }
interface MadeRow { module: string; origin: string; native_id: string; kind: EventKind; day: string; source: Made["from"] }
interface ConflictRow { id: number; day: string; kind: "meal" | "plan"; told: string; event_module: string | null; event_origin: string | null; event_native_id: string | null; photos: string; meal: string; title: string; data: string; answer: ConflictAnswer | null; answer_words: string | null; at: number }
interface RunRow { day: string; at: number; seconds: number; fingerprint: string; journals: JournalsRead; pictures: number; unlooked: string | null; calls: number; counts: string; error: string | null; failures: number; checked_at: number | null }

const keyOf = (row: { module: string; origin: string; native_id: string }): EntryKey => ({ module: row.module, origin: row.origin, nativeId: row.native_id });
const sourceOf = (row: SourceDbRow): SourceRow => ({ id: row.id, entry: keyOf(row), kind: row.kind, day: row.day, source: row.source, ref: row.ref, role: row.role, taken: row.taken, how: row.how, words: row.words, at: row.at });
const linkOf = (row: SourceDbRow): Link => ({ id: row.id, uuid: row.ref, kind: row.kind, entry: keyOf(row), day: row.day, taken: row.taken ?? 0, how: row.how as LinkHow, at: row.at });
const madeOf = (row: MadeRow): Made => ({ entry: keyOf(row), kind: row.kind, day: row.day, from: row.source });
const runOf = (row: RunRow): DayRun => ({
  ...NO_COUNTS, ...(JSON.parse(row.counts) as Partial<RunCounts>),
  day: row.day, at: row.at, seconds: row.seconds, fingerprint: row.fingerprint, journals: row.journals, pictures: row.pictures === 1, unlooked: row.unlooked, calls: row.calls, error: row.error, failures: row.failures, checkedAt: row.checked_at,
});
function conflictOf(row: ConflictRow): Conflict {
  const event = row.event_module === null || row.event_origin === null || row.event_native_id === null ? null : { module: row.event_module, origin: row.event_origin, nativeId: row.event_native_id };
  const base = { id: row.id, day: row.day, answer: row.answer, answerWords: row.answer_words, at: row.at, photos: JSON.parse(row.photos) as MealConflict["photos"], title: row.title };
  if (row.kind === "plan") return { ...base, kind: "plan", told: JSON.parse(row.told) as ToldPlan, event: event!, data: row.data };
  return { ...base, kind: "meal", told: JSON.parse(row.told) as ToldMeal, event, meal: row.meal as Meal };
}

/** Whether two keys name one event. */
export const sameEntry = (a: EntryKey | null, b: EntryKey | null): boolean => a !== null && b !== null && a.module === b.module && a.origin === b.origin && a.nativeId === b.nativeId;

/** An event's key as one string, for maps and sets. */
export const keyText = (key: EntryKey): string => `${key.module}\n${key.origin}\n${key.nativeId}`;

/**
 * Whether `found` is the conflict `kept` again (a run over the day once more): of the same day and kind; a plan's of the
 * same plan; a meal's of the same meal he described, at the same meal of photos alone on his calendar, or with a photo
 * of it.
 */
export function sameConflict(kept: FoundConflict, found: FoundConflict): boolean {
  if (kept.day !== found.day || kept.kind !== found.kind) return false;
  if (kept.kind === "plan" || found.kind === "plan") return sameEntry(kept.event, found.event);
  if (kept.told.meal !== found.told.meal) return false;
  if (kept.event !== null || found.event !== null) return sameEntry(kept.event, found.event);
  const photos = new Set(kept.photos.map((photo) => photo.uuid));
  return found.photos.some((photo) => photos.has(photo.uuid));
}

const LINK = "source = 'photo' AND role = 'attached'";

export class ReconcileStore {
  /** His holding list (heldStore.ts). */
  readonly held: HeldStore;
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.held = new HeldStore(db);
  }

  // ---- Its switch ---------------------------------------------------------------------------------------------------

  /** Whether the nightly job is on: off until he switches it on. */
  nightly(): boolean {
    return (this.db.prepare("SELECT value FROM setting WHERE key = 'nightly'").get() as { value: string } | undefined)?.value === "on";
  }

  setNightly(on: boolean): void {
    this.db.prepare("INSERT INTO setting (key, value) VALUES ('nightly', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(on ? "on" : "off");
  }

  // ---- Runs ---------------------------------------------------------------------------------------------------------

  /** Keeps a day's run, in place of any before it. */
  ran(run: Omit<DayRun, "failures" | "checkedAt">): void {
    const before = this.runOf(run.day);
    const failures = run.error === null ? 0 : (before?.failures ?? 0) + 1;
    const counts: RunCounts = Object.fromEntries(Object.keys(NO_COUNTS).map((key) => [key, run[key as keyof RunCounts]])) as unknown as RunCounts;
    this.db
      .prepare("INSERT OR REPLACE INTO run (day, at, seconds, fingerprint, journals, pictures, unlooked, calls, counts, error, failures, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)")
      .run(run.day, run.at, run.seconds, run.fingerprint, run.journals, run.pictures ? 1 : 0, run.unlooked, run.calls, JSON.stringify(counts), run.error, failures);
  }

  /** Keeps that a look at `at` found `day`'s inputs as its run saw them. */
  checked(day: string, at: number): void {
    this.db.prepare("UPDATE run SET checked_at = ? WHERE day = ?").run(at, day);
  }

  /** The run of `day`, or null when none has run. */
  runOf(day: string): DayRun | null {
    const row = this.db.prepare("SELECT * FROM run WHERE day = ?").get(day) as unknown as RunRow | undefined;
    return row ? runOf(row) : null;
  }

  /** The days whose photos no run has looked at, as the photo models were not on this machine, the earliest first. */
  unlooked(): string[] {
    return (this.db.prepare("SELECT day FROM run WHERE unlooked IS NOT NULL ORDER BY day").all() as Array<{ day: string }>).map(({ day }) => day);
  }

  /** The latest `most` days with a run, the latest first. */
  runs(most: number): DayRun[] {
    return (this.db.prepare("SELECT * FROM run ORDER BY day DESC LIMIT ?").all(most) as unknown as RunRow[]).map(runOf);
  }

  // ---- Photos attached ----------------------------------------------------------------------------------------------

  /** Attaches photo `uuid` to `entry`; whether it was attached now (false when it was already, or he took it out of that kind before). */
  link(link: Omit<Link, "id" | "at">, at: number): boolean {
    if (this.keptOut(link.kind).has(link.uuid)) return false;
    const { changes } = this.db
      .prepare("INSERT INTO source (module, origin, native_id, kind, day, source, ref, role, taken, how, at) VALUES (?, ?, ?, ?, ?, 'photo', ?, 'attached', ?, ?, ?) ON CONFLICT DO NOTHING")
      .run(link.entry.module, link.entry.origin, link.entry.nativeId, link.kind, link.day, link.uuid, link.taken, link.how, at);
    return changes > 0;
  }

  /** Link `id`, or null. */
  linkAt(id: number): Link | null {
    const row = this.db.prepare(`SELECT * FROM source WHERE id = ? AND ${LINK}`).get(id) as unknown as SourceDbRow | undefined;
    return row ? linkOf(row) : null;
  }

  /** Takes link `id` out, on his word, and keeps its photo out of every event of its kind from now on; the link as it was, or null when there was none. */
  removeLink(id: number, at: number): Link | null {
    const link = this.linkAt(id);
    if (!link) return null;
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM source WHERE id = ?").run(id);
      this.db.prepare("INSERT OR IGNORE INTO kept_out (uuid, kind, at) VALUES (?, ?, ?)").run(link.uuid, link.kind, at);
    });
    return link;
  }

  /** Says every photo attached to `entry` came `how` (its meal of photos alone given his words). */
  setHow(entry: EntryKey, how: LinkHow): void {
    this.db.prepare(`UPDATE source SET how = ? WHERE module = ? AND origin = ? AND native_id = ? AND ${LINK}`).run(how, entry.module, entry.origin, entry.nativeId);
  }

  /** Moves every photo attached to `from` to `to`, each `how` (a meal of photos alone that was a meal he logged). */
  moveLinks(from: EntryKey, to: EntryKey, how: LinkHow): void {
    transaction(this.db, () => {
      this.db
        .prepare(`INSERT OR IGNORE INTO source (module, origin, native_id, kind, day, source, ref, role, taken, how, at) SELECT ?, ?, ?, kind, day, source, ref, role, taken, ?, at FROM source WHERE module = ? AND origin = ? AND native_id = ? AND ${LINK}`)
        .run(to.module, to.origin, to.nativeId, how, from.module, from.origin, from.nativeId);
      this.db.prepare(`DELETE FROM source WHERE module = ? AND origin = ? AND native_id = ? AND ${LINK}`).run(from.module, from.origin, from.nativeId);
    });
  }

  /** Moves link `id` to `to`, its photo there once if it was there already. */
  moveLink(id: number, to: EntryKey): void {
    this.db.prepare(`UPDATE OR REPLACE source SET module = ?, origin = ?, native_id = ? WHERE id = ? AND ${LINK}`).run(to.module, to.origin, to.nativeId, id);
  }

  /** Takes these photos out of every event and fact, because they are gone from his library: nothing is kept of them. */
  dropPhotos(uuids: readonly string[]): void {
    const drop = this.db.prepare("DELETE FROM source WHERE source = 'photo' AND ref = ?");
    transaction(this.db, () => {
      for (const uuid of uuids) drop.run(uuid);
    });
  }

  /** The photos attached to any of `entries` (the copies of one workout, say), in the order they were taken. */
  linksOf(entries: readonly EntryKey[]): Link[] {
    const found = new Map<number, Link>();
    const of = this.db.prepare(`SELECT * FROM source WHERE module = ? AND origin = ? AND native_id = ? AND ${LINK}`);
    for (const entry of entries) for (const row of of.all(entry.module, entry.origin, entry.nativeId) as unknown as SourceDbRow[]) found.set(row.id, linkOf(row));
    return [...found.values()].sort((a, b) => a.taken - b.taken || a.uuid.localeCompare(b.uuid));
  }

  /** Every link of the photos `uuids`, whatever its day. */
  linksOfPhotos(uuids: readonly string[]): Link[] {
    if (uuids.length === 0) return [];
    return (this.db.prepare(`SELECT * FROM source WHERE ref IN (SELECT value FROM json_each(?)) AND ${LINK} ORDER BY day, taken, ref`).all(JSON.stringify(uuids)) as unknown as SourceDbRow[]).map(linkOf);
  }

  /** The photos of `day` attached to an event, in the order they were taken. */
  linksOn(day: string): Link[] {
    return (this.db.prepare(`SELECT * FROM source WHERE day = ? AND ${LINK} ORDER BY taken, ref`).all(day) as unknown as SourceDbRow[]).map(linkOf);
  }

  /** Every photo attached to an event of `kind`, whatever its day. */
  linksOfKind(kind: EventKind): Link[] {
    return (this.db.prepare(`SELECT * FROM source WHERE kind = ? AND ${LINK} ORDER BY day, taken, ref`).all(kind) as unknown as SourceDbRow[]).map(linkOf);
  }

  /** Every photo attached to an event, and every photo that timed one: each photo the store names. */
  photoIds(): string[] {
    return (this.db.prepare("SELECT DISTINCT ref FROM source WHERE source = 'photo'").all() as Array<{ ref: string }>).map((row) => row.ref);
  }

  /** The photos he took out of the events of `kind`. */
  keptOut(kind: EventKind): Set<string> {
    return new Set((this.db.prepare("SELECT uuid FROM kept_out WHERE kind = ?").all(kind) as Array<{ uuid: string }>).map((row) => row.uuid));
  }

  // ---- The other sources --------------------------------------------------------------------------------------------

  /**
   * Makes `facts` the sources of `day` other than its photos attached, in place of the last run's; with `kinds`, only
   * the sources of events of those kinds (a run of its plans alone: run.ts's plansOver).
   */
  keepFacts(day: string, facts: readonly Fact[], at: number, kinds?: readonly EventKind[]): void {
    transaction(this.db, () => {
      if (kinds === undefined) this.db.prepare(`DELETE FROM source WHERE day = ? AND NOT (${LINK})`).run(day);
      else this.db.prepare(`DELETE FROM source WHERE day = ? AND NOT (${LINK}) AND kind IN (SELECT value FROM json_each(?))`).run(day, JSON.stringify(kinds));
      const add = this.db.prepare("INSERT OR IGNORE INTO source (module, origin, native_id, kind, day, source, ref, role, taken, how, words, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const fact of facts) add.run(fact.entry.module, fact.entry.origin, fact.entry.nativeId, fact.kind, day, fact.source, fact.ref, fact.role, fact.taken, fact.how, fact.words, at);
    });
  }

  /** Every source of `day`, its photos attached among them, by event then by when each photo was taken. */
  sourcesOn(day: string): SourceRow[] {
    return (this.db.prepare("SELECT * FROM source WHERE day = ? ORDER BY module, origin, native_id, coalesce(taken, 0), id").all(day) as unknown as SourceDbRow[]).map(sourceOf);
  }

  /** Every source of any of `entries`. */
  sourcesOf(entries: readonly EntryKey[]): SourceRow[] {
    const found = new Map<number, SourceRow>();
    const of = this.db.prepare("SELECT * FROM source WHERE module = ? AND origin = ? AND native_id = ?");
    for (const entry of entries) for (const row of of.all(entry.module, entry.origin, entry.nativeId) as unknown as SourceDbRow[]) found.set(row.id, sourceOf(row));
    return [...found.values()].sort((a, b) => (a.taken ?? 0) - (b.taken ?? 0) || a.id - b.id);
  }

  // ---- What it made -------------------------------------------------------------------------------------------------

  /** Keeps that it made `made`. */
  made(made: Made, at: number): void {
    this.db
      .prepare("INSERT OR REPLACE INTO made (module, origin, native_id, kind, day, source, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(made.entry.module, made.entry.origin, made.entry.nativeId, made.kind, made.day, made.from, at);
  }

  /** What it keeps of making `entry`, or null for an event it did not make. */
  madeOf(entry: EntryKey): Made | null {
    const row = this.db.prepare("SELECT * FROM made WHERE module = ? AND origin = ? AND native_id = ?").get(entry.module, entry.origin, entry.nativeId) as unknown as MadeRow | undefined;
    return row ? madeOf(row) : null;
  }

  /** Whether it made the event `entry`. */
  isMade(entry: EntryKey): boolean {
    return this.madeOf(entry) !== null;
  }

  /** The events it made from photos alone that hold no photo now. */
  madeEmpty(): Made[] {
    return (this.db
      .prepare(`SELECT * FROM made m WHERE m.source = 'photos' AND NOT EXISTS (SELECT 1 FROM source s WHERE s.module = m.module AND s.origin = m.origin AND s.native_id = m.native_id AND s.source = 'photo' AND s.role = 'attached')`)
      .all() as unknown as MadeRow[]).map(madeOf);
  }

  /** Forgets that it made `entry` (it is gone, or his now). */
  forgetMade(entry: EntryKey): void {
    this.db.prepare("DELETE FROM made WHERE module = ? AND origin = ? AND native_id = ?").run(entry.module, entry.origin, entry.nativeId);
  }

  // ---- Conflicts ----------------------------------------------------------------------------------------------------

  /** The conflicts of `day`, open and answered, the earliest kept first. */
  conflictsOn(day: string): Conflict[] {
    return (this.db.prepare("SELECT * FROM conflict WHERE day = ? ORDER BY id").all(day) as unknown as ConflictRow[]).map(conflictOf);
  }

  /** How many conflicts wait for his answer on each day that has one. */
  openConflictDays(): Map<string, number> {
    const rows = this.db.prepare("SELECT day, count(*) AS open FROM conflict WHERE answer IS NULL GROUP BY day").all() as Array<{ day: string; open: number }>;
    return new Map(rows.map((row) => [row.day, row.open]));
  }

  /** Conflict `id`, or null. */
  conflictAt(id: number): Conflict | null {
    const row = this.db.prepare("SELECT * FROM conflict WHERE id = ?").get(id) as unknown as ConflictRow | undefined;
    return row ? conflictOf(row) : null;
  }

  /**
   * Keeps the conflicts a run over `day` found open, of the kinds `kinds`: each kept before (sameConflict) brought up to
   * date, any other added; and the open ones of those kinds it did not find again go. What he answered stays as he
   * answered it.
   */
  keepConflicts(day: string, kinds: readonly Conflict["kind"][], found: readonly FoundConflict[], at: number): void {
    transaction(this.db, () => {
      const open = this.conflictsOn(day).filter((one) => one.answer === null && kinds.includes(one.kind));
      const kept = new Set<number>();
      for (const one of found) {
        const was = open.find((conflict) => !kept.has(conflict.id) && sameConflict(conflict, one));
        const event = one.event ?? { module: null, origin: null, nativeId: null };
        const values = [one.kind, JSON.stringify(one.told), event.module, event.origin, event.nativeId, JSON.stringify(one.photos), one.kind === "meal" ? one.meal : "", one.title, one.kind === "plan" ? one.data : ""] as const;
        if (was) {
          kept.add(was.id);
          this.db.prepare("UPDATE conflict SET kind = ?, told = ?, event_module = ?, event_origin = ?, event_native_id = ?, photos = ?, meal = ?, title = ?, data = ? WHERE id = ?").run(...values, was.id);
        } else {
          this.db.prepare("INSERT INTO conflict (day, kind, told, event_module, event_origin, event_native_id, photos, meal, title, data, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(day, ...values, at);
        }
      }
      for (const one of open) if (!kept.has(one.id)) this.db.prepare("DELETE FROM conflict WHERE id = ?").run(one.id);
    });
  }

  /** Keeps his answer to conflict `id` (and his words with it), and the event it is about now as he answered it; false when there is no such conflict. */
  answer(id: number, answer: ConflictAnswer, event: EntryKey, words: string | null = null): boolean {
    return Number(this.db.prepare("UPDATE conflict SET answer = ?, answer_words = ?, event_module = ?, event_origin = ?, event_native_id = ? WHERE id = ?").run(answer, words, event.module, event.origin, event.nativeId, id).changes) > 0;
  }

  /** Runs `work` in one transaction. */
  inOne<T>(work: () => T): T {
    return transaction(this.db, work);
  }
}
