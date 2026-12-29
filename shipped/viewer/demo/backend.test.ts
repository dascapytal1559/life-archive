// The demo's live routes (backend.ts) with the modules this repository ships, every one's demo.ts in: they answer as
// the server does, the same code running on both sides, so what is held here is the page's SQLite (sql.js, through
// sdk/demo.ts's DemoDatabase) giving the server's code what node:sqlite gives it, over the testing data's crowd (its
// last three months: every table has rows and Messages has pages of them, without the long history), for every
// shipped module's table's rows (each sort, a page down), filters, charts (each grain, measure and split) and
// drawers, the calendar's days, the chat a Messages row opens and the Inspirations page's reads (each module's
// tables and routes, found by its place). And that the demo's tables are the modules' own, and its calendar leaves
// out friend map's day rows when its recorded settings say it is off or do not name it. (The AI usage module's page,
// AI usage, is held beside it, modules/ai-usage/demo.test.ts.) The routes over made-up modules' day rows are the
// core's viewer/demo/backend.test.ts's. A private module installed beside them (one .gitignore does not name) is its
// owner's, not the repository's: its tables are not judged here, as the other tests of the repository as shipped
// leave it out, and a shipped module this checkout lacks (a copy of the core alone) is skipped.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { afterAll, describe, expect, it, vi } from "vitest";
import { DemoDatabase, type DemoContext, type LiveRoute } from "../../../sdk/demo.ts";
import { REPO } from "../../../server/dataHome.ts";
import { loadModules } from "../../../server/modules/loader.ts";
import { viewerAnswers } from "../../../server/viewer/http.ts";
import { addDays, dayKey } from "../../../src/time.ts";
import { SETTINGS_API, type CalendarDaysAnswer, type FacetsAnswer, type KindsAnswer, type PageSettings, type RowsAnswer } from "../../../viewer/wire.ts";
import { consoleRoutes, MODULE_DEMOS } from "../../../viewer/demo/backend.ts";
import { firstPartyModules } from "../../../server/modules/installed.ts";

const FIRST_PARTY = firstPartyModules();

/** This file's own folder in the temporary folder, and the made-up archive in it. */
const made = mkdtempSync(join(tmpdir(), "life-archive-demo-test-"));
const folder = join(made, "crowd");

// The archive is made and the modules are loaded here, as the file loads, not in a hook or a test: how long either takes
// measures how busy the machine is, and a hook's limit cannot stop a program run synchronously, only fail it once done.
try {
  execFileSync(process.execPath, ["--no-warnings", join(REPO, "server", "fixtures", "testing-data.ts"), folder, "--crowd", "--months=3"], { stdio: ["ignore", "ignore", "inherit"] });
} catch (error) {
  rmSync(made, { recursive: true, force: true });
  throw error;
}
const { on: LOADED } = await loadModules({ all: true });
const SQL: SqlJsStatic = await initSqlJs();

/** The last forty days, as the crowd is made up to today: the calendar's days asked for, and the tables' time range. */
const TODAY = dayKey(Date.now());
const DAYS = `/life-archive/api/calendar/days?from=${addDays(TODAY, -39)}&to=${TODAY}`;
const RANGE = `from=${Date.now() - 40 * 86_400_000}&to=${Date.now() - 86_400_000}`;

/** The modules this repository ships that this checkout has. */
const SHIPPED: ReadonlySet<string> = new Set(FIRST_PARTY);

/** The demo parts of the modules this repository ships (MODULE_DEMOS holds every installed module's, a private one's too). */
const SHIPPED_DEMOS = [...MODULE_DEMOS].filter(([id]) => SHIPPED.has(id)).map(([, demo]) => demo);

/** Every module on, as the recorded settings of a demo of every page say. */
const ALL_ON: Readonly<Record<string, boolean>> = Object.fromEntries([...MODULE_DEMOS.keys()].map((id) => [id, true]));

/** A context over the made-up folder's databases (node:sqlite's, the server's, or sql.js's, the page's), its recorded settings switching `modules`. */
function contextOf(open: (file: string) => DemoDatabase["sync"], modules: Readonly<Record<string, boolean>>): DemoContext {
  const opened = new Map<string, Promise<DemoDatabase>>();
  const settings: PageSettings = { timeZone: "Australia/Melbourne", locale: "en-AU", mapLanguage: "en", modules, moduleSettings: {} };
  return {
    database: (name) => {
      if (!opened.has(name)) opened.set(name, Promise.resolve({ sync: open(join(folder, name)) } as DemoDatabase));
      return opened.get(name)!;
    },
    recorded: async (path) => (path === SETTINGS_API ? { status: 200, body: settings } : null),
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

// Rituals' drawers read rituals' view from its recorded answer: none here, on both sides alike.
vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ state: "unset", reason: "the test's" })));

afterAll(() => {
  vi.unstubAllGlobals();
  rmSync(made, { recursive: true, force: true });
});

/** Both sides, every module on, over databases each opens once for all the tests below. */
const server = serverSide();
const page = pageSide();

