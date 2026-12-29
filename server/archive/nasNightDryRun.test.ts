// The NAS backup's dry run (nasNight.ts's modulesNightly with `dryRun`) writes nothing in the archive's folder, a
// module's database included: on a made-up module whose nightly work counts its beds, no modules/ folder is made for
// one with no database yet, its nightly work reading a new copy in memory; one whose database is behind or ahead of
// this code's schema is said and skipped, never counted from a new copy in its place. Made-up data in a temporary
// folder.

import { existsSync, mkdirSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AnyModuleDefinition, ModuleDatabase } from "../../sdk/server.ts";
import { modulesNightly } from "./nasNight.ts";

const BEDS: ModuleDatabase = {
  file: "beds.sqlite",
  migrations: ["CREATE TABLE bed (id INTEGER PRIMARY KEY, name TEXT NOT NULL)"],
};

let dir: string;
let folder: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-nas-dry-run-"));
  folder = join(dir, "archive");
  await mkdir(folder);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("the NAS backup's dry run", () => {
  it("opens no module's database for real: no modules/ folder, its nightly work reading a new copy", async () => {
    const counted: number[] = [];
    const definition = {
      id: "beds",
      database: BEDS,
      nightly: ({ db }: { db: DatabaseSync }) => Effect.sync(() => counted.push((db.prepare("SELECT count(*) AS n FROM bed").get() as { n: number }).n)),
    } as unknown as AnyModuleDefinition;
    const modules = { on: [{ id: "beds", folder: join(dir, "checkout", "beds"), mark: null, lines: {}, definition }], off: [], broken: [] };
    const lines: string[] = [];
    const night = await Effect.runPromise(modulesNightly(folder, modules, { log: (line) => lines.push(line), dryRun: true }));
    expect(night).toEqual({ failed: false, without: [] });
    expect(lines).toEqual([]);
    expect(counted).toEqual([0]);
    expect(existsSync(join(folder, "modules"))).toBe(false);
  });

  it("says a module whose database is behind this code's schema, and skips it, rather than count a new copy in its place", async () => {
    const file = join(folder, "modules", "beds", BEDS.file);
    mkdirSync(join(folder, "modules", "beds"), { recursive: true });
    const old = new DatabaseSync(file);
    old.exec(`${BEDS.migrations[0]}; INSERT INTO bed (name) VALUES ('thyme'); PRAGMA user_version = 1`);
    old.close();
    const counted: number[] = [];
    const definition = {
      id: "beds",
      database: { ...BEDS, migrations: [...BEDS.migrations, "ALTER TABLE bed ADD COLUMN sown TEXT"] },
      nightly: ({ db }: { db: DatabaseSync }) => Effect.sync(() => counted.push((db.prepare("SELECT count(*) AS n FROM bed").get() as { n: number }).n)),
    } as unknown as AnyModuleDefinition;
    const modules = { on: [{ id: "beds", folder: join(dir, "checkout", "beds"), mark: null, lines: {}, definition }], off: [], broken: [] };
    const lines: string[] = [];
    const night = await Effect.runPromise(modulesNightly(folder, modules, { log: (line) => lines.push(line), dryRun: true }));
    expect(night).toEqual({ failed: true, without: ["beds"] });
    expect(counted).toEqual([]);
    expect(lines).toEqual([expect.stringMatching(/^ERROR beds's nightly work: .*at schema version 1, behind this code's 2/)]);
    const after = new DatabaseSync(file, { readOnly: true });
    expect([(after.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, (after.prepare("SELECT count(*) AS n FROM bed").get() as { n: number }).n]).toEqual([1, 1]);
    after.close();
  });

  it("says a module whose database is newer than this code knows, and skips it, as the night itself would", async () => {
    const file = join(folder, "modules", "beds", BEDS.file);
    mkdirSync(join(folder, "modules", "beds"), { recursive: true });
    const newer = new DatabaseSync(file);
    newer.exec(`${BEDS.migrations[0]}; ALTER TABLE bed ADD COLUMN sown TEXT; INSERT INTO bed (name) VALUES ('thyme'); PRAGMA user_version = 2`);
    newer.close();
    const counted: number[] = [];
    const definition = {
      id: "beds",
      database: BEDS,
      nightly: ({ db }: { db: DatabaseSync }) => Effect.sync(() => counted.push((db.prepare("SELECT count(*) AS n FROM bed").get() as { n: number }).n)),
    } as unknown as AnyModuleDefinition;
    const modules = { on: [{ id: "beds", folder: join(dir, "checkout", "beds"), mark: null, lines: {}, definition }], off: [], broken: [] };
    const lines: string[] = [];
    const night = await Effect.runPromise(modulesNightly(folder, modules, { log: (line) => lines.push(line), dryRun: true }));
    expect(night).toEqual({ failed: true, without: ["beds"] });
    expect(counted).toEqual([]);
    expect(lines).toEqual([expect.stringMatching(/^ERROR beds's nightly work: .*at schema version 2, newer than this code knows \(1\)/)]);
  });
});
