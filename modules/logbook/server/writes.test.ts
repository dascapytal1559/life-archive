// The logbook's erase (writes.ts) over a folder of the test's own, when the calendar's forget cannot blank the core's
// record of edits (core.sqlite held by another write past its wait) or cannot write the calendar (calendar.sqlite
// held): the entry, its row and its record are kept as they were, so trying again erases them all; never an entry gone
// with its record left, nor a record blanked for an entry still kept.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import logbookModule from "../module.ts";
import { entryKey, Logbook } from "./logbook.ts";
import { entryState } from "./tableEditor.ts";
import { END_NEEDS_SAID_START, LogbookWrites } from "./writes.ts";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-writes-"));
  life = await testingLifeArchive(root, logbookModule);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

describe("erasing a logbook entry", () => {
  it("keeps the entry when the record of edits cannot be blanked, and erases it on the next try", () => {
    const calendar = life.module.context.calendar;
    let busy = true;
    const logbook = new Logbook(life.module.db!);
    const writes = new LogbookWrites(logbook, {
      ...calendar,
      forget: (keys) => {
        if (busy) throw new Error("database is locked");
        calendar.forget(keys);
      },
    });
    const entry = writes.add({ what: "Made-up walk", day: "2026-11-05", time: "10:00" }, { by: "garden-agent", why: null, now: Date.now() });

    expect(() => writes.erase(entry.id, Date.now())).toThrow("database is locked");
    expect(logbook.get(entry.id)).toMatchObject({ id: entry.id, what: "Made-up walk" });

    busy = false;
    expect(writes.erase(entry.id, Date.now())).toMatchObject({ id: entry.id });
    expect(logbook.get(entry.id)).toBeNull();
    expect(life.archive.calendarDb.prepare("SELECT count(*) AS n FROM event WHERE module = 'logbook'").get()).toEqual({ n: 0 });
  });

  it("keeps the entry on the calendar and in the logbook when the core's record is held past its wait, and erases it once it is not", () => {
    const logbook = new Logbook(life.module.db!);
    const writes = new LogbookWrites(logbook, life.module.context.calendar);
    const entry = writes.add({ what: "Made-up chore", day: "2026-11-06", time: "11:00" }, { by: "garden-agent", why: null, now: Date.now() });
    const key = entryKey(entry.id);
    const core = life.archive.coreDb;
    core.prepare(
      "INSERT INTO table_edit (at, surface, kind, module, origin, native_id, row_kind, field, before_json, after_json, receipt) VALUES (?, 'app', 'logbook', 'logbook', ?, ?, 'entry', 'what', '\"Made-up chores\"', '\"Made-up chore\"', '{}')",
    ).run(Date.now(), key.origin, key.nativeId);
    const onCalendar = () => (life.archive.calendarDb.prepare("SELECT count(*) AS n FROM event WHERE module = 'logbook' AND native_id = ?").get(key.nativeId) as { n: number }).n;
    const erasedEdits = () => (core.prepare("SELECT count(*) AS n FROM table_edit WHERE native_id = ? AND erased = 1").get(key.nativeId) as { n: number }).n;

    core.exec("PRAGMA busy_timeout = 50");
    const holder = new DatabaseSync(core.location()!);
    holder.exec("BEGIN IMMEDIATE");
    try {
      expect(() => writes.erase(entry.id, Date.now())).toThrow(/locked|busy/i);
    } finally {
      holder.exec("ROLLBACK");
      holder.close();
    }
    expect(logbook.get(entry.id)).toMatchObject({ what: "Made-up chore" });
    expect([onCalendar(), erasedEdits()]).toEqual([1, 0]);

    expect(writes.erase(entry.id, Date.now())).toMatchObject({ id: entry.id });
    expect(logbook.get(entry.id)).toBeNull();
    expect([onCalendar(), erasedEdits()]).toEqual([0, 1]);
  });

  it("keeps the entry, its calendar row and its record unblanked when the calendar is held past its wait, and erases them once it is not", () => {
    const logbook = new Logbook(life.module.db!);
    const writes = new LogbookWrites(logbook, life.module.context.calendar);
    const entry = writes.add({ what: "Made-up errand", day: "2026-11-07", time: "12:00" }, { by: "garden-agent", why: null, now: Date.now() });
    const key = entryKey(entry.id);
    const core = life.archive.coreDb;
    core.prepare(
      "INSERT INTO table_edit (at, surface, kind, module, origin, native_id, row_kind, field, before_json, after_json, receipt) VALUES (?, 'app', 'logbook', 'logbook', ?, ?, 'entry', 'what', '\"Made-up errands\"', '\"Made-up errand\"', '{}')",
    ).run(Date.now(), key.origin, key.nativeId);
    const onCalendar = () => (life.archive.calendarDb.prepare("SELECT count(*) AS n FROM event WHERE module = 'logbook' AND native_id = ?").get(key.nativeId) as { n: number }).n;
    const record = () => core.prepare("SELECT erased, before_json AS before FROM table_edit WHERE native_id = ?").all(key.nativeId);

    life.archive.calendarDb.exec("PRAGMA busy_timeout = 50");
    const holder = new DatabaseSync(life.archive.calendarDb.location()!);
    holder.exec("BEGIN IMMEDIATE");
    try {
      expect(() => writes.erase(entry.id, Date.now())).toThrow(/locked|busy/i);
    } finally {
      holder.exec("ROLLBACK");
      holder.close();
    }
    expect(logbook.get(entry.id)).toMatchObject({ what: "Made-up errand" });
    expect(onCalendar()).toBe(1);
    expect(record()).toEqual([{ erased: 0, before: '"Made-up errands"' }]);

    expect(writes.erase(entry.id, Date.now())).toMatchObject({ id: entry.id });
    expect(logbook.get(entry.id)).toBeNull();
    expect(onCalendar()).toBe(0);
    expect(record()).toEqual([expect.objectContaining({ erased: 1 })]);
  });

  it("keeps the entry, its calendar row and its record when the logbook's own delete cannot be made", () => {
    const logbook = new Logbook(life.module.db!);
    const writes = new LogbookWrites(logbook, life.module.context.calendar);
    const entry = writes.add({ what: "Made-up errand", day: "2026-11-07", time: "12:00" }, { by: "garden-agent", why: null, now: Date.now() });
    const key = entryKey(entry.id);
    const onCalendar = () => (life.archive.calendarDb.prepare("SELECT count(*) AS n FROM event WHERE module = 'logbook' AND native_id = ?").get(key.nativeId) as { n: number }).n;

    life.module.db!.exec("PRAGMA busy_timeout = 50");
    const holder = new DatabaseSync(life.module.db!.location()!);
    holder.exec("BEGIN IMMEDIATE");
    try {
      expect(() => writes.erase(entry.id, Date.now())).toThrow(/locked|busy/i);
    } finally {
      holder.exec("ROLLBACK");
      holder.close();
    }
    expect(logbook.get(entry.id)).toMatchObject({ what: "Made-up errand" });
    expect(onCalendar()).toBe(1);

    expect(writes.erase(entry.id, Date.now())).toMatchObject({ id: entry.id });
    expect([logbook.get(entry.id), onCalendar()]).toEqual([null, 0]);
  });

  it("forgets nothing for an entry that is not kept", () => {
    let forgotten = 0;
    const writes = new LogbookWrites(new Logbook(life.module.db!), { ...life.module.context.calendar, forget: () => void forgotten++ });
    expect(writes.erase(404, Date.now())).toBeNull();
    expect(writes.erase(404, Date.now(), { keptAside: true })).toBeNull();
    expect(forgotten).toBe(0);
  });
});

