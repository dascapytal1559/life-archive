// Saves what the tag rules read of T3 Code and FirstMate into the archive (savedRecords.ts says what and why), by
// `npm run module -- ai-usage save-records`: before T3's old threads or FirstMate's home are deleted, and again just before,
// for what they have written since. It only ever adds: a row or a file saved once stays when its source has lost it, so
// it can be run after a deletion too without losing anything. T3 and FirstMate's home are only read. Its last act is to
// write what is held now (saved.json), which is what makes a part the one that is read: a first save cut short leaves the
// passes reading T3 and FirstMate's home.
//
// A brief FirstMate has cleared away can still be in a copy of its data/ folder kept elsewhere: `briefs` names one, and
// its briefs are saved where the home has none for the task.

import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readOnlyAddress, transaction } from "life-archive/sdk/server.ts";
import { recordsFolder } from "../folders.ts";
import { briefFiles, columnsOf, factsOf, firstmateFiles, heldNow, lackingOf, RECORD_PARTS, requireSaved, sameFile, savedRecords, T3_TABLES, wholeRecords } from "./savedRecords.ts";

export interface SaveOptions {
  dataDir: string;
  /** T3's database; its work list is beside it. */
  t3File: string | null;
  /** Its home, or where it was: gone once its records are saved, they stay as they are. */
  firstmateHome: string | null;
  /** A copy of FirstMate's data/ folder kept elsewhere, for the briefs its home no longer has. */
  briefs?: string | null;
}

export interface SavedCounts {
  /** Each of T3's tables, by the rows its record holds now. */
  t3: Record<string, number>;
  work: boolean;
  /** FirstMate's record files, by how many were written now and how many are held. */
  files: { written: number; held: number };
  /** FirstMate's home is gone, and what was saved of it stands. */
  homeGone: boolean;
}

