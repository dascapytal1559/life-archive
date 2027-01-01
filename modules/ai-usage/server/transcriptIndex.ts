// What is known of the stored transcripts (transcripts.ts), kept in one database, transcripts/index.sqlite: of each source,
// where its tool's files are; of each of its files, what was last taken of it; and of each stored version that left this
// Mac, what the NAS gave back for it and where it is kept (transcriptVersions.ts). It says which bytes of a stored file
// are its own and which version is its newest, so a pass that found none would take every file anew over what is stored.
//
// Until 31 December 2026 each source had two JSON files instead, <source>.json and <source>.away.json, read and written
// whole. Infinitary's grew by 25,000 files and 7 to 9 MB a day, and one string holds 512 MB. Splitting the files would
// have met Node's memory next, some weeks later, so nothing here reads a source whole but the way back: a file is asked
// for by its path, the sums are SQL's, and what looks at every file goes through them one at a time.
//
// The first pass that writes moves them (openForWriting): every record in one transaction, each read back and compared
// before it commits, and only then each <source>.json replaced with a line saying where its records went (POINTER), and
// each <source>.away.json removed. The line is no JSON, so the code from before stops there rather than take everything
// anew. Until that pass, what only reads (the server, a dry run) reads the JSON files into memory. The way back is
// asJsonFiles (npm run module -- ai-usage transcripts to-json), to be run before the code from before is put back.
//
// The file stays in transcripts/, whose never-forgotten snapshots on the NAS then hold the record of what is only there.
// They copy it as a plain file, so it keeps SQLite's rollback journal, not a write-ahead log: between two writes the
// file alone is whole, and reading it makes no file beside it that would be gone when the snapshot reads it.

import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { atomicWrite, schemaVersion, transaction } from "life-archive/sdk/server.ts";
import { transcriptsFolder } from "./folders.ts";
import { DROP_STAGED, StagedIndex, stagedSchema } from "./stagedIndex.ts";

/** What is kept of one file. */
export interface StoredFile {
  /** Its size and modification time when last taken, and the sha-256 of those bytes. */
  size: number;
  mtimeMs: number;
  sha256: string;
  /** How many versions are kept: 1 is <path>.zst alone, 2 adds <path>.changed-1.zst (or .pages.zst), and so on; the newest is the last. */
  versions: number;
  /** The bytes of the newest version's stored file. */
  stored: number;
  /** The bytes of the earlier versions' stored files, together. */
  earlier: number;
  /** When a pass first found it gone from its tool. */
  goneAt?: string;
  /** A database's file and -wal, as size:mtime, when it was last copied. */
  stamp?: string;
}

/** A stored version that left the Mac for the NAS (an earlier one of a database's, or any of a file its source lets leave whole): what the NAS gave back for it, and where it is kept. */
export interface AwayVersion {
  /** The stored file's bytes and sha-256 (of the .zst), as the NAS gave them back before the Mac's copy was removed. */
  size: number;
  sha256: string;
  /** The never-forgotten snapshot it was read back from, and its time. */
  snapshot: string;
  snapshotTime: string;
  leftAt: string;
}

/** A source whose files are kept: `root` is where its tool's were when it was first taken. */
export interface KeptSource {
  name: string;
  root: string;
  /** A `once` source: when a pass took all of it. */
  takenOnceAt?: string;
}

/** A source's records as its two JSON files held them: its index, and its away record by path, then the version's number. */
export interface SourceRecords {
  index: { root: string; takenOnceAt?: string; files: Record<string, StoredFile> };
  away: Record<string, Record<number, AwayVersion>>;
}

const INDEX_DB = "index.sqlite";
/** 2 added the staged files' tables (stagedIndex.ts), which code that knows only 1 stops at; unstaged() is the way back. */
const VERSION = 2;
const FILES_SCHEMA = `
  CREATE TABLE source (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    root TEXT NOT NULL,
    taken_once_at TEXT
  ) STRICT;
  CREATE TABLE file (
    source INTEGER NOT NULL REFERENCES source(id),
    path TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime_ms REAL NOT NULL,
    sha256 TEXT NOT NULL,
    versions INTEGER NOT NULL,
    stored INTEGER NOT NULL,
    earlier INTEGER NOT NULL,
    gone_at TEXT,
    stamp TEXT,
    PRIMARY KEY (source, path)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE away (
    source INTEGER NOT NULL REFERENCES source(id),
    path TEXT NOT NULL,
    version INTEGER NOT NULL,
    size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    snapshot TEXT NOT NULL,
    snapshot_time TEXT NOT NULL,
    left_at TEXT NOT NULL,
    PRIMARY KEY (source, path, version)
  ) STRICT, WITHOUT ROWID;
`;

