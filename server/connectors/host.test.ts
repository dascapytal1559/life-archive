// The connectors' host with every connector a module's (host.ts): on the made-up module's rain gauge
// (server/fixtures/garden/rain.ts), a connector that keeps copies of its source's files and writes a kind of event of
// the garden's own (`rain-reading`, declared with its check in readings.ts). An import keeps its runs in the module's
// database and none in the core's; its copies go to the module's folder for them (modules/<id>/copies, or the folder the
// module's `copies` names at that run), its platform's under it, and a dry run's to a folder of its own, removed after;
// a spool is named by its ledger, and one no running import holds is cleared, never one an import in another process
// may be writing, whatever its name. The garden's readings go
// through the host, history and live, checked by the garden's check, refused with its words when they fail it and as
// of an unknown kind when the garden declares none; a live run's record holds every count its batches' apply answered;
// a dry run says them as the import command says any module's. No import writes into a testing folder; a dry run reads there.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dryRunImport, testingLifeArchive, type TestingLifeArchive } from "../../sdk/testing.ts";
import { GARDEN, gardenInheritedEnv, installGarden, RAIN, RAIN_READING, RAIN_UNREAD } from "../fixtures/garden.ts";
import garden from "../fixtures/garden/module.ts";
import type { RainReading } from "../fixtures/garden/rain.ts";
import { GARDEN_CONNECTORS } from "../fixtures/garden/readings.ts";
import type { ModuleConnectors } from "../../sdk/server.ts";
import { TESTING_MARK } from "../dataHome.ts";
import type { LoadedModule } from "../modules/loader.ts";
import { emptyCounts, type ImportCounts } from "./counts.ts";

/** The gauge's file: two made-up readings at two beds, and a line that is none. */
const RAIN_FILE = "2026-11-11T07:00+11:00 2.5 mm herb bed\n2026-11-11T07:00+11:00 3 mm fern bed\nthe gauge was cleaned\n";

let dir: string;
let data: string;
let source: string;
let life: TestingLifeArchive | null;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-host-"));
  data = join(dir, "data");
  source = join(dir, "rain.txt");
  await writeFile(source, RAIN_FILE);
  await mkdir(join(data, "connectors"), { recursive: true });
  await writeFile(join(data, "connectors", `${RAIN}.json`), JSON.stringify({ enabled: true }));
  life = null;
});

afterEach(async () => {
  await life?.archive.host.stopLive();
  life?.close();
  await rm(dir, { recursive: true, force: true });
});

type Rows = { prepare: (sql: string) => { all: () => unknown[] } };
const sources = (db: Rows) => db.prepare("SELECT connector, status FROM source").all().map((row) => ({ ...(row as object) }));
const readings = (db: Rows) => db.prepare("SELECT bed, at, mm FROM rain_reading ORDER BY bed").all().map((row) => ({ ...(row as object) }));
const AT = Date.parse("2026-11-11T07:00+11:00");

