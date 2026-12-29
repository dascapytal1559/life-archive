// The logbook's store as its kinds came (logbook.ts): every entry from before kinds a plain one, and each edit kept
// before them brought forward once to say so, so an undo of it puts back the kind it had; a kind there is not refused
// by the store itself; meals' coming (1 December 2026) keeps every entry's kind and every edit as they were; and an
// entry's kind carried to its calendar row as its subkind (none for a plain one).

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { Logbook, LOGBOOK_DATABASE } from "./logbook.ts";

const NOW = Date.parse("2026-11-20T12:00:00+11:00");
/** The first step of the kinds: the one that gives every entry its kind. */
const KINDS_FROM = LOGBOOK_DATABASE.migrations.findIndex((step) => /^ALTER TABLE entry ADD COLUMN kind\b/.test(step));
if (KINDS_FROM < 1) throw new Error("the logbook's migrations have no step giving an entry its kind");
/** The first step of meals: the one that moves the kind to a column whose CHECK knows them. */
const MEALS_FROM = LOGBOOK_DATABASE.migrations.findIndex((step) => /^ALTER TABLE entry ADD COLUMN kind_next\b/.test(step));
if (MEALS_FROM <= KINDS_FROM) throw new Error("the logbook's migrations have no step making room for meals");

describe("the logbook's kinds", () => {
  it("makes every entry from before them a plain one, and brings each edit kept before them forward, so an undo still works", () => {
    const db = new DatabaseSync(":memory:");
    for (const step of LOGBOOK_DATABASE.migrations.slice(0, KINDS_FROM)) db.exec(step);
    db.prepare("INSERT INTO entry (id, what, day, time, note, logged_by, logged_at) VALUES (1, 'Haircut', '2026-11-10', NULL, '', 'test', ?)").run(NOW);
    db.prepare("INSERT INTO entry_edit (entry, before_json, edited_by, edited_at) VALUES (1, ?, 'test', ?)").run(
      JSON.stringify({ what: "Barber", day: "2026-11-10", time: null, endDay: null, endTime: null, timeBasis: null, note: "" }), NOW,
    );
    for (const step of LOGBOOK_DATABASE.migrations.slice(KINDS_FROM)) db.exec(step);
    const logbook = new Logbook(db);
    expect(logbook.get(1)).toMatchObject({ kind: "entry", what: "Haircut" });
    expect(JSON.parse((db.prepare("SELECT before_json FROM entry_edit").get() as { before_json: string }).before_json)).toMatchObject({ kind: "entry", what: "Barber" });
    const undone = logbook.undo(1, { editedBy: "test", why: null, now: NOW })!;
    expect(undone.entry).toMatchObject({ kind: "entry", what: "Barber" });
    expect(undone.changed).toEqual(["what"]);
  });

  it("keeps each entry's kind, its words and its edits as meals come", () => {
    const db = new DatabaseSync(":memory:");
    for (const step of LOGBOOK_DATABASE.migrations.slice(0, MEALS_FROM)) db.exec(step);
    db.prepare("INSERT INTO entry (id, kind, what, day, time, note, logged_by, logged_at) VALUES (1, 'coffee', 'Last coffee', '2026-11-19', '13:30', 'A made-up flat white.', 'test', ?)").run(NOW);
    db.prepare("INSERT INTO entry (id, what, day, time, note, logged_by, logged_at) VALUES (2, 'Dinner', '2026-11-19', '19:00', '', 'test', ?)").run(NOW);
    db.prepare("INSERT INTO entry_edit (entry, before_json, edited_by, edited_at) VALUES (2, ?, 'test', ?)").run(
      JSON.stringify({ kind: "entry", what: "Tea", day: "2026-11-19", time: "19:00", endDay: null, endTime: null, timeBasis: null, note: "" }), NOW,
    );
    expect(() => db.prepare("UPDATE entry SET kind = 'meal' WHERE id = 2").run()).toThrow(/CHECK constraint failed/);
    for (const step of LOGBOOK_DATABASE.migrations.slice(MEALS_FROM)) db.exec(step);
    const logbook = new Logbook(db);
    expect(logbook.all().map(({ id, kind, what, note }) => ({ id, kind, what, note }))).toEqual([
      { id: 1, kind: "coffee", what: "Last coffee", note: "A made-up flat white." },
      { id: 2, kind: "entry", what: "Dinner", note: "" },
    ]);
    expect(db.prepare("SELECT count(*) AS n FROM entry_edit").get()).toEqual({ n: 1 });
    logbook.edit(2, { ...logbook.get(2)!, kind: "meal" }, { editedBy: "test", why: null, now: NOW });
    expect(logbook.calendarRows()).toMatchObject([{ nativeId: "entry/1", subkind: "coffee" }, { nativeId: "entry/2", kind: "logbook_entry", subkind: "meal" }]);
  });

  it("refuses a kind there is not, and carries a coffee's to its calendar row", () => {
    const db = new DatabaseSync(":memory:");
    for (const step of LOGBOOK_DATABASE.migrations) db.exec(step);
    const logbook = new Logbook(db);
    const ask = { what: "Last coffee", day: "2026-11-19", time: "13:30", endDay: null, endTime: null, note: "", loggedBy: "test", why: null, now: NOW };
    logbook.add({ ...ask, kind: "coffee" });
    logbook.add(ask);
    expect(logbook.calendarRows()).toMatchObject([{ kind: "logbook_entry", subkind: "coffee" }, { kind: "logbook_entry", subkind: null }]);
    expect(() => logbook.add({ ...ask, kind: "tea" as "coffee" })).toThrow(/CHECK constraint failed/);
  });
});
