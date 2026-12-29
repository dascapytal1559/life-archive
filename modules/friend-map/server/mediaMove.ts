// The one-time move of friend map's media into the warehouse (../mediaStore.ts), `npm run archive -- migrate
// media-warehouse [--apply]`, with the server and the import jobs stopped:
//
//   the dry run   reads the archive read-only and stats each file: how many contents, how many bytes, what is missing
//   --apply       refuses while anything could write to the archive; then
//     1. a checked backup of archive.sqlite in backups-kept/, with a note saying when it may go
//     2. copies each distinct content in, each re-hashed before it takes its name. It can be stopped and run again:
//        what is in is left as it is
//     3. logs every attachment's old path to archive/repoint-<time>.jsonl
//     4. carries the live bridges' ledgers into the warehouse, so they download nothing again
//     5. opens the archive, whose migration (mediaWarehouseMigration.ts) fills `media` and points the attachments at
//        it, in one transaction, or changes nothing
//     6. checks the result: foreign keys, integrity, and every count against the plan
//
// Nothing here deletes a file: the exports stay exactly where they are, and undoing the move until they leave is
// stopping the server and the import jobs, moving archive.sqlite-wal and archive.sqlite-shm aside (SQLite would replay a
// log left there onto the backup), putting the backup back and starting the old code. Files are hashed, never opened as
// media.

import { existsSync, readdirSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, stat, statfs, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { checkedCopy, EXPORTS_FOLDER, KEEP_DAILY, nasCopies, quietLooks, readNasStatus, setMeta, settings, writeBackupNote } from "life-archive/sdk/server.ts";
import { holdsSync, keepFile, mediaFile, mediaFolder, warehouseFiles } from "../mediaStore.ts";
import { MIGRATIONS, openArchive } from "./db.ts";
import { mediaWarehouseMigration } from "./mediaWarehouseMigration.ts";
import { MOVED_AT } from "./mediaWarehouseMigration.ts";

/** The move's name, as `npm run archive -- migrate <name>` takes it. */
export const MEDIA_MOVE = "media-warehouse";
// When the move was made (or, for an archive with nothing to move, its first day), in the archive's meta: the schema step's.
export { MOVED_AT };
/** How the backup the move keeps in backups-kept/ is named: <time> and this. */
export const UNDO_BACKUP = "-before-media-warehouse";
/** The backups-kept/ folders holding the backup that undoes the move (keptBackup's), by their paths from the archive's folder: none once it is deleted, and the move can no longer be undone. */
export function undoBackups(dataDir: string): string[] {
  const kept = join(dataDir, "backups-kept");
  if (!existsSync(kept)) return [];
  return readdirSync(kept).filter((name) => name.endsWith(UNDO_BACKUP) && existsSync(join(kept, name, "archive.sqlite"))).sort().map((name) => `backups-kept/${name}`);
}
/** The steps that put `backup` back as the archive, with nothing left beside it for SQLite to replay onto it. */
const putBack = (backup: string) =>
  `stop the server and the import jobs, move modules/friend-map/archive.sqlite-wal and modules/friend-map/archive.sqlite-shm aside, put ${backup} back as modules/friend-map/archive.sqlite`;
/** The schema version just before the warehouse's step: the one the move reads (the steps after it wait on it). */
const BEFORE_MOVE = MIGRATIONS.indexOf(mediaWarehouseMigration);

interface PlannedFile {
  sha256: string;
  size: number;
  /** Where it lies, from the archive's folder: every attachment's path holding this content, the first that is there used. */
  paths: string[];
}

export interface MediaMovePlan {
  /** Attachments with a file, and those with none. */
  attachments: number;
  noFile: number;
  files: PlannedFile[];
  bytes: number;
  /** Distinct paths the attachments name, for the report. */
  paths: number;
  /** Contents with no file at its recorded size at any path; none, or nothing moves. */
  missing: number;
  /** Rows with a path and no hash or size; none, or nothing moves. */
  unhashed: number;
  /** Of `files`, those the warehouse already holds (a run that stopped). */
  alreadyIn: number;
}

/** What the move would do: reads the archive read-only and stats each file. */
export async function planMediaMove(file: string, dataDir: string): Promise<MediaMovePlan> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    if (version !== BEFORE_MOVE) {
      throw new Error(version > BEFORE_MOVE
        ? "the archive's media are already in the warehouse: nothing to move"
        : `the archive is at schema ${version}, and the move reads schema ${BEFORE_MOVE}: run the code just before the warehouse to bring it up to date first`);
    }
    const rows = db.prepare("SELECT sha256, size, local_path FROM attachment").all() as Array<{ sha256: string | null; size: number | null; local_path: string | null }>;
    const byContent = new Map<string, PlannedFile>();
    const paths = new Set<string>();
    const plan: MediaMovePlan = { attachments: 0, noFile: 0, files: [], bytes: 0, paths: 0, missing: 0, unhashed: 0, alreadyIn: 0 };
    for (const { sha256, size, local_path } of rows) {
      if (local_path === null) {
        plan.noFile++;
        continue;
      }
      plan.attachments++;
      paths.add(local_path);
      if (sha256 === null || size === null) {
        plan.unhashed++;
        continue;
      }
      const key = `${sha256}:${size}`;
      const known = byContent.get(key);
      if (known) {
        if (!known.paths.includes(local_path)) known.paths.push(local_path);
      } else byContent.set(key, { sha256, size, paths: [local_path] });
    }
    plan.files = [...byContent.values()];
    plan.paths = paths.size;
    const warehouse = mediaFolder(dataDir);
    for (const content of plan.files) {
      plan.bytes += content.size;
      if (holdsSync(warehouse, content.sha256, content.size)) {
        plan.alreadyIn++;
        continue;
      }
      if (!(await firstThere(dataDir, content))) plan.missing++;
    }
    return plan;
  } finally {
    db.close();
  }
}