describe("the connectors' host", () => {
  it("keeps a module's connector's runs in the module's database, and its copies in the module's folder for them", async () => {
    life = await testingLifeArchive(data, garden);
    await life.archive.importHistory(RAIN, [source]);
    expect(await readFile(join(data, "modules", GARDEN, "copies", "garden", "rain.txt"), "utf8")).toBe(RAIN_FILE);
    expect(sources(life.module.db as never)).toEqual([{ connector: RAIN, status: "ok" }]);
    // The core keeps no connector's runs of its own: it has no table for them.
    expect(life.archive.coreDb.prepare("SELECT name FROM sqlite_master WHERE name = 'source'").all()).toEqual([]);
    expect((await life.archive.host.statuses()).map((s) => [s.id, s.status])).toEqual([[RAIN, "idle"]]);
  });

  it("gives a connector the folder its module names for copies, asked afresh at each run", async () => {
    // A module may name another folder by then (its settings changed): the next run goes to where it is then.
    let where = "rain-copies";
    life = await testingLifeArchive(data, { ...garden, connectors: { ...garden.connectors!, copies: (folder) => join(folder, "modules", GARDEN, where) } });
    await life.archive.importHistory(RAIN, [source]);
    expect(existsSync(join(data, "modules", GARDEN, "rain-copies", "garden", "rain.txt"))).toBe(true);
    expect(existsSync(join(data, "modules", GARDEN, "copies"))).toBe(false);
    where = "moved-copies";
    await life.archive.importHistory(RAIN, [source]);
    expect(existsSync(join(data, "modules", GARDEN, "moved-copies", "garden", "rain.txt"))).toBe(true);
  });

  it("names a spool by its ledger, and clears one no running import holds, never one another process's import may be writing", async () => {
    life = await testingLifeArchive(data, garden);
    const spool = join(data, "archive", ".spool");
    await mkdir(spool, { recursive: true });
    const db = life.module.db as unknown as { prepare: (sql: string) => { run: (...values: unknown[]) => { lastInsertRowid: number | bigint } } };
    const running = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('garden', ?, 'app-db', 'x', ?, 'running')").run(RAIN, Date.now()).lastInsertRowid);
    // In use elsewhere, as this process cannot read their records: the core's own from before every connector was a
    // module's (an older server's import under way as this one starts), and one of a module off in this process.
    const elsewhere = ["7.jsonl", "notebook-3.jsonl"];
    const old = ["8.jsonl", "notebook-4.jsonl"];
    const gone = ["garden-99.jsonl", "garden-99.unheld.jsonl", ...old];
    const kept = [`garden-${running}.jsonl`, `garden-${running}.unheld.jsonl`, ...elsewhere];
    for (const name of [...gone, ...kept]) await writeFile(join(spool, name), "");
    // Not written for over a day: no import is under way that long.
    const dayAgo = new Date(Date.now() - 25 * 60 * 60_000);
    for (const name of old) await utimes(join(spool, name), dayAgo, dayAgo);
    await life.archive.importHistory(RAIN, [source]);
    // Its own files went with it.
    expect((await readdir(spool)).sort()).toEqual(kept.sort());
  });

  // A Messages import that read its whole history under the lock kept the live bridges from writing for minutes (31 December 2026).
  it("hands a module's apply only the events its database does not hold, asked while others can still write, and counts the rest", async () => {
    const handed: string[][] = [];
    let other: DatabaseSync | null = null;
    const connectors: ModuleConnectors<RainReading> = {
      ...GARDEN_CONNECTORS,
      alreadyHeld: (db) => {
        const counts = emptyCounts();
        const same = db.prepare("SELECT 1 FROM rain_reading WHERE bed = ? AND at = ? AND mm = ?");
        return {
          counts,
          holds: (event) => {
            // Another connection's write, which waits for no lock: refused at once if the import held it.
            other?.exec("BEGIN IMMEDIATE; COMMIT");
            if (event.kind !== RAIN_READING || !same.get(event.bed, event.at, event.mm)) return false;
            (counts.events[RAIN_READING] ??= { added: 0, updated: 0, unchanged: 0 }).unchanged++;
            return true;
          },
        };
      },
      apply: (events, db, source) => {
        const all = [...events];
        handed.push(all.map((event) => (event.kind === RAIN_READING ? event.bed : event.kind)));
        return GARDEN_CONNECTORS.apply(all, db, source);
      },
    };
    life = await testingLifeArchive(data, { ...garden, connectors });
    await life.archive.importHistory(RAIN, [source]);
    const { file } = life.module.db!.prepare("PRAGMA database_list").get() as { file: string };
    other = new DatabaseSync(file, { timeout: 0 });
    try {
      await writeFile(source, RAIN_FILE.replace("3 mm", "3.5 mm"));
      const { counts } = await life.archive.importHistory(RAIN, [source]);
      expect(handed).toEqual([["herb bed", "fern bed", "tally"], ["fern bed", "tally"]]);
      expect(counts).toEqual({ events: { [RAIN_READING]: { added: 0, updated: 1, unchanged: 1 } }, tallies: { [RAIN_UNREAD]: 1 } });
      expect(readings(life.module.db as never)).toEqual([{ bed: "fern bed", at: AT, mm: 3.5 }, { bed: "herb bed", at: AT, mm: 2.5 }]);
    } finally {
      other.close();
    }
  });

  it("refuses every import into a testing folder, writing nothing, while a dry run there still reads", async () => {
    await writeFile(join(data, TESTING_MARK), "{}\n");
    life = await testingLifeArchive(data, garden);
    await expect(life.archive.importHistory(RAIN, [source])).rejects.toThrow(/is a testing folder .* and no import writes into one/);
    expect(sources(life.module.db as never)).toEqual([]);
    expect(existsSync(join(data, "modules", GARDEN, "copies"))).toBe(false);
    const modules = { on: [{ id: GARDEN, folder: dir, definition: garden } as LoadedModule], off: [], broken: [] };
    expect((await dryRunImport(data, RAIN, [source], {}, modules)).counts.events).toEqual({ [RAIN_READING]: { added: 2, updated: 0, unchanged: 0 } });
  });

  it("keeps a dry run's copies in a folder of its own, removed after, and writes nothing of the module's", async () => {
    const modules = { on: [{ id: GARDEN, folder: dir, definition: garden } as LoadedModule], off: [], broken: [] };
    const result = await dryRunImport(data, RAIN, [source], {}, modules);
    expect(result.counts.events).toEqual({ [RAIN_READING]: { added: 2, updated: 0, unchanged: 0 } });
    expect(existsSync(join(data, "modules", GARDEN, "copies"))).toBe(false);
    expect(existsSync(join(data, "archive", `.dry-run-${process.pid}`))).toBe(false);
  });
});

