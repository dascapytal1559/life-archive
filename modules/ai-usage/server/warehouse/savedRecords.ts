// The archive's own saved copy of what the tag rules (context.ts, firstmate.ts) and the work's causes (causes.ts) ask of
// T3 Code and FirstMate, so that every label stays once T3 has deleted a thread's runs and messages or FirstMate's home is
// gone. retag (tags.ts) takes off every tag its rules no longer give, so a record that goes missing takes its labels with
// it and nothing fails: that is what this folder is for. In the module's folder of the archive's:
//
//   records/t3.sqlite    T3's threads, provider threads, runs, run attempts, provider turns, messages, subagents and
//                        projects, whole rows. Read with T3's live database (withT3): a row both have is the live one's
//   records/work.sqlite  T3's work list (userdata/work.sqlite), as it was when last saved; nothing here reads it
//   records/firstmate/   FirstMate's records under the paths they have in its home, their times too (a brief's time is
//                        when its task began). Read instead of its home; FIRSTMATE_HOME still says where that home was,
//                        which is how a session run in it is known
//   records/saved.json   what the last whole save left in each (Held): T3's rows by table, FirstMate's files by path, size
//                        and time. A part it does not name was never saved whole (its first save was cut short), and is not
//                        read: T3 and FirstMate's home are, as before
//
// `npm run module -- ai-usage save-records` makes them and adds to them (saveRecords.ts), so what they hold only grows. A
// pass keeps how much it read in the module's database (SAVED_KEY), and one that finds less than that, or not what
// saved.json says, stops before it retags (checkedRecords): rows lost, a column the rules read, or a file gone, renamed,
// emptied or put back with another time.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { archiveFolder, type Db, getMeta, pathSetting, readOnlyAddress, setMeta } from "life-archive/sdk/server.ts";
import { recordsFolder } from "../folders.ts";

/** Each part of the saved records, by its name in their folder. */
export const RECORD_PARTS = { t3: "t3.sqlite", work: "work.sqlite", firstmate: "firstmate", held: "saved.json" } as const;

/** What the rules read of the saved records: each part's path, null for one never saved. */
export interface SavedRecords {
  t3: string | null;
  firstmate: string | null;
}

export const NO_RECORDS: SavedRecords = { t3: null, firstmate: null };

/** A file's size and when it was last changed, in ms. */
export type FileFacts = readonly [size: number, changed: number];

export const factsOf = (path: string): FileFacts => {
  const { size, mtimeMs } = statSync(path);
  return [size, Math.round(mtimeMs)];
};

/** Whether two are one file's, its time to the second, as a disk it was copied through may keep it. */
export const sameFile = (a: FileFacts, b: FileFacts): boolean => a[0] === b[0] && Math.abs(a[1] - b[1]) < 1_000;

/** What is held: T3's rows by table, and FirstMate's files by their path in its home. A part never saved has no entry. */
export interface Held {
  t3?: Record<string, number>;
  firstmate?: Record<string, FileFacts>;
}

const PUT_BACK = "Every label they give would come off, so nothing was changed. If a save was cut short, run save-records again; else put the folder back from a backup";

/** The last saved.json read, and which file it was. An import asks for it at every session, and it lists thousands of files. */
let read: { file: string; held: Held } | undefined;

function lastSaved(folder: string): Held {
  const path = join(folder, RECORD_PARTS.held);
  const now = statSync(path, { throwIfNoEntry: false });
  if (!now) return {};
  // Each save renames a new file into place, so its inode tells two apart whose size and time do not.
  const file = [path, now.ino, now.size, now.mtimeMs].join(" ");
  if (read?.file !== file) read = { file, held: JSON.parse(readFileSync(path, "utf8")) as Held };
  return read.held;
}

const entries = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder) : []);

/** The briefs of each task in a FirstMate data/ folder, from that folder. */
export const briefFiles = (data: string): string[] =>
  entries(data).flatMap((task) => ["launch-brief.md", "brief.md"].map((name) => join(task, name))).filter((inside) => existsSync(join(data, inside)));

/** The files of FirstMate's home its adapter reads (firstmate.ts), from the home: what is saved of it, and in the saved folder what is a record. */
export function firstmateFiles(home: string): string[] {
  const state = entries(join(home, "state"));
  const records = (folder: string, suffix: string) => entries(join(home, folder)).filter((name) => name.endsWith(suffix)).map((name) => join(folder, name));
  const withHandled = (folder: string, suffix: string) => [...records(folder, suffix), ...records(join(folder, "handled"), suffix)];
  return [
    ...briefFiles(join(home, "data")).map((inside) => join("data", inside)),
    ...["data/secondmates.md", "state/t3-main-thread"].filter((inside) => existsSync(join(home, inside))),
    ...records("state", ".meta"),
    ...state.filter((name) => name.endsWith(".inbox")).flatMap((name) => withHandled(join("state", name), ".msg")),
    ...withHandled("state/inbox", ".note"),
    ...records("state/operational-inbox", ".msg"),
  ];
}

