// The made-up settings the tests and the testing data are reckoned on, whatever the machine's are: the core's own
// (testing-data/settings.json), and beside them each installed module's own section, which the module keeps in its own
// folder (testing-data/settings.json there: what its section of settings.json holds in a made-up archive), under the
// module's id. The modules are the server's own list (modules/installed.ts's installedModules: the checkout's, and each
// kept in a folder of its own beside it), so the settings hold a section for each module the server finds and no
// other. So the core's made-up settings name no module, and a checkout without a module has none of its settings. The
// two are written as one file in the system's temporary folder, named by what it holds, so every process a test starts
// reads the same one, and two checkouts never share one that differs. It imports nothing that reads the settings:
// vitest.config.ts reads it before anything else is loaded.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installedModules } from "../modules/installed.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The made-up settings' own folder, in the core as in a module's folder, and the file in it. */
const FOLDER = "testing-data";
const FILE = "settings.json";

/** The core's made-up settings, from the repository's root. */
export const CORE_TESTING_SETTINGS = `${FOLDER}/${FILE}`;

/**
 * The made-up settings of the checkout at `root`: the core's, and the own section of each module installed for it
 * under its id, in the ids' order. `beside` are the folders of the modules kept beside the checkout: what the
 * those named for this checkout (installed.ts's besideFolders), unless given.
 */
export function testingSettings(root = ROOT, beside?: readonly string[]): Record<string, unknown> {
  const settings = JSON.parse(readFileSync(join(root, CORE_TESTING_SETTINGS), "utf8")) as Record<string, unknown>;
  for (const { id, folder } of installedModules(root, {}, beside)) {
    const own = join(folder, FOLDER, FILE);
    if (existsSync(own)) settings[id] = JSON.parse(readFileSync(own, "utf8"));
  }
  return settings;
}

/** A file holding `testingSettings(root, beside)`: the same file for the same settings. */
export function testingSettingsFile(root = ROOT, beside?: readonly string[]): string {
  return settingsFileOf(testingSettings(root, beside));
}

/**
 * A file holding the core's made-up settings alone, for a process that runs on the made-up module only (garden.ts's
 * gardenEnv): a section of an installed module's that it does not have stops it, and each module's own is no concern of its.
 */
export function coreTestingSettingsFile(root = ROOT): string {
  return settingsFileOf(JSON.parse(readFileSync(join(root, CORE_TESTING_SETTINGS), "utf8")) as Record<string, unknown>);
}

function settingsFileOf(settings: Record<string, unknown>): string {
  const text = `${JSON.stringify(settings, null, 2)}\n`;
  const folder = join(tmpdir(), "life-archive-testing-settings");
  const file = join(folder, `${createHash("sha256").update(text).digest("hex").slice(0, 16)}.json`);
  // Written afresh even where it is there: macOS clears files untouched for three days out of the temporary folder
  // at 3:35 each night, so a file an earlier run left could go in the middle of this one.
  mkdirSync(folder, { recursive: true });
  // Written beside it and renamed, so a process that reads it while another writes it never reads half of it.
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, text);
  renameSync(part, file);
  return file;
}
