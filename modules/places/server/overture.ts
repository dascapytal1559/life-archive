// The open places list kept on his Mac: the places of Overture Maps' open list (put together by Meta, Microsoft, Amazon
// and others, under licences that let it be kept: CDLA Permissive 2.0) inside his regions, downloaded by
// `npm run module -- places overture` (download.ts) into overture.sqlite in the module's folder of the archive's folder.
// It is looked up there and nowhere else, so nothing of where he goes leaves the Mac. It is not his data and can be
// downloaded again at any time, so the NAS backup leaves it out (the core takes only the databases it opens, and this
// file is the module's own, never named in its `backup`).
//
// A place's name is kept plain beside it (names.ts), so a name finds a place by an index rather than a scan, and its
// words are kept in a full-text index for the names that hold his words (find.ts's `like`).

import { existsSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { moduleFolder, transaction } from "life-archive/sdk/server.ts";
import { PLACES, type OverturePlace } from "../wire.ts";
import { plain } from "./names.ts";

/** The file, in the module's folder of the archive's folder. */
export const OVERTURE_FILE = "overture.sqlite";

/** Metres in a degree of latitude; of longitude, less by the latitude's cosine. Flat, which over a few hundred metres is as good as the globe. */
const METERS_A_DEGREE = 111_195;

/** A region's box, as [west, south, east, north] in degrees. */
export type Box = readonly [number, number, number, number];

const SCHEMA = `
  CREATE TABLE place (
    id TEXT PRIMARY KEY,                     -- Overture's own id, the same in every release
    name TEXT NOT NULL,
    plain TEXT NOT NULL,                     -- the name as it is matched (names.ts)
    category TEXT,
    locality TEXT,
    address TEXT,
    postcode TEXT,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    closed INTEGER NOT NULL CHECK (closed IN (0, 1))
  );
  CREATE INDEX place_plain ON place(plain);
  CREATE VIRTUAL TABLE place_words USING fts5(plain, id UNINDEXED);
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

interface StoredPlace {
  id: string;
  name: string;
  category: string | null;
  locality: string | null;
  address: string | null;
  postcode: string | null;
  lat: number;
  lon: number;
  closed: number;
}

const COLUMNS = "id, name, category, locality, address, postcode, lat, lon, closed";

const placeOf = (stored: StoredPlace): OverturePlace => ({
  id: stored.id,
  name: stored.name,
  category: stored.category,
  locality: stored.locality,
  address: stored.address,
  postcode: stored.postcode,
  pin: [stored.lat, stored.lon],
  closed: stored.closed === 1,
});

/** The list's file in the archive's folder `folder`. */
export const overtureFile = (folder: string): string => join(moduleFolder(folder, PLACES), OVERTURE_FILE);

/** What the copy on this Mac is: Overture's release, the boxes it covers, when it was downloaded and how many places it holds. */
export interface OvertureAbout {
  release: string;
  boxes: Box[];
  at: number;
  places: number;
}

/** One place as the download hands it over. */
export type OvertureRow = Omit<OverturePlace, "closed"> & { closed: boolean };

/**
 * Writes the copy at `file` whole: `rows` into a file beside it, then that file over it in one step, so a lookup never
 * reads a copy half written and a download that fails leaves the one before as it was.
 */
export async function writeOverture(file: string, about: Omit<OvertureAbout, "places">, rows: AsyncIterable<readonly OvertureRow[]> | Iterable<readonly OvertureRow[]>): Promise<number> {
  const partial = `${file}.partial`;
  rmSync(partial, { force: true });
  const db = new DatabaseSync(partial);
  let count = 0;
  try {
    db.exec(SCHEMA);
    const place = db.prepare(`INSERT OR REPLACE INTO place (${COLUMNS}, plain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const words = db.prepare("INSERT INTO place_words (plain, id) VALUES (?, ?)");
    for await (const batch of rows) {
      transaction(db, () => {
        for (const row of batch) {
          const name = plain(row.name);
          if (name === "") continue;
          if (Number(place.run(row.id, row.name, row.category, row.locality, row.address, row.postcode, row.pin[0], row.pin[1], row.closed ? 1 : 0, name).changes) > 0) count++;
          words.run(name, row.id);
        }
      });
    }
    const meta = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)");
    meta.run("release", about.release);
    meta.run("boxes", JSON.stringify(about.boxes));
    meta.run("at", String(about.at));
    db.close();
  } catch (error) {
    db.close();
    rmSync(partial, { force: true });
    throw error;
  }
  renameSync(partial, file);
  return count;
}

/** The copy at `file`, read only, opened again when a download has replaced it; none while there is no file. */
export class OvertureCopy {
  private readonly file: string;
  private open: { db: DatabaseSync; mtime: number; localities?: ReadonlySet<string> } | null = null;

