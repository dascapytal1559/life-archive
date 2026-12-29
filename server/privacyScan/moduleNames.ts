// The private names the modules give the privacy check (scan.ts): the core keeps no one's
// names and knows no module's database. A module that keeps names, ids or notes of real people has a file at a fixed
// place in its folder, modules/<id>/guardNames.ts, whose `guardNames` (GuardNames) is given the archive's folder and
// says where its names are there, in its own words (its database's path, say), and how to read them; or null when it
// keeps none there. Its part is the dictionary's own shape (scan.ts's Dictionary: what the scan looks for), and the
// parts are merged into one: the modules in order (this checkout's modules/ first, each folder's by id), each list's
// entries in order, each once.
//
// The check finds each file by its place and loads it alone, never through the module loader or the settings, which
// bring the whole core. So the file is
// self-contained (Node's own modules, and the SDK's types alone), and is loaded with require, which keeps the check
// synchronous for the demo's check and the night's too (names.ts).
//
// Every installed module's file is read, switched on or off, a private one (gitignored) too: his data is private
// either way, and a module switched off still keeps its database. Only a module's folder is read: one whose name is a
// module's id (installed.ts's isModuleId), the rule installedModules keeps, so a dot-folder or any other stray folder
// beside the modules is never loaded, by a file it holds. The folder LIFE_ARCHIVE_MODULES names
// (installed.ts's MODULES_FOLDER_ENV: a test's made-up module) is read besides this checkout's modules/, never in its
// place, and so is each module kept beside the checkout (installed.ts's MODULES_BESIDE_ENV: one module's own folder,
// its guardNames.ts at its root), whichever of the two variables is set: naming a folder can add names and never take
// one of the checkout's away. An archive is checked with the modules its own checkout keeps beside it too (besideFor),
// whatever this process runs on: a build in a worktree, or on testing data, still reads the real archive's names.
//
// It fails closed: a file that cannot be loaded or has no guardNames, a guardNames that throws or gives anything but
// null or its part, and a part that cannot be read or gives anything but lists of strings ([platform, id] pairs for
// ids) under the dictionary's own names, is NamesUnreadable, which stops the check rather than run it with fewer names.
// So is a module's data in the archive's folder (modules/<id>/, not empty) whose module none of the folders holds (a
// checkout of the core alone, say): the names it may keep there cannot be read without its guardNames.ts.

import { existsSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { checkoutsOf, MODULES_FOLDER, namedArchiveFolder, REPO, sameFolder } from "../dataHome.ts";
import { hasModuleCode, isModuleId, MODULES_BESIDE_ENV, MODULES_DIR, MODULES_FOLDER_ENV, namedBeside, statedIn } from "../modules/installed.ts";
import { emptyDictionary, type Dictionary } from "./scan.ts";

/** The file a module gives the check its names by, at its folder's root. */
export const GUARD_NAMES_FILE = "guardNames.ts";

/** A module's names in the archive's folder: where they are, in its own words, and how to read them (afresh, each check). */
export interface GuardNamesPart {
  /** Where the names are, as the check says it ("/…/modules/<id>/its.sqlite"): never a name itself. */
  readonly source: string;
  /** The names, ids and notes, each list's under the dictionary's own name; a list it keeps none of may be left out. */
  readonly read: () => Partial<Dictionary>;
}

/** A module's guardNames.ts's `guardNames`: given the archive's folder, its part of the dictionary there, or null when it keeps none there. */
export type GuardNames = (archiveDir: string) => GuardNamesPart | null;

/** A module's names that could not be had: the check stops rather than go on without them. `where` is the module's file, or its part's source. */
export class NamesUnreadable extends Error {
  readonly where: string;

  constructor(where: string, message: string) {
    super(message);
    this.where = where;
  }
}

/** A module's part that is there: its source, and its names read and checked. */
export interface FoundNames {
  readonly source: string;
  readonly read: () => Dictionary;
}

/** The folders the modules are in: this checkout's modules/, and the one MODULES_FOLDER_ENV names, besides it. */
export function namesFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const named = env[MODULES_FOLDER_ENV];
  return [...new Set([join(REPO, MODULES_DIR), ...(named ? [resolve(named)] : [])])];
}

