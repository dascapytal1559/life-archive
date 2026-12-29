// What the module's tabs (the Habits page's Daily and Weekly) and its server half say to each other
// (server/http.ts), the addresses both halves share, and the shape of rituals' view as the page reads it: what rituals'
// own read-only view prints (src/view.ts, its VIEW_FORMAT: the daily matrix as its dashboard derives it, each habit's
// times, each weekly target's progress and the temporary items with their marks day by day), read in-process from the
// store in the archive's folder (server/view.ts) and handed on whole, or as the dashboard tabs read it. These types are
// the view's shape as the page needs it: server/view.ts holds rituals' own View to them, so a change to rituals'
// envelope fails the typecheck here rather than on the page. And the shape of the module's day rows in the core's
// calendar (RitualsDaySummary), which its server half pushes and its Rituals kind on the Events calendar reads.
//
//   GET /life-archive/api/m/rituals             -> RitualsAnswer: the whole view (no tab reads it since the Rituals
//                                                  page's Previous tab went)
//   GET /life-archive/api/m/rituals/dashboard   -> RitualsDashboardAnswer: what rituals' own dashboard served, which
//                                                  both tabs read (server/dashboard.ts)
//
// Both are under the viewer's /life-archive/, which Tailscale Serve passes on to the tailnet whole, so the captain's
// phone reaches them as it reaches the rest of the viewer; the tailnet's ACL admits only his own devices. A target's
// notes and a workout's details are his own words (content), shown to him on the page by his choice, as rituals' own
// dashboard showed them on his phone.

import { moduleApi } from "life-archive/sdk/wire.ts";

/** The module's routes' address: the whole view there, the dashboard's under it. */
export const RITUALS_API = moduleApi("rituals");
export const RITUALS_DASHBOARD_API = `${RITUALS_API}/dashboard`;
/** Where the page changes the habit list: POST a HabitListChange, answered with a HabitListAnswer (server/habitList.ts). */
export const RITUALS_HABITS_API = `${RITUALS_API}/habits`;
/** Where the page ticks a habit of a day: POST {date, habit, done}, done false taking the tick back to not reported; answered with its standing after (server/habitList.ts). */
export const RITUALS_TICK_API = `${RITUALS_API}/tick`;

/** The kind of the module's day rows in the core's calendar: one for each day rituals shows, summed up as a RitualsDaySummary (server/calendar.ts's dayRows). */
export const RITUAL_DAY = "ritual_day";

/**
 * How a day's rituals went, as the module's day row in the calendar sums it up (server/calendar.ts's
 * ritualDaySummary), which the agents' door's calendar_day (calendarKind.ts's `say`) and the Ritual days table
 * (server/daysTab.ts) read: which of its items were done, not done and not reported yet (the habits by id, then each required check that
 * applied that day by its id), the held time of a habit measured in seconds, and its habits' names by id (none on a
 * day summed up before rituals kept them). A type, not an interface, so it is a calendar row's summary as it is.
 */
export type RitualsDaySummary = {
  done: string[];
  notDone: string[];
  notYet: string[];
  held: Record<string, string>;
  names?: Record<string, string>;
};

/** How a habit is measured: ticked done, or the seconds it was held. */
export const HABIT_MEASURES = ["tick", "seconds"] as const;

/** One of the daily ritual's habits: the list each person sets, kept in their own store (src/habits.ts). */
export interface RitualsHabit {
  /** Fixed once made: the key of a day's cells and rates, and an event's habit. */
  readonly id: string;
  /** Its key in a day's record and a request's patch: its id, unless moved from a column named otherwise. */
  readonly field: string;
  /** Its row's name. */
  readonly name: string;
  /** One doing of it, as the calendar says it; its name when null. */
  readonly doing: string | null;
  readonly measure: (typeof HABIT_MEASURES)[number];
  /** The first day it is asked, or null for from the start. */
  readonly since: string | null;
  /** The last day it is asked, once stopped; null while it is asked. */
  readonly until: string | null;
  /** "HH:MM" within its day (06:00 to 06:00): done at or after it is late; null for none. */
  readonly due_by: string | null;
  /** A journal entry is a doing of it: the evening's check-in shows on its row. */
  readonly journal: boolean;
  readonly position: number;
}

/** A change to the habit list from the page: add one, or change or stop one by its id at its revision. */
export type HabitListChange =
  | { readonly op: "add"; readonly name: string; readonly measure: (typeof HABIT_MEASURES)[number]; readonly due_by?: string | null }
  | {
      readonly op: "change";
      readonly id: string;
      readonly revision: number;
      readonly patch: Partial<Pick<RitualsHabit, "name" | "doing" | "position" | "due_by" | "until">>;
    };

