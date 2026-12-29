// The platforms' exports on the NAS, kept for good (docs/data.md's "The originals on the NAS"). Each night the backup
// takes data/platform-exports/ alone in one more snapshot, tagged EXPORTS_TAG, which no forget ever names, so every export
// as it came stays in the encrypted repository for good, whatever later happens to the Mac's copy. restic stores
// identical bytes once, and the nights' snapshots already hold these, so it costs only its own small trees.
//
// This file is the core's part of an export leaving the Mac, which a module's checks decide (friend map's
// exportsLeave.ts): what the NAS gives back (restoreExport: the folder restored from a kept snapshot and compared byte
// for byte with the Mac's), the list kept of what left and where it is (`archive/exports-left/`, the export's files by
// path, size and hash, and the snapshot holding them), and an export brought back (bringBackExport). Files are read
// through SHA-256 and never opened as anything else.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { Effect } from "effect";
import { RunFailed, spawnScoped } from "../childProcess.ts";
import { EXPORTS_FOLDER } from "./mediaPaths.ts";
import { holdLock, holds, NasBackupError, type Restic, resticInvocation, type Snapshot, STAGING, UNCHANGED_BY } from "./nasBackup.ts";

/** The tag on every snapshot of platform-exports/: no forget names it, so none is ever removed. */
export const EXPORTS_TAG = "platform-exports";
/** The kept lists of the exports that left, in the archive's folder. */
export const LEFT_FOLDER = join("archive", "exports-left");
/**
 * What the snapshot of the exports leaves out, by name at any depth: the folders a run writes for a moment (a copy under
 * a hidden name, a rolling copy being replaced, an export being pruned), which restic would fail on if they went as it
 * read them.
 */
export const EXPORTS_EXCLUDES = [".incoming", ".copying-*", ".replacing-*", ".pruning-*", ".leaving-*", ".restoring-*", ".unpacking-*"];
/**
 * How old a kept snapshot must be before what it holds leaves the Mac: two days. It was the time the NAS's second disk
 * took to copy the snapshot; since 9 December 2026 nothing copies the backup to a second disk, and nothing else needs
 * the wait, which is kept only so that what the SDK hands on stays as it is. A contract-6 removal: this wait, and the
 * `now` that keptSnapshotOf and newestKeptSnapshot take for it.
 */
export const SNAPSHOT_AGE_MS = 2 * 24 * 60 * 60_000;

/** A file of an export, as the kept list has it. */
export interface ExportFile {
  /** From the export's folder, with forward slashes. */
  path: string;
  size: number;
  sha256: string;
}

/** The kept list of an export that left the Mac. */
export interface LeftExport {
  /** From the archive's folder: platform-exports/<platform>/<date>. */
  folder: string;
  /** The never-forgotten snapshot it was restored from and checked against. */
  snapshot: string;
  snapshotTime: string;
  leftAt: string;
  files: ExportFile[];
  /**
   * When it was last brought back from the NAS (bringBackExport), while it is back: its two weeks on the Mac run again
   * from then. A list written as it leaves again has none.
   */
  broughtBackAt?: string;
}

const leftFile = (dataDir: string, folder: string) => join(dataDir, LEFT_FOLDER, `${folder.split("/").slice(1).join("--")}.json`);

/** Every kept list, by the export's folder. */
export async function readLeftExports(dataDir: string): Promise<LeftExport[]> {
  const folder = join(dataDir, LEFT_FOLDER);
  const names = (await readdir(folder).catch(() => [] as string[])).filter((name) => name.endsWith(".json")).sort();
  return Promise.all(names.map(async (name) => JSON.parse(await readFile(join(folder, name), "utf8")) as LeftExport));
}

