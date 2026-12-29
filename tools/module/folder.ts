// One module's folder, as the commands for a module kept in a folder of its own read it (tools/module/cli.ts): the
// module the server would find there were the folder named to it (installed.ts's list, with this folder alone kept
// beside the checkout), so the commands and the server never disagree about what a folder holds: its id is what its
// package.json's name gives, and one whose package.json gives no id, or says what no module says, is said in the
// loader's own sentence. A folder that is no module at all (no package.json that reads, or one that says nothing of
// the life archive) is refused here, in the command's own words: the loader's speak of a folder someone named to it.

import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { installedModules, manifestOf, type BrokenModule, type FoundModule } from "../../server/modules/installed.ts";

/** A command for one module's folder refuses: the message is the sentence it says, with what to do. */
export class FolderRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FolderRefused";
  }
}

/**
 * The module kept in `folder`, read as the checkout at `root` would read one named beside it: found, or broken with
 * why. Refuses (FolderRefused) a folder that is not there, and one that is no module's: its package.json is not there
 * or is not JSON, or says nothing of the life archive.
 */
export function moduleIn(folder: string, root = REPO): FoundModule | BrokenModule {
  const at = resolve(folder);
  if (!statSync(at, { throwIfNoEntry: false })?.isDirectory()) throw new FolderRefused(`No folder at ${at}: name a module's folder, or run this in one.`);
  const file = join(at, "package.json");
  let written: { lifeArchive?: unknown } | null;
  try {
    written = JSON.parse(readFileSync(file, "utf8")) as typeof written;
  } catch (error) {
    throw new FolderRefused(`${at} is no module's folder: its package.json cannot be read as JSON (${(error as Error).message}). Name a module's folder, or run this in one.`);
  }
  if (manifestOf(written?.lifeArchive) === null) throw new FolderRefused(`${at} is no module's folder: ${file} says nothing of the life archive ("lifeArchive", which makes a folder a module). Name a module's folder, or run this in one.`);
  const found = installedModules(root, {}, [at]).find((module) => module.beside === true && module.folder === at);
  if (found === undefined) throw new FolderRefused(`${at} could not be read as a module's folder.`);
  return found;
}

/**
 * The module kept in `folder`, for a command that needs its package.json sound: refuses (FolderRefused) too, in the
 * loader's sentence, one whose package.json gives no id or says what no module says.
 */
export function soundModuleIn(folder: string, root = REPO): FoundModule | BrokenModule {
  const module = moduleIn(folder, root);
  if ("problem" in module && module.stage === "manifest") throw new FolderRefused(`${module.problem}. Mend its package.json, then run this again.`);
  return module;
}