/**
 * The folders of the modules kept beside the checkout at `root` whose names `archiveDir` is checked with: those `env`
 * itself names, for every archive, and those the .env.local of a checkout (checkoutsOf) names, for the archive that
 * same file names alone, so one archive is never checked with another's modules in their place.
 */
export function besideFor(archiveDir: string, { root = REPO, env = process.env }: { root?: string; env?: NodeJS.ProcessEnv } = {}): string[] {
  const own = checkoutsOf(root).filter((checkout) => {
    const named = namedArchiveFolder({ root: checkout, env: {} });
    return named !== null && sameFolder(named, archiveDir);
  });
  const exported = env[MODULES_BESIDE_ENV] === undefined ? [] : namedBeside(env, root);
  return [...new Set([...exported, ...own.flatMap((checkout) => namedBeside({}, checkout))])];
}

/**
 * Each module's guardNames.ts in `folders`, in order: a folder that is not there has none, one that cannot be listed is
 * NamesUnreadable, and in each only the folders whose name is a module's id are looked in (a folder that is no id is no
 * module: installed.ts's installedModules). Then that of each module kept beside the checkout (`beside`: each one
 * module's own folder, those the environment names unless given), each file once.
 */
export function namesFiles(folders: readonly string[] = namesFolders(), beside: readonly string[] = namedBeside()): string[] {
  const kept = beside.map((folder) => join(folder, GUARD_NAMES_FILE)).filter((file) => existsSync(file));
  return [...new Set([...filesIn(folders), ...kept])];
}

/** Each module's guardNames.ts in `folders`, each a folder of modules. */
function filesIn(folders: readonly string[]): string[] {
  return folders.flatMap((folder) => {
    let ids: string[];
    try {
      ids = readdirSync(folder).sort();
    } catch (error) {
      if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return [];
      throw new NamesUnreadable(folder, `its modules could not be listed: ${messageOf(error)}`);
    }
    return ids.filter(isModuleId).map((id) => join(folder, id, GUARD_NAMES_FILE)).filter((file) => existsSync(file));
  });
}

/**
 * Whether one of `beside` holds the module `id`: its package.json's own name gives that id (never the place in the list
 * a folder without one is listed under), and it has a names file or says it is a module's.
 */
const heldBeside = (id: string, beside: readonly string[]): boolean =>
  beside.some((folder) => {
    const stated = statedIn(folder);
    return stated?.id === id && (stated.saysModule || existsSync(join(folder, GUARD_NAMES_FILE)));
  });

/**
 * The parts the modules in `folders`, and those kept beside the checkout (`beside`), have in `archiveDir` (namesParts
 * over namesFiles), once every module's data in `archiveDir` is known to be of a module one of them holds;
 * NamesUnreadable for data of one none holds.
 */
export function guardParts(archiveDir: string, folders: readonly string[] = namesFolders(), beside: readonly string[] = besideFor(archiveDir)): FoundNames[] {
  const kept = join(archiveDir, MODULES_FOLDER);
  let ids: string[] = [];
  try {
    ids = readdirSync(kept).filter(isModuleId).sort();
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw new NamesUnreadable(kept, `its modules' folders could not be listed: ${messageOf(error)}`);
  }
  for (const id of ids) {
    const data = join(kept, id);
    if (!statSync(data).isDirectory() || readdirSync(data).length === 0) continue;
    if (folders.some((folder) => hasModuleCode(folder, id) || existsSync(join(folder, id, GUARD_NAMES_FILE))) || heldBeside(id, beside)) continue;
    throw new NamesUnreadable(data, `it holds the data of the ${id} module, which this checkout does not have, so the names it may keep there cannot be read, and the check refuses until it can: name its folder in LIFE_ARCHIVE_MODULES_BESIDE or put it back in modules/, run the check from a checkout that has it, or, if nothing in that data is wanted, take modules/${id} out of the archive's folder`);
  }
  return namesParts(archiveDir, namesFiles(folders, beside));
}