export function saveRecords({ dataDir, t3File, firstmateHome, briefs = null }: SaveOptions): SavedCounts {
  const folder = recordsFolder(dataDir);
  const had = savedRecords(dataDir);
  const homeGone = firstmateHome !== null && had.firstmate !== null && !existsSync(firstmateHome);
  const home = homeGone ? null : firstmateHome;
  // Each named source must be there: a wrong path would otherwise save nothing and look done.
  for (const [what, path] of [["T3's database", t3File], ["FirstMate's home", home], ["the copy of FirstMate's data", briefs]] as const) {
    if (path !== null && !existsSync(path)) throw new Error(`${what} is not at ${path}`);
  }
  const records = home === null ? [] : firstmateFiles(home);
  // Adding to records that have lost some would write their loss down as whole. What the home still has is written again.
  wholeRecords(dataDir, { rewritten: records });
  if (home !== null && had.firstmate === null && records.length === 0) throw new Error(`FirstMate's home at ${home} holds none of its records`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const t3 = t3File === null ? {} : saveT3(t3File, join(folder, RECORD_PARTS.t3));
  const work = t3File !== null && saveWork(join(dirname(t3File), "work.sqlite"), join(folder, RECORD_PARTS.work));
  const files = { written: 0, held: 0 };
  const to = join(folder, RECORD_PARTS.firstmate);
  const save = (from: string, inside: string, replace: boolean) => {
    if (saveFile(from, join(to, inside), replace)) files.written++;
  };
  if (home !== null) for (const inside of records) save(join(home, inside), inside, true);
  if (briefs !== null) for (const inside of briefFiles(briefs)) save(join(briefs, inside), join("data", inside), false);
  const held = heldNow({
    t3: t3File !== null || had.t3 !== null ? join(folder, RECORD_PARTS.t3) : null,
    firstmate: home !== null || had.firstmate !== null ? to : null,
  });
  files.held = Object.keys(held.firstmate ?? {}).length;
  const list = join(folder, RECORD_PARTS.held);
  writeFileSync(`${list}.part`, `${JSON.stringify(held)}\n`, { mode: 0o600 });
  renameSync(`${list}.part`, list);
  return { t3, work, files, homeGone };
}

/**
 * Makes `saved` again from what `from` copies into a file beside it, `change`d there and put in its place whole, so a pass
 * reading the record meanwhile has the one before, and a run cut short leaves that one.
 */
function remade<T>(saved: string, from: string | null, change: (db: DatabaseSync) => T): T {
  const part = `${saved}.part`;
  const clear = () => ["", "-journal", "-wal", "-shm"].forEach((end) => rmSync(part + end, { force: true }));
  clear();
  try {
    if (from !== null) {
      copyFileSync(from, part, constants.COPYFILE_FICLONE);
      if (existsSync(`${from}-wal`)) copyFileSync(`${from}-wal`, `${part}-wal`);
    }
    const db = new DatabaseSync(part, { timeout: 5_000 });
    let answer: T;
    try {
      // One file and no log beside it: the NAS backup takes this folder's files as they are.
      db.exec("PRAGMA journal_mode = DELETE");
      answer = change(db);
      const { integrity_check: found } = db.prepare("PRAGMA main.integrity_check").get() as { integrity_check: string };
      if (found !== "ok") throw new Error(`the record made for ${saved} is not whole: ${found}`);
    } finally {
      db.close();
    }
    renameSync(part, saved);
    return answer;
  } finally {
    clear();
  }
}

const saveT3 = (live: string, saved: string): Record<string, number> =>
  remade(saved, existsSync(saved) ? saved : null, (db) => {
    db.prepare("ATTACH ? AS live").run(readOnlyAddress(live));
    const counts: Record<string, number> = {};
    transaction(db, () => {
      for (const [table, [key]] of Object.entries(T3_TABLES)) {
        const columns = columnsOf(db, "live", table);
        const lacking = lackingOf(db, "live", table);
        if (lacking.length > 0) throw new Error(`T3's database (${live}) has no ${lacking.join(", ")} in ${table}: nothing was saved`);
        db.exec(`CREATE TABLE IF NOT EXISTS main.${table} (${columns.map((c) => `"${c}"${c === key ? " PRIMARY KEY" : ""}`).join(", ")})`);
        // Before a column is added below: one the saved rows lost would come back empty.
        requireSaved(db, "main", table, saved);
        const kept = columnsOf(db, "main", table);
        for (const column of columns) if (!kept.includes(column)) db.exec(`ALTER TABLE main.${table} ADD COLUMN "${column}"`);
        const names = columns.map((c) => `"${c}"`).join(", ");
        // A thread deleted since it was saved has lost its title in T3, so its saved row stays as it was.
        const unless = columns.includes("deleted_at") ? `WHERE excluded.deleted_at IS NULL OR ${table}.deleted_at IS NOT NULL` : "";
        db.exec(`INSERT INTO main.${table} (${names}) SELECT ${names} FROM live.${table} WHERE true
          ON CONFLICT ("${key}") DO UPDATE SET ${columns.filter((c) => c !== key).map((c) => `"${c}" = excluded."${c}"`).join(", ")} ${unless}`);
        counts[table] = (db.prepare(`SELECT count(*) AS n FROM main.${table}`).get() as { n: number }).n;
      }
    });
    db.exec("DETACH live");
    return counts;
  });

/**
 * T3's work list, whole, in place of the one saved before. Copied with its write-ahead log and opened as the copy: SQLite
 * cannot open one read-only while no program has it open, and opening T3's own to write is not this program's to do.
 */
function saveWork(live: string, saved: string): boolean {
  if (!existsSync(live)) return false;
  remade(saved, live, () => {});
  return true;
}

/** Copies `from` to `to` with its time, unless `to` is already the same (its size and time) or, without `replace`, there at all. */
function saveFile(from: string, to: string, replace: boolean): boolean {
  const now = statSync(from);
  if (existsSync(to) && (!replace || sameFile(factsOf(to), factsOf(from)))) return false;
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
  // Its time set before it is there by its name: a brief's time is when its task began, and one saved is not looked at again.
  copyFileSync(from, `${to}.part`);
  utimesSync(`${to}.part`, now.atime, now.mtime);
  renameSync(`${to}.part`, to);
  return true;
}