/** What stands in each <source>.json once its records are in the database. */
const POINTER = `The records of these files are in ${INDEX_DB}, beside this file. Code from before 31 December 2026 stops here: before going back to it, run "npm run module -- ai-usage transcripts to-json".\n`;
/** The one JSON file in the transcripts' folder that is no source's: how the last pass went. */
export const CAPTURE_STATUS = "capture.json";
const AWAY_JSON = ".away.json";

/** Rows read at a time by what goes through them all: between two pages the file is not held, however long each row's work takes, so a pass can still write. */
const PAGE = 1000;

const FILE_COLUMNS = "path, size, mtime_ms, sha256, versions, stored, earlier, gone_at, stamp";
const AWAY_COLUMNS = "path, version, size, sha256, snapshot, snapshot_time, left_at";
const SOURCE_ID = "(SELECT id FROM source WHERE name = ?)";

interface FileRow { path: string; size: number; mtime_ms: number; sha256: string; versions: number; stored: number; earlier: number; gone_at: string | null; stamp: string | null }
interface AwayRow { path: string; version: number; size: number; sha256: string; snapshot: string; snapshot_time: string; left_at: string }

const asFile = (row: FileRow): StoredFile => ({
  size: row.size, mtimeMs: row.mtime_ms, sha256: row.sha256, versions: row.versions, stored: row.stored, earlier: row.earlier,
  ...(row.gone_at === null ? {} : { goneAt: row.gone_at }), ...(row.stamp === null ? {} : { stamp: row.stamp }),
});
const asAway = (row: AwayRow): AwayVersion => ({ size: row.size, sha256: row.sha256, snapshot: row.snapshot, snapshotTime: row.snapshot_time, leftAt: row.left_at });

export const transcriptIndexFile = (dataDir: string): string => join(transcriptsFolder(dataDir), INDEX_DB);

/** The records, open; whoever opened it closes it. */
export class TranscriptIndex {
  /** Whether they were read from the JSON files of an archive no pass has moved yet, which takes seconds. */
  readonly inMemory: boolean;
  /** The files Infinitary stages for its sessions, which are not among `files`. */
  readonly staged: StagedIndex;
  readonly #db: DatabaseSync;
  readonly #prepared = new Map<string, StatementSync>();
  constructor(db: DatabaseSync, inMemory = false) {
    this.#db = db;
    this.inMemory = inMemory;
    this.staged = new StagedIndex(db);
  }

  close(): void {
    this.#db.close();
  }

