// A table over the calendar (sourceTab.ts) reads its own module's rows alone: a row kind is a name of its module's, as
// the calendar's key keeps it, so a made-up orchard whose table reads the garden's kind of row, subqueries and all,
// lists, counts, charts and opens none of the garden's, and its own; a source that means to cross writes `main.event`;
// the module is found by the calendar's index on (module, kind); and a table over its own module's database is its
// own, scoped by nothing. On made-up rows of the made-up garden (server/fixtures/garden.ts) and a made-up orchard.

import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NO_FILTERS } from "../../viewer/wire.ts";
import type { CalendarRow } from "../calendar/rows.ts";
import { GARDEN, GARDEN_TAB, WATERING_KIND, wateringRow } from "../fixtures/garden.ts";
import { testReads, type TestReads } from "../fixtures/reads.ts";
import { sourceTab, type SourceTabDef } from "./sourceTab.ts";
import type { Page } from "./tab.ts";

/** A made-up module that pushes rows of the garden's kind under its own id (a copy of the garden made by hand). */
const ORCHARD = "made-up-orchard";

/** A watering as the garden pushes it, on 2 March 2026 at `time`. */
const watering = (id: number, plant: string, time: string): CalendarRow => wateringRow({ id, plant, day: "2026-03-02", time, litres: 2, note: "", wateredBy: "owner" });

/** The orchard's rows: the garden's kind, under its own id. */
const ORCHARD_ROWS = (): CalendarRow[] => [watering(1, "apple", "08:00"), watering(2, "pear", "09:00")].map((row) => ({ ...row, module: ORCHARD, origin: ORCHARD }));

/** The garden's rows: three of its own kind. */
const GARDEN_ROWS = (): CalendarRow[] => [watering(1, "fern", "07:00"), watering(2, "basil", "10:00"), watering(3, "mint", "11:00")];

/**
 * A table of `module`'s over the waterings, with a subquery over `event` (how many waterings of its plant there are), as
 * exercise's Workouts counts a workout's copies; `source` in place of the made-up one when given.
 */
function wateringsOf(module: string, source?: string): SourceTabDef {
  return {
    kind: `${module}-waterings`,
    label: "Waterings",
    noun: ["watering", "waterings"],
    module,
    columns: [{ key: "when", label: "When", kind: "time", width: 175, sortable: true }],
    sort: "when",
    splits: [],
    source:
      source ??
      `SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.facts ->> '$.plant' AS plant,
        (SELECT count(*) FROM event o WHERE o.kind = '${WATERING_KIND}' AND o.facts ->> '$.plant' = e.facts ->> '$.plant') AS copies
      FROM event e WHERE e.kind = '${WATERING_KIND}'`,
    filters: [{ key: "plant", label: "Plant", kind: "choice", expr: "plant", name: (value) => value }],
    measures: [{ key: "waterings", label: "Waterings", unit: "count", expr: "count(r.id)" }],
    sorts: { when: "at" },
    row: (raw) => ({ id: String(raw.id), cells: { when: raw.at, plant: raw.plant, copies: raw.copies } }),
  };
}

const PAGE: Page = { offset: 0, limit: 50, sort: "when", direction: "asc", after: null };

let dir: string;
let reads: TestReads;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-source-tab-"));
  reads = testReads(dir, new Map([[GARDEN, GARDEN_ROWS], [ORCHARD, ORCHARD_ROWS]]));
});

afterAll(async () => {
  reads?.close();
  await rm(dir, { recursive: true, force: true });
});

/** The ids of each module's rows in the calendar. */
const idsOf = (module: string): string[] =>
  (reads.reads.calendar.prepare("SELECT id FROM event WHERE module = ? ORDER BY at").all(module) as Array<{ id: number }>).map((row) => String(row.id));