/** Holds the page's answer to each of `paths` to the server's; which of them both refuse. */
async function refusedAlike(paths: readonly string[]): Promise<string[]> {
  const refused: string[] = [];
  for (const path of paths) {
    const theirs = await answer(server, path);
    expect(await answer(page, path), path).toEqual(theirs);
    if (typeof theirs === "object" && theirs !== null && "thrown" in theirs) refused.push(path);
  }
  return refused;
}

const MODULE_TABS = SHIPPED_DEMOS.flatMap((demo) => demo.tabs ?? []);
// The tables, as the server lists them (the Events page's /kinds is a recorded answer).
const { kinds: KINDS } = viewerAnswers(MODULE_TABS)(undefined as never, new URL("http://demo.invalid/life-archive/api/kinds")) as KindsAnswer;

describe("the demo's live routes", () => {
  it("list the tables each module's module.ts lists", () => {
    for (const module of LOADED.filter((loaded) => SHIPPED.has(loaded.id))) {
      expect((MODULE_DEMOS.get(module.id)?.tabs ?? []).map((tab) => tab.spec.kind), module.id).toEqual((module.definition.tabs ?? []).map((tab) => tab.spec.kind));
    }
    // Every shipped module's tables: the core has none of its own.
    expect(KINDS.map((kind) => kind.kind).toSorted()).toEqual(MODULE_TABS.map((tab) => tab.spec.kind).toSorted());
  });

  // A test for each table, so none waits out another's work within its limit.
  it.each(KINDS.map((spec) => [spec.kind, spec] as const))("answer the %s table as the server's SQLite does", async (kind, spec) => {
    const base = `/life-archive/api/${kind}`;
    const paths: string[] = [];
    const facets = (await answer(server, `${base}/facets`)) as FacetsAnswer;
    const narrowed = spec.filters.flatMap((filter) => {
      const value = facets.facets[filter.key]?.[0]?.value;
      return value === undefined ? [] : [`${filter.kind === "person" ? "person" : filter.key}=${encodeURIComponent(value)}`];
    });
    for (const query of ["", RANGE, ...narrowed]) {
      const and = query ? `&${query}` : "";
      paths.push(`${base}/facets?${query}`, `${base}/rows?offset=0&limit=50${and}`, `${base}/rows?offset=40&limit=20&dir=asc${and}`);
      paths.push(`${base}/volume?grain=auto${and}`);
    }
    // Every grain, measure and split over the whole table and the range alone: a filter's own SQL is held above, and each
    // chart under each filter besides was most of this file's work.
    for (const and of ["", `&${RANGE}`]) {
      for (const grain of ["day", "week", "month", "year"]) paths.push(`${base}/volume?grain=${grain}${and}`);
      for (const measure of spec.measures) paths.push(`${base}/volume?measure=${measure.key}${and}`);
      for (const split of spec.splits) paths.push(`${base}/volume?split=${split}&begins=06:00${and}`);
    }
    for (const column of spec.columns.filter((c) => c.sortable)) paths.push(`${base}/rows?sort=${column.key}&dir=asc&limit=30`, `${base}/rows?sort=${column.key}&dir=desc&limit=30`);
    const { rows } = (await answer(server, `${base}/rows?limit=5`)) as RowsAnswer;
    // A table the made-up archive leaves empty would answer alike whatever its SQL.
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) paths.push(`${base}/row?id=${encodeURIComponent(row.id)}`);
    if (kind === "messages") for (const row of rows) paths.push(`/life-archive/api/content/messages/${row.id}/chat`);
    expect(await refusedAlike(paths)).toEqual([]);
  }, 300_000);

  it("answer the calendar's days and the Inspirations as the server's SQLite does, and refuse a wrong question alike", async () => {
    const paths = [DAYS];
    // The Inspirations page's reads, where its module is here.
    if (MODULE_DEMOS.has("inspirations")) paths.push("/life-archive/api/inspirations", "/life-archive/api/inspirations/tags", "/life-archive/api/inspirations?q=garden&limit=5");
    const wrong = ["/life-archive/api/nothing/rows", "/life-archive/api/messages/rows?dir=sideways", "/life-archive/api/calendar/days?from=x"];
    expect(await refusedAlike([...paths, ...wrong])).toEqual(wrong);
  });

  // friend-map's message days are what it leaves out.
  it("leave out of the calendar's days every module its recorded settings say is off, or do not name", async () => {
    const friendMapRows = (answer: CalendarDaysAnswer) => answer.days.flatMap((day) => day.rows.filter((row) => row.module === "friend-map"));
    const on = (await answer(pageSide(), DAYS)) as CalendarDaysAnswer;
    expect(friendMapRows(on).length).toBeGreaterThan(0);
    expect(Object.keys(on.people["friend-map"] ?? {}).length).toBeGreaterThan(0);
    const { "friend-map": _, ...unnamed } = ALL_ON;
    for (const modules of [{ ...ALL_ON, "friend-map": false }, unnamed]) {
      const off = (await answer(pageSide(modules), DAYS)) as CalendarDaysAnswer;
      expect(friendMapRows(off), JSON.stringify(modules)).toEqual([]);
      expect(off.people["friend-map"]).toBeUndefined();
      expect(off.hidden["friend-map"]).toBeUndefined();
    }
  });
});