/** The habit list after a change; a change made whose list could not be read after it; or why it was refused (rituals' own words). */
export type HabitListAnswer =
  | { readonly state: "ok"; readonly habits: readonly (RitualsHabit & { readonly revision: number })[] }
  | { readonly state: "saved"; readonly reason: string }
  | { readonly state: "refused"; readonly reason: string };

/** How a habit stands on a day: done, not done, not asked that day, or not reported yet (the day still open). */
export const CELL_STATUSES = ["done", "not_done", "not_applicable", "unreported"] as const;

/**
 * Why it stands so: excused that day, a day before the habit joined the ritual (before its since, or the days an
 * exception with no start covers), a day after it was stopped (after its until), a
 * source's report, the captain's own report, no answer by the day's close (rituals' rates count that as not done), or
 * the day still open.
 */
export const CELL_BASES = ["exception", "not_started", "ended", "source_report", "explicit_report", "missing_after_close", "open_day"] as const;

/**
 * How a habit with a due-by time stood against it on a day it was asked (done before it green, after it red).
 * Rituals judges it from the first known time it
 * was done; the day still closes at 06:00, so a late tick is done all the same.
 */
export interface RitualsDeadline {
  /** When it was due, with rituals' offset (2026-11-10T00:00:00+11:00). */
  readonly at: string;
  /** Done in time (true); done at or after it, answered not done, closed with no answer, or the day still open and unanswered past it (false); not judged (null: a tick with no time, or the day still open before it). */
  readonly on_time: boolean | null;
  /** The first known time it was done, with rituals' offset, or null. */
  readonly done_at: string | null;
  /** How that time is known; `unknown` for a tick with no time, null when not done. */
  readonly time_basis: HabitBasis | null;
}

export interface RitualsCell {
  readonly status: (typeof CELL_STATUSES)[number];
  readonly basis: (typeof CELL_BASES)[number];
  /** What the cell shows: a mark (✓ × N/A ·), or a seconds habit's m:ss. */
  readonly text: string;
  /** The same in words ("Done", "66 seconds"). */
  readonly label: string;
  /** A time held (a seconds habit's) rather than a mark. */
  readonly numeric: boolean;
  /** Only for a habit with a due-by time, on a day it was asked. */
  readonly deadline?: RitualsDeadline;
}

export interface RitualsRate {
  readonly done: number;
  /** The closed days the habit applied on (for workouts, every closed day). */
  readonly denominator: number;
  readonly percentage: number | null;
}

/** How the time of a check-in is known: a message's receipt, the imported source's record, or recorded as given. */
export const CHECKIN_BASES = ["message_received", "source_recorded", "recorded"] as const;
export type CheckinBasis = (typeof CHECKIN_BASES)[number];

export interface RitualsCheckin {
  /** The instant, with rituals' offset (2026-10-15T21:40:00+11:00). */
  readonly datetime: string;
  /** Its time of day, 21:40. */
  readonly text: string;
  /** Days after the ritual's own date it came (1 for a check-in after midnight). */
  readonly day_offset: number;
  /** The same in words ("+1 day"), empty on the day itself. */
  readonly day_label: string;
  readonly basis: CheckinBasis;
  /** The whole instant and its basis in words. */
  readonly label: string;
}

/** One workout as the daily matrix shows it: its category (gym push, run, walk) and the captain's own words about it (content). */
export interface RitualsWorkout {
  readonly type: string;
  readonly details: string;
  /** When it started, in rituals' time zone with its offset ("2026-11-11T23:15:00+11:00"), or null when not known. */
  readonly started_at: string | null;
  /** When it ended, the same way, or null when not known (its duration may still be in its words). */
  readonly ended_at: string | null;
  /** How its time is known: user_stated, message_received, data_recorded, or unknown (as a workout logged before times were kept). */
  readonly basis: string;
  /** Where a data_recorded time was read (which data, which record), else null. */
  readonly time_source: string | null;
  /** When he told rituals of it, the same way, or null for one from before rituals kept it. */
  readonly received_at: string | null;
}

export interface RitualsDay {
  /** The ritual's date, YYYY-MM-DD: an evening's, even when it was reported after midnight. */
  readonly date: string;
  readonly display_date: string;
  readonly full_date: string;
  /** closed (counted), open (today's, still answerable) or upcoming. */
  readonly period: string;
  /** The note under the date: Open, No report, Activities only, or empty. */
  readonly annotation: string;
  /** The first check-in of the evening, when there was one. */
  readonly checkin_times: readonly RitualsCheckin[];
  /** Each habit's cell, by id, in the habits' order on the page. */
  readonly cells: Readonly<Record<string, RitualsCell>>;
  readonly workouts: {
    /** Each workout's title, else its category. */
    readonly labels: readonly string[];
    readonly count: number;
    readonly items: readonly RitualsWorkout[];
  };
}