  constructor(file: string) {
    this.file = file;
  }

  private db(): DatabaseSync | null {
    if (!existsSync(this.file)) {
      this.close();
      return null;
    }
    const mtime = statSync(this.file).mtimeMs;
    if (this.open?.mtime !== mtime) {
      this.close();
      this.open = { db: new DatabaseSync(this.file, { readOnly: true }), mtime };
    }
    return this.open.db;
  }

  close(): void {
    this.open?.db.close();
    this.open = null;
  }

  /** What the copy is; null with none kept. */
  about(): OvertureAbout | null {
    const db = this.db();
    if (!db) return null;
    const meta = new Map((db.prepare("SELECT key, value FROM meta").all() as Array<{ key: string; value: string }>).map((row) => [row.key, row.value]));
    return {
      release: meta.get("release") ?? "unknown",
      boxes: JSON.parse(meta.get("boxes") ?? "[]") as Box[],
      at: Number(meta.get("at") ?? 0),
      places: (db.prepare("SELECT count(*) AS n FROM place").get() as { n: number }).n,
    };
  }

  /** The places whose name is `name` (plain), best known first. */
  named(name: string): OverturePlace[] {
    const db = this.db();
    if (!db || name === "") return [];
    return (db.prepare(`SELECT ${COLUMNS} FROM place WHERE plain = ? ORDER BY closed, id`).all(name) as unknown as StoredPlace[]).map(placeOf);
  }

  /** At most `most` places whose names hold every word of `name` (plain), the shortest names first. */
  holding(name: string, most: number): OverturePlace[] {
    const db = this.db();
    if (!db || name === "") return [];
    // Each word quoted, so none is read as the index's own syntax; the last a prefix, for words still being typed.
    const words = name.split(" ").map((word, i, all) => `"${word}"${i === all.length - 1 ? "*" : ""}`).join(" ");
    const sql = `SELECT ${COLUMNS.split(", ").map((c) => `p.${c}`).join(", ")} FROM place_words w JOIN place p ON p.id = w.id WHERE place_words MATCH ? ORDER BY p.closed, length(p.plain), p.id LIMIT ?`;
    return (db.prepare(sql).all(words, most) as unknown as StoredPlace[]).map(placeOf);
  }

  /** The places open now within `meters` of a point, nearest first, each with how far its pin is. */
  within(lat: number, lng: number, meters: number): Array<{ place: OverturePlace; meters: number }> {
    const db = this.db();
    if (!db) return [];
    const up = meters / METERS_A_DEGREE;
    const across = up / Math.cos((lat * Math.PI) / 180);
    const boxed = db.prepare(`SELECT ${COLUMNS} FROM place WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? AND closed = 0`).all(lat - up, lat + up, lng - across, lng + across) as unknown as StoredPlace[];
    return boxed
      .map((stored) => ({ place: placeOf(stored), meters: Math.hypot(stored.lat - lat, (stored.lon - lng) * Math.cos((lat * Math.PI) / 180)) * METERS_A_DEGREE }))
      .filter((one) => one.meters <= meters)
      .sort((a, b) => a.meters - b.meters || a.place.id.localeCompare(b.place.id));
  }

  /** The places inside `box` whose names hold `phrase` (plain), its words together and in order. */
  phraseIn(phrase: string, [west, south, east, north]: Box): OverturePlace[] {
    const db = this.db();
    if (!db || phrase === "") return [];
    const sql = `SELECT ${COLUMNS.split(", ").map((c) => `p.${c}`).join(", ")} FROM place_words w JOIN place p ON p.id = w.id WHERE place_words MATCH ? AND p.lat BETWEEN ? AND ? AND p.lon BETWEEN ? AND ? ORDER BY p.id`;
    return (db.prepare(sql).all(`"${phrase}"`, south, north, west, east) as unknown as StoredPlace[]).map(placeOf);
  }

  /** Whether `name` (plain) is the name of a suburb or town the list puts places in. */
  isLocality(name: string): boolean {
    const db = this.db();
    if (!db || !this.open) return false;
    this.open.localities ??= new Set((db.prepare("SELECT DISTINCT locality AS name FROM place WHERE locality IS NOT NULL").all() as Array<{ name: string }>).map((row) => plain(row.name)));
    return this.open.localities.has(name);
  }

  /** The place with Overture's id `id`, or null. */
  byId(id: string): OverturePlace | null {
    const stored = this.db()?.prepare(`SELECT ${COLUMNS} FROM place WHERE id = ?`).get(id) as StoredPlace | undefined;
    return stored ? placeOf(stored) : null;
  }
}
