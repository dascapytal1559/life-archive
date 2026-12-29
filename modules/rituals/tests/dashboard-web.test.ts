import { describe, expect, it } from "vitest";
import { Result } from "effect";
import { type ExceptionRow, statusReport } from "../src/applicability.ts";
import * as dashboard from "../src/dashboard.ts";
import type { Records } from "../src/dashboard.ts";
import * as dashboardWeb from "../src/dashboardWeb.ts";
import { parseDateTime } from "../src/instants.ts";
import { progress as targetProgress } from "../src/weeklyTargets.ts";
import { type Habit, type Habits } from "../src/habits.ts";
import { TEST_HABITS } from "./helpers/fixtures.ts";
import { count } from "./helpers/html.ts";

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

const at = (text: string) => Result.getOrThrow(parseDateTime(text)).micros;
const fixture = (exceptions: ReadonlyArray<ExceptionRow> = []): Records => ({
  habits: HABITS,
  rituals: [
    { date: "2026-10-03", water: null, fruit: null, yoga: null, diary: null, wall_sit: null },
    { date: "2026-10-04", water: 1, fruit: 0, yoga: 1, diary: null, wall_sit: 60 },
  ],
  workouts: [
    { id: "a", date: "2026-10-03", type: "run", details: "Fictional 5 km easy" },
    { id: "b", date: "2026-10-03", type: "gym pull", details: "" },
  ],
  exceptions,
});
const data = (records: Records, stamp: string) => Result.getOrThrow(dashboardWeb.dashboardData(records, at(stamp)));

