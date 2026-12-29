// Backups of the archive, taken before a data change (npm run archive -- backup <label>):
// data/backups/<YYYY-MM-DD>T<HHMMSS>-<label>.sqlite, named in local time: the core's database (core.sqlite), and each
// module's (modules/<id>/<name>.sqlite in the archive's folder: friend map's archive.sqlite among them) with it, under the same stamp and label plus its file's name:
// <YYYY-MM-DD>T<HHMMSS>-<label>.<name>.sqlite. They are one backup, which the prune keeps or deletes whole.
//
// They are cleaned by two rules, applied after every backup and once when the
// server starts. The before-import ones, a restore point before each import,
// rotate: the newest BEFORE_IMPORT_KEPT always stay, however old, and an older
// one goes only once the caller's check clears it (importRotation.ts: a recent
// night's snapshot on the NAS holds its databases); a check that fails, or none
// given, keeps them all. Of the others, anything older than 48 hours goes, and
// of the rest only the newest backup of each local day stays. The prune touches
// only files in the backups folder whose names match that pattern, so nothing
// else is ever deleted.
//
// A backup a command keeps for a while outside that prune (data/backups-kept/, which nothing prunes) carries a note
// beside its copies (writeBackupNote, BACKUP_NOTE): a plain text file a person reads without the code, saying what it
// is, why and when it was taken and by which task, whether another copy of what it holds exists (nasCopies: what the
// settings and the NAS backup's own record say, never a guess), and when it may be deleted, so a later sweep can
// remove each once its condition holds.

import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dayKey, isoAt, TIME_ZONE } from "../../src/time.ts";
import { MODULES_FOLDER } from "../modules/store.ts";
import { CORE_FILE } from "./coreDb.ts";
import type { NasStatus } from "./nasBackup.ts";

/** How long a backup is kept: a before-import one only where no NAS backup is set, and never one of the newest BEFORE_IMPORT_KEPT. */
export const BACKUP_MAX_AGE_MS = 48 * 60 * 60 * 1000;

/** A label that starts with this marks a backup taken before an import, which the prune rotates (the top of this file). */
export const BEFORE_IMPORT_PREFIX = "before-import-";
/** How many before-import backups always stay: the newest. */
export const BEFORE_IMPORT_KEPT = 2;

const NAME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)(?:\.[\w.-]+)?\.sqlite$/;

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function localParts(ms: number): Record<"year" | "month" | "day" | "hour" | "minute" | "second", string> {
  const parts = Object.fromEntries(partsFormat.formatToParts(ms).map((p) => [p.type, p.value]));
  return parts as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>;
}

/** A label as it goes in a file name: lower case words joined by hyphens. */
export function slugLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
}

/** The file name of a backup taken at `at` (local time) with this label. */
export function backupName(at: number, label: string): string {
  const slug = slugLabel(label);
  if (!slug) throw new Error("give the backup a label, e.g. backup before-tag-cleanup");
  const p = localParts(at);
  return `${p.year}-${p.month}-${p.day}T${p.hour}${p.minute}${p.second}-${slug}.sqlite`;
}

/** When a backup was taken, from its name (the archive's copy's, or a module's), its local day and its label; null for any other name. */
export function parseBackupName(name: string): { at: number; day: string; label: string } | null {
  const match = NAME.exec(name);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  // The name is local wall-clock time: take it as UTC, then step back by
  // the archive's offset at that instant (checked twice, for the days the clocks change).
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  if (Number.isNaN(wall)) return null;
  const offset = (ms: number) => {
    const p = localParts(ms);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms;
  };
  let at = wall - offset(wall);
  at = wall - offset(at);
  return { at, day: match.slice(1, 4).join("-"), label: match[7] };
}

/** Whether two parsed names are copies of the one backup. */
export const sameBackup = (a: { at: number; label: string }, b: { at: number; label: string }): boolean => a.at === b.at && a.label === b.label;

