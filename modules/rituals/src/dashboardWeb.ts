// Dashboard-only API projections; source records are never exposed.
//
// Daily rituals show derived habit cells and each day's workouts (type and details, for the owner's pop-up);
// the weekly page shows only the weekly targets' progress (no entry notes).
import { Effect, Result } from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { SqlError } from "effect/sql/SqlError";
import { type Cell, dailyStatus, statusReport } from "./applicability.ts";
import { type Deadline, deadlineOf } from "./deadlines.ts";
import { type HabitEvent, microsOf } from "./habitEvents.ts";
import type { ApplicabilityConflict, RequiresReview } from "./errors.ts";
import { isoformatLocal, isoformatUtc, type Micros, nowMicros, TIMEZONE, updatedDisplay } from "./instants.ts";
import * as dashboard from "./dashboard.ts";
import { byPosition } from "./habits.ts";
import type { EntryView, Progress, TargetProgress, WeekProgress } from "./weeklyTargets.ts";

export interface CellView {
  readonly status: Cell["status"];
  readonly basis: Cell["basis"];
  readonly text: string;
  readonly label: string;
  readonly numeric: boolean;
  /** For a habit with a due-by time, on a day it was asked: how its tick stood against it. */
  readonly deadline?: Deadline;
}

const LABELS: Record<Cell["status"], string> = {
  done: "Done",
  not_done: "Not done",
  not_applicable: "Not applicable",
  unreported: "Open — not reported",
};
const TEXT: Record<Cell["status"], string> = { done: "✓", not_done: "×", not_applicable: "N/A", unreported: "·" };

export const cellView = (cell: Cell, seconds: number | null = null): CellView => {
  const state = cell.status;
  const numeric = state === "done" && seconds !== null;
  const text = numeric ? (dashboard.held(seconds) as string) : TEXT[state];
  return { status: state, basis: cell.basis, text, label: numeric ? `${seconds} seconds` : LABELS[state], numeric };
};

export interface Rate {
  readonly done: number;
  readonly denominator: number;
  readonly percentage: number | null;
}

export interface DashboardRow {
  readonly date: string;
  readonly display_date: string;
  readonly full_date: string;
  readonly period: string;
  readonly annotation: string;
  readonly checkin_times: ReadonlyArray<dashboard.CheckinItem>;
  /** Each habit's cell, by id, in the habits' order on the page. */
  readonly cells: Record<string, CellView>;
  readonly workouts: {
    readonly labels: ReadonlyArray<string>;
    readonly count: number;
    readonly items: ReadonlyArray<WorkoutItem>;
  };
}

export interface WorkoutItem {
  readonly type: string;
  readonly details: string;
  /** When it started and ended, in the store's time zone with its offset, or null when not known (view format 8). */
  readonly started_at: string | null;
  readonly ended_at: string | null;
  /** How its time is known: user_stated, message_received, data_recorded, or unknown (also a workout logged before times were kept). */
  readonly basis: string;
  /** Where a data_recorded time was read (which data, which record), else null (view format 12). */
  readonly time_source: string | null;
  /** When he told it, the same way, or null for one from before the store kept it (view format 10). */
  readonly received_at: string | null;
}

/** A stored instant in the store's time zone with its offset, as the view prints instants; null stays null. */
const local = (stamp: string | null | undefined): string | null => {
  if (stamp === null || stamp === undefined) return null;
  const at = microsOf(stamp);
  return Result.isSuccess(at) ? isoformatLocal(at.success) : null;
};

export interface DashboardData {
  readonly generated_at: string;
  readonly updated_display: string;
  readonly timezone: string;
  readonly count: number;
  /** Each habit's rate over the closed days, by its id. */
  readonly rates: Record<string, Rate>;
  /** The share of closed days with a workout. */
  readonly workout_rate: Rate;
  readonly rows: ReadonlyArray<DashboardRow>;
}

export type DataError = RequiresReview | ApplicabilityConflict;

/**
 * The daily projection from already-read records, so the day cutoff is computed for `asOf`. With `through` (a day), a
 * row too for every day after the last record through it, derived as rituals derives any day (an exception's day not
 * applicable, a closed day with no answer not done, today, or a day not closed yet, unreported), while the rates stay
 * over the days the records span.
 */
