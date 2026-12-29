// Fitness's one-time repair of the core's record of edits (recordRepair.ts), on made-up workouts only: a workout
// corrected on the Workouts table and then deleted the way a delete did before its forget blanked the record (its
// tombstone laid, its rows gone, the calendar's forgotten without the record's) still has its values in the record;
// the next start blanks them, marks them erased and sets the flag, once; a later start leaves the record alone; and a
// repair that fails is said on standard error, the flag left unset, so the next start tries again.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Effect, getMeta, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { WorkoutEvent } from "../events.ts";
import exercise from "../module.ts";
import { applyWorkouts } from "./apply.ts";
import { layTombstones } from "./deletedWorkouts.ts";
import { blankDeletedRecordOnce, RECORD_REPAIRED } from "./recordRepair.ts";

const START = Date.parse("2026-03-08T07:00:00+11:00");
const RUN: WorkoutEvent = { kind: "workout", id: "run1", sport: "RUNNING", family: "run", at: START, endAt: START + 30 * 60_000, streams: {}, file: "/home/sample/run1.json", bytes: 100, distanceMeters: 5012 };
const KEY = { origin: "polar", nativeId: "run1" };

let root: string;
let dataDir: string;
let life: TestingLifeArchive;
const dbOf = (): DatabaseSync => (life.module.context as ModuleStore).db;

/** The core's record of the run's edits, as core.sqlite keeps it. */
const record = () =>
  life.archive.coreDb.prepare("SELECT field, before_json, after_json, erased FROM table_edit WHERE module = 'exercise' AND origin = ? AND native_id = ? ORDER BY id").all(KEY.origin, KEY.nativeId) as
    Array<{ field: string; before_json: string; after_json: string; erased: number }>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-exercise-record-repair-"));
  dataDir = join(root, "data");
  life = await testingLifeArchive(dataDir, exercise);
  // A new archive has nothing to repair: the first start sets the flag.
  expect(getMeta(dbOf(), RECORD_REPAIRED)).not.toBeNull();
  const db = dbOf();
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('polar', 'test', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
  life.archive.calendar.sink.push("exercise", applyWorkouts([RUN], db, { id: source, platform: "polar", kind: "export", seenAt: 0, folder: dataDir }).rows);
  const row = life.archive.calendarDb.prepare("SELECT id FROM event WHERE module = 'exercise' AND native_id = ?").get(KEY.nativeId) as { id: number };
  await Effect.runPromise(life.edits().edit("workouts", String(row.id), "sport", "PILATES", { surface: "app", who: null, why: null }));
  // Deleted as a delete did before its forget blanked the record: the tombstone, the rows, the calendar's alone.
  layTombstones(db, [{ origin: KEY.origin, id: KEY.nativeId, family: "run", at: RUN.at, endAt: RUN.endAt }], Date.now());
  db.prepare("DELETE FROM workout WHERE origin = ? AND native_id = ?").run(KEY.origin, KEY.nativeId);
  db.prepare("DELETE FROM workout_correction WHERE origin = ? AND native_id = ?").run(KEY.origin, KEY.nativeId);
  life.archive.calendar.sink.forget("exercise", [KEY], { forGood: true });
  // And from before the repair came.
  db.prepare("DELETE FROM meta WHERE key = ?").run(RECORD_REPAIRED);
});

afterEach(async () => {
  vi.restoreAllMocks();
  life.close();
  await rm(root, { recursive: true, force: true });
});

describe("Fitness's repair of the record of edits", () => {
  it("blanks what the record keeps of every workout a tombstone names at the next start, once", async () => {
    expect(record()).toEqual([{ field: "sport", before_json: JSON.stringify("RUNNING"), after_json: JSON.stringify("PILATES"), erased: 0 }]);
    life.close();
    life = await testingLifeArchive(dataDir, exercise);
    expect(record()).toEqual([{ field: "sport", before_json: "null", after_json: "null", erased: 1 }]);
    expect(getMeta(dbOf(), RECORD_REPAIRED)).toMatch(/^\d+$/);
    expect(life.edits().list({ kind: "workouts" }).map((edit) => [edit.label, edit.before, edit.after, edit.final])).toEqual([["Sport", null, null, "erased for good"]]);

    // Done once: a record row of it written after (made up here) is left as it is at the next start.
    life.archive.coreDb.prepare(
      `INSERT INTO table_edit (at, surface, who, kind, module, origin, native_id, row_kind, field, before_json, after_json, receipt, undoes)
       VALUES (1, 'app', NULL, 'workouts', 'exercise', ?, ?, 'workout', 'distance', '5.01', '6.02', '{}', NULL)`,
    ).run(KEY.origin, KEY.nativeId);
    life.close();
    life = await testingLifeArchive(dataDir, exercise);
    expect(record().map((row) => row.erased)).toEqual([1, 0]);
  });

  it("never stops the module: one that fails is said on standard error, its flag left unset, and done at the next try", () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing: Pick<ModuleLive, "calendar"> = {
      calendar: { ...life.module.context.calendar, forget: () => { throw new Error("the archive is not available: a made-up failure"); } },
    };
    blankDeletedRecordOnce({ db: dbOf(), ...failing });
    expect(said.mock.calls.map((call) => call[0])).toEqual([
      "Fitness could not yet blank what the core's record of edits keeps of the workouts deleted before it blanked them (the archive is not available: a made-up failure): it tries again at the next start.",
    ]);
    expect(getMeta(dbOf(), RECORD_REPAIRED)).toBeNull();
    expect(record().map((row) => row.erased)).toEqual([0]);
    blankDeletedRecordOnce({ db: dbOf(), calendar: life.module.context.calendar }, 1_000);
    expect(getMeta(dbOf(), RECORD_REPAIRED)).toBe("1000");
    expect(record().map((row) => row.erased)).toEqual([1]);
    expect(said).toHaveBeenCalledTimes(1);
  });
});
