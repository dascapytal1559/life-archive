// The calendar (db.ts, sink.ts, push.ts) on made-up data: its file and its migrations (the core's rows of the
// conversations with agents becoming the AI usage module's, and the health module's sleep times the sleep module's), its sink, a module it cannot ask, and the rows of a module
// this checkout does not have, which `calendar check` says apart and a rebuild leaves (server/archive/cli.ts). The proof the
// captain asked for ("the build must prove the calendar can be rebuilt from the modules") is friend map's
// modules/friend-map/server/calendar.test.ts, over a life archive with the module loaded.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { Archive } from "../archive/index.ts";
import { gardenInheritedEnv, installGarden } from "../fixtures/garden.ts";
import { CALENDAR_FILE, CALENDAR_SCHEMA_VERSION, calendarVersion, getCalendarMeta, openCalendar, setCalendarMeta } from "./db.ts";
import { CalendarPush } from "./push.ts";
import { canonical, rowText, type CalendarRow } from "./rows.ts";
import { EventSink } from "./sink.ts";

const NOW = Date.parse("2026-10-15T10:00:00Z");
const ofKind = (rows: CalendarRow[], kind: string) => rows.filter((row) => row.kind === kind);
/** Takes back what the last five steps made (the days' closes, their re-file queue and its key, the entries' places, and the column whose CHECK names time_basis), so a calendar wound back before them takes them again. */
const UNDO_RECORDED = "DROP TABLE day_close; DROP TABLE day_refile; DROP TABLE event_where; ALTER TABLE event DROP COLUMN time_source;";