/** The kept list of one export, or null when it has never left. */
export async function readLeftExport(dataDir: string, folder: string): Promise<LeftExport | null> {
  try {
    return JSON.parse(await readFile(leftFile(dataDir, folder), "utf8")) as LeftExport;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Keeps an export's list, whole or not at all, before it is removed. */
export async function writeLeftExport(dataDir: string, left: LeftExport): Promise<void> {
  const file = leftFile(dataDir, left.folder);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.partial`, `${JSON.stringify(left)}\n`);
  await rename(`${file}.partial`, file);
}

/**
 * The exports' snapshot of the night: platform-exports/ alone, at its path from the archive's folder, tagged EXPORTS_TAG,
 * stamped two seconds before the archive's so `latest` without a tag stays the archive's, less EXPORTS_EXCLUDES and
 * `exclude` (absolute: the folders in it the modules stage files in, nasKept.ts's archiveExcludes). Null when there is no
 * such folder.
 */
export const snapshotExports = ({ dataDir, restic, now, dryRun, log, time, exclude = [] }: { dataDir: string; restic: Restic; now: number; dryRun: boolean; log: (line: string) => void; time: (at: number) => string; exclude?: readonly string[] }): Effect.Effect<{ snapshot?: string; kept: Snapshot[] } | null, RunFailed> =>
  Effect.gen(function* () {
    if (!existsSync(join(dataDir, EXPORTS_FOLDER))) {
      log(`the archive's folder has no ${EXPORTS_FOLDER}/: no snapshot of the exports`);
      return null;
    }
    const args = ["backup", "--json", "-q", ...UNCHANGED_BY, "--tag", EXPORTS_TAG, "--group-by", "tags", "--time", time(now - 2000), ...(dryRun ? ["--dry-run"] : [])];
    const output = yield* restic.run([...args, ...[...EXPORTS_EXCLUDES, ...exclude].flatMap((pattern) => ["--exclude", pattern]), "--", EXPORTS_FOLDER], { cwd: dataDir });
    const summary = JSON.parse(output.split("\n").findLast((line) => line.includes('"message_type":"summary"')) ?? "{}") as { files_new?: number; files_changed?: number; snapshot_id?: string };
    const snapshot = dryRun ? undefined : summary.snapshot_id?.slice(0, 8);
    const kept = yield* restic.snapshots(EXPORTS_TAG);
    log(`${dryRun ? "would back up" : "backed up"} ${(summary.files_new ?? 0) + (summary.files_changed ?? 0)} new or changed files of ${EXPORTS_FOLDER}/${snapshot ? `: snapshot ${snapshot}, tagged ${EXPORTS_TAG}` : ""}; ${kept.length} kept for good`);
    return { ...(snapshot ? { snapshot } : {}), kept };
  });

/** The newest never-forgotten snapshot at least SNAPSHOT_AGE_MS old that holds `folder`, or null. */
export const keptSnapshotOf = (restic: Restic, folder: string, now: number): Effect.Effect<Snapshot | null, RunFailed> =>
  Effect.gen(function* () {
    const old = (yield* restic.snapshots(EXPORTS_TAG)).filter((s) => now - Date.parse(s.time) >= SNAPSHOT_AGE_MS);
    for (const snapshot of old.reverse()) if (yield* holds(restic, snapshot, `/${folder}`)) return snapshot;
    return null;
  });

/** The newest snapshot with `tag` at least SNAPSHOT_AGE_MS old, or null. */
export const newestKeptSnapshot = (restic: Restic, tag: string, now: number): Effect.Effect<Snapshot | null, RunFailed> =>
  restic.snapshots(tag).pipe(Effect.map((snapshots) => snapshots.filter((s) => now - Date.parse(s.time) >= SNAPSHOT_AGE_MS).at(-1) ?? null));

/**
 * The size and SHA-256 of the file at `path` (from the archive's folder, with a leading /) in `snapshot`, read as
 * restic gives it back and never kept on this Mac's disk; null when the snapshot does not hold it. A transcript
 * version's leaving the Mac (the AI usage module's transcriptVersions.ts) is checked by this.
 */
export const snapshotFileHash = (restic: Restic, snapshot: Pick<Snapshot, "id">, path: string): Effect.Effect<{ size: number; sha256: string } | null, RunFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      if (!(yield* holds(restic, snapshot, path))) return null;
      const { args, env } = resticInvocation(restic, ["dump", snapshot.id, path]);
      const { child, exited } = yield* spawnScoped(() => spawn(restic.bin, args, { env, stdio: ["ignore", "pipe", "pipe"] }));
      const hash = createHash("sha256");
      let size = 0;
      let stderr = "";
      let failed: Error | null = null;
      child.stderr!.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)));
      child.on("error", (error) => (failed ??= error));
      const reading = (async () => {
        for await (const chunk of child.stdout!) {
          hash.update(chunk as Buffer);
          size += (chunk as Buffer).length;
        }
      })().catch((error: Error) => (failed ??= error));
      const { code, signal } = yield* exited;
      yield* Effect.promise(() => reading);
      if (failed) return yield* new RunFailed({ message: (failed as Error).message });
      if (code !== 0) return yield* new RunFailed({ message: `restic dump ${signal ? `was stopped by ${signal}` : `exited ${code}`}${stderr.trim() ? `: ${stderr.trim()}` : ""}`, code: code ?? undefined });
      return { size, sha256: hash.digest("hex") };
    }),
  );