export interface RitualsDaily {
  readonly generated_at: string;
  readonly updated_display: string;
  readonly timezone: string;
  readonly count: number;
  /** Each habit's rate over the closed days, by its id. */
  readonly rates: Readonly<Record<string, RitualsRate>>;
  /** The share of closed days with a workout, apart from the habits' rates so no habit's id meets it. */
  readonly workout_rate: RitualsRate;
  /** Newest first. */
  readonly rows: readonly RitualsDay[];
}

/**
 * How the time a habit was done is known: as the captain stated it, a message's receipt ("just took it"), read from his
 * own recorded data (data_recorded, with where it was read), or not.
 */
export const HABIT_BASES = ["user_stated", "message_received", "data_recorded", "unknown"] as const;
export type HabitBasis = (typeof HABIT_BASES)[number];

export interface RitualsHabitEvent {
  /** Rituals' own id for it (he_...), the same when its time is corrected. */
  readonly id: string;
  /** The ritual's date, YYYY-MM-DD: an evening's, even when it was done after midnight. */
  readonly date: string;
  /** The habit's id: a key of a day's cells. */
  readonly habit: string;
  /** The instant, with rituals' offset (2026-10-16T21:00:00+11:00), or null when it is not known. */
  readonly done_at: string | null;
  readonly basis: HabitBasis;
  /** Where a data_recorded time was read (which data, which record), else null. */
  readonly time_source: string | null;
  /** When he told rituals of it (its message's receipt), with rituals' offset; null for one from before rituals kept it. */
  readonly received_at: string | null;
}

/** What a weekly target's amounts and minimum are kept in: whole times, a distance in km, or whole minutes. */
export const TARGET_UNITS = ["count", "km", "minutes"] as const;
export type TargetUnit = (typeof TARGET_UNITS)[number];

export interface RitualsTargetEntry {
  /** Rituals' own id for it (wte_...). */
  readonly id: string;
  /** The ritual's date it counts for, YYYY-MM-DD. */
  readonly date: string;
  /** "Wed 28". */
  readonly display_date: string;
  /** In the target's unit. */
  readonly amount: number;
  /** "1 h 30 min", "1 fish". */
  readonly amount_text: string;
  /** What was said of it, or null: content. */
  readonly note: string | null;
  /** Who made the report (the captain, or an assistant's name). */
  readonly logged_by: string;
}

export interface RitualsTarget {
  /** Rituals' own id for it (wt_...). */
  readonly id: string;
  readonly name: string;
  readonly unit: TargetUnit;
  /** What a count counts ("fish"), or null. */
  readonly noun: string | null;
  /** The week's minimum, in its unit. */
  readonly minimum: number;
  /** False once retired: then shown only in weeks with its entries. */
  readonly active: boolean;
  readonly position: number;
  readonly total: number;
  /** What is still needed, 0 once met. */
  readonly remaining: number;
  readonly met: boolean;
  /** total / minimum, at most 1: how full its bar is. */
  readonly fraction: number;
  readonly total_text: string;
  readonly minimum_text: string;
  readonly remaining_text: string;
  /** "1 / 2 fish", "3 h 20 min / 5 h". */
  readonly progress_text: string;
  /** By date. */
  readonly entries: readonly RitualsTargetEntry[];
}

export interface RitualsTargetWeek {
  /** The Monday it starts, YYYY-MM-DD. */
  readonly week_start: string;
  readonly week_end: string;
  readonly display: string;
  readonly full: string;
  /** The week holding today's ritual date, still open: not met there is not yet. */
  readonly current: boolean;
  /** How many of its targets are met. */
  readonly met: number;
  /** In display order. */
  readonly targets: readonly RitualsTarget[];
}

export interface RitualsTargets {
  readonly generated_at: string;
  readonly updated_display: string;
  readonly timezone: string;
  /** Today's ritual date (rituals' cutoff applied) and its week's Monday. */
  readonly active_date: string;
  readonly current_week: string;
  /** The current week and the seven before it, newest first; a week with no target to show is left out. */
  readonly weeks: readonly RitualsTargetWeek[];
}

/** How a temporary item stands on a day it applied: ticked, answered no, not answered yet, or only a reminder. */
export const ATTACHMENT_STATUSES = ["done", "not_done", "unreported", "reminder_only"] as const;

export interface RitualsAttachmentDay {
  /** The ritual's date, YYYY-MM-DD. */
  readonly date: string;
  /** "Tue · Sep 29", as a daily row's. */
  readonly display_date: string;
  /** "Tuesday, 29 September 2026". */
  readonly full_date: string;
  readonly status: (typeof ATTACHMENT_STATUSES)[number];
  /** The mark (✓ × ·), or empty for a reminder. */
  readonly text: string;
  /** The same in words. */
  readonly label: string;
  /** When it was ticked, with rituals' offset; null when that is unknown or it was not ticked. */
  readonly done_at: string | null;
  /** How that time is known: set on a tick, null on any other day. */
  readonly basis: HabitBasis | null;
}