export const dashboardData = (records: dashboard.Records, asOf: Micros, through?: string): Result.Result<DashboardData, DataError> => {
  const habits = byPosition(records.habits);
  const reported = statusReport(records.habits, records.rituals, records.workouts, records.exceptions, asOf);
  if (Result.isFailure(reported)) return Result.fail(reported.failure);
  const report = reported.success;
  const derived = new Map(report.records.map((r) => [r.date, r] as const));
  const items = new Map<string, Array<WorkoutItem>>();
  for (const w of records.workouts) {
    const day = items.get(w.date) ?? [];
    day.push({ type: w.type, details: w.details, started_at: local(w.started_at), ended_at: local(w.ended_at), basis: w.basis ?? "unknown", time_source: w.time_source ?? null, received_at: local(w.received_at) });
    items.set(w.date, day);
  }
  const eventsOn = new Map<string, Array<HabitEvent>>();
  for (const event of records.events ?? []) eventsOn.set(event.date, [...(eventsOn.get(event.date) ?? []), event]);
  const beforeRoutine = new Set(records.exceptions.filter((exception) => exception.start_date === null).map((exception) => exception.id));
  const rows: Array<DashboardRow> = [];
  let workoutDays = 0;
  let closedDays = 0;
  for (const row of dashboard.matrix(records.rituals, records.workouts, through)) {
    const known = derived.get(row.date);
    const status = known === undefined ? dailyStatus(records.habits, row.date, undefined, false, records.exceptions, report) : Result.succeed(known);
    if (Result.isFailure(status)) return Result.fail(status.failure);
    const state = status.success;
    const closed = known !== undefined && state.period === "closed";
    closedDays += closed ? 1 : 0;
    workoutDays += closed && row._day.workout_count > 0 ? 1 : 0;
    const annotation = dashboard.dayNote(state, row);
    const times = dashboard.checkinTimes(row);
    if (Result.isFailure(times)) return Result.fail(times.failure);
    const labels = dashboard.dateLabels(row.date);
    const cells: Record<string, CellView> = {};
    for (const habit of habits) {
      const derivedCell = state.habits[habit.id] as Cell;
      // An exception with no start is open from the store's beginning: the days it covers are before the habit's routine
      // began, not a gap in it, so the page draws no cell for them.
      const beforeStart = derivedCell.exception_id !== null && beforeRoutine.has(derivedCell.exception_id);
      const base = cellView(derivedCell, habit.measure === "seconds" ? ((row[habit.field] as number | null | undefined) ?? null) : null);
      const cell = beforeStart ? { ...base, basis: "not_started" as const } : base;
      const deadline = deadlineOf(habit, row.date, derivedCell, eventsOn.get(row.date) ?? [], asOf);
      if (Result.isFailure(deadline)) return Result.fail(deadline.failure);
      cells[habit.id] = deadline.success === null ? cell : { ...cell, deadline: deadline.success };
    }
    rows.push({
      date: row.date,
      display_date: labels.display,
      full_date: labels.full,
      period: state.period,
      annotation,
      checkin_times: times.success,
      cells,
      workouts: { labels: row._day.activities, count: row._day.workout_count, items: items.get(row.date) ?? [] },
    });
  }
  const rates: Record<string, Rate> = {};
  for (const habit of habits) {
    const metric = report.by_habit[habit.id]!;
    rates[habit.id] = { done: metric.done, denominator: metric.applicable, percentage: metric.percentage };
  }
  // The workout days' rate apart from the habits', so a habit kept as `workout` keeps its own.
  const workout_rate: Rate = {
    done: workoutDays,
    denominator: closedDays,
    percentage: closedDays > 0 ? (100 * workoutDays) / closedDays : null,
  };
  return Result.succeed({
    generated_at: isoformatUtc(asOf),
    updated_display: updatedDisplay(asOf),
    timezone: TIMEZONE,
    count: rows.length,
    rates,
    workout_rate,
    rows,
  });
};

export type ReadError = SqlError | PlatformError | DataError;

/** Read the store fresh and project it (with rows `through` a day, as dashboardData says); every request recomputes the day cutoff. */
export const readDashboardData = (root: string, asOf?: Micros, through?: string): Effect.Effect<DashboardData, ReadError> =>
  Effect.gen(function* () {
    const records = yield* dashboard.readRecords(root);
    const stamp = asOf ?? (yield* nowMicros);
    return yield* Effect.fromResult(dashboardData(records, stamp, through));
  });

/** Weekly target progress at one instant, stamped like the other projections. */
export interface TargetsData extends Progress {
  readonly generated_at: string;
  readonly updated_display: string;
  readonly timezone: string;
}

export const targetsData = (progress: Progress, asOf: Micros): TargetsData => ({
  generated_at: isoformatUtc(asOf),
  updated_display: updatedDisplay(asOf),
  timezone: TIMEZONE,
  ...progress,
});

export const readTargetsData = (root: string, asOf?: Micros): Effect.Effect<TargetsData, SqlError> =>
  Effect.gen(function* () {
    const stamp = asOf ?? (yield* nowMicros);
    return targetsData(yield* dashboard.readTargetProgress(root, stamp), stamp);
  });

export interface DashboardTarget extends Omit<TargetProgress, "entries"> {
  readonly entries_text: string;
  readonly entries: ReadonlyArray<Omit<EntryView, "note" | "logged_by">>;
}

/** /api/targets: the progress without entry notes or who logged them, and each target's entries as one line. */
export const dashboardTargets = (
  data: TargetsData,
): Omit<TargetsData, "weeks"> & {
  readonly weeks: ReadonlyArray<Omit<WeekProgress, "targets"> & { readonly targets: ReadonlyArray<DashboardTarget> }>;
} => ({
  ...data,
  weeks: data.weeks.map((week) => ({
    ...week,
    targets: week.targets.map((target) => ({
      ...target,
      entries_text: dashboard.entriesText(target),
      entries: target.entries.map(({ note: _note, logged_by: _by, ...rest }) => rest),
    })),
  })),
});
