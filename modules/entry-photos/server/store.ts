// The attached photos' store: each photo's original file, byte for byte, in the module's folder of the archive's folder
// (modules/entry-photos/photos/<day>/<sha256>.<extension>, a folder a day as the journal keeps its recordings under its
// vault's Journals/assets/<day>/, but here, beside its records, where nothing of it is ever only in a cloud drive), and its
// record in the module's database: its name as it came, his words for it (its caption), its type and size, when it was
// taken (as the file says, or, for a file that says nothing, as Photos' record of it says: libraryTime.ts), when it
// was attached and by whom, and what it is attached to, a day of his (its journal's) or an entry of the calendar by its
// key there (its module, origin and the source's own id, which stay the row's however the calendar is built again).
//
// A file is written once, named by its bytes' hash, and never replaced; the same bytes attached to the same day or entry
// again are the same photo (`replayed`), and to another they share the file. Every agent that attached a photo is kept
// (`photo_sender`: he sent it to each), so each sees it again; the photo is still one, under the first agent's name, and
// a replay's caption never takes the place of one while another agent also sent the photo. A photo is taken out for good (its
// record, and its file when no other photo holds it) by entry_photos_remove, the undo of an attach made in error, and
// with its entry when that is erased for good (entriesErased), by the captain's rule that an erased entry leaves only a
// trace: a source may give the key to a later entry. The calendar is derived and holds none of this, so a rebuild changes
// nothing here. A photo marked erased (entry_erased_at, as erases kept it in place of the delete for some hours
// on 22 December 2026) goes by its key no longer.

import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { calendarPlace } from "life-archive/sdk/calendar.ts";
import { moduleFolder, overwriting, transaction, writeOnce, type CalendarRow, type ModuleCalendar, type ModuleDatabase } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { ENTRY_PHOTOS, type EntryNow, type PhotoFacts, type PhotoTarget, type TakenFrom } from "../wire.ts";
import type { Untimed } from "./libraryTime.ts";

/** Its database, in modules/entry-photos/ of the archive's folder: each migration one step, run once, in order; add one at the end, never change one. */
export const ENTRY_PHOTOS_DATABASE: ModuleDatabase = {
  file: `${ENTRY_PHOTOS}.sqlite`,
  migrations: [
    `CREATE TABLE photo (
      id INTEGER PRIMARY KEY,
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the day attached to; an entry's: its calendar day as it was attached (the file's folder)
      entry_module TEXT,                         -- an entry's key in the calendar, all three or none: none for a photo of a day
      entry_origin TEXT,
      entry_native_id TEXT,
      file TEXT NOT NULL,                        -- where its original is, in the module's folder: photos/<day>/<sha256>.<extension>
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 255),   -- the file's own name, as it came
      type TEXT NOT NULL,                        -- its media type, read from its bytes
      bytes INTEGER NOT NULL CHECK (bytes > 0),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      taken_at TEXT,                             -- when it was taken, as the file says (its EXIF) or Photos' record of it (taken_from, below); null when neither says
      attached_at INTEGER NOT NULL,              -- ms since the epoch
      attached_by TEXT NOT NULL,                 -- the agent whose key attached it
      CHECK ((entry_module IS NULL) = (entry_origin IS NULL) AND (entry_origin IS NULL) = (entry_native_id IS NULL))
    )`,
    // The same bytes on the same day or entry are one photo.
    `CREATE UNIQUE INDEX photo_once ON photo (sha256, coalesce(entry_module, ''), coalesce(entry_origin, ''), coalesce(entry_native_id, ''), CASE WHEN entry_module IS NULL THEN day ELSE '' END)`,
    `CREATE INDEX photo_day ON photo (day) WHERE entry_module IS NULL`,
    `CREATE INDEX photo_entry ON photo (entry_module, entry_origin, entry_native_id) WHERE entry_module IS NOT NULL`,
    // His words for a photo ("breakfast"), as he gave them; null for none, as every photo attached before had.
    `ALTER TABLE photo ADD COLUMN caption TEXT CHECK (caption IS NULL OR length(caption) BETWEEN 1 AND 2000)`,
    // Where its taken_at came from: 'exif', the file's own; 'photos', Photos' record of it, for a file that says nothing
    // (libraryTime.ts); null with no time. Every time before it was the file's own.
    `ALTER TABLE photo ADD COLUMN taken_from TEXT CHECK (taken_from IS NULL OR taken_from IN ('exif', 'photos'))`,
    `UPDATE photo SET taken_from = 'exif' WHERE taken_at IS NOT NULL`,
    // Each agent that attached a photo, he having sent it to each: the first, as photo.attached_by, and every one that
    // attached the same bytes to the same day or entry after it. Every photo before was sent to its attacher alone.
    `CREATE TABLE photo_sender (
      photo INTEGER NOT NULL REFERENCES photo (id),
      agent TEXT NOT NULL,                       -- the agent whose key attached it
      sent_at INTEGER NOT NULL,                  -- ms since the epoch: when this agent first attached it
      PRIMARY KEY (photo, agent)
    )`,
    `INSERT INTO photo_sender (photo, agent, sent_at) SELECT id, attached_by, attached_at FROM photo`,
    // When the entry a photo was attached to was erased for good, ms; null while it was not. Its key may then be another
    // entry's, so such a photo is no entry's any more, and the same bytes attached to that later entry are a photo of its own.
    `ALTER TABLE photo ADD COLUMN entry_erased_at INTEGER CHECK (entry_erased_at IS NULL OR entry_module IS NOT NULL)`,
    `DROP INDEX photo_once`,
    `CREATE UNIQUE INDEX photo_once ON photo (sha256, coalesce(entry_module, ''), coalesce(entry_origin, ''), coalesce(entry_native_id, ''), CASE WHEN entry_module IS NULL THEN day ELSE '' END) WHERE entry_erased_at IS NULL`,
  ],
};

