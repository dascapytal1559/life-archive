import { describe, expect, it } from "vitest";
import { Result } from "effect";
import { DatabaseSync } from "node:sqlite";
import {
  completion,
  derive,
  statusReport,
  TABLE_SQL,
  validateException,
  type Cell,
  type ExceptionRow,
} from "../src/applicability.ts";
import { habitById, type Habit, type Habits } from "../src/habits.ts";
import { TEST_HABITS } from "./helpers/fixtures.ts";

/** The made-up habits as the store reads them back (by id), every field filled. */
const HABITS: Habits = TEST_HABITS.map(
  (r): Habit => ({
    id: r.id as string,
    field: r.id as string,
    name: r.name as string,
    doing: null,
    measure: r.measure as Habit["measure"],
    since: (r.since as string | null | undefined) ?? null,
    until: null,
    due_by: (r.due_by as string | undefined) ?? null,
    journal: r.journal === true,
    position: r.position as number,
  }),
).toSorted((a, b) => (a.id < b.id ? -1 : 1));
const habit = (id: string): Habit => habitById(HABITS, id) as Habit;

const TRAVEL: ExceptionRow = {
  id: "example-travel",
  habit: "fruit",
  start_date: "2026-09-17",
  end_date: "2026-09-24",
  reason: "Travel",
};
const PRESTART: ExceptionRow = {
  id: "example-prestart",
  habit: "wall_sit",
  start_date: null,
  end_date: "2026-09-16",
  reason: "Not started",
};

const cell = (...args: Parameters<typeof derive>): Cell => Result.getOrThrow(derive(...args));
const failure = (result: Result.Result<unknown, { _tag: string }>): string => {
  if (Result.isSuccess(result)) throw new Error("expected a failure");
  return result.failure._tag;
};