/** The first of a content's paths with a file of its size, from the archive's folder; null when none has. */
async function firstThere(dataDir: string, content: PlannedFile): Promise<string | null> {
  for (const path of content.paths) {
    if ((await stat(join(dataDir, path)).catch(() => null))?.size === content.size) return path;
  }
  return null;
}

/** `npm run archive -- migrate media-warehouse [--apply]`. */
export async function runMediaMove(file: string, dataDir: string, { apply, log = console.log }: { apply: boolean; log?: (line: string) => void }): Promise<void> {
  const plan = await planMediaMove(file, dataDir);
  log(`Attachments with a file: ${plan.attachments} (${plan.paths} paths); with none: ${plan.noFile}.`);
  log(`Distinct contents: ${plan.files.length}, ${gigabytes(plan.bytes)}; already in the warehouse: ${plan.alreadyIn}.`);
  log(`Missing at their recorded size: ${plan.missing}. With a path but no hash or size: ${plan.unhashed}.`);
  const free = await statfs(dataDir);
  log(`Free on this disk: ${gigabytes(free.bavail * free.bsize)} (the move needs room on this disk for the contents).`);
  if (plan.missing > 0 || plan.unhashed > 0) throw new Error("the warehouse cannot hold what is listed as missing above: nothing was moved");
  if (!apply) {
    log("Nothing changed (a dry run). With the server and the import jobs stopped, --apply makes it, after a checked backup.");
    return;
  }
  const looks = quietLooks(dataDir, { modules: [dirname(file)], places: [join(dataDir, "mac-imports")] });
  for (const { line } of looks) log(line);
  if (looks.some((look) => look.held)) throw new Error("something could still write to the archive: stop it and run this again; nothing was moved");

  const backup = await keptBackup(file, dataDir, plan);
  log(`Backed up archive.sqlite to ${backup}, integrity ok, with a note saying when it may go.`);

  const warehouse = mediaFolder(dataDir);
  let copied = 0;
  let done = 0;
  for (const content of plan.files) {
    const from = holdsSync(warehouse, content.sha256, content.size) ? null : await firstThere(dataDir, content);
    if (from !== null && (await keepFile(warehouse, join(dataDir, from), content))) copied++;
    if (++done % 5000 === 0) log(`  ${done} of ${plan.files.length} contents in the warehouse`);
  }
  let held = 0;
  for await (const _ of warehouseFiles(warehouse)) held++;
  if (held < plan.files.length) throw new Error(`the warehouse holds ${held} files, fewer than the ${plan.files.length} contents: the archive is unchanged, run this again`);
  log(`Copied ${copied} files in, each re-hashed against its recorded hash; the warehouse holds ${held}.`);

  const stamp = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const pointers = join("archive", `repoint-${stamp}.jsonl`);
  await writePointerLog(file, join(dataDir, pointers));
  log(`Logged every attachment's old path to ${pointers}.`);
  const ledgers = await carryLedgers(dataDir);
  if (ledgers > 0) log(`Carried ${ledgers} entries of the live bridges' ledgers into the warehouse.`);

  const db = openArchive(file, { dataDir });
  try {
    setMeta(db, MOVED_AT, String(Date.now()));
    for (const line of checkMoved(db, plan, dataDir)) log(line);
  } finally {
    db.close();
  }
  log(`Done. The exports are untouched; to undo while they are on the Mac, ${putBack(`${backup}/archive.sqlite`)} and start the old code.`);
}

