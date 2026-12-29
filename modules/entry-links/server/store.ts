// The attached links' store, in the module's database: each link's web address, his words for it (its caption), the
// page's own title when the agent knew it, when it was attached and by whom, and what it is attached to, a day of his
// (its journal's) or an entry of the calendar by its key there (its module, origin and the source's own id, which stay
// the row's however the calendar is built again), keyed as the attached photos are.
//
// The same address attached to the same day or entry again is the same link (`replayed`): words or a title given with
// it replace those it has, given empty they are taken off, and left out they stay. A link is taken out for good by
// entry_links_remove, the undo of an attach made in error, and with its entry when that is erased for good
// (entriesErased), as the attached photos are: a source may give the key to a later entry. The calendar is derived and
// holds none of this, so a rebuild changes nothing here. A link marked erased (entry_erased_at, as erases kept it in
// place of the delete for some hours on 22 December 2026) goes by its key no longer.

import type { DatabaseSync } from "node:sqlite";
import { calendarPlace } from "life-archive/sdk/calendar.ts";
import { overwriting, transaction, type CalendarRow, type ModuleCalendar, type ModuleDatabase } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { ENTRY_LINKS, siteOf, type EntryNow, type LinkFacts, type LinkTarget } from "../wire.ts";
import type { Handed } from "./given.ts";

/** Its database, in modules/entry-links/ of the archive's folder: each migration one step, run once, in order; add one at the end, never change one. */
export const ENTRY_LINKS_DATABASE: ModuleDatabase = {
  file: `${ENTRY_LINKS}.sqlite`,
  migrations: [
    `CREATE TABLE link (
      id INTEGER PRIMARY KEY,
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the day attached to; an entry's: its calendar day as it was attached
      entry_module TEXT,                         -- an entry's key in the calendar, all three or none: none for a link of a day
      entry_origin TEXT,
      entry_native_id TEXT,
      url TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 2048),          -- the web address, as a browser writes it
      caption TEXT CHECK (caption IS NULL OR length(caption) BETWEEN 1 AND 2000),  -- his words for it, as he gave them
      title TEXT CHECK (title IS NULL OR length(title) BETWEEN 1 AND 500),         -- the page's own title, as the agent knew it
      attached_at INTEGER NOT NULL,              -- ms since the epoch
      attached_by TEXT NOT NULL,                 -- the agent whose key attached it
      CHECK ((entry_module IS NULL) = (entry_origin IS NULL) AND (entry_origin IS NULL) = (entry_native_id IS NULL))
    )`,
    // The same address on the same day or entry is one link.
    `CREATE UNIQUE INDEX link_once ON link (url, coalesce(entry_module, ''), coalesce(entry_origin, ''), coalesce(entry_native_id, ''), CASE WHEN entry_module IS NULL THEN day ELSE '' END)`,
    `CREATE INDEX link_day ON link (day) WHERE entry_module IS NULL`,
    `CREATE INDEX link_entry ON link (entry_module, entry_origin, entry_native_id) WHERE entry_module IS NOT NULL`,
    // When the entry a link was attached to was erased for good, ms; null while it was not. Its key may then be another
    // entry's, so such a link is no entry's any more, and the same address attached to that later entry is a link of its own.
    `ALTER TABLE link ADD COLUMN entry_erased_at INTEGER CHECK (entry_erased_at IS NULL OR entry_module IS NOT NULL)`,
    `DROP INDEX link_once`,
    `CREATE UNIQUE INDEX link_once ON link (url, coalesce(entry_module, ''), coalesce(entry_origin, ''), coalesce(entry_native_id, ''), CASE WHEN entry_module IS NULL THEN day ELSE '' END) WHERE entry_erased_at IS NULL`,
  ],
};

interface StoredLink {
  id: number;
  day: string;
  entry_module: string | null;
  entry_origin: string | null;
  entry_native_id: string | null;
  url: string;
  caption: string | null;
  title: string | null;
  attached_at: number;
  attached_by: string;
  entry_erased_at: number | null;
}

const COLUMNS = "id, day, entry_module, entry_origin, entry_native_id, url, caption, title, attached_at, attached_by, entry_erased_at";

const keyOf = (stored: StoredLink): EntryKey | null =>
  stored.entry_module === null ? null : { module: stored.entry_module, origin: stored.entry_origin!, nativeId: stored.entry_native_id! };

const sameKey = (a: EntryKey, b: EntryKey): boolean => a.module === b.module && a.origin === b.origin && a.nativeId === b.nativeId;

/** An entry as the calendar holds it now: its kind, when, and its calendar day as the Events calendar places it. */
export const entryNow = (row: CalendarRow): EntryNow => ({ kind: row.kind, at: row.at, ...calendarPlace(row) });

/** The store over the module's database `db`, reading the calendar through `calendar`. */
export class LinkStore {
  private readonly db: DatabaseSync;
  private readonly calendar: Pick<ModuleCalendar, "rowsAt">;

  constructor(db: DatabaseSync, calendar: Pick<ModuleCalendar, "rowsAt">) {
    this.db = db;
    this.calendar = calendar;
  }

  /** The entry under `key` as the calendar holds it now, or null when it holds none. */
  entry(key: EntryKey): { row: CalendarRow; now: EntryNow } | null {
    const row = this.calendar.rowsAt([key])[0];
    return row ? { row, now: entryNow(row) } : null;
  }