  /** `sql` prepared once. */
  #one(sql: string): StatementSync {
    const prepared = this.#prepared.get(sql) ?? this.#db.prepare(sql);
    this.#prepared.set(sql, prepared);
    return prepared;
  }

  sources(): KeptSource[] {
    const rows = this.#one("SELECT name, root, taken_once_at FROM source ORDER BY name").all() as unknown as Array<{ name: string; root: string; taken_once_at: string | null }>;
    return rows.map(({ name, root, taken_once_at }) => ({ name, root, ...(taken_once_at === null ? {} : { takenOnceAt: taken_once_at }) }));
  }

  file(source: string, path: string): StoredFile | undefined {
    const row = this.#one(`SELECT ${FILE_COLUMNS} FROM file WHERE source = ${SOURCE_ID} AND path = ?`).get(source, path) as unknown as FileRow | undefined;
    return row && asFile(row);
  }

  /** A source's files in the order of their paths, PAGE read at a time: all, those in the folder `under`, or those its tool still had. */
  *files(source: string, { under, there = false }: { under?: string; there?: boolean } = {}): Generator<[string, StoredFile]> {
    // "0" is the character after "/", so the second bound ends the folder.
    const page = this.#db.prepare(`SELECT ${FILE_COLUMNS} FROM file WHERE source = ${SOURCE_ID} AND path > ? ${under === undefined ? "" : "AND path < ?"} ${there ? "AND gone_at IS NULL" : ""} ORDER BY path LIMIT ${PAGE}`);
    const end = under === undefined ? [] : [`${under}0`];
    for (let after = under === undefined ? "" : `${under}/`; ; ) {
      const rows = page.all(source, after, ...end) as unknown as FileRow[];
      for (const row of rows) yield [row.path, asFile(row)];
      if (rows.length < PAGE) return;
      after = rows.at(-1)!.path;
    }
  }

  away(source: string, path: string, version: number): AwayVersion | undefined {
    const row = this.#one(`SELECT ${AWAY_COLUMNS} FROM away WHERE source = ${SOURCE_ID} AND path = ? AND version = ?`).get(source, path, version) as unknown as AwayRow | undefined;
    return row && asAway(row);
  }

  /** A source's versions that left, in the order of their paths and versions, PAGE read at a time. */
  *leftVersions(source: string): Generator<{ path: string; version: number; left: AwayVersion }> {
    const page = this.#db.prepare(`SELECT ${AWAY_COLUMNS} FROM away WHERE source = ${SOURCE_ID} AND (path, version) > (?, ?) ORDER BY path, version LIMIT ${PAGE}`);
    for (let after: [string, number] = ["", 0]; ; ) {
      const rows = page.all(source, ...after) as unknown as AwayRow[];
      for (const row of rows) yield { path: row.path, version: row.version, left: asAway(row) };
      if (rows.length < PAGE) return;
      after = [rows.at(-1)!.path, rows.at(-1)!.version];
    }
  }

  /** The snapshots the versions that left are in, for each source, with how many are in each. */
  leftIn(): Array<{ source: string; snapshot: string; versions: number }> {
    return this.#one("SELECT source.name AS source, snapshot, count(*) AS versions FROM away JOIN source ON source.id = away.source GROUP BY 1, 2 ORDER BY 1, 2").all() as unknown as Array<{ source: string; snapshot: string; versions: number }>;
  }

  /** How many files a source keeps, of them how many since gone, and their bytes, as written and as stored; how many versions left, and theirs. */
  sums(source: string): { files: number; gone: number; raw: number; stored: number; left: number; leftBytes: number } {
    return {
      ...(this.#one(`SELECT count(*) AS files, count(gone_at) AS gone, coalesce(sum(size), 0) AS raw, coalesce(sum(stored + earlier), 0) AS stored FROM file WHERE source = ${SOURCE_ID}`).get(source) as { files: number; gone: number; raw: number; stored: number }),
      ...(this.#one(`SELECT count(*) AS left, coalesce(sum(size), 0) AS leftBytes FROM away WHERE source = ${SOURCE_ID}`).get(source) as { left: number; leftBytes: number }),
    };
  }

  /** Records what was taken of a source's files, all or none: a source first met is added with its `root`, which one known keeps. */
  save({ name, root, takenOnceAt }: KeptSource, taken: Iterable<readonly [string, StoredFile]>): void {
    transaction(this.#db, () => {
      this.#one("INSERT INTO source (name, root) VALUES (?, ?) ON CONFLICT (name) DO NOTHING").run(name, root);
      if (takenOnceAt !== undefined) this.#one("UPDATE source SET taken_once_at = ? WHERE name = ?").run(takenOnceAt, name);
      const put = this.#one(`INSERT OR REPLACE INTO file (source, ${FILE_COLUMNS}) VALUES (${SOURCE_ID}, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const [path, f] of taken) put.run(name, path, f.size, f.mtimeMs, f.sha256, f.versions, f.stored, f.earlier, f.goneAt ?? null, f.stamp ?? null);
    });
  }

  /** Records versions of a source's files that left, all or none: on the disk once this returns, so the files may then go. */
  saveLeft(source: string, versions: Iterable<{ path: string; version: number; left: AwayVersion }>): void {
    transaction(this.#db, () => {
      const put = this.#one(`INSERT OR REPLACE INTO away (source, ${AWAY_COLUMNS}) VALUES (${SOURCE_ID}, ?, ?, ?, ?, ?, ?, ?)`);
      for (const { path, version, left } of versions) put.run(source, path, version, left.size, left.sha256, left.snapshot, left.snapshotTime, left.leftAt);
    });
  }

  /** `work`'s writes, all or none. */
  together(work: () => void): void {
    transaction(this.#db, work);
  }

  /** Takes files' entries out, all or none: their contents are kept another way (stagedFiles.ts). */
  remove(source: string, paths: Iterable<string>): void {
    transaction(this.#db, () => {
      const gone = this.#one(`DELETE FROM file WHERE source = ${SOURCE_ID} AND path = ?`);
      for (const path of paths) gone.run(source, path);
    });
  }

  /** The database as the code from before the staged files' tables knows it, once no reference is left in them. */
  unstaged(): void {
    if (this.staged.references().length > 0) throw new Error(`${INDEX_DB} still has references to staged files, which the code from before them cannot read`);
    transaction(this.#db, () => this.#db.exec(`${DROP_STAGED} PRAGMA user_version = ${VERSION - 1}`));
  }

  /** Everything recorded of a source, whole in memory: for the way back alone. */
  records(source: string): SourceRecords {
    const { root, takenOnceAt } = this.sources().find(({ name }) => name === source)!;
    const away: SourceRecords["away"] = {};
    for (const { path, version, left } of this.leftVersions(source)) (away[path] ??= {})[version] = left;
    return { index: { root, ...(takenOnceAt === undefined ? {} : { takenOnceAt }), files: Object.fromEntries(this.files(source)) }, away };
  }

  /** Whether `records` are all it has of a source, no more and no less. */
  holds(source: string, { index, away }: SourceRecords): boolean {
    const kept = this.sources().find(({ name }) => name === source);
    const { files, left } = this.sums(source);
    const paths = Object.entries(index.files);
    const versions = Object.entries(away).flatMap(([path, each]) => Object.entries(each).map(([version, one]) => ({ path, version: Number(version), one })));
    const { files: _, ...own } = index;
    return isDeepStrictEqual(kept, { name: source, ...own }) && files === paths.length && left === versions.length
      && paths.every(([path, entry]) => isDeepStrictEqual(this.file(source, path), entry))
      && versions.every(({ path, version, one }) => isDeepStrictEqual(this.away(source, path, version), one));
  }
}