/** The saved records in the archive's folder `dataDir`: each part a save has finished. Throws when one of those is gone. */
export function savedRecords(dataDir: string = archiveFolder()): SavedRecords {
  const folder = recordsFolder(dataDir);
  const held = lastSaved(folder);
  const part = (name: "t3" | "firstmate") => {
    if (held[name] === undefined) return null;
    const path = join(folder, RECORD_PARTS[name]);
    if (!existsSync(path)) throw new Error(`the saved records are not whole: ${path} is gone. ${PUT_BACK}`);
    return path;
  };
  return { t3: part("t3"), firstmate: part("firstmate") };
}

/** What `records` hold now. Throws when T3's lack a column the readers ask. */
export function heldNow(records: SavedRecords): Held {
  const held: Held = {};
  if (records.t3 !== null) {
    const db = new DatabaseSync(readOnlyAddress(records.t3), { readOnly: true, timeout: 5_000 });
    try {
      held.t3 = {};
      for (const table of Object.keys(T3_TABLES)) {
        requireSaved(db, "main", table, records.t3);
        held.t3[table] = (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
      }
    } finally {
      db.close();
    }
  }
  if (records.firstmate !== null) {
    const folder = records.firstmate;
    held.firstmate = Object.fromEntries(firstmateFiles(folder).map((inside) => [inside, factsOf(join(folder, inside))]));
  }
  return held;
}

/** How much `held` is: T3's rows by table, FirstMate's files by `firstmate`. */
const amounts = ({ t3 = {}, firstmate }: Held): Record<string, number> => ({ ...t3, ...(firstmate ? { firstmate: Object.keys(firstmate).length } : {}) });

/**
 * The saved records and what the last save left in them. Throws when they no longer hold that, but for FirstMate's files in
 * `rewritten`, which the caller saves again from its home; or when it is less than `read`, the amounts a pass read before.
 */
export function wholeRecords(dataDir: string, { rewritten = [], read = {} }: { rewritten?: readonly string[]; read?: Record<string, number> } = {}): { records: SavedRecords; last: Held } {
  const records = savedRecords(dataDir);
  const held = heldNow(records);
  const last = lastSaved(recordsFolder(dataDir));
  const fewer = (now: Record<string, number>, before: Record<string, number>) => Object.entries(before).filter(([entry, n]) => (now[entry] ?? 0) < n).map(([entry, n]) => `${entry}: ${now[entry] ?? 0} of ${n}`);
  const again = new Set(rewritten);
  const files = Object.entries(last.firstmate ?? {}).flatMap(([path, was]) => {
    const is = held.firstmate?.[path];
    return again.has(path) || (is && sameFile(is, was)) ? [] : [`firstmate/${path} ${is ? "changed" : "gone"}`];
  });
  const wrong = [...new Set([...fewer(held.t3 ?? {}, last.t3 ?? {}), ...files, ...fewer(amounts(last), read)])];
  if (wrong.length > 0) {
    throw new Error(`the saved records in ${recordsFolder(dataDir)} are not whole (${wrong.slice(0, 8).join("; ")}${wrong.length > 8 ? `; and ${wrong.length - 8} more` : ""}). ${PUT_BACK}`);
  }
  return { records, last };
}

/** In the module's database: how much the saved records held when a pass last read them (amounts, as JSON). */
export const SAVED_KEY = "saved_records";

/**
 * The saved records, for a pass about to retag `db`. Throws when they are not what was saved (wholeRecords), when
 * FirstMate's are saved and nothing says where its home was, or when its home went before their first save was done: the
 * retag would take their labels off and say nothing.
 */
export function checkedRecords(db: Db, dataDir: string, firstmateHome: string | null = pathSetting("FIRSTMATE_HOME") ?? null): SavedRecords {
  const read = getMeta(db, SAVED_KEY) ?? "{}";
  const { records, last } = wholeRecords(dataDir, { read: JSON.parse(read) as Record<string, number> });
  const amount = JSON.stringify(amounts(last));
  if (records.firstmate !== null && firstmateHome === null) {
    throw new Error(`FirstMate's records are saved in ${records.firstmate} and FIRSTMATE_HOME does not say where its home was: nothing was retagged, as every label they give would come off. Name it in .env.local, whether or not the folder is still there`);
  }
  const begun = join(recordsFolder(dataDir), RECORD_PARTS.firstmate);
  if (records.firstmate === null && firstmateHome !== null && !existsSync(firstmateHome) && existsSync(begun)) {
    throw new Error(`the save of FirstMate's records in ${begun} was cut short, and its home is gone from ${firstmateHome}: nothing was retagged, as every label they give would come off. Put the home back and run save-records again`);
  }
  if (amount !== read) setMeta(db, SAVED_KEY, amount);
  return records;
}

/**
 * The tables of T3's database that are saved, whole rows, each with the columns the readers ask of it (context.ts,
 * causes.ts), its key first. A saved row without one would be read as null and passed over, so none is saved or read.
 */
export const T3_TABLES: Readonly<Record<string, readonly [key: string, ...asked: string[]]>> = {
  orchestration_v2_projection_threads: ["thread_id", "payload_json"],
  orchestration_v2_projection_provider_threads: ["provider_thread_id", "thread_id", "driver", "payload_json"],
  orchestration_v2_projection_runs: ["run_id", "thread_id", "provider_thread_id", "requested_at", "payload_json"],
  orchestration_v2_projection_run_attempts: ["attempt_id", "run_id"],
  orchestration_v2_projection_provider_turns: ["provider_turn_id", "thread_id", "provider_thread_id", "run_attempt_id", "status", "started_at", "completed_at", "payload_json"],
  orchestration_v2_projection_messages: ["message_id", "thread_id", "run_id", "role", "created_at", "payload_json"],
  orchestration_v2_projection_subagents: ["subagent_id", "thread_id", "run_id", "child_thread_id", "origin", "started_at"],
  projection_projects: ["project_id"],
};

/** `table`'s columns in the open database `schema`, none when it has no such table. */
export const columnsOf = (db: DatabaseSync, schema: string, table: string): string[] =>
  (db.prepare("SELECT name FROM pragma_table_info(?, ?)").all(table, schema) as Array<{ name: string }>).map((row) => row.name);

/** The columns the readers ask of `table` that the open database `schema` lacks. */
export const lackingOf = (db: DatabaseSync, schema: string, table: string): string[] => {
  const columns = columnsOf(db, schema, table);
  return T3_TABLES[table]!.filter((column) => !columns.includes(column));
};

/** Throws when `table` of the saved record of T3 at `file`, open as `schema`, lacks a column the readers ask. */
export function requireSaved(db: DatabaseSync, schema: string, table: string, file: string): void {
  const lacking = lackingOf(db, schema, table);
  if (lacking.length > 0) throw new Error(`the saved record of T3 (${file}) has no ${lacking.join(", ")} in ${table}. ${PUT_BACK}`);
}

/** T3's live database, null for one not named, and its saved record, null for one never saved. */
export interface T3Files {
  live: string | null;
  saved: string | null;
}

/**
 * `read` on T3's database at `live` and its saved record at `saved` as one database, in one read transaction, both opened
 * read-only: T3's own tables by their own names, holding every row either has, the live one where both do. Row by row
 * rather than thread by thread, since T3 deletes a thread's rows a few at a time and its passes can meet it half done.
 * Undefined when T3 is not there and nothing was saved. Throws when either cannot be read, a saved record that is gone or
 * lacks a column the readers ask too: the live rows alone would then pass for all there ever were.
 */
export function withT3<T>({ live, saved }: T3Files, read: (db: DatabaseSync) => T): T | undefined {
  if (saved !== null && !existsSync(saved)) throw new Error(`the saved record of T3 is gone from ${saved}`);
  const first = live !== null && existsSync(live) ? live : saved;
  if (first === null) return undefined;
  const db = new DatabaseSync(readOnlyAddress(first), { readOnly: true, timeout: 5_000 });
  try {
    if (saved !== null) {
      const both = first !== saved;
      if (both) db.prepare("ATTACH ? AS saved").run(readOnlyAddress(saved));
      for (const [table, [key]] of Object.entries(T3_TABLES)) {
        requireSaved(db, both ? "saved" : "main", table, saved);
        if (!both) continue;
        const kept = columnsOf(db, "saved", table);
        const own = columnsOf(db, "main", table);
        // Without this a table T3 no longer has would be the saved one by its bare name, and the reader would not know:
        // read as T3's own, it is a T3 that cannot be read.
        if (own.length === 0) {
          db.exec(`CREATE TEMP VIEW ${table} AS SELECT * FROM main.${table}`);
          continue;
        }
        // A column T3 has added since the record was saved is null in the saved rows.
        // The saved rows first: where two rows name one session, the readers keep the last, which is then the live one.
        db.exec(`CREATE TEMP VIEW ${table} AS SELECT ${own.map((c) => (kept.includes(c) ? `"${c}"` : `NULL AS "${c}"`)).join(", ")} FROM saved.${table} WHERE ${key} NOT IN (SELECT ${key} FROM main.${table})
          UNION ALL SELECT ${own.map((c) => `"${c}"`).join(", ")} FROM main.${table}`);
      }
    }
    db.exec("BEGIN");
    const answer = read(db);
    db.exec("COMMIT");
    return answer;
  } finally {
    db.close();
  }
}

/**
 * What a reader takes from withT3: nothing when neither file is there. A live T3 that cannot be read (one without these
 * tables) is a problem said, and the saved record is then read alone; a saved record that cannot be read throws, as
 * going on without it would take off every label it gives.
 */
export function readingT3<T>(files: T3Files, read: (db: DatabaseSync) => T): { records?: T; problem?: string } {
  try {
    return { records: withT3(files, read) };
  } catch (error) {
    const problem = `T3's database (${files.live}) could not be read: ${(error as Error).message}`;
    if (files.saved === null) return { problem };
    return { records: withT3({ live: null, saved: files.saved }, read), problem };
  }
}
