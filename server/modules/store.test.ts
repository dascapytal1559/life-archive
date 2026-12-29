// A module's database as the core opens it (store.ts), on a made-up module's: every step of its migrations still to run
// in one transaction, so a step that fails leaves the schema and its version exactly as they were before the open (and
// the code before, put back, finds what it knows), the module broken at its database saying which step failed; with the
// step mended, the next open runs them all. A dry run's open writes nothing in the archive's folder: no modules/
// folder, a new copy in memory where there is no database yet, and the database itself read once it is there.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AnyModuleDefinition, ModuleDatabase } from "../../sdk/server.ts";
import { moduleDatabaseFile, openModuleDatabase, openModuleDatabaseForDryRun, openModuleStores } from "./store.ts";

const FIRST = "CREATE TABLE bed (id INTEGER PRIMARY KEY, name TEXT NOT NULL)";
const SECOND_BROKEN = "CREATE TABLE plant (id INTEGER PRIMARY KEY, bed INTEGER REFERENCES bed (id)); THIS IS NOT SQL";
const SECOND = "CREATE TABLE plant (id INTEGER PRIMARY KEY, bed INTEGER REFERENCES bed (id))";
const THIRD = "ALTER TABLE plant ADD COLUMN sown TEXT";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-store-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** The schema version and the tables of the database at `file`, read on a connection of its own. */
function schemaOf(file: string): { version: number; tables: string[] } {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>).map((t) => t.name);
    return { version, tables };
  } finally {
    db.close();
  }
}

describe("a module's migrations", () => {
  it("run in one transaction: a step that fails leaves the version and the tables as they were, and the mended steps all run on the next open", () => {
    const file = join(dir, "modules", "beds", "beds.sqlite");
    const broken: ModuleDatabase = { file: "beds.sqlite", migrations: [FIRST, SECOND_BROKEN, THIRD] };
    expect(() => openModuleDatabase(file, broken)).toThrow(/^its migration 2 of 3 failed, and every step this open ran was undone with it, so it is still at schema version 0: .*syntax error/);
    expect(schemaOf(file)).toEqual({ version: 0, tables: ["meta"] });

    const mended: ModuleDatabase = { file: "beds.sqlite", migrations: [FIRST, SECOND, THIRD] };
    openModuleDatabase(file, mended).db.close();
    expect(schemaOf(file)).toEqual({ version: 3, tables: ["bed", "meta", "plant"] });
  });

  it("keep a database part-way up as it was too: only the steps still to run are run, together", () => {
    const file = join(dir, "beds.sqlite");
    openModuleDatabase(file, { file: "beds.sqlite", migrations: [FIRST] }).db.close();
    expect(() => openModuleDatabase(file, { file: "beds.sqlite", migrations: [FIRST, SECOND, `${THIRD}; NOT SQL EITHER`] })).toThrow(/^its migration 3 of 3 failed, .* still at schema version 1: /);
    expect(schemaOf(file)).toEqual({ version: 1, tables: ["bed", "meta"] });
  });

  it("break the module at its database, saying which step, and open nothing of it", async () => {
    const folder = join(dir, "archive");
    const definition = { id: "beds", database: { file: "beds.sqlite", migrations: [FIRST, SECOND_BROKEN] } } as AnyModuleDefinition;
    await mkdir(folder);
    const stores = openModuleStores({ on: [{ id: "beds", folder: join(dir, "checkout", "beds"), mark: null, lines: {}, definition }], off: [], broken: [] }, folder);
    expect(stores.on).toEqual([]);
    expect(stores.broken).toEqual([{ id: "beds", folder: join(dir, "checkout", "beds"), stage: "database", problem: expect.stringMatching(/beds\.sqlite could not be opened: its migration 2 of 2 failed/), paths: [] }]);
  });
});

/** A made-up module's beds. */
const BEDS: ModuleDatabase = { file: "beds.sqlite", migrations: [FIRST] };

describe("a dry run's open", () => {
  it("writes nothing, reading a new copy in memory where there is no database, and the database itself once it is there", async () => {
    const folder = join(dir, "archive");
    await mkdir(folder);
    const modules = { on: [{ id: "beds", folder: join(dir, "checkout", "beds"), mark: null, lines: {}, definition: { id: "beds", database: BEDS } as AnyModuleDefinition }], off: [], broken: [] };
    const dry = openModuleStores(modules, folder, { dryRun: true });
    try {
      expect(dry.broken).toEqual([]);
      expect(dry.on[0]!.db!.prepare("SELECT count(*) AS n FROM bed").get()).toEqual({ n: 0 });
    } finally {
      dry.on[0]!.db!.close();
    }
    expect(existsSync(join(folder, "modules"))).toBe(false);

    const file = moduleDatabaseFile(folder, "beds", BEDS);
    const { db } = openModuleDatabase(file, BEDS);
    db.exec("INSERT INTO bed (name) VALUES ('mint')");
    db.close();
    const read = openModuleDatabaseForDryRun(file, BEDS);
    expect(read.prepare("SELECT name FROM bed").all()).toEqual([{ name: "mint" }]);
    read.close();
  });
});
