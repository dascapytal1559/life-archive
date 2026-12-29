// A logged call with no time keeps its day as text (loggedTimeMigrations.ts's untimedCallDayMigration, manualCalls.ts's
// `day`): the migration gives each one there the date its midnight is in, its logged changes too, so an undo puts it
// back with it; a call logged or moved by its date alone keeps the day it is given; and it is read back at that day's
// midnight in the archive's zone of now, so another zone setting moves it to no other date (told.ts's untimedAt). On
// made-up people in a fresh temporary folder.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LOCALE, TIME_ZONE, wallClock } from "life-archive/sdk/server.ts";
import { setClock } from "life-archive/sdk/testing.ts";
import { callsOf } from "./calls.ts";
import { MIGRATIONS, openArchive } from "./db.ts";
import { untimedCallDayMigration } from "./loggedTimeMigrations.ts";
import { untimedAt } from "./told.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "fm-untimed-day-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("a logged call with no time's day", () => {
  it("is given by the migration to each one there, its logged changes too, and to none with a time", () => {
    const file = join(dir, "archive.sqlite");
    let db = openArchive(file, { version: MIGRATIONS.indexOf(untimedCallDayMigration) });
    const ada = Number(db.prepare("INSERT INTO person (name, name_source, created_at) VALUES ('Ada Sample', 'captain', 0)").run().lastInsertRowid);
    const midnight = wallClock("2026-11-12", "00:00");
    const call = (at: number, untimed: number) => Number(db
      .prepare("INSERT INTO manual_call (call_group, person_id, at, duration_seconds, app, untimed, created_at) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM manual_call), ?, ?, 600, 'phone', ?, 5)")
      .run(ada, at, untimed).lastInsertRowid);
    const untimed = call(midnight, 1);
    const timed = call(wallClock("2026-11-12", "19:30"), 0);
    db.prepare("INSERT INTO changeset (id, at, surface, action, summary_json) VALUES (1, ?, 'app', 'call add', '{}')").run(Date.now());
    const logged = JSON.stringify({ id: untimed, call_group: untimed, person_id: ada, at: midnight, duration_seconds: 600, app: "phone", untimed: 1, created_at: 5 });
    db.prepare("INSERT INTO change_row (changeset_id, tbl, row_key, before_json, after_json) VALUES (1, 'manual_call', ?, NULL, ?)").run(JSON.stringify([untimed]), logged);
    db.close();

    db = openArchive(file);
    const days = db.prepare("SELECT id, untimed, day FROM manual_call ORDER BY id").all().map((row) => ({ ...row }));
    expect(days).toEqual([{ id: untimed, untimed: 1, day: "2026-11-12" }, { id: timed, untimed: 0, day: null }]);
    const after = JSON.parse((db.prepare("SELECT after_json FROM change_row WHERE changeset_id = 1").get() as { after_json: string }).after_json);
    expect(after).toMatchObject({ untimed: 1, day: "2026-11-12" });
    // A day on a call with a time, or a day that is no date, the schema refuses.
    expect(() => db.prepare("UPDATE manual_call SET day = '2026-11-12' WHERE id = ?").run(timed)).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE manual_call SET day = '12 Nov' WHERE id = ?").run(untimed)).toThrow(/CHECK/);
    db.close();
  });

  it("is read back at that day's midnight in the archive's zone of now, whatever midnight it was kept at", () => {
    // Kept at a midnight read in another zone (an hour off): read at the day's own.
    const kept = wallClock("2026-11-12", "00:00") - 3_600_000;
    expect(untimedAt({ at: kept, untimed: 1, day: "2026-11-12" })).toBe(wallClock("2026-11-12", "00:00"));
    // One with a time is its own.
    expect(untimedAt({ at: kept, untimed: 0, day: null })).toBe(kept);
  });

  it("is read back on its own day after the zone setting changes, never the day its kept instant falls on", () => {
    const was = { timeZone: TIME_ZONE, locale: LOCALE };
    try {
      setClock({ timeZone: "Australia/Sydney", locale: "en-AU" });
      const db = openArchive(join(dir, "archive.sqlite"));
      const ada = Number(db.prepare("INSERT INTO person (name, name_source, created_at) VALUES ('Ada Sample', 'captain', 0)").run().lastInsertRowid);
      // Logged for 19 November with no time at +11:00: kept at 2026-11-18T13:00Z.
      const kept = wallClock("2026-11-19", "00:00");
      expect(kept).toBe(Date.parse("2026-11-18T13:00:00Z"));
      db.prepare("INSERT INTO manual_call (call_group, person_id, at, duration_seconds, app, untimed, day, created_at) VALUES (1, ?, ?, 600, 'phone', 1, '2026-11-19', 5)").run(ada, kept);
      setClock({ timeZone: "America/Los_Angeles", locale: "en-US" });
      expect(callsOf(db, ada).map((call) => call.at)).toEqual([Date.parse("2026-11-19T08:00:00Z")]);
      db.close();
    } finally {
      setClock(was);
    }
  });
});