/** A backup taken before an import: when, its label, and the file names of its copies. */
export interface ImportBackup {
  readonly at: number;
  readonly label: string;
  readonly names: readonly string[];
}

/** Which of the older before-import backups may go, and why any other stays (null when that needs no saying). A failure keeps them all. */
export type ImportCheck = (older: readonly ImportBackup[], now: number) => Promise<{ readonly cleared: readonly ImportBackup[]; readonly why: string | null }>;

const parsedNames = (names: readonly string[]) =>
  names.flatMap((name) => {
    const parsed = parseBackupName(name);
    return parsed ? [{ name, ...parsed }] : [];
  });

const beforeImport = (backup: { label: string }): boolean => backup.label.startsWith(BEFORE_IMPORT_PREFIX);

/**
 * Which of these file names the prune deletes without asking: every backup older than 48 hours, and every one that is
 * not the newest of its local day, but never a before-import one (olderImportBackups). `keep` (the backup just
 * written) is never deleted, and names that are not backups are left alone.
 */
export function backupsToDelete(names: string[], now: number, keep?: string): string[] {
  const backups = parsedNames(names);
  const recent = backups.filter((b) => now - b.at <= BACKUP_MAX_AGE_MS);
  const newestOfDay = new Map<string, { at: number; label: string }>();
  for (const b of recent) {
    const newest = newestOfDay.get(b.day);
    if (!newest || b.at > newest.at || (b.at === newest.at && b.label > newest.label)) newestOfDay.set(b.day, b);
  }
  const kept = new Set(recent.filter((b) => sameBackup(newestOfDay.get(b.day)!, b)).map((b) => b.name));
  const written = keep === undefined ? null : parseBackupName(keep);
  return backups
    .filter((b) => !beforeImport(b) && !(written && sameBackup(written, b)) && !kept.has(b.name))
    .map((b) => b.name)
    .sort();
}

/** The before-import backups among these file names past the newest BEFORE_IMPORT_KEPT, oldest first, each whole; `keep` never. */
export function olderImportBackups(names: string[], keep?: string): ImportBackup[] {
  const backups = new Map<string, { at: number; label: string; names: string[] }>();
  for (const { name, at, label } of parsedNames(names).filter(beforeImport)) {
    const key = `${at} ${label}`;
    const backup = backups.get(key) ?? { at, label, names: [] };
    backup.names.push(name);
    backups.set(key, backup);
  }
  const written = keep === undefined ? null : parseBackupName(keep);
  return [...backups.values()]
    .sort((a, b) => a.at - b.at || a.label.localeCompare(b.label))
    .slice(0, -BEFORE_IMPORT_KEPT)
    .filter((backup) => !(written && sameBackup(written, backup)))
    .map((backup) => ({ ...backup, names: backup.names.sort() }));
}

export interface PruneOptions {
  now?: number;
  /** The backup just written, never deleted. */
  keep?: string;
  dryRun?: boolean;
  /** Asked about the older before-import backups, when there are any; without it they all stay. */
  imports?: ImportCheck;
  /** Told why older before-import backups stay, and whether it is because the check failed. */
  onHeld?: (why: string, failed: boolean) => void;
}

/** Deletes what the rules say goes from `dir` (a missing folder has nothing), and returns their names. */
export async function pruneBackups(dir: string, options: PruneOptions = {}): Promise<string[]> {
  let names: string[];
  try {
    names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const now = options.now ?? Date.now();
  const doomed = backupsToDelete(names, now, options.keep);
  const older = olderImportBackups(names, options.keep);
  if (older.length > 0 && options.imports) {
    try {
      const { cleared, why } = await options.imports(older, now);
      doomed.push(...cleared.flatMap((backup) => backup.names));
      if (why !== null) options.onHeld?.(why, false);
    } catch (error) {
      options.onHeld?.((error as Error).message, true);
    }
  }
  doomed.sort();
  if (!options.dryRun) for (const name of doomed) await rm(join(dir, name), { force: true });
  return doomed;
}

/** `pragma integrity_check` on a database file: "ok", or what is wrong. */
export function integrityCheck(file: string): string {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    return rows.map((row) => row.integrity_check).join("\n");
  } finally {
    db.close();
  }
}

