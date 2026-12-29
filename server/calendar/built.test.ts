// The calendar built one module at a time (push.ts's built marks, `built:<module id>` in meta; server/archive/index.ts,
// which builds every module on that has none as the archive opens), on made-up modules: a module off when every mark
// was taken away (the calendar's sixth step, which takes the old single mark) keeps its rows as they were until it is
// on again, and is built as the archive next opens with it, its rows then given what they lacked (a told-at); a module
// whose rows cannot be read is broken, keeps no mark, the others built all the same, and is built at the next open once
// they can, as is one whose rows the calendar was held from keeping; a start with no modules marks nothing; and a
// rebuild of some modules touches only those, each in its own transaction.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyModuleDefinition } from "../../sdk/server.ts";
import { Archive } from "../archive/index.ts";
import { NO_MODULES, type ModuleStore } from "../modules/store.ts";
import { CALENDAR_FILE, getCalendarMeta, openCalendar, setCalendarMeta } from "./db.ts";
import { CalendarPush } from "./push.ts";
import type { CalendarRow } from "./rows.ts";
import { EventSink } from "./sink.ts";

/** When the made-up entries were told, as their stores keep it. */
const TOLD = Date.parse("2026-11-01T09:00:00Z");

const row = (module: string, n: number, toldAt?: number): CalendarRow => ({
  module, origin: module, nativeId: `${module}/${n}`, shape: "moment", kind: `${module}_entry`, subkind: null, at: TOLD - 3_600_000, atEnd: null, day: "2026-11-01", self: true,
  direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null, ...(toldAt === undefined ? {} : { toldAt }),
});

/** A made-up module whose only hook answers for its calendar rows, `rows` what its store would push now. */
const madeUp = (id: string, rows: () => CalendarRow[]): AnyModuleDefinition =>
  ({ id, events: () => ({ labelPeople: () => ({}), detail: () => null, rows }) }) as unknown as AnyModuleDefinition;

/** The two made-up modules: their entries told after the fact, the told-at in their stores. */
const NOTEBOOK = madeUp("notebook", () => [row("notebook", 1, TOLD), row("notebook", 2, TOLD)]);
const SUNDIAL = madeUp("sundial", () => [row("sundial", 1, TOLD)]);

let dataDir: string;
/** What the archive said on standard error as it opened: the build's lines. */
let said: string[];

const store = (definition: AnyModuleDefinition): ModuleStore => ({ id: definition.id, folder: join(dataDir, "checkout", definition.id), mark: null, lines: {}, definition, db: null });

/** Opens the archive with the modules `on` and `off`, its build's lines and the broken modules' kept in `said`. */
const open = (on: ModuleStore[], off: AnyModuleDefinition[] = []): Promise<Archive> =>
  Archive.open(dataDir, { stores: { on, off: off.map((d) => store(d)), broken: [] }, warn: (line) => said.push(line) });

const toldOf = (archive: Archive, module: string) => archive.calendar.sink.rowsOf(module).map((r) => r.toldAt ?? null);
const building = () => said.filter((line) => line.startsWith("Building the calendar"));
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "life-archive-built-"));
  said = [];
  vi.spyOn(console, "error").mockImplementation((...words: unknown[]) => void said.push(words.join(" ")));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
});