const load = createRequire(import.meta.url);

/** The parts the modules of `files` have in `archiveDir`, in order, unread; NamesUnreadable for a file that is broken or gives nonsense. */
export function namesParts(archiveDir: string, files: readonly string[] = namesFiles()): FoundNames[] {
  return files.flatMap((file): FoundNames[] => {
    let door: unknown;
    try {
      door = (load(file) as Record<string, unknown>).guardNames;
    } catch (error) {
      throw new NamesUnreadable(file, `it could not be loaded: ${messageOf(error)}`);
    }
    if (typeof door !== "function") throw new NamesUnreadable(file, "it has no guardNames function");
    let part: unknown;
    try {
      part = door(archiveDir);
    } catch (error) {
      throw new NamesUnreadable(file, messageOf(error));
    }
    if (part === null) return [];
    if (!isPart(part)) throw new NamesUnreadable(file, "its guardNames gave neither null nor a source and a read");
    const { source, read } = part;
    return [
      {
        source,
        read: () => {
          let names: unknown;
          try {
            names = read();
          } catch (error) {
            throw new NamesUnreadable(source, messageOf(error));
          }
          return checked(names, source);
        },
      },
    ];
  });
}

/** The parts' names read and merged into one dictionary: the parts in order, each list's entries in order, each once. */
export function readNames(parts: readonly FoundNames[]): Dictionary {
  const merged = emptyDictionary();
  for (const part of parts) {
    const names = part.read();
    for (const key of KEYS) (merged[key] as unknown[]).push(...names[key]);
  }
  for (const key of KEYS) (merged[key] as unknown[]) = once(merged[key] as unknown[]);
  return merged;
}

const KEYS = Object.keys(emptyDictionary()) as (keyof Dictionary)[];
/** The lists of ids, each a [platform, id] pair. */
const PAIRS: ReadonlySet<keyof Dictionary> = new Set(["account_ids", "self_account_ids"]);

const isPart = (part: unknown): part is GuardNamesPart =>
  typeof part === "object" && part !== null && typeof (part as GuardNamesPart).source === "string" && (part as GuardNamesPart).source !== "" && typeof (part as GuardNamesPart).read === "function";

const isPair = (entry: unknown) => Array.isArray(entry) && entry.length === 2 && entry.every((value) => typeof value === "string");

/** A part's names as the dictionary's: a plain object of lists under its own names (one left out is none), else NamesUnreadable. */
function checked(names: unknown, source: string): Dictionary {
  const prototype = typeof names === "object" && names !== null ? Object.getPrototypeOf(names) : undefined;
  if (prototype !== Object.prototype && prototype !== null) throw new NamesUnreadable(source, "its names are not an object of lists");
  const dictionary = emptyDictionary();
  for (const [key, list] of Object.entries(names as object)) {
    if (!KEYS.includes(key as keyof Dictionary)) throw new NamesUnreadable(source, `it gives ${JSON.stringify(key)}, which the dictionary has no list of`);
    const pairs = PAIRS.has(key as keyof Dictionary);
    if (!Array.isArray(list) || !list.every(pairs ? isPair : (entry) => typeof entry === "string")) {
      throw new NamesUnreadable(source, `its ${key} is not a list of ${pairs ? "[platform, id] pairs of strings" : "strings"}`);
    }
    (dictionary[key as keyof Dictionary] as unknown[]) = pairs ? list.map((pair: [string, string]) => [pair[0], pair[1]]) : [...list];
  }
  return dictionary;
}

function once<T>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const key = JSON.stringify(item);
    return !seen.has(key) && !!seen.add(key);
  });
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
