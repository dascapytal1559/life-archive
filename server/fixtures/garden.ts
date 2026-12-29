// The made-up module (garden/module.ts), installed for a core test in place of the real modules: the core's tests
// take it as their example of a module, so they pass with no real module present (tools/checks/coreAlone.ts). A test
// that loads modules itself installs it in a checkout of its own (loadModules' `root`); one that starts the archive's
// own processes (its server, its commands) gives them a modules folder holding it alone (MODULES_FOLDER_ENV).

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MODULES_DIR, MODULES_FOLDER_ENV } from "../modules/installed.ts";
import { GARDEN } from "./garden/garden.ts";
import { coreTestingSettingsFile, testingSettingsFile } from "./testingSettings.ts";

export { GARDEN, GARDEN_KIND, GARDEN_TAB, MADE_UP_WATERINGS, WATERING_KIND, wateringRow, type Watering } from "./garden/garden.ts";
export { GARDEN_API, GARDEN_MOUNT, GARDEN_STORE } from "./garden/module.ts";
export { RAIN, RAIN_READING, RAIN_UNREAD, type RainReading } from "./garden/rain.ts";

/** The made-up module's folder in the repository. */
export const GARDEN_FOLDER = fileURLToPath(new URL("./garden/", import.meta.url));

/**
 * Installs the made-up module in the modules folder `modules` (made if need be): a folder garden/ with its
 * package.json and a module.ts that is the module's own, so the loader finds it by its place as it finds any module,
 * and its code stays where it is, importing the SDK by its own path. The folder.
 */
export async function installGarden(modules: string): Promise<string> {
  const folder = join(modules, GARDEN);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "package.json"), JSON.stringify({ name: "life-archive-garden", private: true, lifeArchive: true }));
  await writeFile(join(folder, "module.ts"), `export { default } from ${JSON.stringify(pathToFileURL(join(GARDEN_FOLDER, "module.ts")).href)};\n`);
  return folder;
}

/** Installs the made-up module in the checkout at `root`, under its modules/, for loadModules({ root }). */
export const installGardenIn = (root: string): Promise<string> => installGarden(join(root, MODULES_DIR));

/** The environment for an archive's process (its server, a command) whose only module is the made-up module, installed in `modules`. */
export const gardenEnv = (modules: string): Record<string, string> => ({ [MODULES_FOLDER_ENV]: modules });

/**
 * The same for a process that starts from the tests' own environment (`...process.env`), whose LIFE_ARCHIVE_SETTINGS names
 * the made-up settings of every real module the checkout has: here only the core's, as no real module is installed to read
 * a section of its own, and a section no installed module has stops the process (docs/settings.md). A file a test set
 * itself (or none) is left as it is.
 */
export const gardenInheritedEnv = (modules: string): Record<string, string> => ({
  ...gardenEnv(modules),
  ...(process.env.LIFE_ARCHIVE_SETTINGS === testingSettingsFile() ? { LIFE_ARCHIVE_SETTINGS: coreTestingSettingsFile() } : {}),
});