describe("a kind of event of a module's own", () => {
  it("is imported through the host, checked by the module's check, kept by its apply and counted under its kind in the import's record", async () => {
    life = await testingLifeArchive(data, garden);
    const first = await life.archive.importHistory(RAIN, [source]);
    expect(first.counts.events).toEqual({ [RAIN_READING]: { added: 2, updated: 0, unchanged: 0 } });
    expect(first.counts.tallies).toEqual({ [RAIN_UNREAD]: 1 });
    expect(readings(life.module.db as never)).toEqual([{ bed: "fern bed", at: AT, mm: 3 }, { bed: "herb bed", at: AT, mm: 2.5 }]);
    // The record the import keeps holds the same counts.
    const kept = (life.module.db as unknown as { prepare: (sql: string) => { get: () => { counts_json: string } } }).prepare("SELECT counts_json FROM source").get();
    expect((JSON.parse(kept.counts_json) as ImportCounts).events).toEqual(first.counts.events);
    // Again, with one reading put right: the other is left as it was.
    await writeFile(source, RAIN_FILE.replace("3 mm", "3.5 mm"));
    expect((await life.archive.importHistory(RAIN, [source])).counts.events).toEqual({ [RAIN_READING]: { added: 0, updated: 1, unchanged: 1 } });
    expect(readings(life.module.db as never)).toEqual([{ bed: "fern bed", at: AT, mm: 3.5 }, { bed: "herb bed", at: AT, mm: 2.5 }]);
    expect(life.module.definition.connectors!.brought(life.module.db as never)).toEqual([{ connector: RAIN, kind: RAIN_READING, count: 2 }]);
  });

  it("refuses an event that fails the module's check with its words, keeping nothing of the import", async () => {
    life = await testingLifeArchive(data, garden);
    await writeFile(source, `${RAIN_FILE}2026-11-12T07:00+11:00 -1 mm herb bed\n`);
    await expect(life.archive.importHistory(RAIN, [source])).rejects.toThrow(`${RAIN}: it wrote an invalid event on line 3: (${RAIN_READING}) mm must be millimetres of rain, 0 or more`);
    expect(readings(life.module.db as never)).toEqual([]);
    expect(sources(life.module.db as never)).toEqual([{ connector: RAIN, status: "failed" }]);
  });

  it("refuses one of a kind the module did not declare, as any kind neither the envelope's nor its module's", async () => {
    life = await testingLifeArchive(data, { ...garden, connectors: { ...garden.connectors!, kinds: {} } });
    await expect(life.archive.importHistory(RAIN, [source])).rejects.toThrow(`${RAIN}: it wrote an invalid event on line 1: has an unknown kind`);
    expect(readings(life.module.db as never)).toEqual([]);
  });

  it("is taken by the live runner, a batch at its checkpoint, the module's apply keeping it", async () => {
    await writeFile(join(data, "connectors", `${RAIN}.json`), JSON.stringify({ enabled: true, source }));
    life = await testingLifeArchive(data, garden);
    const batches: ImportCounts[] = [];
    life.archive.host.startLive({ checkEveryMs: 50, onBatch: (counts) => batches.push(counts) });
    const db = life.module.db as never;
    for (let waited = 0; readings(db).length < 2 && waited < 20_000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(readings(db)).toEqual([{ bed: "fern bed", at: AT, mm: 3 }, { bed: "herb bed", at: AT, mm: 2.5 }]);
    expect(batches.map((counts) => counts.events)).toEqual([{ [RAIN_READING]: { added: 2, updated: 0, unchanged: 0 } }]);
    const state = (life.module.db as unknown as { prepare: (sql: string) => { get: () => { cursor_json: string } } }).prepare("SELECT cursor_json FROM connector_state").get();
    expect(JSON.parse(state.cursor_json)).toEqual({ lines: 3 });
  });

  it("is in a live run's record, which holds every count its batches' apply answered, added up, the module's own beside the core's", async () => {
    await writeFile(join(data, "connectors", `${RAIN}.json`), JSON.stringify({ enabled: true, source }));
    // The garden, counting a group of its own besides: how many readings each bed had, as a module counts what it likes.
    const apply: NonNullable<typeof garden.connectors>["apply"] = (events, db, source) => {
      const applied = garden.connectors!.apply(events, db, source);
      return { ...applied, counts: { beds: { "fern bed": 1, "herb bed": 1 }, ...applied.counts } };
    };
    life = await testingLifeArchive(data, { ...garden, connectors: { ...garden.connectors!, apply } });
    life.archive.host.startLive({ checkEveryMs: 50 });
    const db = life.module.db as unknown as { prepare: (sql: string) => { get: () => { counts_json: string | null } | undefined } };
    const kept = () => db.prepare("SELECT counts_json FROM source WHERE kind = 'live'").get()?.counts_json ?? null;
    for (let waited = 0; kept() === null && waited < 20_000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(JSON.parse(kept()!)).toEqual({
      beds: { "fern bed": 1, "herb bed": 1 },
      events: { [RAIN_READING]: { added: 2, updated: 0, unchanged: 0 } },
      tallies: { [RAIN_UNREAD]: 1 },
    });
  });

  it("is said by an import's dry run as the import command says any module's events, and the archive is only read", async () => {
    const modules = join(dir, "checkout-modules");
    await installGarden(modules);
    const script = fileURLToPath(new URL("../archive/cli.ts", import.meta.url));
    const env = { ...process.env, ...gardenInheritedEnv(modules) };
    const { stdout } = await promisify(execFile)(process.execPath, ["--no-warnings", script, "import", RAIN, source, "--dry-run", "--data", data], { env });
    expect(stdout).toContain(`Events, ${RAIN_READING}: 2 new, 0 changed, 0 already had.`);
    expect(stdout).toContain(`  ${RAIN_UNREAD}: 1`);
    expect(existsSync(join(data, "modules", GARDEN))).toBe(false);
  });
});
