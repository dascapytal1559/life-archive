// The demo's live routes (backend.ts) answer the calendar's days as the server does: the same code runs on both sides,
// so what is held here is the page's SQLite (sql.js, through sdk/demo.ts's DemoDatabase) giving the server's code what
// node:sqlite gives it, over a testing data folder whose calendar holds made-up modules' day rows besides (a garden's
// and an orchard's, pushed by hand, so it names no module and holds the same with none installed: npm run
// core-alone); that a wrong question is refused alike on both sides; that the calendar's days leave out a module
// its recorded settings say is off; and that a module its visitor switched off (switches.ts) is out of the settings,
// the tables, the sources, the Modules page and the calendar alike, and its own routes answer 404. Every shipped module's tables, its own routes and friend map's days are
// shipped/viewer/demo/backend.test.ts's.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DemoDatabase, type DemoContext, type LiveRoute } from "../../sdk/demo.ts";
import { CALENDAR_FILE, openCalendar } from "../../server/calendar/db.ts";
import type { CalendarRow } from "../../server/calendar/rows.ts";
import { EventSink } from "../../server/calendar/sink.ts";
import { REPO } from "../../server/dataHome.ts";
import { MODULE_LIST_API, type ModulesAnswer } from "../modulesWire.ts";
import { SOURCES_API, type SourcesAnswer } from "../sourcesWire.ts";
import { KINDS_API, SETTINGS_API, type CalendarDaysAnswer, type KindsAnswer, type PageSettings } from "../wire.ts";
import { consoleRoutes, MODULE_DEMOS } from "./backend.ts";
import { demoSwitches, SWITCHES_KEY } from "./switches.ts";

let scratch: string;
let folder: string;
let SQL: SqlJsStatic;

/** The made-up modules whose day rows the calendar holds besides the testing data's. */
const GARDEN = "garden";
const ORCHARD = "orchard";

/** The made-up rows' day, and the days asked for around it. */
const DAY = "2025-02-03";
const DAYS = "/life-archive/api/calendar/days?from=2025-02-01&to=2025-02-08";

const dayRow = (module: string, kind: string, nativeId: string, people: number[], summary: CalendarRow["summary"]): CalendarRow => ({
  module, origin: "made-up", nativeId, shape: "day", kind, subkind: null, at: Date.parse(`${DAY}T06:00:00+11:00`), atEnd: null, day: DAY, self: true,
  direction: null, size: null, hasContent: false, people, facts: {}, summary,
});

/** What the garden and the orchard pushed for the day: beds watered, by whom, and the trees picked. */
const ROWS: Readonly<Record<string, CalendarRow[]>> = {
  [GARDEN]: [dayRow(GARDEN, "beds_watered", "1", [], { beds: 4 }), dayRow(GARDEN, "watered_with", "2", [1, 2], { beds: 2 })],
  [ORCHARD]: [dayRow(ORCHARD, "trees_picked", "1", [3], { trees: 6 })],
};

/** Every module on, as the recorded settings of a demo of every page say: each installed module's demo, and the made-up two. */
const ALL_ON: Readonly<Record<string, boolean>> = Object.fromEntries([...MODULE_DEMOS.keys(), GARDEN, ORCHARD].map((id) => [id, true]));

/** What else the made-up server recorded, by path: the tables, the sources and the Modules page, a garden's and an orchard's among them. */
const RECORDED: Readonly<Record<string, unknown>> = {
  [KINDS_API]: { kinds: [{ kind: "days" }, { kind: "beds", module: GARDEN }, { kind: "trees", module: ORCHARD }] },
  [SOURCES_API]: { at: 1, rows: [{ connector: "rain", module: GARDEN }, { connector: "picker", module: ORCHARD }] },
  [MODULE_LIST_API]: { attention: "none", problems: [], modules: [GARDEN, ORCHARD].map((id) => ({ id, name: id, state: "on", pending: null, needs: [] })) },
};

/** A context over the made-up folder's databases (node:sqlite's, the server's, or sql.js's, the page's), its recorded settings switching `modules`. */
function contextOf(open: (file: string) => DemoDatabase["sync"], modules: Readonly<Record<string, boolean>>): DemoContext {
  const opened = new Map<string, Promise<DemoDatabase>>();
  const settings: PageSettings = { timeZone: "Australia/Melbourne", locale: "en-AU", mapLanguage: "en", modules, moduleSettings: {} };
  return {
    database: (name) => {
      if (!opened.has(name)) opened.set(name, Promise.resolve({ sync: open(join(folder, name)) } as DemoDatabase));
      return opened.get(name)!;
    },
    recorded: async (path) => (path === SETTINGS_API ? { status: 200, body: settings } : path in RECORDED ? { status: 200, body: RECORDED[path] } : null),
  };
}

interface Side {
  routes: readonly LiveRoute[];
  context: DemoContext;
}

const sideOf = (open: (file: string) => DemoDatabase["sync"], modules: Readonly<Record<string, boolean>>): Side => {
  const context = contextOf(open, modules);
  return { routes: consoleRoutes(context), context };
};
const serverSide = (modules = ALL_ON) => sideOf((file) => new DatabaseSync(file, { readOnly: true }), modules);
const pageSide = (modules = ALL_ON) => sideOf((file) => new DemoDatabase(new SQL.Database(readFileSync(file))).sync, modules);