describe("applicability", () => {
  it("inclusive travel boundaries", () => {
    expect(
      ["2026-09-16", "2026-09-17", "2026-09-24", "2026-09-25"].map(
        (d) => cell(habit("fruit"), d, null, [TRAVEL], "2026-09-30").status,
      ),
    ).toEqual(["not_done", "not_applicable", "not_applicable", "not_done"]);
  });
  it("prestart null bound and first day", () => {
    expect(cell(habit("wall_sit"), "2026-08-23", null, [PRESTART], "2026-10-01").status).toBe("not_applicable");
    expect(cell(habit("wall_sit"), "2026-09-17", 67, [PRESTART], "2026-10-01").status).toBe("done");
  });
  it("positive unknown-duration source conflict stops", () => {
    for (const day of ["2026-09-15", "2026-09-16"]) {
      expect(failure(derive(habit("wall_sit"), day, null, [PRESTART], "2026-10-01", true))).toBe("ApplicabilityConflict");
    }
  });
  it("explicit positive exception conflict stops", () => {
    expect(failure(derive(habit("fruit"), "2026-09-17", true, [TRAVEL], "2026-10-01"))).toBe("ApplicabilityConflict");
  });
  it("missing closed is derived without mutating raw", () => {
    const c = cell(habit("fruit"), "2026-09-16", null, [], "2026-09-30");
    expect(c.raw).toBeNull();
    expect(c.basis).toBe("missing_after_close");
  });
  it("open day and future are not counted as failures", () => {
    const cells = ["2026-10-01", "2026-10-02"].map((d) => cell(habit("fruit"), d, null, [], "2026-09-30"));
    expect(cells.every((x) => x.status === "unreported")).toBe(true);
    expect(completion(cells)).toEqual({ done: 0, applicable: 0, percentage: null });
  });
  it("complete open day closes at once", () => {
    // 2026-10-02 is open until 06:00 on 2026-10-03; 2026-10-03 is upcoming.
    const done = { water: true, fruit: true, yoga: true, diary: true, wall_sit: 60 };
    const rituals = [
      { date: "2026-10-01", ...done, fruit: false },
      { date: "2026-10-02", ...done },
      { date: "2026-10-03", ...done },
    ];
    const report = Result.getOrThrow(statusReport(HABITS, rituals, [], [], "2026-10-03T00:00:00+10:00"));
    expect(report.records.map((r) => r.period)).toEqual(["closed", "closed", "upcoming"]);
    expect(report.active_period.period).toBe("closed");
    expect(report.active_period.closes_at).toBe("2026-10-03T06:00:00+10:00");
    expect(report.by_habit.fruit).toEqual({ done: 1, applicable: 2, percentage: 50 });
    expect(report.completion).toEqual({ done: 9, applicable: 10, percentage: 90 });
  });
  it("incomplete open day stays open, and un-ticking reopens it", () => {
    const asOf = "2026-10-03T00:00:00+10:00";
    for (const patch of [{ diary: null }, { diary: false }, { wall_sit: 0 }]) {
      const ritual = {
        date: "2026-10-02",
        water: true,
        fruit: true,
        yoga: true,
        diary: true,
        wall_sit: 60,
        ...patch,
      };
      const report = Result.getOrThrow(statusReport(HABITS, [ritual], [], [], asOf));
      expect(report.records[0]!.period).toBe("open");
      expect(report.completion).toEqual({ done: 0, applicable: 0, percentage: null });
    }
  });
  it("N/A habits do not stop an open day closing", () => {
    const ritual = {
      date: "2026-10-02",
      water: true,
      fruit: null,
      yoga: true,
      diary: true,
      wall_sit: 60,
    };
    const away = { ...TRAVEL, start_date: "2026-10-02", end_date: "2026-10-02" };
    const report = Result.getOrThrow(statusReport(HABITS, [ritual], [], [away], "2026-10-03T00:00:00+10:00"));
    expect(report.records[0]!.period).toBe("closed");
    expect(report.completion).toEqual({ done: 4, applicable: 4, percentage: 100 });
  });
  it("late report recomputes status", () => {
    const before = cell(habit("diary"), "2026-09-17", null, [], "2026-10-01");
    const after = cell(habit("diary"), "2026-09-17", true, [], "2026-10-01");
    expect([before.status, after.status]).toEqual(["not_done", "done"]);
  });
  it("N/A is excluded from both numerator and denominator", () => {
    const cells = [
      cell(habit("fruit"), "2026-09-17", null, [TRAVEL], "2026-09-30"),
      cell(habit("fruit"), "2026-09-25", false, [TRAVEL], "2026-09-30"),
      cell(habit("fruit"), "2026-09-26", true, [TRAVEL], "2026-09-30"),
    ];
    expect(completion(cells)).toEqual({ done: 1, applicable: 2, percentage: 50 });
  });
  it("no applicable days returns no percentage", () => {
    expect(completion([cell(habit("fruit"), "2026-09-17", null, [TRAVEL], "2026-09-30")]).percentage).toBeNull();
  });
  it("duplicate id and overlap guards", () => {
    const travel = TRAVEL as unknown as Record<string, unknown>;
    expect(Result.getOrThrow(validateException(travel, [travel], HABITS))).toBe("replayed");
    expect(Result.isFailure(validateException({ ...travel, reason: "Different" }, [travel], HABITS))).toBe(true);
    expect(Result.isFailure(validateException({ ...travel, id: "second", start_date: "2026-09-24" }, [travel], HABITS))).toBe(
      true,
    );
    expect(
      Result.getOrThrow(
        validateException({ ...travel, id: "later", start_date: "2026-09-25", end_date: "2026-09-26" }, [travel], HABITS),
      ),
    ).toBe("new");
    expect(Result.getOrThrow(validateException({ ...travel, id: "water", habit: "water" }, [travel], HABITS))).toBe(
      "new",
    );
    // An exception names a habit on the store's list.
    expect(Result.isFailure(validateException({ ...travel, id: "fish", habit: "fish" }, [travel], HABITS))).toBe(true);
  });
  it("a day outside a habit's since and until is not applicable: not started, or ended", () => {
    const lightsOut = habit("lights_out");
    expect([lightsOut.since, cell(lightsOut, "2026-11-08", null, [], "2026-11-30").basis]).toEqual(["2026-11-09", "not_started"]);
    expect(cell(lightsOut, "2026-11-09", null, [], "2026-11-30").basis).toBe("missing_after_close");
    const stopped: Habit = { ...habit("yoga"), until: "2026-09-20" };
    expect(cell(stopped, "2026-09-20", null, [], "2026-09-30").status).toBe("not_done");
    const after = cell(stopped, "2026-09-21", null, [], "2026-09-30");
    expect([after.status, after.basis, after.included_in_completion]).toEqual(["not_applicable", "ended", false]);
    // A stopped habit no longer holds an open day open.
    const done = { water: true, fruit: true, diary: true, wall_sit: 60 };
    const report = Result.getOrThrow(statusReport([...HABITS.filter((h) => h.id !== "yoga"), stopped], [{ date: "2026-10-02", ...done }], [], [], "2026-10-03T00:00:00+10:00"));
    expect(report.records[0]!.period).toBe("closed");
    expect(report.records[0]!.habits.yoga!.basis).toBe("ended");
  });
  it("minimal table in isolated memory", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(TABLE_SQL);
    expect(
      (db.prepare("PRAGMA table_info(applicability_exceptions)").all() as Array<{ name: string }>).map((r) => r.name),
    ).toEqual(["id", "habit", "start_date", "end_date", "reason"]);
    db.close();
  });
});