/** Every regular file under `root`, by its path from it, hashed. Anything else there (a link) is said in `others`. */
export async function hashedFiles(root: string): Promise<{ files: ExportFile[]; others: string[] }> {
  const files: ExportFile[] = [];
  const others: string[] = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath, entry.name);
    const from = relative(root, path).split(sep).join("/");
    if (!entry.isFile()) {
      others.push(from);
      continue;
    }
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) {
      hash.update(chunk as Buffer);
      size += (chunk as Buffer).length;
    }
    files.push({ path: from, size, sha256: hash.digest("hex") });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, others };
}

/** What differs between two lists of an export's files, in a few words, or null when they are the same. */
export function filesDiffer(wanted: readonly ExportFile[], got: readonly ExportFile[]): string | null {
  const theirs = new Map(got.map((file) => [file.path, file]));
  let missing = 0;
  let different = 0;
  for (const file of wanted) {
    const other = theirs.get(file.path);
    if (!other) missing++;
    else if (other.size !== file.size || other.sha256 !== file.sha256) different++;
  }
  const extra = got.length - (wanted.length - missing);
  if (missing + different + extra === 0) return null;
  return [missing && `${missing} files missing`, different && `${different} with other bytes`, extra && `${extra} not expected`].filter(Boolean).join(", ");
}

const files = <A>(work: () => Promise<A>): Effect.Effect<A, NasBackupError> =>
  Effect.tryPromise({ try: work, catch: (error) => new NasBackupError({ message: (error as Error).message }) });

/**
 * Restores `folder` from `snapshot` into data/backups/nas/verify/ (which the backup leaves out) and compares every file
 * with `wanted`: why it differs, or null when the NAS gave it back whole. The restored copy is deleted however it ends.
 */
export const restoreExport = ({ dataDir, restic, folder, snapshot, wanted }: { dataDir: string; restic: Restic; folder: string; snapshot: string; wanted: readonly ExportFile[] }): Effect.Effect<string | null, NasBackupError | RunFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const staging = join(dataDir, STAGING);
      yield* holdLock(staging);
      const target = join(staging, "verify");
      yield* Effect.addFinalizer(() => Effect.promise(() => rm(target, { recursive: true, force: true })));
      yield* files(() => rm(target, { recursive: true, force: true }));
      yield* restic.run(["restore", "-q", snapshot, "--include", `/${folder}`, "--target", target]);
      const restored = yield* files(() => hashedFiles(join(target, folder)));
      if (restored.others.length > 0) return `the NAS's copy holds ${restored.others.length} entries that are not files`;
      return filesDiffer(wanted, restored.files);
    }),
  );

/**
 * Brings an export that left back to where it was, from the snapshot its kept list names: restored aside, compared with
 * the list, then moved into place in one rename, so a folder at its place is always whole; its kept list then says
 * when it came back (`broughtBackAt`).
 */
export const bringBackExport = ({ dataDir, restic, left, now = Date.now() }: { dataDir: string; restic: Restic; left: LeftExport; now?: number }): Effect.Effect<void, NasBackupError | RunFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const place = join(dataDir, left.folder);
      if (existsSync(place)) return yield* new NasBackupError({ message: `${left.folder} is already on this Mac` });
      const staging = join(dataDir, STAGING);
      yield* holdLock(staging);
      const target = join(staging, "from-nas");
      yield* Effect.addFinalizer(() => Effect.promise(() => rm(target, { recursive: true, force: true })));
      yield* files(() => rm(target, { recursive: true, force: true }));
      yield* restic.run(["restore", "-q", left.snapshot, "--include", `/${left.folder}`, "--target", target]);
      const restored = yield* files(() => hashedFiles(join(target, left.folder)));
      const why = filesDiffer(left.files, restored.files);
      if (why) return yield* new NasBackupError({ message: `the NAS's copy of ${left.folder} is not what left (${why}): nothing was brought back` });
      yield* files(async () => {
        await mkdir(dirname(place), { recursive: true });
        await rename(join(target, left.folder), place);
        await writeLeftExport(dataDir, { ...left, broughtBackAt: new Date(now).toISOString() });
      });
    }),
  );

/**
 * Removes an export's folder from the Mac: renamed to a hidden name first, so a removal that stops part way leaves
 * nothing anything reads, and what such a removal left beside it is finished here (its list was kept before it began).
 */
export async function removeExport(dataDir: string, folder: string): Promise<void> {
  const place = join(dataDir, folder);
  if (!(await lstat(place)).isDirectory()) throw new Error(`${folder} is not a folder`);
  const parent = dirname(place);
  const hidden = join(parent, `.leaving-${folder.split("/").at(-1)}-${process.pid}`);
  await rename(place, hidden);
  for (const name of await readdir(parent)) if (name.startsWith(".leaving-")) await rm(join(parent, name), { recursive: true, force: true });
}