/** The most characters a caption holds: his words for one photo, a line or a few (the bound its migration writes). */
export const MOST_CAPTION_CHARACTERS = 2000;

/** The folder of the originals, in the module's folder. */
export const PHOTOS_FOLDER = "photos";

interface StoredPhoto {
  id: number;
  day: string;
  entry_module: string | null;
  entry_origin: string | null;
  entry_native_id: string | null;
  file: string;
  name: string;
  caption: string | null;
  type: string;
  bytes: number;
  sha256: string;
  taken_at: string | null;
  taken_from: TakenFrom | null;
  attached_at: number;
  attached_by: string;
  entry_erased_at: number | null;
}

/** A photo handed over to be attached: its bytes, its name, his words for it and what they were read to be (`takenAt`: its EXIF's). */
export interface Handed {
  bytes: Buffer;
  name: string;
  caption: string | null;
  type: string;
  extension: string;
  takenAt: string | null;
}

const COLUMNS = "id, day, entry_module, entry_origin, entry_native_id, file, name, caption, type, bytes, sha256, taken_at, taken_from, attached_at, attached_by, entry_erased_at";

const keyOf = (stored: StoredPhoto): EntryKey | null =>
  stored.entry_module === null ? null : { module: stored.entry_module, origin: stored.entry_origin!, nativeId: stored.entry_native_id! };

const sameKey = (a: EntryKey, b: EntryKey): boolean => a.module === b.module && a.origin === b.origin && a.nativeId === b.nativeId;

/** An entry as the calendar holds it now: its kind, when, and its calendar day as the Events calendar places it (the SDK's calendarPlace). */
export function entryNow(row: CalendarRow): EntryNow {
  return { kind: row.kind, at: row.at, ...calendarPlace(row) };
}

/** The store over the module's database `db` and its folder `folder` (modules/entry-photos/ of the archive's folder), reading the calendar through `calendar`. */
export class PhotoStore {
  private readonly db: DatabaseSync;
  private readonly folder: string;
  private readonly calendar: Pick<ModuleCalendar, "rowsAt">;

  constructor(db: DatabaseSync, folder: string, calendar: Pick<ModuleCalendar, "rowsAt">) {
    this.db = db;
    this.folder = folder;
    this.calendar = calendar;
  }

