// A folder of the whole test run's, which every worker of it shares: made before the first test file and removed after
// the last (vitest's globalSetup, testConfig.ts's coreTest), named to the workers in RUN_FOLDER_ENV. A fixture that
// costs seconds to make and is only ever copied once made is made in it once for the run, by the first worker that
// asks, the others waiting for it (sharedOnce), instead of once in each test file's process: resticRepository.ts's
// template, whose `restic init` alone is some three CPU-seconds. Outside such a run (a script that imports a fixture)
// there is none, and each process makes its own.

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, watch } from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isAlive } from "../alive.ts";

/** The variable that names the run's folder to its workers and to what they start. */
export const RUN_FOLDER_ENV = "LIFE_ARCHIVE_TEST_RUN_FOLDER";

/** How often a waiter looks whether the worker whose turn it is still runs: a worker's end changes no file. */
const MAKER_CHECK_MS = 1000;

/**
 * vitest's globalSetup: the run's folder, made and named before any worker starts, and removed once the run is over.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const folder = await mkdtemp(join(tmpdir(), "life-archive-test-run-"));
  process.env[RUN_FOLDER_ENV] = folder;
  return () => rm(folder, { recursive: true, force: true });
}

/** The run's folder, or null outside a run that made one (or once it is gone). */
export function runFolder(): string | null {
  const folder = process.env[RUN_FOLDER_ENV];
  return folder && existsSync(folder) ? folder : null;
}

/**
 * `<the run's folder>/<name>`, made by `make` the first time any worker asks; null outside a run. The worker that takes
 * `<name>.making` (a folder holding its pid, moved into place or refused at once) makes it in a folder of its own and
 * moves it into place whole, so it is either whole or not there; the others wait for it, woken by the run's folder
 * changing. A make that fails gives the turn back, and the next to wake takes it; a turn whose worker died (a crash, a
 * kill) is taken from it. Should two ever make it at once, the first moved into place is kept.
 */
export async function sharedOnce(name: string, make: (folder: string) => Promise<void>): Promise<string | null> {
  const run = runFolder();
  if (run === null) return null;
  const shared = join(run, name);
  const turn = join(run, `${name}.making`);
  for (;;) {
    if (existsSync(shared)) return shared;
    if (await taken(run, turn)) {
      const making = await mkdtemp(join(run, `.${name}-`));
      try {
        await make(making);
        await rename(making, shared).catch((error: unknown) => {
          if (!existsSync(shared)) throw error;
          return rm(making, { recursive: true, force: true });
        });
        return shared;
      } catch (error) {
        await rm(making, { recursive: true, force: true });
        await giveBack(run, turn);
        throw error;
      }
    }
    if (makerGone(turn)) {
      await giveBack(run, turn);
      continue;
    }
    await changed(run, () => existsSync(shared) || !existsSync(turn) || makerGone(turn));
  }
}

/** Whether this process took the turn `turn` (moved a folder naming it into place), rather than found it another's. */
async function taken(run: string, turn: string): Promise<boolean> {
  const mine = await mkdtemp(join(run, ".turn-"));
  await writeFile(join(mine, "pid"), String(process.pid));
  try {
    await rename(mine, turn);
    return true;
  } catch (error) {
    await rm(mine, { recursive: true, force: true });
    if (["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
    throw error;
  }
}

/**
 * Gives the turn `turn` back, if it is still there. It is moved aside before it is removed: removed where it is, it is
 * an empty folder for a moment, which another worker's turn can be moved onto and then be deleted in its place. The
 * move is synchronous so that nothing in this process comes between makerGone's look and it.
 */
async function giveBack(run: string, turn: string): Promise<void> {
  const aside = join(run, `.given-back-${randomUUID()}`);
  try {
    renameSync(turn, aside);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  await rm(aside, { recursive: true, force: true });
}

/** Whether the worker whose turn `turn` is has ended (false with no turn there). */
function makerGone(turn: string): boolean {
  let pid: number;
  try {
    pid = Number(readFileSync(join(turn, "pid"), "utf8"));
  } catch {
    return false;
  }
  return !isAlive(pid);
}

/** Resolves once `folder` has changed so that `done` holds, or `done` holds at a look every MAKER_CHECK_MS (at once, if it holds already). */
function changed(folder: string, done: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearInterval(looks);
      watcher.close();
      if (error) reject(error);
      else resolve();
    };
    const look = () => {
      if (done()) finish();
    };
    const watcher = watch(folder, look);
    watcher.on("error", finish);
    const looks = setInterval(look, MAKER_CHECK_MS);
    // What changed before the watch began.
    look();
  });
}