/** The sources with a JSON file of records in the transcripts' folder, and those whose file is the pointer. */
function jsonSources(dataDir: string): { sources: string[]; pointers: string[] } {
  const folder = transcriptsFolder(dataDir);
  const names = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".json") && name !== CAPTURE_STATUS) : [];
  const indexes = names.filter((name) => !name.endsWith(AWAY_JSON)).map((name) => name.slice(0, -".json".length)).sort();
  const alone = names.find((name) => name.endsWith(AWAY_JSON) && !indexes.includes(name.slice(0, -AWAY_JSON.length)));
  if (alone) throw new Error(`${join(folder, alone)} says what left for the NAS, and the index of its source, which should be beside it, is not there`);
  const isPointer = (name: string) => readFileSync(join(folder, `${name}.json`)).subarray(0, POINTER.length).toString() === POINTER;
  return { sources: indexes.filter((name) => !isPointer(name)), pointers: indexes.filter(isPointer) };
}

function readJson(dataDir: string, source: string): SourceRecords {
  const at = join(transcriptsFolder(dataDir), source);
  const parsed = (file: string) => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      throw new Error(`${file} cannot be read: ${(error as Error).message}`);
    }
  };
  return { index: parsed(`${at}.json`), away: existsSync(`${at}${AWAY_JSON}`) ? parsed(`${at}${AWAY_JSON}`) : {} };
}

/** Makes the tables in `db` with every record the JSON files hold, each compared once it is in: all of it, or an error and nothing. */
function fill(db: DatabaseSync, dataDir: string): void {
  transaction(db, () => {
    // Read again under the write lock, as another process may have moved them while this one waited for it.
    if (schemaVersion(db) !== 0) return;
    const { sources, pointers } = jsonSources(dataDir);
    if (pointers.length > 0) throw new Error(`${join(transcriptsFolder(dataDir), `${pointers[0]}.json`)} says its records are in ${transcriptIndexFile(dataDir)}, which is not there or is empty: bring it back from a backup, as without it every transcript would be taken anew over what is stored`);
    db.exec(FILES_SCHEMA + stagedSchema());
    const index = new TranscriptIndex(db);
    for (const name of sources) {
      const records = readJson(dataDir, name);
      index.save({ name, root: records.index.root, takenOnceAt: records.index.takenOnceAt }, Object.entries(records.index.files));
      index.saveLeft(name, Object.entries(records.away).flatMap(([path, versions]) => Object.entries(versions).map(([version, left]) => ({ path, version: Number(version), left }))));
      if (!index.holds(name, records)) throw new Error(`the records of ${name} did not come out of ${INDEX_DB} as they went in; its JSON files are as they were`);
    }
    db.exec(`PRAGMA user_version = ${VERSION}`);
  });
}