  /** The entry under `key` as the calendar holds it now, or null when it holds none. */
  entry(key: EntryKey): { row: CalendarRow; now: EntryNow } | null {
    const row = this.calendar.rowsAt([key])[0];
    return row ? { row, now: entryNow(row) } : null;
  }

  /** Each stored photo as it is told: an entry's with how the calendar holds it now, none for one erased, whatever its key names now. */
  private facts(stored: readonly StoredPhoto[]): PhotoFacts[] {
    const keys = stored.flatMap((photo) => (keyOf(photo) ? [keyOf(photo)!] : []));
    const rows = keys.length === 0 ? [] : this.calendar.rowsAt(keys);
    return stored.map((photo) => {
      const key = keyOf(photo);
      const row = key && photo.entry_erased_at === null ? rows.find((r) => sameKey({ module: r.module, origin: r.origin, nativeId: r.nativeId }, key)) : undefined;
      return {
        id: photo.id,
        name: photo.name,
        caption: photo.caption,
        type: photo.type,
        bytes: photo.bytes,
        takenAt: photo.taken_at,
        takenFrom: photo.taken_from,
        attachedAt: photo.attached_at,
        attachedBy: photo.attached_by,
        to: key ? { entry: key, now: row ? entryNow(row) : null } : { day: photo.day },
      };
    });
  }

  /** The photos attached to `target`, in the order they were attached; never those of an erased entry that had its key. */
  of(target: PhotoTarget): PhotoFacts[] {
    const stored = "day" in target
      ? this.db.prepare(`SELECT ${COLUMNS} FROM photo WHERE entry_module IS NULL AND day = ? ORDER BY id`).all(target.day)
      : this.db.prepare(`SELECT ${COLUMNS} FROM photo WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ? AND entry_erased_at IS NULL ORDER BY id`).all(target.entry.module, target.entry.origin, target.entry.nativeId);
    return this.facts(stored as unknown as StoredPhoto[]);
  }

  /**
   * The photos of `day`: those attached to the day itself, then those attached to each entry the calendar has on it now
   * (an entry moved to another day takes its photos with it), and those of an entry no longer on the calendar (erased, or
   * its row gone) that was on `day` when they were attached, so they can still be found; each in the order attached.
   */
  ofDay(day: string): PhotoFacts[] {
    const own = this.of({ day });
    const stored = this.db.prepare(`SELECT ${COLUMNS} FROM photo WHERE entry_module IS NOT NULL ORDER BY id`).all() as unknown as StoredPhoto[];
    const onEntries = this.facts(stored).filter((photo, i) => "entry" in photo.to && (photo.to.now ? photo.to.now.day === day : stored[i]!.day === day));
    return [...own, ...onEntries];
  }