describe("a table over the calendar", () => {
  it("lists its own module's rows of a kind alone, never another module's of the same kind, subqueries and all", () => {
    const orchard = sourceTab(wateringsOf(ORCHARD));
    const answer = orchard.rows(reads.reads, NO_FILTERS, PAGE);
    expect(answer.total).toBe(2);
    expect(answer.rows.map((row) => row.id)).toEqual(idsOf(ORCHARD));
    expect(answer.rows.map((row) => [row.cells.plant, row.cells.copies])).toEqual([["apple", 1], ["pear", 1]]);
    // The garden's own table, of the same kind of row, lists the garden's alone.
    expect(sourceTab(wateringsOf(GARDEN)).rows(reads.reads, NO_FILTERS, PAGE).rows.map((row) => row.id)).toEqual(idsOf(GARDEN));
    expect(GARDEN_TAB.rows(reads.reads, NO_FILTERS, PAGE).total).toBe(3);
  });

  it("counts, charts, offers and opens its own module's rows alone", () => {
    const orchard = sourceTab(wateringsOf(ORCHARD));
    const chart = orchard.volume(reads.reads, NO_FILTERS, { grain: "day", measure: "waterings", split: null });
    expect(chart.total).toBe(2);
    expect(orchard.facets(reads.reads, NO_FILTERS).plant!.map((value) => [value.value, value.count])).toEqual([["apple", 1], ["pear", 1]]);
    // A value chosen that only another module's rows have is offered with none.
    expect(orchard.facets(reads.reads, { ...NO_FILTERS, choices: { plant: ["fern"] } }).plant!.find((value) => value.value === "fern")).toMatchObject({ count: 0 });
    expect(orchard.detail(reads.reads, idsOf(ORCHARD)[0]!).row.cells.plant).toBe("apple");
    expect(() => orchard.detail(reads.reads, idsOf(GARDEN)[0]!)).toThrow(/no watering/);
  });

  it("reads another module's rows only where its source says so, as `main.event`", () => {
    const crossing = sourceTab(wateringsOf(ORCHARD, `SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.facts ->> '$.plant' AS plant, 0 AS copies FROM main.event e WHERE e.kind = '${WATERING_KIND}'`));
    expect(crossing.rows(reads.reads, NO_FILTERS, PAGE).total).toBe(5);
  });

  it("finds its module's rows by the calendar's index on module and kind", () => {
    // The statements the table runs for a page, each planned with the values it was bound to.
    const calendar = reads.reads.calendar;
    const ran: Array<{ sql: string; values: unknown[] }> = [];
    const watched = new Proxy(calendar, {
      get: (target, key) =>
        key === "prepare"
          ? (sql: string) => {
              const statement = target.prepare(sql);
              return { all: (...values: never[]) => (ran.push({ sql, values }), statement.all(...values)), get: (...values: never[]) => (ran.push({ sql, values }), statement.get(...values)) };
            }
          : Reflect.get(target, key, target),
    });
    sourceTab(wateringsOf(ORCHARD)).rows({ ...reads.reads, calendar: watched }, NO_FILTERS, PAGE);
    expect(ran).toHaveLength(2);
    const [count, page] = ran.map(({ sql, values }) => (calendar.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as Array<{ detail: string }>).map((row) => row.detail).filter((step) => /main\.event/.test(step)));
    // The count (whose subquery's column SQLite leaves out, as nothing counts it): a search of the index on module and kind.
    const byModule = expect.stringMatching(/^SEARCH main\.event USING (COVERING )?INDEX event_module_kind \(module=\? AND kind=\?\)/);
    expect(count).toEqual([byModule]);
    // A page in time order may walk its kind by time instead (the index on kind and time), its subquery still by module; never a scan of the calendar.
    expect(page).toEqual([expect.stringMatching(/^SEARCH main\.event USING INDEX event_(module_kind|kind_at) /), byModule]);
  });
});

describe("a table over its own module's database", () => {
  it("reads it as it is, its `event` its own table and no view of the calendar's", () => {
    // A database of the orchard's own with a table `event` that has no module, as the AI usage module's has.
    const own = new DatabaseSync(":memory:");
    try {
      own.exec("CREATE TABLE event (id INTEGER PRIMARY KEY, origin TEXT, native_id TEXT, kind TEXT, at INTEGER, plant TEXT); INSERT INTO event VALUES (1, 'orchard', 'a', 'tree', 0, 'plum')");
      const tab = sourceTab({ ...wateringsOf(ORCHARD, "SELECT id, origin, native_id, kind, at, plant, 1 AS copies FROM event"), over: "own" });
      const answer = tab.rows({ ...reads.reads, modules: new Map([[ORCHARD, own]]) }, NO_FILTERS, PAGE);
      expect(answer.rows.map((row) => row.cells.plant)).toEqual(["plum"]);
    } finally {
      own.close();
    }
  });
});