/** The database at `file`, which must be there unless it is to be made; its version, 0 while it holds nothing yet. */
function openFile(file: string): { db: DatabaseSync; version: number } {
  const db = new DatabaseSync(file, { timeout: 10_000 });
  try {
    const version = schemaVersion(db);
    if (version > VERSION) throw new Error(`${file} is at schema version ${version}, newer than this code knows (${VERSION})`);
    return { db, version };
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Adds the staged files' tables to a database from before them. */
function addStaged(db: DatabaseSync): void {
  transaction(db, () => {
    // Read again under the write lock, as another process may have added them while this one waited for it.
    if (schemaVersion(db) === 1) db.exec(`${stagedSchema()} PRAGMA user_version = ${VERSION}`);
  });
}

/** The records, to be read only: from the database, or, in an archive no pass has moved yet, from the JSON files. */
export function openForReading(dataDir: string): TranscriptIndex {
  const file = transcriptIndexFile(dataDir);
  if (existsSync(file)) {
    const { db, version } = openFile(file);
    // Empty, in this connection alone: what reads the staged files finds none in a database no pass has added them to.
    if (version === 1) db.exec(stagedSchema(true));
    // Not opened read-only: such a connection cannot undo what a killed pass left half written, and fails instead.
    db.exec("PRAGMA query_only = ON");
    if (version > 0) return new TranscriptIndex(db);
    db.close();
  }
  const db = new DatabaseSync(":memory:");
  try {
    fill(db, dataDir);
    return new TranscriptIndex(db, true);
  } catch (error) {
    db.close();
    throw error;
  }
}

let reading: { dataDir: string; index: TranscriptIndex } | null = null;

/** `work`'s answer from the records in the archive's folder `dataDir`, which it reads and does not keep; one inside another shares its opening. */
export function withTranscriptIndex<T>(dataDir: string, work: (index: TranscriptIndex) => T): T {
  if (reading?.dataDir === dataDir) return work(reading.index);
  const outer = reading;
  const index = openForReading(dataDir);
  reading = { dataDir, index };
  try {
    return work(index);
  } finally {
    reading = outer;
    index.close();
  }
}

/** The records, to be written, moved out of the JSON files if they still are there. The caller holds the transcripts' lock. */
export async function openForWriting(dataDir: string): Promise<TranscriptIndex> {
  mkdirSync(transcriptsFolder(dataDir), { recursive: true });
  const { db, version } = openFile(transcriptIndexFile(dataDir));
  try {
    // A record is written before the file it is of is removed, so it must outlast the power going.
    db.exec("PRAGMA synchronous = FULL; PRAGMA fullfsync = ON");
    if (version === 0) fill(db, dataDir);
    else if (version < VERSION) addStaged(db);
    const index = new TranscriptIndex(db);
    // There still after a pass killed as it moved them, or a way back that did not finish.
    for (const name of jsonSources(dataDir).sources) {
      const at = join(transcriptsFolder(dataDir), name);
      if (!index.holds(name, readJson(dataDir, name))) throw new Error(`${at}.json and ${INDEX_DB} say different things of the same files; move aside the one that is not to be believed`);
      await atomicWrite(`${at}.json`, POINTER);
      await rm(`${at}${AWAY_JSON}`, { force: true });
    }
    return index;
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * The way back to the code from before the database: every source's records written to its two JSON files as they were
 * kept there, each read back and compared, and then the database removed. The caller holds the transcripts' lock.
 */
export async function asJsonFiles(dataDir: string): Promise<Array<{ source: string; files: number; left: number }>> {
  if (!existsSync(transcriptIndexFile(dataDir))) throw new Error(`there is no ${transcriptIndexFile(dataDir)}: nothing to write out`);
  const index = openForReading(dataDir);
  const written: Array<{ source: string; files: number; left: number }> = [];
  try {
    if (index.inMemory) throw new Error(`${transcriptIndexFile(dataDir)} holds nothing yet: the JSON files are still the records`);
    if (index.staged.references().length > 0) throw new Error("the staged files are kept once each, which the JSON files cannot say: run `npm run module -- ai-usage transcripts to-copies` first");
    for (const { name: source } of index.sources()) {
      const at = join(transcriptsFolder(dataDir), source);
      const records = index.records(source);
      const { files, left } = index.sums(source);
      if (left > 0) await atomicWrite(`${at}${AWAY_JSON}`, `${JSON.stringify(records.away)}\n`);
      await atomicWrite(`${at}.json`, JSON.stringify(records.index));
      if (!index.holds(source, readJson(dataDir, source))) throw new Error(`${at}.json was not written as ${INDEX_DB} has it; ${INDEX_DB} is as it was`);
      written.push({ source, files, left });
    }
  } finally {
    index.close();
  }
  await rm(transcriptIndexFile(dataDir));
  return written;
}
