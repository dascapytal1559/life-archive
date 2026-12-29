// A run's work folder: where what it reads is copied, decrypted or unpacked to be read there, in the archive's own
// folder, never the system's temporary one, where a run that is stopped would leave its copies. Each is a folder of
// its own in a module's folder of work folders, named by its run and its process (<name>-<pid>-<random>), removed by
// its caller once the work is done, whatever came of it; one a stopped process left is removed by the next run to open
// one there.

import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isAlive } from "./alive.ts";

/** A work folder's name: its run's name, then its process's pid. */
const WORK_NAME = /^[a-z]+(?:-[a-z]+)*-(\d+)-/;

/** Removes the work folders in `folder` that processes no longer running left. */
async function clearLeftWork(folder: string): Promise<void> {
  for (const name of await readdir(folder)) {
    const pid = Number(WORK_NAME.exec(name)?.[1]);
    if (pid && pid !== process.pid && !isAlive(pid)) await rm(join(folder, name), { recursive: true, force: true });
  }
}

/**
 * Makes a work folder of its own for this run, named `name` (lowercase words joined by hyphens), in `folder` (made if
 * need be), once those stopped processes left there are removed: its caller removes it when its work is done.
 */
export async function openWorkFolder(folder: string, name: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  await clearLeftWork(folder);
  return mkdtemp(join(folder, `${name}-${process.pid}-`));
}