/** What `side` answers for `path`, as the demo's backend would: its JSON, or the route error it throws. */
async function answer({ routes, context }: Side, path: string): Promise<unknown> {
  const url = new URL(path, "http://demo.invalid");
  const route = routes.find((r) => r.matches(url));
  if (!route) throw new Error(`no live route for ${path}`);
  try {
    return await route.answer(url, context);
  } catch (error) {
    return { thrown: (error as { _tag?: string })._tag ?? String(error), message: (error as Error).message };
  }
}

/** The day rows of `module` in a calendar's days. */
const rowsOf = (days: CalendarDaysAnswer, module: string) => days.days.flatMap((day) => day.rows.filter((row) => row.module === module));

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-test-"));
  folder = join(scratch, "testing");
  // The testing data, as a demo's build copies it: every installed module's databases its demo reads, and the calendar.
  execFileSync(process.execPath, ["--no-warnings", join(REPO, "server", "fixtures", "testing-data.ts"), folder], { stdio: "ignore" });
  // The made-up modules' day rows, pushed as a module pushes them; closed, so the file the page reads holds them.
  const calendar = openCalendar(join(folder, CALENDAR_FILE));
  try {
    const sink = new EventSink(calendar);
    for (const [module, rows] of Object.entries(ROWS)) sink.push(module, rows);
  } finally {
    calendar.close();
  }
  SQL = await initSqlJs();
  // A module's demo that asks for something of its own over the network is answered with nothing, on both sides alike.
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ state: "unset", reason: "the test's" })));
}, 120_000);

afterAll(() => {
  vi.unstubAllGlobals();
  rmSync(scratch, { recursive: true, force: true });
});

describe("the demo's live routes", () => {
  it("answer the calendar's days as the server's SQLite does, a made-up module's day rows and people among them, and refuse a wrong question alike", async () => {
    const server = serverSide();
    const page = pageSide();
    const wrong = ["/life-archive/api/nothing/rows", "/life-archive/api/calendar/days?from=x", "/life-archive/api/calendar/days?from=2025-02-08&to=2025-02-01"];
    const refused: string[] = [];
    for (const path of [DAYS, ...wrong]) {
      const theirs = await answer(server, path);
      expect(await answer(page, path), path).toEqual(theirs);
      if (typeof theirs === "object" && theirs !== null && "thrown" in theirs) refused.push(path);
    }
    // Every question asked is answered, but the wrong ones, which both refuse alike.
    expect(refused).toEqual(wrong);
    const days = (await answer(page, DAYS)) as CalendarDaysAnswer;
    expect(rowsOf(days, GARDEN)).toEqual([
      { module: GARDEN, kind: "beds_watered", people: [], summary: { beds: 4 } },
      { module: GARDEN, kind: "watered_with", people: [1, 2], summary: { beds: 2 } },
    ]);
    // A module with no demo of its own names nobody: its people are called by their numbers.
    expect(days.people[GARDEN]).toEqual({ 1: "Person 1", 2: "Person 2" });
  }, 120_000);

  it("leave out of the calendar's days every module its recorded settings say is off", async () => {
    const on = (await answer(pageSide(), DAYS)) as CalendarDaysAnswer;
    expect(rowsOf(on, GARDEN).length).toBeGreaterThan(0);
    expect(Object.keys(on.people[GARDEN] ?? {}).length).toBeGreaterThan(0);
    const modules = { ...ALL_ON, [GARDEN]: false };
    const off = (await answer(pageSide(modules), DAYS)) as CalendarDaysAnswer;
    expect(rowsOf(off, GARDEN), JSON.stringify(modules)).toEqual([]);
    expect(off.people[GARDEN]).toBeUndefined();
    expect(off.hidden[GARDEN]).toBeUndefined();
    // Another module, on, keeps its own.
    expect(rowsOf(off, ORCHARD)).toEqual(rowsOf(on, ORCHARD));
    expect(rowsOf(off, ORCHARD).length).toBe(1);
  }, 120_000);

  it("answer as a server with the modules on that the visitor left on: one they switched off is out of every answer and the calendar", async () => {
    const kept = new Map([[SWITCHES_KEY, JSON.stringify({ [GARDEN]: false })]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: () => {}, removeItem: () => {} });
    try {
      const side = pageSide();
      const settings = (await answer(side, SETTINGS_API)) as PageSettings;
      expect(settings.modules[GARDEN]).toBe(false);
      expect(settings.modules[ORCHARD]).toBe(true);
      expect(((await answer(side, KINDS_API)) as KindsAnswer).kinds.map(({ kind }) => kind)).toEqual(["days", "trees"]);
      expect(((await answer(side, SOURCES_API)) as SourcesAnswer).rows.map(({ connector }) => connector)).toEqual(["picker"]);
      expect(((await answer(side, MODULE_LIST_API)) as ModulesAnswer).modules.map(({ id, state }) => [id, state])).toEqual([
        [GARDEN, "off"],
        [ORCHARD, "on"],
      ]);
      expect(demoSwitches().find(({ id }) => id === GARDEN)).toEqual({ id: GARDEN, name: GARDEN, on: false });
      const days = (await answer(side, DAYS)) as CalendarDaysAnswer;
      expect(rowsOf(days, GARDEN)).toEqual([]);
      expect(rowsOf(days, ORCHARD).length).toBe(1);
      // Its own routes answer nothing, live or recorded, as the server answers a module switched off; one on is left to them.
      expect(await answer(side, "/life-archive/api/m/garden/beds")).toEqual({ thrown: "NotFoundError", message: "no module garden answers here" });
      expect(await answer(side, "/life-archive/api/m/orchard/trees")).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ state: "unset", reason: "the test's" })));
    }
  }, 120_000);
});