describe("an end given by an edit", () => {
  it("is kept for a start he said or one logged before how a time was known was kept, and refused for one from the arrival", () => {
    const logbook = new Logbook(life.module.db!);
    const writes = new LogbookWrites(logbook, life.module.context.calendar);
    const by = { by: "garden-agent", why: null, now: Date.now() };
    const said = writes.add({ what: "Made-up lesson", day: "2026-11-02", time: "10:00" }, by);
    const older = writes.add({ what: "Made-up visit", day: "2026-11-01", time: "09:00" }, by);
    life.module.db!.prepare("UPDATE entry SET time_basis = NULL WHERE id = ?").run(older.id);
    const arrival = writes.add({ what: "Made-up errand", day: "2026-11-03", time: "14:32", timeBasis: "message_received" }, by);

    expect(writes.edit(said.id, { end: "11:00" }, by)?.entry).toMatchObject({ endDay: "2026-11-02", endTime: "11:00", timeBasis: "user_stated" });
    expect(writes.edit(older.id, { end: "10:30" }, by)?.entry).toMatchObject({ endDay: "2026-11-01", endTime: "10:30", timeBasis: null });
    expect(() => writes.edit(arrival.id, { end: "15:00" }, by)).toThrow(END_NEEDS_SAID_START);
    expect(logbook.get(arrival.id)).toMatchObject({ endTime: null, timeBasis: "message_received" });

    expect(entryState(logbook.get(older.id)!).ends).toEqual({ value: "2026-11-01T10:30" });
    expect(entryState(logbook.get(arrival.id)!).ends).toEqual({ value: null, locked: `${END_NEEDS_SAID_START}: give When its time first` });
    expect(writes.edit(arrival.id, { time: "14:32", end: "15:00" }, by)?.entry).toMatchObject({ endTime: "15:00", timeBasis: "user_stated" });
    expect(entryState(logbook.get(arrival.id)!).ends).toEqual({ value: "2026-11-03T15:00" });
  });
});