  /** Each stored link as it is told: an entry's with how the calendar holds it now, none for one erased, whatever its key names now. */
  private facts(stored: readonly StoredLink[]): LinkFacts[] {
    const keys = stored.flatMap((link) => (keyOf(link) ? [keyOf(link)!] : []));
    const rows = keys.length === 0 ? [] : this.calendar.rowsAt(keys);
    return stored.map((link) => {
      const key = keyOf(link);
      const row = key && link.entry_erased_at === null ? rows.find((r) => sameKey({ module: r.module, origin: r.origin, nativeId: r.nativeId }, key)) : undefined;
      return {
        id: link.id,
        url: link.url,
        site: siteOf(link.url),
        caption: link.caption,
        title: link.title,
        attachedAt: link.attached_at,
        attachedBy: link.attached_by,
        to: key ? { entry: key, now: row ? entryNow(row) : null } : { day: link.day },
      };
    });
  }

  /** The links attached to `target`, in the order they were attached; never those of an erased entry that had its key. */
  of(target: LinkTarget): LinkFacts[] {
    const stored = "day" in target
      ? this.db.prepare(`SELECT ${COLUMNS} FROM link WHERE entry_module IS NULL AND day = ? ORDER BY id`).all(target.day)
      : this.db.prepare(`SELECT ${COLUMNS} FROM link WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ? AND entry_erased_at IS NULL ORDER BY id`).all(target.entry.module, target.entry.origin, target.entry.nativeId);
    return this.facts(stored as unknown as StoredLink[]);
  }

  /**
   * The links of `day`: those attached to the day itself, then those attached to each entry the calendar has on it now
   * (an entry moved to another day takes its links with it), and those of an entry no longer on the calendar (erased, or
   * its row gone) that was on `day` when they were attached, so they can still be found; each in the order attached.
   */
  ofDay(day: string): LinkFacts[] {
    const own = this.of({ day });
    const stored = this.db.prepare(`SELECT ${COLUMNS} FROM link WHERE entry_module IS NOT NULL ORDER BY id`).all() as unknown as StoredLink[];
    const onEntries = this.facts(stored).filter((link, i) => "entry" in link.to && (link.to.now ? link.to.now.day === day : stored[i]!.day === day));
    return [...own, ...onEntries];
  }

  /** The links numbered `ids` that there are, by number. */
  byIds(ids: readonly number[]): Map<number, LinkFacts> {
    const stored = this.db.prepare(`SELECT ${COLUMNS} FROM link WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as unknown as StoredLink[];
    return new Map(this.facts(stored).map((link) => [link.id, link]));
  }

  /**
   * Attaches `handed` to `target` (a day, or an entry on `day`), as `by` at `at`, all in one transaction. The same
   * address on the same target again is that link, replayed: given words or a title, it takes them; given them empty
   * (null), it has none; left out (undefined), it keeps those it has.
   */
  attach(target: LinkTarget, day: string, handed: readonly Handed[], by: string, at: number): Array<{ link: LinkFacts; replayed: boolean }> {
    const entry = "entry" in target ? target.entry : null;
    const ids = transaction(this.db, () =>
      handed.map((link) => {
        const same = this.db
          .prepare(`SELECT id FROM link WHERE url = ? AND coalesce(entry_module, '') = ? AND coalesce(entry_origin, '') = ? AND coalesce(entry_native_id, '') = ? AND (entry_module IS NOT NULL OR day = ?) AND entry_erased_at IS NULL`)
          .get(link.url, entry?.module ?? "", entry?.origin ?? "", entry?.nativeId ?? "", day) as { id: number } | undefined;
        if (same) {
          this.db
            .prepare("UPDATE link SET caption = CASE WHEN ? THEN ? ELSE caption END, title = CASE WHEN ? THEN ? ELSE title END WHERE id = ?")
            .run(link.caption === undefined ? 0 : 1, link.caption ?? null, link.title === undefined ? 0 : 1, link.title ?? null, same.id);
          return { id: same.id, replayed: true };
        }
        const { lastInsertRowid } = this.db
          .prepare(`INSERT INTO link (day, entry_module, entry_origin, entry_native_id, url, caption, title, attached_at, attached_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(day, entry?.module ?? null, entry?.origin ?? null, entry?.nativeId ?? null, link.url, link.caption ?? null, link.title ?? null, at, by);
        return { id: Number(lastInsertRowid), replayed: false };
      }),
    );
    const facts = this.byIds(ids.map((one) => one.id));
    return ids.map((one) => ({ link: facts.get(one.id)!, replayed: one.replayed }));
  }

  /** Takes the links numbered `ids` out for good, in one transaction. Answers what each was. A number that names no link is the caller's to refuse before. */
  remove(ids: readonly number[]): LinkFacts[] {
    const links = this.byIds(ids);
    const gone = [...new Set(ids)].flatMap((id) => (links.has(id) ? [links.get(id)!] : []));
    transaction(this.db, () => {
      for (const link of gone) this.db.prepare("DELETE FROM link WHERE id = ?").run(link.id);
    });
    return gone;
  }

  /**
   * Takes the links of the entries `keys` out for good, as the entries were erased (sdk/server.ts's `rowsErased`): their
   * rows overwritten and the WAL checkpointed, his captions among them, so a later entry given one of the keys has none
   * of them. How many went.
   */
  entriesErased(keys: readonly EntryKey[]): number {
    const remove = this.db.prepare("DELETE FROM link WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ? AND entry_erased_at IS NULL");
    const has = this.db.prepare("SELECT 1 FROM link WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ? AND entry_erased_at IS NULL LIMIT 1");
    // Most erases are of entries with no links: those leave the file as it is, with no checkpoint.
    if (!keys.some((key) => has.get(key.module, key.origin, key.nativeId))) return 0;
    return overwriting(this.db, () => transaction(this.db, () => keys.reduce((n, key) => n + Number(remove.run(key.module, key.origin, key.nativeId).changes), 0)));
  }

  /** How many links there are. */
  count(): number {
    return (this.db.prepare("SELECT count(*) AS links FROM link").get() as { links: number }).links;
  }
}