/** The backup step 1 of the move keeps: a checked copy of the archive, in a folder of its own in backups-kept/, with its note. Its folder, from the archive's folder. */
async function keptBackup(file: string, dataDir: string, plan: MediaMovePlan): Promise<string> {
  const now = Date.now();
  const name = `${new Date(now).toISOString().replace(/[:.]/g, "-")}${UNDO_BACKUP}`;
  const folder = join(dataDir, "backups-kept", name);
  await mkdir(folder, { recursive: true });
  await checkedCopy(file, join(folder, "archive.sqlite"));
  await writeBackupNote(folder, {
    what: `A checked copy (VACUUM INTO, then integrity_check: ok) of friend map's archive.sqlite as it was just before its attachments moved to the media warehouse: ${plan.attachments} attachments with a file, each pointing into platform-exports/ by its local_path.`,
    why: `The way back from the move: ${putBack("this file")}, and start the code from before the warehouse. It works while the exports are still on the Mac.`,
    task: `the media warehouse's move (npm run archive -- migrate ${MEDIA_MOVE} --apply)`,
    otherCopies: nasCopies({ repository: settings().nasBackup.repository ?? null, status: await readNasStatus(dataDir).catch(() => null), keepDays: KEEP_DAILY }),
    deleteWhen: "Once the first exports have left the Mac (npm run archive -- exports leave --apply), each checked, as the media warehouse's move report's step 8 says. Until it goes, the dated copies from on or before the move's day stay too (exports prune copies keeps them for it).",
  }, { now });
  return relative(dataDir, folder);
}

/** Every attachment's id, hash and old path, a line each, before anything points anywhere else. */
async function writePointerLog(file: string, log: string): Promise<void> {
  await mkdir(dirname(log), { recursive: true });
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const lines: string[] = [];
    await writeFile(log, "", { flag: "wx" });
    for (const row of db.prepare("SELECT id AS attachment, sha256, size, local_path FROM attachment WHERE local_path IS NOT NULL OR sha256 IS NOT NULL ORDER BY id").iterate()) {
      lines.push(JSON.stringify(row));
      if (lines.length >= 5000) await appendFile(log, `${lines.splice(0).join("\n")}\n`);
    }
    if (lines.length > 0) await appendFile(log, `${lines.join("\n")}\n`);
  } finally {
    db.close();
  }
}

/**
 * The live bridges' ledgers (platform-exports/.ledger/<connector>.jsonl: what each has downloaded, by its own key) in
 * the warehouse's, each entry naming its file there, so a later read downloads none of them again. The old ledgers stay.
 */
async function carryLedgers(dataDir: string): Promise<number> {
  const from = join(dataDir, EXPORTS_FOLDER, ".ledger");
  const warehouse = mediaFolder(dataDir);
  const to = join(warehouse, ".ledger");
  let carried = 0;
  for (const name of (await readdir(from).catch(() => [] as string[])).filter((n) => n.endsWith(".jsonl"))) {
    const known = new Set<string>();
    for (const line of (await readFile(join(to, name), "utf8").catch(() => "")).split("\n")) {
      try {
        known.add((JSON.parse(line) as { key: string }).key);
      } catch {
        // An empty line, or one cut short.
      }
    }
    const lines: string[] = [];
    for (const line of (await readFile(join(from, name), "utf8")).split("\n")) {
      let entry: { key: string; stored: { sha256: string; size: number; path: string } };
      try {
        entry = JSON.parse(line) as typeof entry;
      } catch {
        continue;
      }
      if (known.has(entry.key) || !holdsSync(warehouse, entry.stored.sha256, entry.stored.size)) continue;
      known.add(entry.key);
      lines.push(JSON.stringify({ key: entry.key, stored: { ...entry.stored, path: relative(warehouse, mediaFile(warehouse, entry.stored.sha256)) } }));
    }
    if (lines.length === 0) continue;
    await mkdir(to, { recursive: true });
    await appendFile(join(to, name), `${lines.join("\n")}\n`);
    carried += lines.length;
  }
  return carried;
}

/** The move's last step: the database's own checks, and every count against the plan. Throws on any difference. */
export function checkMoved(db: DatabaseSync, plan: MediaMovePlan, dataDir: string): string[] {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const problems: string[] = [];
  const foreign = db.prepare("PRAGMA foreign_key_check").all().length;
  if (foreign > 0) problems.push(`${foreign} broken references`);
  const integrity = (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
  if (integrity !== "ok") problems.push(`integrity_check says ${integrity}`);
  const pointing = one("SELECT count(*) AS n FROM attachment WHERE sha256 IS NOT NULL");
  if (pointing !== plan.attachments) problems.push(`${pointing} attachments point at a file, and ${plan.attachments} had one`);
  const rows = one("SELECT count(*) AS n FROM media");
  if (rows !== plan.files.length) problems.push(`the index holds ${rows} files, and there are ${plan.files.length} contents`);
  const warehouse = mediaFolder(dataDir);
  let absent = 0;
  for (const { sha256, size } of db.prepare("SELECT sha256, size FROM media").iterate() as Iterable<{ sha256: string; size: number }>) {
    if (!holdsSync(warehouse, sha256, size)) absent++;
  }
  if (absent > 0) problems.push(`${absent} of the index's files are not in the warehouse at their size`);
  if (problems.length > 0) throw new Error(`the move's checks failed: ${problems.join("; ")}. Before starting the server, ${putBack("the backup")}`);
  return [`Checked: foreign keys and integrity ok; ${pointing} attachments point at ${rows} files, every one in the warehouse at its size.`];
}

const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(2)} GB`;