export interface Backup {
  file: string;
  bytes: number;
  /** The copies of the modules' databases beside it. */
  modules: string[];
  /** The older backups the prune deleted after it. */
  pruned: string[];
}

/**
 * Copies the archive with VACUUM INTO (a consistent copy, even while the server
 * writes) to `file`, through `<file>.partial`, and checks the copy: one that
 * fails is removed and this throws. The NAS copy (nasBackup.ts) takes its copy
 * this way too.
 */
export async function checkedCopy(archiveFile: string, file: string, check: (file: string) => string = integrityCheck): Promise<number> {
  if (!existsSync(archiveFile)) throw new Error(`no archive at ${archiveFile}`);
  if (existsSync(file)) throw new Error(`${file} already exists`);
  // Written under a name the prune ignores, and renamed once it has passed the check.
  const partial = `${file}.partial`;
  await rm(partial, { force: true });
  await mkdir(dirname(file), { recursive: true });
  const source = new DatabaseSync(archiveFile, { readOnly: true, timeout: 10_000 });
  try {
    source.prepare("VACUUM INTO ?").run(partial);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  } finally {
    source.close();
  }
  const result = check(partial);
  if (result !== "ok") {
    await rm(partial, { force: true });
    throw new Error(`the copy failed its integrity check, so it was removed:\n${result}`);
  }
  await rename(partial, file);
  return (await stat(file)).size;
}

/** Each module's database in the archive's folder `dataDir` (modules/<id>/<name>.sqlite), by module, named by its file. */
export async function moduleDatabases(dataDir: string): Promise<Array<{ file: string; name: string }>> {
  const modules = await readdir(join(dataDir, MODULES_FOLDER), { withFileTypes: true }).catch(() => []);
  const found: Array<{ file: string; name: string }> = [];
  for (const module of modules.filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const files = await readdir(join(dataDir, MODULES_FOLDER, module.name)).catch(() => [] as string[]);
    for (const name of files.filter((f) => f.endsWith(".sqlite")).sort()) found.push({ file: join(dataDir, MODULES_FOLDER, module.name, name), name });
  }
  return found;
}

/**
 * A checked copy (checkedCopy) of the core's database in the archive's folder `dataDir` into `dir`, named for now and
 * the label, and of each module's database beside it (friend map's archive among them), then the prune. When one copy
 * fails, those made before it go too: a part of a backup left there would count as one of the kept newest.
 */
export async function createBackup(
  dataDir: string,
  dir: string,
  label: string,
  options: { now?: number; check?: (file: string) => string } & Pick<PruneOptions, "imports" | "onHeld"> = {},
): Promise<Backup> {
  const now = options.now ?? Date.now();
  const name = backupName(now, label);
  const file = join(dir, name);
  const bytes = await checkedCopy(join(dataDir, CORE_FILE), file, options.check);
  const modules: string[] = [];
  try {
    for (const database of await moduleDatabases(dataDir)) {
      const copy = file.replace(/\.sqlite$/, `.${database.name}`);
      await checkedCopy(database.file, copy, options.check);
      modules.push(copy);
    }
  } catch (error) {
    for (const made of [file, ...modules]) await rm(made, { force: true });
    throw error;
  }
  const pruned = await pruneBackups(dir, { now, keep: name, imports: options.imports, onHeld: options.onHeld });
  return { file, bytes, modules, pruned };
}

/** The note's file, at the top of a kept backup's folder. */
export const BACKUP_NOTE = "NOTE.txt";

/** What a kept backup's note says (writeBackupNote), each in the words of the command that took it. */
export interface BackupNote {
  /** What it is, in a sentence or two. */
  readonly what: string;
  /** Why it was taken. */
  readonly why: string;
  /** The task that took it, and the command it ran. */
  readonly task: string;
  /** Whether another copy of what it holds exists, and where: only what is known (nasCopies says the NAS backup's part). */
  readonly otherCopies: string;
  /** When it may be deleted: a condition a person, or a later sweep, can check. */
  readonly deleteWhen: string;
}