describe("the calendar's file", () => {
  it("is made with its schema and keeps what the pushers note in meta", async () => {
    const dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-db-"));
    try {
      const file = join(dir, CALENDAR_FILE);
      const db = openCalendar(file);
      expect(calendarVersion(db)).toBe(CALENDAR_SCHEMA_VERSION);
      expect((db.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode).toBe("wal");
      expect(getCalendarMeta(db, "built")).toBeNull();
      setCalendarMeta(db, "built", "now");
      setCalendarMeta(db, "built", "later");
      expect(getCalendarMeta(db, "built")).toBe("later");
      db.close();
      expect(calendarVersion(openCalendar(file))).toBe(CALENDAR_SCHEMA_VERSION);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("gives the rows the core pushed for the conversations with agents to the AI usage module, in one step, nothing counted twice", async () => {
    const dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-rekey-"));
    try {
      const file = join(dir, CALENDAR_FILE);
      const row = (module: string, origin: string, nativeId: string, kind: string, at: number) =>
        [module, origin, nativeId, kind === "agent_messages" ? "day" : "moment", kind, at, "2026-03-01", kind === "agent_messages" ? '{"sent":2,"received":1}' : null];
      // A calendar as the code before it left it: the core's rows, a module's, and one the module had pushed already.
      const before = openCalendar(file);
      const insert = before.prepare("INSERT INTO event (module, origin, native_id, shape, kind, at, day, self, has_content, people, facts, summary) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, '[]', '{}', ?)");
      for (const values of [
        row("core", "claude-code", "s1", "llm_session", 1_000),
        row("core", "claude-code", "s1-p1", "llm_prompt", 1_001),
        row("core", "core", "2026-03-01", "agent_messages", 0),
        row("core", "grok-bot", "chat-1", "llm_session", 2_000),
        row("ai-usage", "grok-bot", "chat-1", "llm_session", 3_000),
        row("garden", "garden", "messages/2026-03-01", "messages", 0),
      ]) insert.run(...(values as Array<string | number | null>));
      setCalendarMeta(before, "agent_days", "then");
      before.exec("DROP TABLE day_close; DROP TABLE day_refile; DROP TABLE event_where; ALTER TABLE event DROP COLUMN time_source; ALTER TABLE event DROP COLUMN time_basis; ALTER TABLE event DROP COLUMN told_at; PRAGMA user_version = 3");
      before.close();

      const db = openCalendar(file);
      const rows = db.prepare("SELECT module, origin, native_id, kind, at FROM event ORDER BY module, origin, native_id").all().map((r) => ({ ...r }));
      expect(rows).toEqual([
        { module: "ai-usage", origin: "ai-usage", native_id: "2026-03-01", kind: "agent_messages", at: 0 },
        { module: "ai-usage", origin: "claude-code", native_id: "s1", kind: "llm_session", at: 1_000 },
        { module: "ai-usage", origin: "claude-code", native_id: "s1-p1", kind: "llm_prompt", at: 1_001 },
        // The module's own row of it stays; the core's copy goes.
        { module: "ai-usage", origin: "grok-bot", native_id: "chat-1", kind: "llm_session", at: 3_000 },
        { module: "garden", origin: "garden", native_id: "messages/2026-03-01", kind: "messages", at: 0 },
      ]);
      expect(getCalendarMeta(db, "agent_days")).toBeNull();
      db.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("gives the health module's sleep times and its built mark to the sleep module, in one step, nothing counted twice or built again", async () => {
    const dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-sleep-"));
    try {
      const file = join(dir, CALENDAR_FILE);
      const row = (module: string, nativeId: string, kind: string, at: number) => [module, "eight-sleep", nativeId, kind, at];
      // A calendar as the code before it left it: the health module's sleep times, one the sleep module had pushed
      // already, and another module's row of another kind.
      const before = openCalendar(file);
      // The step before the move, and the twelve after it (the sleep module's Woke row saying its hours, its title, the In bed row's hours awake, a night a row, that row at its first event, the trail's job surface, joined sessions one row, a time read from recorded data, where each entry happened, when each day closes, the days to re-file, and those by each close they had) open with it.
      before.exec(`${UNDO_RECORDED} PRAGMA user_version = ${CALENDAR_SCHEMA_VERSION - 13}`);
      const insert = before.prepare("INSERT INTO event (module, origin, native_id, shape, kind, subkind, at, day, self, has_content, people, facts, summary) VALUES (?, ?, ?, 'moment', ?, NULL, ?, '2026-03-01', 1, 0, '[]', '{}', NULL)");
      for (const values of [
        row("health", "1772366400/bed", "sleep_time", 1_000),
        row("health", "1772366400/woke", "sleep_time", 2_000),
        row("health", "1772452800/bed", "sleep_time", 3_000),
        row("sleep", "1772452800/bed", "sleep_time", 3_001),
        row("garden", "messages/2026-03-01", "messages", 0),
      ]) insert.run(...(values as Array<string | number>));
      setCalendarMeta(before, "built:health", "2026-11-30T10:00:00.000Z");
      setCalendarMeta(before, "built:garden", "2026-11-30T09:00:00.000Z");
      before.close();

      const db = openCalendar(file);
      const rows = db.prepare("SELECT module, native_id, at FROM event ORDER BY module, native_id").all().map((r) => ({ ...r }));
      expect(rows).toEqual([
        { module: "garden", native_id: "messages/2026-03-01", at: 0 },
        { module: "sleep", native_id: "1772366400/bed", at: 1_000 },
        { module: "sleep", native_id: "1772366400/woke", at: 2_000 },
        // The sleep module's own row of it stays; the health module's copy goes.
        { module: "sleep", native_id: "1772452800/bed", at: 3_001 },
      ]);
      expect(getCalendarMeta(db, "built:health")).toBeNull();
      // The move carried the mark over, and the steps after it took it away, so the sleep module's rows are built again once.
      expect(getCalendarMeta(db, "built:sleep")).toBeNull();
      expect(getCalendarMeta(db, "built:garden")).toBe("2026-11-30T09:00:00.000Z");
      db.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("lets a told moment's time be read from recorded data, with where, keeping every row's basis from before", async () => {
    const dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-recorded-"));
    try {
      const file = join(dir, CALENDAR_FILE);
      const insert = (db: ReturnType<typeof openCalendar>, nativeId: string, basis: string | null, source: string | null) =>
        db
          .prepare("INSERT INTO event (module, origin, native_id, shape, kind, at, day, self, has_content, people, facts, told_at, time_basis, time_source) VALUES ('garden', 'garden', ?, 'moment', 'garden_visit', 1, '2026-03-01', 1, 0, '[]', '{}', 1, ?, ?)")
          .run(nativeId, basis, source);
      // A calendar from before the step, with a stated and a told time.
      const before = openCalendar(file);
      before.exec(`${UNDO_RECORDED} PRAGMA user_version = ${CALENDAR_SCHEMA_VERSION - 5}`);
      for (const [id, basis] of [["said", "user_stated"], ["told", "message_received"]]) before.prepare("INSERT INTO event (module, origin, native_id, shape, kind, at, day, self, has_content, people, facts, told_at, time_basis) VALUES ('garden', 'garden', ?, 'moment', 'garden_visit', 1, '2026-03-01', 1, 0, '[]', '{}', 1, ?)").run(id, basis);
      setCalendarMeta(before, "built:garden", "2026-11-30T10:00:00.000Z");
      before.close();
      const db = openCalendar(file);
      insert(db, "recorded", "data_recorded", "location history: left home 17:12");
      expect(db.prepare("SELECT native_id, time_basis, time_source FROM event ORDER BY id").all().map((r) => ({ ...r }))).toEqual([
        { native_id: "said", time_basis: "user_stated", time_source: null },
        { native_id: "told", time_basis: "message_received", time_source: null },
        { native_id: "recorded", time_basis: "data_recorded", time_source: "location history: left home 17:12" },
      ]);
      // Where it was read goes with a recorded time alone, and never empty; and no row is built again for it.
      expect(() => insert(db, "unsaid", "data_recorded", null)).toThrow(/CHECK/);
      expect(() => insert(db, "blank", "data_recorded", " ")).toThrow(/CHECK/);
      expect(() => insert(db, "stray", "user_stated", "location history")).toThrow(/CHECK/);
      expect(getCalendarMeta(db, "built:garden")).toBe("2026-11-30T10:00:00.000Z");
      db.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("lets a job's reads be kept in a calendar made before the trail had jobs, its reads and their ids kept", async () => {
    const dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-jobs-"));
    try {
      const file = join(dir, CALENDAR_FILE);
      // A calendar that ends with each night's row at its first event, as the code before the trail's jobs left it.
      const before = openCalendar(file);
      before.exec(`
        DROP TABLE content_read;
        CREATE TABLE content_read (
          id INTEGER PRIMARY KEY, at INTEGER NOT NULL, last_at INTEGER NOT NULL, reads INTEGER NOT NULL DEFAULT 1 CHECK (reads >= 1),
          surface TEXT NOT NULL CHECK (surface IN ('cli', 'app', 'viewer', 'mcp')), reader TEXT, what TEXT NOT NULL, scope_json TEXT NOT NULL, why TEXT
        );
        CREATE INDEX content_read_last_at ON content_read(last_at);
        INSERT INTO content_read (id, at, last_at, surface, reader, what, scope_json) VALUES (41, 1, 1, 'cli', 'made-up', 'timeline', '{}');
        ${UNDO_RECORDED} PRAGMA user_version = ${CALENDAR_SCHEMA_VERSION - 7}`);
      const keep = (db: typeof before) => db.prepare("INSERT INTO content_read (at, last_at, surface, reader, what, scope_json) VALUES (2, 2, 'job', 'a-made-up-job', 'photos-small', '{}')").run();
      expect(() => keep(before)).toThrow(/CHECK/);
      before.close();
      const db = openCalendar(file);
      keep(db);
      expect(db.prepare("SELECT id, surface, reader FROM content_read ORDER BY id").all().map((r) => ({ ...r }))).toEqual([
        { id: 41, surface: "cli", reader: "made-up" }, { id: 42, surface: "job", reader: "a-made-up-job" },
      ]);
      // Made again over a table that has it already, it keeps a job's read too.
      db.exec(`${UNDO_RECORDED} PRAGMA user_version = ${CALENDAR_SCHEMA_VERSION - 7}`);
      db.close();
      const again = openCalendar(file);
      expect(again.prepare("SELECT id FROM content_read ORDER BY id").all().map((r) => r.id)).toEqual([41, 42]);
      again.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // From before each night was one row, and from just before joined sessions were one.
  it.each([9, 6])("takes the sleep module's built mark away from a calendar %i steps behind, so its rows are built again once, and no other module's", async (behind) => {
    const dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-sleep-woke-"));
    try {
      const file = join(dir, CALENDAR_FILE);
      const before = openCalendar(file);
      before.exec(`${UNDO_RECORDED} PRAGMA user_version = ${CALENDAR_SCHEMA_VERSION - behind}`);
      setCalendarMeta(before, "built:sleep", "2026-11-30T10:00:00.000Z");
      setCalendarMeta(before, "built:garden", "2026-11-30T09:00:00.000Z");
      before.close();
      const db = openCalendar(file);
      expect(getCalendarMeta(db, "built:sleep")).toBeNull();
      expect(getCalendarMeta(db, "built:garden")).toBe("2026-11-30T09:00:00.000Z");
      db.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the event sink", () => {
  const row = (nativeId: string, over: Partial<CalendarRow> = {}): CalendarRow => ({
    module: "sample", origin: "made-up", nativeId, shape: "moment", kind: "thing", subkind: null, at: 1_000, atEnd: null, day: "2026-03-01", self: true,
    direction: null, size: null, hasContent: false, people: [2, 1, 2], facts: { b: 1, a: "x" }, summary: null, ...over,
  });

  it("adds, brings up to date, leaves alone, forgets, and replaces within kinds and days", () => {
    const sink = new EventSink(openCalendar(":memory:"));
    expect(sink.push("sample", [row("a"), row("b")])).toEqual({ added: 2, updated: 0, unchanged: 0, forgotten: 0 });
    // The same rows again, however their facts are ordered and however often someone is named, change nothing.
    expect(sink.push("sample", [row("a", { people: [2, 1], facts: { a: "x", b: 1 } }), row("b")])).toMatchObject({ added: 0, updated: 0, unchanged: 2 });
    expect(sink.push("sample", [row("a", { at: 2_000 })])).toMatchObject({ added: 0, updated: 1, unchanged: 0 });
    expect(sink.rowsOf("sample").map((r) => [r.nativeId, r.at, r.people])).toEqual([["a", 2_000, [2, 1]], ["b", 1_000, [2, 1]]]);
    expect(sink.forget("sample", [{ origin: "made-up", nativeId: "b" }, { origin: "made-up", nativeId: "nowhere" }])).toBe(1);
    // A replace within a kind forgets only that kind's rows not among the given; a replace within days only those days' summaries.
    sink.push("sample", [row("c", { kind: "other" }), row("d1", { kind: "sum", shape: "day", day: "2026-03-01", summary: { n: 1 } }), row("d2", { kind: "sum", shape: "day", day: "2026-03-02", summary: { n: 2 } })]);
    expect(sink.replace("sample", [row("e")], { kinds: ["thing"] })).toMatchObject({ added: 1, forgotten: 1 });
    expect(sink.rowsOf("sample").map((r) => r.nativeId)).toEqual(["c", "d1", "d2", "e"]);
    expect(sink.replace("sample", [], { kinds: ["sum"], days: ["2026-03-02"] })).toMatchObject({ forgotten: 1 });
    expect(ofKind(sink.rowsOf("sample"), "sum").map((r) => r.nativeId)).toEqual(["d1"]);
    expect(sink.summary()).toEqual([
      { module: "sample", kind: "other", shape: "moment", count: 1, firstDay: "2026-03-01", lastDay: "2026-03-01" },
      { module: "sample", kind: "sum", shape: "day", count: 1, firstDay: "2026-03-01", lastDay: "2026-03-01" },
      { module: "sample", kind: "thing", shape: "moment", count: 1, firstDay: "2026-03-01", lastDay: "2026-03-01" },
    ]);
    expect(sink.modules()).toEqual(["sample"]);
    expect(() => sink.push("other", [row("x")])).toThrow(/pushed as other's/);
  });

  it("reads the moments of any module over a span, of some kinds or all, by when each began", () => {
    const sink = new EventSink(openCalendar(":memory:"));
    sink.push("sample", [row("before", { at: 100, atEnd: 400 }), row("inside", { at: 1_000 }), row("ended", { at: 50, atEnd: 90 }), row("after", { at: 2_000 }), row("ends at its start", { at: 200, atEnd: 300 }), row("at its start", { at: 300 })]);
    sink.push("other", [row("night", { module: "other", kind: "sleep", at: 500, atEnd: 1_500 }), row("sum", { module: "other", shape: "day", kind: "sum", summary: { n: 1 } })]);
    // A moment that runs into the span counts, as does one with no end begun at its start; one ended before it or just as
    // it begins, one begun at its end and a day summary do not.
    expect(sink.rowsBetween(300, 2_000).map((r) => r.nativeId)).toEqual(["before", "at its start", "night", "inside"]);
    expect(sink.rowsBetween(300, 2_000, ["sleep"]).map((r) => r.nativeId)).toEqual(["night"]);
    expect(sink.rowsBetween(300, 2_000, [])).toEqual([]);
  });

  it("counts a module's rows, each module's apart", () => {
    const sink = new EventSink(openCalendar(":memory:"));
    sink.push("sample", [row("a"), row("b")]);
    sink.push("other", [row("c", { module: "other" })]);
    expect([sink.count("sample"), sink.count("other"), sink.count("nobody"), sink.count()]).toEqual([2, 1, 0, 3]);
  });

  it("keeps when a moment told after the fact was told, beside its own time, and none for one a source timed", () => {
    const sink = new EventSink(openCalendar(":memory:"));
    sink.push("sample", [row("told", { toldAt: 5_000 }), row("timed")]);
    expect(sink.rowsOf("sample").map((r) => [r.nativeId, r.toldAt])).toEqual([["timed", undefined], ["told", 5_000]]);
    // How a told moment's time is known is kept beside it, and a change of it alone is a change of the row.
    sink.push("sample", [row("told", { toldAt: 5_000, timeBasis: "message_received" })]);
    expect(sink.rowsOf("sample").find((r) => r.nativeId === "told")).toMatchObject({ toldAt: 5_000, timeBasis: "message_received" });
    sink.push("sample", [row("told", { toldAt: 5_000 })]);
    expect(sink.push("sample", [row("told", { toldAt: 5_000 }), row("timed")])).toMatchObject({ updated: 0, unchanged: 2 });
    // A told-at the module no longer gives is taken off the row.
    expect(sink.push("sample", [row("told")])).toMatchObject({ updated: 1 });
    expect(sink.rowsOf("sample").find((r) => r.nativeId === "told")).not.toHaveProperty("toldAt");
  });

  it("gives a calendar from before told-at the column, and builds it again once so every told row takes it from its store", async () => {
    const dir = await mkdtemp(join(tmpdir(), "life-archive-calendar-told-"));
    try {
      const file = join(dir, CALENDAR_FILE);
      const before = openCalendar(file);
      before.exec("DROP TABLE day_close; DROP TABLE day_refile; DROP TABLE event_where; ALTER TABLE event DROP COLUMN time_source; ALTER TABLE event DROP COLUMN time_basis; ALTER TABLE event DROP COLUMN told_at");
      setCalendarMeta(before, "built", "then");
      before.exec("PRAGMA user_version = 4");
      before.close();
      const db = openCalendar(file);
      expect((db.prepare("SELECT name FROM pragma_table_info('event')").all() as Array<{ name: string }>).map((c) => c.name)).toContain("told_at");
      expect(getCalendarMeta(db, "built")).toBeNull();
      db.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compares rows by what they say: their facts in one order, their people each once and in the order given", () => {
    expect(rowText(row("a", { people: [2, 1], facts: { b: 1, a: "x" } }))).toBe(rowText(row("a", { people: [2, 1, 2], facts: { a: "x", b: 1 } })));
    expect(canonical(row("a")).people).toEqual([2, 1]);
    expect(rowText(row("a", { people: [2, 1] }))).not.toBe(rowText(row("a", { people: [1, 2] })));
    expect(rowText(row("a"))).not.toBe(rowText(row("a", { hasContent: true })));
  });
});

describe("a module the calendar cannot ask", () => {
  it("leaves a broken module alone too: nothing can ask its store, so its rows are no drift", async () => {
    const folder = await mkdtemp(join(tmpdir(), "calendar-broken-"));
    const broken = await Archive.open(folder, { stores: { on: [], off: [], broken: [{ id: "sample", folder, stage: "database", problem: "its database could not be opened" }] } });
    try {
      broken.calendar.sink.push("sample", [{
        module: "sample", origin: "made-up", nativeId: "w1", shape: "moment", kind: "workout", subkind: "run", at: NOW, atEnd: NOW + 1_000, day: "2026-10-15", self: true,
        direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
      }]);
      expect(broken.calendar.drift()).toEqual([]);
      broken.calendar.rebuild();
      expect(broken.calendar.sink.rowsOf("sample").map((r) => r.nativeId)).toEqual(["w1"]);
    } finally {
      broken.close();
      await rm(folder, { recursive: true, force: true });
    }
  });
});

describe("a module this checkout does not have", () => {
  const row = (module: string, nativeId: string): CalendarRow => ({
    module, origin: "made-up", nativeId, shape: "moment", kind: "thing", subkind: null, at: NOW, atEnd: null, day: "2026-10-15", self: true,
    direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
  });

  it("is absent, counted by module and no drift once drift knows what is installed, and a rebuild leaves its rows; a real difference is still drift", () => {
    const db = openCalendar(":memory:");
    const sink = new EventSink(db);
    sink.push("pond", [row("pond", "p1"), row("pond", "p2")]);
    sink.push("pond-life", [row("pond-life", "l1")]);
    sink.push("quiet", [row("quiet", "q1")]);
    const calendar = new CalendarPush(db, new Map([["sample", () => [row("sample", "s1")]]]), new Set(["quiet"]), sink);
    const installed = new Set(["sample", "quiet", "plain"]);
    expect(calendar.absent(installed)).toEqual([{ module: "pond", rows: 2 }, { module: "pond-life", rows: 1 }]);
    expect(calendar.drift(installed)).toEqual([{ module: "sample", origin: "made-up", nativeId: "s1", kind: "thing", change: "missing" }]);
    // Not told what is installed, every row of a module it knows nothing of is drift, as before.
    expect(calendar.drift().map((d) => `${d.module} ${d.nativeId} ${d.change}`)).toEqual(["sample s1 missing", "pond p1 extra", "pond p2 extra", "pond-life l1 extra"]);
    calendar.rebuild();
    expect(calendar.drift(installed)).toEqual([]);
    expect(sink.modules()).toEqual(["pond", "pond-life", "quiet", "sample"]);
    expect(calendar.absent(installed)).toEqual([{ module: "pond", rows: 2 }, { module: "pond-life", rows: 1 }]);
    // A module installed whose store holds nothing of a row the calendar has: a real difference.
    sink.push("plain", [row("plain", "x1")]);
    expect(calendar.drift(installed)).toEqual([{ module: "plain", origin: "made-up", nativeId: "x1", kind: "thing", change: "extra" }]);
    expect(calendar.absent(installed).map((a) => a.module)).toEqual(["pond", "pond-life"]);
  });

  it("is said apart by `calendar check`, which exits 0 for it and 1 for a real difference, and `calendar rebuild` leaves its rows and says so", async () => {
    const root = await mkdtemp(join(tmpdir(), "life-archive-calendar-absent-"));
    try {
      const modules = join(root, "checkout-modules");
      await installGarden(modules);
      const archive = join(root, "archive");
      await mkdir(archive);
      const calendar = openCalendar(join(archive, CALENDAR_FILE));
      const sink = new EventSink(calendar);
      setCalendarMeta(calendar, "built:garden", "2026-10-15T10:00:00.000Z");
      sink.push("pond", [row("pond", "p1"), row("pond", "p2"), row("pond", "p3")]);
      sink.push("pond-life", [row("pond-life", "l1")]);
      calendar.close();
      const script = fileURLToPath(new URL("../archive/cli.ts", import.meta.url));
      const run = (...args: string[]) =>
        promisify(execFile)(process.execPath, ["--no-warnings", script, "calendar", ...args, "--data", archive], { env: { ...process.env, ...gardenInheritedEnv(modules) } }).then(
          ({ stdout }) => ({ code: 0, stdout }),
          (error: { code: number; stdout: string }) => ({ code: error.code, stdout: error.stdout }),
        );
      const absent = [
        "3 rows of pond, a module not installed in this checkout: left as they are",
        "1 row of pond-life, a module not installed in this checkout: left as it is",
      ];
      expect(await run("check")).toEqual({ code: 0, stdout: [...absent, "The calendar is what the archive would push: nothing to change.", ""].join("\n") });
      expect(JSON.parse((await run("check", "--json")).stdout)).toEqual({ drift: [], absent: [{ module: "pond", rows: 3 }, { module: "pond-life", rows: 1 }], unbuilt: [] });
      const rebuilt = await run("rebuild");
      expect(rebuilt.code).toBe(0);
      expect(rebuilt.stdout.split("\n").slice(-4)).toEqual([...absent, "Calendar rebuilt from the archive: 4 rows.", ""]);
      // The summary says when each module's rows were last built: the garden's by the rebuild, the absent ones never.
      const summary = (await run()).stdout.split("\n");
      expect(summary.slice(-3)).toEqual(["4 rows.", expect.stringMatching(/^garden: built at \d{4}-\d{2}-\d{2}T/), ""]);
      expect(summary[summary.length - 2]).not.toContain("2026-10-15T10:00:00.000Z");
      expect(Object.keys(JSON.parse((await run("--json")).stdout).built)).toEqual(["garden"]);

      // A row of the garden, which is installed and holds nothing of it: a real difference, which fails.
      const again = openCalendar(join(archive, CALENDAR_FILE));
      new EventSink(again).push("garden", [row("garden", "g1")]);
      again.close();
      expect(await run("check")).toEqual({
        code: 1,
        stdout: ["garden thing made-up g1: extra", ...absent, "1 row a rebuild would change (npm run archive -- calendar rebuild).", ""].join("\n"),
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