describe("the calendar built one module at a time", () => {
  it("builds a module off at a forced rebuild as the archive next opens with it on, its rows then given their told-at", async () => {
    // A calendar as the fifth step left it: the one old mark, and the notebook's rows from before told-at.
    const before = openCalendar(join(dataDir, CALENDAR_FILE));
    new EventSink(before).push("notebook", [row("notebook", 1), row("notebook", 2)]);
    setCalendarMeta(before, "built", "2026-11-18T08:00:00.000Z");
    before.exec("DROP TABLE day_close; DROP TABLE day_refile; DROP TABLE event_where; ALTER TABLE event DROP COLUMN time_source; ALTER TABLE event DROP COLUMN time_basis; PRAGMA user_version = 5");
    before.close();

    // The sixth step takes the old mark: the sundial, on, is built; the notebook, off, is left as it was, with no mark.
    const first = await open([store(SUNDIAL)], [NOTEBOOK]);
    let sundialBuilt: string | null = null;
    try {
      sundialBuilt = first.calendar.builtAt("sundial");
      expect(sundialBuilt).not.toBeNull();
      expect(getCalendarMeta(first.calendarDb, "built")).toBeNull();
      expect(building()).toEqual(["Building the calendar's rows of sundial from its store…"]);
      expect([first.calendar.isBuilt("sundial"), first.calendar.isBuilt("notebook")]).toEqual([true, false]);
      expect(toldOf(first, "sundial")).toEqual([TOLD]);
      expect(toldOf(first, "notebook")).toEqual([null, null]);
    } finally {
      first.close();
    }

    // Switched on, it is built as the archive opens, and only it: the sundial's mark stays as it was.
    said = [];
    const second = await open([store(SUNDIAL), store(NOTEBOOK)]);
    try {
      expect(building()).toEqual(["Building the calendar's rows of notebook from its store…"]);
      expect(toldOf(second, "notebook")).toEqual([TOLD, TOLD]);
      expect(second.calendar.isBuilt("notebook")).toBe(true);
      expect(second.calendar.builtAt("sundial")).toBe(sundialBuilt);
      expect([...second.calendar.built().keys()]).toEqual(["notebook", "sundial"]);
    } finally {
      second.close();
    }

    // Every module marked, the next open builds nothing.
    said = [];
    (await open([store(SUNDIAL), store(NOTEBOOK)])).close();
    expect(building()).toEqual([]);
  });

  it("keeps a module on whose rows the calendar was held past its wait for as the archive opened, unmarked, its store's rows built at the next open", async () => {
    let held = true;
    const busy = Object.assign(new Error("database is locked"), { code: "ERR_SQLITE_ERROR", errcode: 5, errstr: "database is locked" });
    const heldRow = (): CalendarRow => Object.defineProperty({ ...row("tidy", 1, TOLD) }, "nativeId", { get: () => { throw busy; }, enumerable: true }) as CalendarRow;
    const tidy = madeUp("tidy", () => [held ? heldRow() : row("tidy", 1, TOLD)]);
    const first = await open([store(SUNDIAL), store(tidy), store(NOTEBOOK)]);
    try {
      expect(first.broken).toEqual([]);
      expect(first.modules.map((m) => m.id)).toEqual(["sundial", "tidy", "notebook"]);
      expect(said).toContain("The calendar could not keep tidy's rows, which are built as the archive next opens: database is locked");
      expect(["sundial", "tidy", "notebook"].map((id) => first.calendar.isBuilt(id))).toEqual([true, false, true]);
      expect(first.calendar.unbuilt()).toEqual(["tidy"]);
    } finally {
      first.close();
    }

    held = false;
    said = [];
    const second = await open([store(SUNDIAL), store(tidy), store(NOTEBOOK)]);
    try {
      expect(building()).toEqual(["Building the calendar's rows of tidy from its store…"]);
      expect(second.calendar.isBuilt("tidy")).toBe(true);
    } finally {
      second.close();
    }
  });

  it("breaks a module whose rows the calendar refuses as the archive opens, with its problem, the others built and marked", async () => {
    const misnamed = madeUp("misnamed", () => [row("notebook", 9, TOLD)]);
    const first = await open([store(SUNDIAL), store(misnamed), store(NOTEBOOK)]);
    try {
      const problem = "its events' rows could not be kept in the calendar: a row of notebook was pushed as misnamed's";
      expect(first.broken.map((m) => [m.id, m.stage, m.problem])).toEqual([["misnamed", "hooks", problem]]);
      expect(said).toContain(`Module misnamed is broken, at its start, and left out: ${problem}`);
      expect(first.modules.map((m) => m.id)).toEqual(["sundial", "notebook"]);
      expect(["sundial", "notebook"].map((id) => first.calendar.isBuilt(id))).toEqual([true, true]);
      expect(first.calendar.isBuilt("misnamed")).toBe(false);
    } finally {
      first.close();
    }
  });

  it("breaks a module whose rows cannot be read, with no mark, the others built and marked; once they can be, it is built at the next open", async () => {
    let unreadable = true;
    const flaky = madeUp("flaky", () => {
      if (unreadable) throw new Error("a made-up store that cannot be read");
      return [row("flaky", 1, TOLD)];
    });
    const first = await open([store(SUNDIAL), store(flaky), store(NOTEBOOK)]);
    try {
      const problem = "its events' rows could not be read for the calendar: a made-up store that cannot be read";
      expect(first.broken.map((m) => [m.id, m.stage, m.problem])).toEqual([["flaky", "hooks", problem]]);
      expect(said).toContain(`Module flaky is broken, at its start, and left out: ${problem}`);
      expect(first.modules.map((m) => m.id)).toEqual(["sundial", "notebook"]);
      expect(["sundial", "flaky", "notebook"].map((id) => first.calendar.isBuilt(id))).toEqual([true, false, true]);
      expect(first.calendar.sink.rowsOf("flaky")).toEqual([]);
      expect(first.calendar.unbuilt()).toEqual([]);
    } finally {
      first.close();
    }

    unreadable = false;
    said = [];
    const second = await open([store(SUNDIAL), store(flaky), store(NOTEBOOK)]);
    try {
      expect(second.broken).toEqual([]);
      expect(building()).toEqual(["Building the calendar's rows of flaky from its store…"]);
      expect(second.calendar.isBuilt("flaky")).toBe(true);
      expect(toldOf(second, "flaky")).toEqual([TOLD]);
    } finally {
      second.close();
    }
  });

  it("marks nothing at a start with no modules, and the start after it builds every module it loads", async () => {
    const none = await Archive.open(dataDir, { stores: NO_MODULES, warn: (line) => said.push(line) });
    try {
      expect(none.calendar.built()).toEqual(new Map());
      expect(building()).toEqual([]);
    } finally {
      none.close();
    }
    const after = await open([store(SUNDIAL), store(NOTEBOOK)]);
    try {
      expect(building()).toEqual(["Building the calendar's rows of sundial, notebook from their stores…"]);
      expect([...after.calendar.built().keys()]).toEqual(["notebook", "sundial"]);
    } finally {
      after.close();
    }
  });
});

