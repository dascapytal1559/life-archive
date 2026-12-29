// A module installed alone, for a test of its own that runs the archive's processes (check-data, a command, the
// server) and needs every line they say to be its own, whichever other modules sit beside it in the checkout: the
// module in a modules folder of the test's own, as the made-up module is installed (garden.ts), and the environment
// that names that folder to those processes in place of the checkout's modules/. Handed on by sdk/testing.ts.

import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO, sameFolder } from "../dataHome.ts";
import { idOfName, isModuleId, MODULES_DIR, MODULES_FOLDER_ENV } from "../modules/installed.ts";

/**
 * The id of the module whose folder is `own`, as the server reads it (modules/installed.ts): its folder's name for one
 * in the checkout's modules/, and for one kept in a folder of its own, which need not be named by its id, what its
 * package.json's name gives (its folder's name where that gives none).
 */
export async function aloneId(own: string): Promise<string> {
  const folder = resolve(own);
  if (sameFolder(dirname(folder), join(REPO, MODULES_DIR))) return basename(folder);
  let name: unknown;
  try {
    name = (JSON.parse(await readFile(join(folder, "package.json"), "utf8")) as { name?: unknown } | null)?.name;
  } catch {
    name = undefined;
  }
  const id = typeof name === "string" ? idOfName(name) : "";
  return isModuleId(id) ? id : basename(folder);
}

/**
 * Installs the module whose folder is `own` in the modules folder `modules` (made if need be): a folder of its id
 * (aloneId) with its own package.json and a module.ts that is the module's own, so the loader finds it by its place as
 * it finds any module, and its code stays where it is. The environment for an archive's process whose only module it
 * is. Its mark may leave it off: the test's own settings switch it on (`"modules": { "<id>": true }`).
 */
export async function installAlone(modules: string, own: string): Promise<Record<string, string>> {
  const folder = join(modules, await aloneId(own));
  await mkdir(folder, { recursive: true });
  await copyFile(join(own, "package.json"), join(folder, "package.json"));
  await writeFile(join(folder, "module.ts"), `export { default } from ${JSON.stringify(pathToFileURL(join(own, "module.ts")).href)};\n`);
  return { [MODULES_FOLDER_ENV]: modules };
}
