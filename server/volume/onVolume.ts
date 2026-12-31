// A process of an archive on a locked volume keeps its working files there too (docs/locked-volume.md): temporary files,
// which hold copies of recordings, photos and exports, and Codex's home, which holds its sign-in and the text of what it
// was asked. Set in the environment, so every program the process starts follows: os.tmpdir() reads TMPDIR at each
// call, as SQLite, restic and ffmpeg do, and Codex reads CODEX_HOME.

import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, rmdirSync, rmSync, statSync } from "node:fs";
import { uptime } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { archiveVolume, namedArchiveFolder, onVolume, refuseLocked } from "../dataHome.ts";
import { untilOpen } from "./untilOpen.ts";
import { VolumeMisset, type volumeFolders } from "./volume.ts";

type Folders = ReturnType<typeof volumeFolders>;

/** Points this process's working files at the archive's volume, refusing (dataHome.ts's refuseLocked) while that may not be used; nothing with none. */
export function workOnVolume(env: NodeJS.ProcessEnv = process.env): void {
  refuseLocked({ env });
  const folders = onVolume({ env });
  if (folders) workIn(folders, env);
}

/** The device of the volume the working folders are on. */
const deviceOf = ({ own }: Folders): number => statSync(dirname(own)).dev;

/** Makes the working folders `folders`, each a real folder of this account's on the volume itself, and points `env` at them. */
export function workIn(folders: Folders, env: NodeJS.ProcessEnv): void {
  const device = deviceOf(folders);
  // The outer one first: through a link in its place, or another disk mounted there, the others would be made, and later cleared, somewhere else.
  for (const folder of [folders.own, folders.temporary, folders.codex, folders.logs]) {
    if (!lstatSync(folder, { throwIfNoEntry: false })) mkdirSync(folder, { recursive: true, mode: 0o700 });
    const there = lstatSync(folder);
    if (!there.isDirectory() || there.uid !== process.getuid!() || there.dev !== device) throw new VolumeMisset(`${folder} must be a folder of this account's own on the archive's volume itself, for the archive's working files alone, and what is there is not`);
  }
  env.TMPDIR = folders.temporary;
  env.CODEX_HOME = folders.codex;
  // Named too, as one set outside would take the databases, and their log, off the volume.
  env.CODEX_SQLITE_HOME = folders.codex;
}

/** Deletes `path` with all in it, but for another disk mounted there and the folders that lead to it. */
function clear(path: string, device: number): void {
  const there = lstatSync(path, { throwIfNoEntry: false });
  if (there?.dev !== device) return;
  if (!there.isDirectory()) return rmSync(path, { force: true });
  for (const name of readdirSync(path)) clear(join(path, name), device);
  try {
    rmdirSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error;
  }
}

/**
 * Deletes from the archive's own temporary folder what was last touched before this machine started: macOS clears its own
 * temporary folder, and nothing clears this one. Every process that could be using such a file has ended.
 */
export function clearOldTemporary(folders: Folders, startedAt = Date.now() - uptime() * 1000): void {
  const device = deviceOf(folders);
  for (const name of readdirSync(folders.temporary)) {
    const path = join(folders.temporary, name);
    const { mtimeMs, ctimeMs } = lstatSync(path, { throwIfNoEntry: false }) ?? {};
    if (mtimeMs !== undefined && ctimeMs !== undefined && Math.max(mtimeMs, ctimeMs) < startedAt) clear(path, device);
  }
}

/**
 * Keep the mount busy across a job's asynchronous gaps, including its finalizers. Otherwise an ordinary lock between
 * checking the folder and a recursive mkdir could leave the job writing to a different disk mounted in its place.
 * The job may have waited after loading its settings: check the mount again after opening the directory.
 */
export const whileArchiveOpen = <A, E>(job: Effect.Effect<A, E>): Effect.Effect<A, E> =>
  Effect.suspend(() => {
    const volume = archiveVolume();
    if (!volume) return job;
    const folder = namedArchiveFolder()!;
    return Effect.scoped(Effect.gen(function* () {
      yield* untilOpen(volume, folder);
      yield* Effect.acquireRelease(Effect.sync(() => openSync(folder, "r")), (fd) => Effect.sync(() => closeSync(fd)));
      refuseLocked();
      return yield* job;
    }));
  });