describe("a module whose rows the calendar was held from keeping", () => {
  it("is said, keeps no mark, and is built at the next open the calendar is free", async () => {
    let held = false;
    const busy = Object.assign(new Error("database is locked"), { code: "ERR_SQLITE_ERROR", errcode: 5, errstr: "database is locked" });
    const heldRow = (): CalendarRow => Object.defineProperty({ ...row("tidy", 1, TOLD) }, "nativeId", { get: () => { throw busy; }, enumerable: true }) as CalendarRow;
    const tidy = madeUp("tidy", () => [held ? heldRow() : row("tidy", 1, TOLD)]);
    held = true;
    said = [];
    const first = await open([store(tidy)]);
    try {
      expect(said).toContain("The calendar could not keep tidy's rows, which are built as the archive next opens: database is locked");
      expect(first.calendar.isBuilt("tidy")).toBe(false);
    } finally {
      first.close();
    }
    held = false;
    said = [];
    const second = await open([store(tidy)]);
    try {
      expect(building()).toEqual(["Building the calendar's rows of tidy from its store…"]);
      expect(second.calendar.sink.rowsOf("tidy").map((r) => r.nativeId)).toEqual(["tidy/1"]);
    } finally {
      second.close();
    }
    said = [];
    (await open([store(tidy)])).close();
    expect(building()).toEqual([]);
  });
});

describe("a rebuild of some modules", () => {
  it("rebuilds and marks only those named, each on its own: one that throws stops it, those before it kept", () => {
    const db = openCalendar(":memory:");
    const sink = new EventSink(db);
    sink.push("sundial", [row("sundial", 9)]);
    let throws = false;
    const calendar = new CalendarPush(db, new Map([
      ["notebook", () => [row("notebook", 1)]],
      ["flaky", () => {
        if (throws) throw new Error("a made-up rows throws");
        return [row("flaky", 1)];
      }],
      ["sundial", () => [row("sundial", 1)]],
    ]), new Set(), sink);
    expect(calendar.unbuilt()).toEqual(["notebook", "flaky", "sundial"]);
    expect(Object.keys(calendar.rebuild({ modules: ["sundial", "elsewhere"] }))).toEqual(["sundial"]);
    expect(sink.rowsOf("sundial").map((r) => r.nativeId)).toEqual(["sundial/1"]);
    expect(calendar.unbuilt()).toEqual(["notebook", "flaky"]);

    throws = true;
    db.prepare("DELETE FROM meta WHERE key = 'built:sundial'").run();
    expect(() => calendar.rebuild()).toThrow("a made-up rows throws");
    expect(calendar.unbuilt()).toEqual(["flaky", "sundial"]);
    expect(sink.rowsOf("notebook").map((r) => r.nativeId)).toEqual(["notebook/1"]);

    const failed: string[] = [];
    expect(Object.keys(calendar.rebuild({ failed: (module, error, unread) => failed.push(`${module} ${unread ? "unread" : "not kept"}: ${error.message}`) }))).toEqual(["notebook", "sundial"]);
    expect(failed).toEqual(["flaky unread: a made-up rows throws"]);
    expect(calendar.unbuilt()).toEqual(["flaky"]);
    db.close();
  });

  it("tells `failed` of a module whose rows the calendar refuses to keep, and builds the modules after it all the same", () => {
    const db = openCalendar(":memory:");
    const sink = new EventSink(db);
    const calendar = new CalendarPush(db, new Map([
      ["notebook", () => [row("notebook", 1)]],
      ["misnamed", () => [row("notebook", 7)]],
      ["sundial", () => [row("sundial", 1)]],
    ]), new Set(), sink);
    const failed: string[] = [];
    expect(Object.keys(calendar.rebuild({ failed: (module, error, unread) => failed.push(`${module} ${unread ? "unread" : "not kept"}: ${error.message}`) }))).toEqual(["notebook", "sundial"]);
    expect(failed).toEqual(["misnamed not kept: a row of notebook was pushed as misnamed's"]);
    expect(calendar.unbuilt()).toEqual(["misnamed"]);
    expect(sink.rowsOf("notebook").map((r) => r.nativeId)).toEqual(["notebook/1"]);
    expect(sink.rowsOf("sundial").map((r) => r.nativeId)).toEqual(["sundial/1"]);
    db.close();
  });
});