/**
 * Writes the note of the kept backup in `folder` (BACKUP_NOTE, through a `.partial`, so a note is there whole or not at
 * all): `note`'s words, when it was taken (`now`), and every file the folder holds by its path and size. Written last,
 * once every copy in the folder has passed its check, so a backup's folder without its note is one a command stopped
 * taking. Its path.
 */
export async function writeBackupNote(folder: string, note: BackupNote, { now = Date.now() }: { now?: number } = {}): Promise<string> {
  const file = join(folder, BACKUP_NOTE);
  if (existsSync(file)) throw new Error(`${file} already exists`);
  const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name !== BACKUP_NOTE && !entry.name.endsWith(".partial"))
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort();
  const sizes = await Promise.all(files.map(async (name) => `  ${name}  ${(await stat(join(folder, name))).size} bytes`));
  const text = [
    "A backup the life archive keeps for a while, and when it may go",
    "",
    "What this is",
    `  ${note.what}`,
    "",
    "Why it was taken",
    `  ${note.why}`,
    "",
    "When and by whom",
    `  Taken ${isoAt(now)} (${dayKey(now)}, the archive's time zone ${TIME_ZONE}), by ${note.task}`,
    "",
    "What it holds",
    ...(sizes.length > 0 ? sizes : ["  nothing"]),
    "",
    "Other copies",
    `  ${note.otherCopies}`,
    "",
    "When to delete it",
    `  ${note.deleteWhen}`,
    "",
  ].join("\n");
  await writeFile(`${file}.partial`, text);
  await rename(`${file}.partial`, file);
  return file;
}

/**
 * The NAS backup's part of a note's "Other copies", for a backup of the archive's databases: what the settings
 * (`repository`, settings.json's nasBackup.repository) and the NAS backup's own record of its runs (`status`,
 * backups/nas-backup.json) say, never more; each night's snapshot holds a checked copy of every database, and the
 * archive's folder's other files, backups-kept/ among them, and only the newest of each of the last `keepDays` days is
 * kept (nasBackup.ts).
 */
export function nasCopies({ repository, status, keepDays }: { repository: string | null; status: NasStatus | null; keepDays: number }): string {
  const unknown = "Any copy outside the archive's own (Time Machine, if this Mac runs it) is not known here.";
  if (repository === null) return `The settings name no NAS backup (settings.json's nasBackup.repository is unset), so the archive knows of no other copy: this may be the only one. ${unknown}`;
  if (!status?.lastSuccessAt) return `The settings name a NAS backup (nasBackup.repository: ${repository}), but its record (backups/nas-backup.json) holds no run that finished, so the archive knows of no other copy: this may be the only one. ${unknown}`;
  const snapshots = status.snapshots ?? [];
  const span = snapshots.length > 0 ? ` (${snapshots[0]!.slice(0, 10)} to ${snapshots.at(-1)!.slice(0, 10)})` : "";
  return [
    `The NAS backup (nasBackup.repository: ${repository}) takes a checked copy of core.sqlite and of every module's database each night, and keeps the newest snapshot of each of its last ${keepDays} days.`,
    `Its record says its last run finished ${status.lastSuccessAt} on ${status.lastSuccessHost ?? "the NAS"}, with ${snapshots.length} ${snapshots.length === 1 ? "snapshot" : "snapshots"} there${span}.`,
    `So the nights' snapshots from before this backup hold what it holds, as each night had it, until they are forgotten: about ${keepDays} days after it was taken, this folder is the only copy of anything deleted from the archive since.`,
    `While it is kept in backups-kept/, this folder goes into each night's snapshot too, and stays in the NAS's for ${keepDays} days after it is deleted.`,
    unknown,
  ].join(" ");
}