  /** The photos numbered `ids` that there are, by number. */
  byIds(ids: readonly number[]): Map<number, PhotoFacts & { file: string }> {
    const stored = this.db.prepare(`SELECT ${COLUMNS} FROM photo WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as unknown as StoredPhoto[];
    const facts = this.facts(stored);
    return new Map(facts.map((photo, i) => [photo.id, { ...photo, file: stored[i]!.file }]));
  }

  /** Where photo `id`'s original is on disk, with its type, name and every agent that attached it (he sent it to each); null for no such photo. */
  original(id: number): { path: string; type: string; name: string; sentTo: string[] } | null {
    const stored = this.db.prepare("SELECT file, type, name FROM photo WHERE id = ?").get(id) as { file: string; type: string; name: string } | undefined;
    if (!stored) return null;
    const sentTo = (this.db.prepare("SELECT agent FROM photo_sender WHERE photo = ? ORDER BY sent_at, agent").all(id) as Array<{ agent: string }>).map((one) => one.agent);
    return { path: join(this.folder, stored.file), type: stored.type, name: stored.name, sentTo };
  }

  /**
   * Attaches `handed` to `target` (a day, or an entry on `day`), as `by` at `at`: each file written once under its hash,
   * then the records in one transaction, so a failure keeps no record (a file written for it stays, unheld, and is the
   * same file when it is attached again). The same bytes on the same target again are that photo, replayed, `by` kept
   * among the agents it was sent to: given a caption, it takes that caption when it has none, or when no other agent
   * sent it too; given none, it keeps the one it has.
   */
  async attach(target: PhotoTarget, day: string, handed: readonly Handed[], by: string, at: number): Promise<Array<{ photo: PhotoFacts; replayed: boolean }>> {
    const files: string[] = [];
    for (const photo of handed) {
      const sha256 = createHash("sha256").update(photo.bytes).digest("hex");
      const file = join(PHOTOS_FOLDER, day, `${sha256}.${photo.extension}`);
      const path = join(this.folder, file);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      // A file of these bytes may be there already (attached on the day before, or by a failed attach): it is the same.
      if (!(await writeOnce(path, photo.bytes, { mode: 0o600 }))) {
        const there = await readFile(path);
        if (!there.equals(photo.bytes)) throw new Error(`${file} already holds other bytes under the same hash`);
      }
      files.push(file);
    }
    const entry = "entry" in target ? target.entry : null;
    const ids = transaction(this.db, () =>
      handed.map((photo, i) => {
        const sha256 = createHash("sha256").update(photo.bytes).digest("hex");
        const same = this.db
          .prepare(`SELECT id FROM photo WHERE sha256 = ? AND coalesce(entry_module, '') = ? AND coalesce(entry_origin, '') = ? AND coalesce(entry_native_id, '') = ? AND (entry_module IS NOT NULL OR day = ?) AND entry_erased_at IS NULL`)
          .get(sha256, entry?.module ?? "", entry?.origin ?? "", entry?.nativeId ?? "", day) as { id: number } | undefined;
        if (same) {
          this.db.prepare("INSERT OR IGNORE INTO photo_sender (photo, agent, sent_at) VALUES (?, ?, ?)").run(same.id, by, at);
          if (photo.caption !== null) {
            this.db
              .prepare("UPDATE photo SET caption = ? WHERE id = ? AND (caption IS NULL OR NOT EXISTS (SELECT 1 FROM photo_sender WHERE photo = ? AND agent <> ?))")
              .run(photo.caption, same.id, same.id, by);
          }
          return { id: same.id, replayed: true };
        }
        const { lastInsertRowid } = this.db
          .prepare(`INSERT INTO photo (day, entry_module, entry_origin, entry_native_id, file, name, caption, type, bytes, sha256, taken_at, taken_from, attached_at, attached_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(day, entry?.module ?? null, entry?.origin ?? null, entry?.nativeId ?? null, files[i]!, photo.name, photo.caption, photo.type, photo.bytes.length, sha256, photo.takenAt, photo.takenAt === null ? null : "exif", at, by);
        this.db.prepare("INSERT INTO photo_sender (photo, agent, sent_at) VALUES (?, ?, ?)").run(Number(lastInsertRowid), by, at);
        return { id: Number(lastInsertRowid), replayed: false };
      }),
    );
    const facts = this.byIds(ids.map((one) => one.id));
    return ids.map((one) => ({ photo: stripFile(facts.get(one.id)!), replayed: one.replayed }));
  }

  /**
   * Sets each photo's caption (null takes it away), all in one transaction, and answers each photo as it was before
   * and as it is now. A number that names no photo is the caller's to refuse before.
   */
  caption(captions: ReadonlyArray<{ id: number; caption: string | null }>): Array<{ was: PhotoFacts; now: PhotoFacts }> {
    const ids = captions.map((one) => one.id);
    const was = this.byIds(ids);
    transaction(this.db, () => {
      for (const one of captions) this.db.prepare("UPDATE photo SET caption = ? WHERE id = ?").run(one.caption, one.id);
    });
    const now = this.byIds(ids);
    return captions.flatMap((one) => (was.has(one.id) ? [{ was: stripFile(was.get(one.id)!), now: stripFile(now.get(one.id)!) }] : []));
  }

  /**
   * Takes the photos numbered `ids` out for good: their records in one transaction, then each file no other photo holds.
   * Answers what each was. A number that names no photo is the caller's to refuse before.
   */
  async remove(ids: readonly number[]): Promise<PhotoFacts[]> {
    const photos = this.byIds(ids);
    const gone = ids.flatMap((id) => (photos.has(id) ? [photos.get(id)!] : []));
    transaction(this.db, () => {
      for (const photo of gone) {
        this.db.prepare("DELETE FROM photo_sender WHERE photo = ?").run(photo.id);
        this.db.prepare("DELETE FROM photo WHERE id = ?").run(photo.id);
      }
    });
    for (const file of new Set(gone.map((photo) => photo.file))) {
      const held = this.db.prepare("SELECT 1 FROM photo WHERE file = ? LIMIT 1").get(file);
      if (!held) await rm(join(this.folder, file), { force: true });
    }
    return gone.map(stripFile);
  }

  /**
   * Takes the photos of the entries `keys` out for good, as the entries were erased (sdk/server.ts's `rowsErased`): their
   * records overwritten and the WAL checkpointed, his captions among them, and each file no other photo holds deleted,
   * so a later entry given one of the keys has none of them. How many went.
   */
  entriesErased(keys: readonly EntryKey[]): number {
    const of = this.db.prepare("SELECT id, file FROM photo WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ? AND entry_erased_at IS NULL");
    const gone = keys.flatMap((key) => of.all(key.module, key.origin, key.nativeId) as unknown as Array<{ id: number; file: string }>);
    // Most erases are of entries with no photos: those leave the file as it is, with no checkpoint.
    if (gone.length === 0) return 0;
    return overwriting(this.db, () =>
      transaction(this.db, () => {
        for (const photo of gone) {
          this.db.prepare("DELETE FROM photo_sender WHERE photo = ?").run(photo.id);
          this.db.prepare("DELETE FROM photo WHERE id = ?").run(photo.id);
        }
        // Within the transaction, so a file that cannot be deleted keeps every record and the erase throws.
        for (const file of new Set(gone.map((photo) => photo.file))) {
          if (!this.db.prepare("SELECT 1 FROM photo WHERE file = ? LIMIT 1").get(file)) rmSync(join(this.folder, file), { force: true });
        }
        return gone.length;
      }),
    );
  }

  /** The photos with no time (of `ids`, or every one), as they are looked for in Photos' record: oldest attached first. */
  untimed(ids?: readonly number[]): Untimed[] {
    const rows = (ids === undefined
      ? this.db.prepare("SELECT id, name, bytes, attached_at FROM photo WHERE taken_at IS NULL ORDER BY id").all()
      : this.db.prepare("SELECT id, name, bytes, attached_at FROM photo WHERE taken_at IS NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify(ids))) as unknown as Array<{ id: number; name: string; bytes: number; attached_at: number }>;
    return rows.map((row) => ({ id: row.id, name: row.name, bytes: row.bytes, attachedAt: row.attached_at }));
  }

  /**
   * Gives each photo of `times` its time from Photos' record, in one transaction: only a photo that still has none, so
   * a time the file gave, or one given before, is never changed. Answers how many it timed.
   */
  timeFromPhotos(times: ReadonlyArray<{ id: number; takenAt: string }>): number {
    return transaction(this.db, () =>
      times.reduce((timed, one) => timed + Number(this.db.prepare("UPDATE photo SET taken_at = ?, taken_from = 'photos' WHERE id = ? AND taken_at IS NULL").run(one.takenAt, one.id).changes), 0),
    );
  }

  /** How many photos there are, and how many bytes their records say. */
  count(): { photos: number; bytes: number } {
    return this.db.prepare("SELECT count(*) AS photos, coalesce(sum(bytes), 0) AS bytes FROM photo").get() as { photos: number; bytes: number };
  }
}

/** The store of the archive in `dataDir`: its originals in the module's own folder there, modules/entry-photos/. */
export const photoStore = (db: DatabaseSync, dataDir: string, calendar: Pick<ModuleCalendar, "rowsAt">): PhotoStore => new PhotoStore(db, moduleFolder(dataDir, ENTRY_PHOTOS), calendar);

function stripFile(photo: PhotoFacts & { file: string }): PhotoFacts {
  const { file: _file, ...facts } = photo;
  return facts;
}