/** What a temporary item asks: a check to answer, or a reminder with no answer. */
export const ATTACHMENT_ROLES = ["required_check", "reminder_only"] as const;

export interface RitualsAttachment {
  readonly id: string;
  /** The ritual it is added to (morning, noon, evening or any other identity): open text. */
  readonly ritual: string;
  /** The owner's words: content. */
  readonly text: string;
  readonly role: (typeof ATTACHMENT_ROLES)[number];
  readonly start_date: string;
  readonly end_date: string | null;
  /** ISO 1 to 7, or null for every day. */
  readonly weekday: number | null;
  /** False once its end date has passed. */
  readonly active: boolean;
  /** Newest first: every date it applied, up to `active_date`. */
  readonly days: readonly RitualsAttachmentDay[];
}

export interface RitualsAttachments {
  /** Today's ritual date (the 06:00 cutoff applied): stays yesterday's until then. */
  readonly active_date: string;
  /** By ritual, then start date (so evening sorts before morning); one not yet started is left out. */
  readonly items: readonly RitualsAttachment[];
}

/** Rituals' view, whole: what its read-only view prints (src/view.ts's View, format 12). */
export interface RitualsView {
  readonly format: number;
  /** The daily ritual's habits, in their order on the page. */
  readonly habits: readonly RitualsHabit[];
  readonly daily: RitualsDaily;
  /** Every habit event, oldest date first, known times in order, then unknown ones. */
  readonly events: readonly RitualsHabitEvent[];
  readonly weekly_targets: RitualsTargets;
  readonly attachments: RitualsAttachments;
}

/**
 * The route's answer, always 200: rituals' view, or why there is none: `unset` when the archive's folder has no rituals
 * store (modules/rituals/data/ritual.sqlite3), `failed` when rituals could not read it.
 */
export type RitualsAnswer =
  | { state: "ok"; view: RitualsView }
  | { state: "unset"; reason: string }
  | { state: "failed"; reason: string };

/** An entry of a target, as the dashboard has it: no note, no one who logged it. */
export type DashboardTargetEntry = Omit<RitualsTargetEntry, "note" | "logged_by">;

/** A target, as the dashboard has it: its entries without notes, and in one line ("Tue 27 · Thu 29"). */
export type DashboardTarget = Omit<RitualsTarget, "entries"> & {
  readonly entries_text: string;
  readonly entries: readonly DashboardTargetEntry[];
};

export type DashboardTargetWeek = Omit<RitualsTargetWeek, "targets"> & { readonly targets: readonly DashboardTarget[] };

/** Rituals' /api/targets as its dashboard served it: the weekly targets' progress, stamped, without notes. */
export type DashboardTargets = Omit<RitualsTargets, "weeks"> & { readonly weeks: readonly DashboardTargetWeek[] };

/**
 * A habit done at a known time, as the dashboard hands it on for the habit's time of day (viewer/timeOfDay.ts): its
 * ritual date, its habit and the instant with how it is known, a time he stated or his message's arrival ("time told").
 * The event's id and when he told it stay behind.
 */
export interface RitualsHabitTime {
  /** The ritual's date, YYYY-MM-DD: an evening's, even when it was done after midnight. */
  readonly date: string;
  /** The habit's id: a key of a day's cells. */
  readonly habit: string;
  /** The instant, with rituals' offset (2026-10-16T21:00:00+11:00). */
  readonly done_at: string;
  readonly basis: Exclude<HabitBasis, "unknown">;
}

/**
 * What the dashboard tabs read (server/dashboard.ts): the daily matrix whole, the weekly targets without notes, the
 * temporary items with their marks, and each habit's known times (`times`, for its time of day); nothing else of the view.
 */
export interface RitualsDashboard {
  /** The daily ritual's habits, in their order on the page. */
  readonly habits: readonly RitualsHabit[];
  readonly daily: RitualsDaily;
  readonly targets: DashboardTargets;
  readonly attachments: RitualsAttachments;
  /** Every habit event with a known time, oldest date first: what a habit's time of day is drawn from. */
  readonly times: readonly RitualsHabitTime[];
}

/**
 * The dashboard route's answer, always 200, as RitualsAnswer's; `new` for an archive that has never kept rituals (no
 * modules/rituals/ in its folder): nothing to show yet, and the first habit added makes its store.
 */
export type RitualsDashboardAnswer =
  | { state: "ok"; dashboard: RitualsDashboard }
  | { state: "new" }
  | { state: "unset"; reason: string }
  | { state: "failed"; reason: string };