describe("dashboard web", () => {
  it("only the dashboard projection is returned", () => {
    const result = data(fixture(), "2026-10-05T12:00:00+11:00");
    expect(new Set(Object.keys(result))).toEqual(
      new Set(["generated_at", "updated_display", "timezone", "count", "rates", "workout_rate", "rows"]),
    );
    expect(new Set(Object.keys(result.rows[0]!))).toEqual(
      new Set(["date", "display_date", "full_date", "period", "annotation", "cells", "workouts", "checkin_times"]),
    );
    const forbidden = new Set([
      "notes",
      "checkins",
      "source_text",
      "sources",
      "source_documents",
      "raw",
      "revision",
      "request_id",
      "details",
      "exception_id",
    ]);
    const check = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(check);
      else if (typeof value === "object" && value !== null) {
        for (const key of Object.keys(value)) expect(forbidden.has(key)).toBe(false);
        Object.values(value).forEach(check);
      }
    };
    // Workout details are the one deliberate exception, and only with their type and time (and when told) for the owner's pop-up.
    for (const row of result.rows) {
      expect(new Set(Object.keys(row.workouts))).toEqual(new Set(["labels", "count", "items"]));
      for (const item of row.workouts.items) expect(Object.keys(item).toSorted()).toEqual(["basis", "details", "ended_at", "received_at", "started_at", "time_source", "type"]);
      check({ ...row, workouts: { labels: row.workouts.labels, count: row.workouts.count } });
    }
    check({ ...result, rows: [] });
    expect(result.workout_rate).toEqual({ done: 1, denominator: 2, percentage: 50 });
    expect(result.rows[1]!.workouts.count).toBe(2);
  });

  it("each day lists its own workouts in order with their full details", () => {
    const result = data(fixture(), "2026-10-05T12:00:00+11:00");
    const byDate = Object.fromEntries(result.rows.map((r) => [r.date, r.workouts]));
    expect(byDate["2026-10-03"]).toEqual({
      labels: ["run", "gym pull"],
      count: 2,
      items: [
        { type: "run", details: "Fictional 5 km easy", started_at: null, ended_at: null, basis: "unknown", time_source: null, received_at: null },
        { type: "gym pull", details: "", started_at: null, ended_at: null, basis: "unknown", time_source: null, received_at: null },
      ],
    });
    expect(byDate["2026-10-04"]).toEqual({ labels: [], count: 0, items: [] });
  });

  it("the static snapshot never carries a workout's details, nor a pop-up to show them", () => {
    const records = fixture();
    const stamp = at("2026-10-05T12:00:00+11:00");
    const report = Result.getOrThrow(statusReport(HABITS, records.rituals, records.workouts, [], stamp));
    const snapshot = Result.getOrThrow(
      dashboard.render(HABITS, dashboard.matrix(records.rituals, records.workouts), stamp, report),
    );
    expect(snapshot).not.toContain("Fictional 5 km easy");
    expect(snapshot).not.toContain("<dialog");
  });

  it("the 06:00 cutoff and DST are computed on each request", () => {
    const before = data(fixture(), "2026-10-04T05:59:59+11:00");
    const after = data(fixture(), "2026-10-04T06:00:00+11:00");
    expect(before.rows[1]!.period).toBe("open");
    expect(before.rows[1]!.cells.water.status).toBe("unreported");
    expect(before.workout_rate.percentage).toBeNull();
    expect(after.rows[1]!.period).toBe("closed");
    expect(after.rows[1]!.cells.water.status).toBe("not_done");
    expect(after.workout_rate.percentage).toBe(100);
  });

  it("complete open day is a plain closed day on both dashboards; incomplete is not", () => {
    const records = fixture();
    const complete: Records = {
      ...records,
      rituals: [
        records.rituals[0]!,
        { date: "2026-10-04", water: 1, fruit: 1, yoga: 1, diary: 1, wall_sit: 60 },
      ],
    };
    const stamp = "2026-10-05T05:59:59+11:00";
    const closed = data(complete, stamp);
    expect([closed.rows[0]!.period, closed.rows[0]!.annotation]).toEqual(["closed", ""]);
    expect(closed.rates.fruit).toEqual({ done: 1, denominator: 2, percentage: 50 });
    expect(closed.workout_rate).toEqual({ done: 1, denominator: 2, percentage: 50 });
    const open = data(records, stamp);
    expect(open.rows[0]!.annotation).toBe("Open");
    expect(open.rates.fruit).toEqual({ done: 0, denominator: 1, percentage: 0 });
    expect(open.workout_rate).toEqual({ done: 1, denominator: 1, percentage: 100 });
    const snapshot = (r: Records) =>
      Result.getOrThrow(
        dashboard.render(
          HABITS,
          dashboard.matrix(r.rituals, r.workouts),
          at(stamp),
          Result.getOrThrow(statusReport(HABITS, r.rituals, r.workouts, [], at(stamp))),
        ),
      );
    expect(snapshot(complete)).toContain('<tr data-date="2026-10-04" data-period="closed">');
    expect(snapshot(complete)).not.toContain('class="open-badge"');
    expect(snapshot(complete)).toContain('title="1 of 2 closed days with a recorded workout"');
    expect(snapshot(records)).toContain('<small class="open-badge">Open</small>');
  });

  it("exceptions and open days stay out of the denominator", () => {
    const exceptions: Array<ExceptionRow> = [
      { id: "example", habit: "water", start_date: "2026-10-03", end_date: "2026-10-03", reason: "Test" },
    ];
    const result = data(fixture(exceptions), "2026-10-04T12:00:00+11:00");
    expect(result.rows[1]!.cells.water.status).toBe("not_applicable");
    expect(result.rates.water!.percentage).toBeNull();
  });

  it("the days an exception with no start covers are before the habit's routine; a gap with a start is still a gap", () => {
    const exceptions: Array<ExceptionRow> = [
      { id: "open", habit: "wall_sit", start_date: null, end_date: "2026-10-03", reason: "Not yet started" },
      { id: "gap", habit: "water", start_date: "2026-10-03", end_date: "2026-10-03", reason: "Travel" },
    ];
    const [first, second] = data(fixture(exceptions), "2026-10-04T12:00:00+11:00").rows;
    // Both are not applicable, but only the before-start one says it had not started; the rows' order is newest first.
    const [past, later] = first!.date < second!.date ? [first!, second!] : [second!, first!];
    expect(past.cells.wall_sit).toMatchObject({ status: "not_applicable", basis: "not_started" });
    expect(past.cells.water).toMatchObject({ status: "not_applicable", basis: "exception" });
    expect(later.cells.wall_sit!.basis).not.toBe("not_started");
  });

  it("both dashboards have a column a habit, by its name in the list's order: the snapshot draws its days, before it began not asked", () => {
    const records: Records = {
      habits: HABITS,
      rituals: [
        { date: "2026-11-08", water: 1, fruit: 1, yoga: 1, diary: 1, wall_sit: 60, lights_out: null },
        { date: "2026-11-09", water: 1, fruit: 1, yoga: 1, diary: 1, wall_sit: 60, lights_out: 1 },
        { date: "2026-11-10", water: 1, fruit: 0, yoga: 1, diary: 1, wall_sit: 60, lights_out: 0 },
      ],
      workouts: [],
      exceptions: [],
    };
    const stamp = at("2026-11-11T12:00:00+11:00");
    const report = Result.getOrThrow(statusReport(HABITS, records.rituals, records.workouts, [], stamp));
    const snapshot = Result.getOrThrow(dashboard.render(HABITS, dashboard.matrix(records.rituals, records.workouts), stamp, report));
    const lightsOutCell = (day: string) => new RegExp(`<tr data-date="${day}"[^>]*>.*?<td data-field="lights_out" data-status="([a-z_]+)"><span[^>]*title="([^"]*)"`, "s").exec(snapshot)!.slice(1);
    expect(lightsOutCell("2026-11-08")).toEqual(["not_applicable", "Not applicable: Before the habit joined the ritual"]);
    expect(lightsOutCell("2026-11-09")[0]).toBe("done");
    expect(lightsOutCell("2026-11-10")[0]).toBe("not_done");
    expect(snapshot).toMatch(/<th class="check-col" scope="col">Lights out <span class="header-metric">\(<span data-rate-habit="lights_out" title="1 of 2 applicable closed days">50\.0%<\/span>/);
    expect(count(snapshot, 'data-field="lights_out"')).toBe(3);
    // The snapshot's columns, and the live data's cells and rates, follow the habits' order on the page (position), not their ids.
    const PAGE_ORDER = ["water", "fruit", "yoga", "wall_sit", "diary", "lights_out"];
    expect([...snapshot.matchAll(/data-rate-habit="([a-z_]+)"/g)].map((m) => m[1])).toEqual(PAGE_ORDER);
    expect(snapshot).toMatch(/<th class="seconds-col" scope="col">Wall sit <span class="header-metric">/);
    const live = data(records, "2026-11-11T12:00:00+11:00");
    for (const row of live.rows) expect(Object.keys(row.cells)).toEqual(PAGE_ORDER);
    expect(Object.keys(live.rates)).toEqual(PAGE_ORDER);
    expect(live.rows.find((row) => row.date === "2026-11-08")!.cells.lights_out).toMatchObject({ status: "not_applicable", basis: "not_started" });
    // Renamed and moved first, a habit keeps its id: its column says its new name, at its new place.
    const moved = HABITS.map((habit) => (habit.id === "lights_out" ? { ...habit, name: "Bed by twelve", position: -1 } : habit));
    const renamed = Result.getOrThrow(dashboard.render(moved, dashboard.matrix(records.rituals, records.workouts), stamp, report));
    expect([...renamed.matchAll(/data-rate-habit="([a-z_]+)"/g)].map((m) => m[1])).toEqual(["lights_out", ...PAGE_ORDER.slice(0, 5)]);
    expect(renamed).toContain('<th class="check-col" scope="col">Bed by twelve <span class="header-metric">');
    expect(Object.keys(data({ ...records, habits: moved }, "2026-11-11T12:00:00+11:00").rows[0]!.cells)[0]).toBe("lights_out");
  });

  it("a day after a habit was stopped is not asked it: ended, out of its rate", () => {
    const stopped = HABITS.map((habit) => (habit.id === "yoga" ? { ...habit, until: "2026-10-03" } : habit));
    const result = data({ ...fixture(), habits: stopped }, "2026-10-05T12:00:00+11:00");
    const day = (date: string) => result.rows.find((row) => row.date === date)!;
    expect(day("2026-10-03").cells.yoga).toMatchObject({ status: "not_done", basis: "missing_after_close" });
    expect(day("2026-10-04").cells.yoga).toMatchObject({ status: "not_applicable", basis: "ended" });
    expect(result.rates.yoga).toEqual({ done: 0, denominator: 1, percentage: 0 });
  });

  it("the weekly snapshot shows only targets, as text", () => {
    const target = (met: boolean, total: number) => ({
      id: "fictional",
      name: "Fictional <b>target</b>",
      unit: "minutes" as const,
      noun: null,
      minimum: 300,
      active: true,
      position: 0,
      total,
      remaining: Math.max(0, 300 - total),
      met,
      fraction: Math.min(1, total / 300),
      total_text: "",
      minimum_text: "5 h",
      remaining_text: met ? "0 min" : "1 h 40 min",
      progress_text: met ? "5 h / 5 h" : "3 h 20 min / 5 h",
      entries: [
        {
          id: "e",
          date: "2026-10-13",
          display_date: "Tue 13",
          amount: total,
          amount_text: "x",
          note: "Fictional note",
          logged_by: "o",
        },
      ],
    });
    const week = (start: string, current: boolean, met: boolean, total: number) => ({
      week_start: start,
      week_end: "",
      display: start,
      full: start,
      current,
      met: met ? 1 : 0,
      targets: [target(met, total)],
    });
    const progress = {
      active_date: "2026-10-14",
      current_week: "2026-10-12",
      weeks: [week("2026-10-12", true, false, 200), week("2026-10-05", false, true, 300)],
    };
    const page = dashboard.renderWeekly(progress, at("2026-10-14T10:00:00+11:00"));
    expect(page).not.toContain("<table");
    expect(page).toContain(`<p class="empty" hidden>${dashboard.TARGETS_EMPTY}</p>`);
    expect(page).toContain("Fictional &lt;b&gt;target&lt;/b&gt;");
    expect(page).toContain('<p class="target-count">3 h 20 min / 5 h</p>');
    expect(page).toContain('aria-valuenow="67"');
    expect(page).toContain("1 h 40 min to go");
    expect(page).toContain('<li class="mark done" title="2026-10-05: 5 h / 5 h, met"');
    expect(page).toContain("0 of 1 met");
    expect(page).not.toContain("Fictional note");
    // No current-week target, no section but the empty message; earlier weeks alone never bring it back.
    const empty = dashboard.renderWeekly({ ...progress, weeks: [progress.weeks[1]!] }, at("2026-10-14T10:00:00+11:00"));
    expect(empty).not.toContain('<section class="targets"');
    expect(empty).toContain(`<p class="empty">${dashboard.TARGETS_EMPTY}</p>`);
  });

  it("a fish target draws one fish per fish of the minimum, filled as they're logged, instead of a bar", () => {
    // Keyed by the count noun, not the name: the minutes target beside it keeps its bar, and a renamed target keeps fish.
    const targets = [
      {
        id: "fictional-fish",
        name: "Fictional renamed target",
        unit: "count" as const,
        noun: "fish",
        minimums: [{ week_start: "2026-10-12", minimum: 3 }],
        start_date: "2026-10-12",
        active: true,
        position: 0,
      },
      {
        id: "fictional-easy",
        name: "Fictional easy minutes",
        unit: "minutes" as const,
        noun: null,
        minimums: [{ week_start: "2026-10-12", minimum: 300 }],
        start_date: "2026-10-12",
        active: true,
        position: 1,
      },
    ];
    const fish = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `f${i}`,
        target_id: "fictional-fish",
        date: "2026-10-13",
        amount: 1,
        note: null,
        logged_by: "fictional",
      }));
    const icons = (n: number) => {
      const page = dashboard.renderWeekly(
        targetProgress(targets, fish(n), "2026-10-14"),
        at("2026-10-14T10:00:00+11:00"),
      );
      const row = /<div class="target-icons" role="progressbar"[^>]*>(.*?)<\/div>/.exec(page);
      expect(row).not.toBeNull();
      expect(count(page, 'class="target-bar"')).toBe(1);
      return [...row![1]!.matchAll(/class="target-icon( logged)?"/g)].map((m) => (m[1] ? "■" : "□")).join("");
    };
    expect(icons(0)).toBe("□□□");
    expect(icons(1)).toBe("■□□");
    expect(icons(3)).toBe("■■■");
    expect(icons(5)).toBe("■■■■■");
    const page = dashboard.renderWeekly(
      targetProgress(targets, fish(2), "2026-10-14"),
      at("2026-10-14T10:00:00+11:00"),
    );
    expect(page).toContain('aria-valuenow="67" aria-valuetext="2 / 3 fish"');
    expect(page).toContain(`d="${dashboard.TARGET_ICONS.fish}"`);
    expect(page).not.toMatch(/<(img|use|image)\b|href="http/);
    expect(dashboard.targetIcon({ unit: "count", noun: "laps" })).toBeUndefined();
    expect(dashboard.targetIcon({ unit: "count", noun: "constructor" })).toBeUndefined();
  });
});
