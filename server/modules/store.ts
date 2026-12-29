// A module's database, which the core opens for it (sdk/server.ts's ModuleDatabase; docs/modules.md): one SQLite file in
// modules/<id>/ of the archive's folder, in WAL mode, its schema brought up to date by the module's own migrations
// (user_version counting them; every step still to run in one transaction, so one that fails leaves the schema and its
// version exactly as they were, and the code before it, put back, finds what it knows), and a `meta` table of the core's beside them,
// which the module may read too (getMeta). Opened before the archive (server/serverLayer.ts's
// ModuleStores; the CLI and the testing data open them the same way), and closed after it.
//
// A dry run (openModuleStores' `dryRun`: the NAS backup's) writes nothing in the archive's folder, no folder made and no
// schema brought up: each database read-only when it is there and up to date, else a copy in memory made as a first
// open would make it (openModuleDatabaseForDryRun). One that is there but behind this code's schema cannot be opened so: a new copy would show a first open, not tonight's run on its rows, so
// the module is said to be behind and skipped, as broken, until a real open brings it up to date.
//
// A module whose database cannot be opened or migrated is broken, not an error: listed, said so and skipped, as one
// whose module.ts cannot be loaded is (loader.ts). So is every module with a database while the archive's folder is
// missing: only modules/<id>/ is made, under a folder that is there, as a folder made here would let a new archive
// stand in for the real one, moved or not yet in place (server/archive/index.ts's OpenArchive).

import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ModuleDatabase } from "../../sdk/server.ts";
import { readOnlyAddress, schemaVersion, transaction } from "../archive/db.ts";
import { MODULES_FOLDER } from "../dataHome.ts";
import type { BrokenModule, LoadedModule, Modules } from "./loader.ts";

export { MODULES_FOLDER };

/** A module loaded, with its database open when it declares one. */
export interface ModuleStore extends LoadedModule {
  readonly db: DatabaseSync | null;
}

/** The modules with their stores: those on with their databases open, those switched off, and those broken (by their code or their database). */
export interface ModuleStores extends Modules {
  readonly on: readonly ModuleStore[];
}

/** A module's own folder in the archive's folder `folder`. */
export const moduleFolder = (folder: string, id: string): string => join(folder, MODULES_FOLDER, id);

/** The file a module's database is kept in. */
export const moduleDatabaseFile = (folder: string, id: string, database: ModuleDatabase): string => join(moduleFolder(folder, id), database.file);

/**
 * Opens (creating if need be) a module's database at `file` and brings its schema up to date. `folder` is the archive's
 * folder, which a database with its own runner (`open`) is given.
 */
export function openModuleDatabase(file: string, database: ModuleDatabase, { folder = dirname(file) }: { folder?: string } = {}): { db: DatabaseSync } {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  // A database whose schema its own runner brings up (friend map's archive): opened by it.
  if (database.open) return { db: database.open(file, folder) };
  const db = new DatabaseSync(file, { timeout: 10_000 });
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID");
    const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    if (version > database.migrations.length) throw new Error(`${file} is at schema version ${version}, newer than this code knows (${database.migrations.length})`);
    // Every pending step in one transaction: a step that fails rolls back those before it with it.
    if (version < database.migrations.length) {
      transaction(db, () => {
        // Read again under the write lock: another process (the server and an archive command opening it at once) may
        // have run these steps while this one waited for the lock, and running one twice fails (a table dropped again).
        const from = schemaVersion(db);
        if (from > database.migrations.length) throw new Error(`${file} is at schema version ${from}, newer than this code knows (${database.migrations.length})`);
        for (let next = from; next < database.migrations.length; next++) {
          try {
            db.exec(database.migrations[next]!);
          } catch (error) {
            throw new Error(`its migration ${next + 1} of ${database.migrations.length} failed, and every step this open ran was undone with it, so it is still at schema version ${from}: ${(error as Error).message}`);
          }
        }
        db.exec(`PRAGMA user_version = ${database.migrations.length}`);
      });
    }
    return { db };
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * A module's database at `file` for a dry run, which writes nothing (see the top): the file read-only when it is there
 * and, unless its own runner opens it, at this code's schema; else, with no file, a copy in memory, made as
 * `openModuleDatabase` with `options` would make it. Throws for a file behind this code's schema.
 */
export function openModuleDatabaseForDryRun(file: string, database: ModuleDatabase, options: { folder?: string } = {}): DatabaseSync {
  if (existsSync(file)) {
    const read = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
    let version: number;
    try {
      if (database.open) return read;
      version = schemaVersion(read);
      if (version > database.migrations.length) throw new Error(`${file} is at schema version ${version}, newer than this code knows (${database.migrations.length})`);
      if (version === database.migrations.length) return read;
    } catch (error) {
      read.close();
      throw error;
    }
    read.close();
    throw new Error(`${file} is at schema version ${version}, behind this code's ${database.migrations.length}, and a dry run brings nothing up to date, so it cannot say what a run on its rows would do: the server's next start brings it up to date, then run this again`);
  }
  return openModuleDatabase(":memory:", database, options).db;
}

/**
 * Opens the database of each loaded module that declares one, in the archive's folder `folder`: a module whose database cannot be opened is broken, as is each that has one while `folder`
 * is missing, which is never made here. With `dryRun`, each as openModuleDatabaseForDryRun opens it, writing nothing.
 */
export function openModuleStores(modules: Modules, folder: string, { dryRun = false }: { dryRun?: boolean } = {}): ModuleStores {
  const on: ModuleStore[] = [];
  const broken: BrokenModule[] = [...modules.broken];
  for (const module of modules.on) {
    const { database } = module.definition;
    if (!database) {
      on.push({ ...module, db: null });
      continue;
    }
    if (!existsSync(folder)) {
      broken.push({ id: module.id, folder: module.folder, stage: "database", problem: `there is no archive's folder at ${folder}`, paths: modulePaths(module.definition) });
      continue;
    }
    const file = moduleDatabaseFile(folder, module.id, database);
    try {
      on.push({ ...module, db: dryRun ? openModuleDatabaseForDryRun(file, database, { folder }) : openModuleDatabase(file, database, { folder }).db });
    } catch (error) {
      broken.push({ id: module.id, folder: module.folder, stage: "database", problem: `its database ${file} could not be opened: ${(error as Error).message}`, paths: modulePaths(module.definition) });
    }
  }
  return { on, off: modules.off, broken: broken.sort((a, b) => a.id.localeCompare(b.id)) };
}

/** The paths outside MODULES_API a loaded module answers: its route's `mounts` and its page's path; answered 503 while it is broken after it loaded. */
export function modulePaths(definition: LoadedModule["definition"]): string[] {
  return [...(definition.routes ? (definition.mounts ?? []) : []), ...(definition.page ? [definition.page.path] : [])];
}

/** Closes every open database of `stores`. */
export function closeModuleStores(stores: ModuleStores): void {
  for (const store of stores.on) store.db?.close();
}

/** No modules at all: for an archive opened by code that loads none (most tests). */
export const NO_MODULES: ModuleStores = { on: [], off: [], broken: [] };
