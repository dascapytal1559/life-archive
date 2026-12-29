// A test archive for the privacy check's tests: the names the check reads where a module gives them,
// the made-up module's (garden/guardNames.ts: its gardeners.json in the archive's folder `dir`), holding the made-up
// people given, and the captain named `self` when given; and that module installed, its guardNames.ts with it, in a
// modules folder the check's own processes are given (guardNamesEnv). So the check's tests need no real module
// installed (tools/checks/coreAlone.ts); friend map's own names are held beside it (modules/friend-map/guardNames.test.ts).

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { GUARD_NAMES_FILE } from "../privacyScan/moduleNames.ts";
import { GARDEN_FOLDER, gardenEnv, installGarden } from "./garden.ts";
import { gardenersFile } from "./garden/guardNames.ts";

export { gardenersFile };

/** Writes the made-up module's names into the archive's folder `dir`: these people, and the captain `self` when given. */
export async function writeGuardArchive(dir: string, { people = [], self }: { people?: string[]; self?: string } = {}): Promise<void> {
  const file = gardenersFile(dir);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ gardeners: people, ...(self === undefined ? {} : { owner: self }) }));
}

/**
 * Installs the made-up module in the modules folder `modules` with its guardNames.ts (a file that hands on the
 * module's own, as its module.ts does), so the check finds its names there by their place. The folder.
 */
export async function installGuardNames(modules: string): Promise<string> {
  const folder = await installGarden(modules);
  await writeFile(join(folder, GUARD_NAMES_FILE), `export { guardNames } from ${JSON.stringify(pathToFileURL(join(GARDEN_FOLDER, GUARD_NAMES_FILE)).href)};\n`);
  return folder;
}
