// Render a private, read-only SQLite snapshot. No server or network requests.
import { Effect, FileSystem, Option, Result } from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { SqlError } from "effect/sql/SqlError";
import * as Reactivity from "effect/reactivity/Reactivity";
import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { join, resolve } from "node:path";
import { type Cell, type CellBasis, type ExceptionRow, type StatusReport, type StatusRow, statusReport } from "./applicability.ts";
import { escapeHtml as escape, fixed1 } from "./encoding.ts";
import type { HabitEvent } from "./habitEvents.ts";
import { type ApplicabilityConflict, type RequiresReview, reject } from "./errors.ts";
import { atomicWrite, ensureFile } from "./files.ts";
import {
  dateToDays,
  DAY_START_CLOCK,
  DAYS_LONG,
  DAYS_SHORT,
  isoformatLocal,
  isoformatUtc,
  hhmm,
  localAbbreviation,
  localParts,
  type Micros,
  MONTHS_LONG,
  MONTHS_SHORT,
  nowMicros,
  parseDateTime,
  ritualDate,
  RECEIPT_STAMP,
  updatedDisplay,
  addDays,
  civilFromDays,
} from "./instants.ts";
import { withFileLock } from "./locks.ts";
import { type Progress, progress as targetProgress, readTargets, type TargetProgress } from "./weeklyTargets.ts";
import { byPosition, type Habits, readDays, readHabits } from "./habits.ts";
import * as theme from "./dashboardTheme.ts";
import { receivedAtOf } from "./told.ts";
import { timeSourceOf } from "./recordedTime.ts";

export type Basis = "message_received" | "source_recorded" | "recorded";

export interface RitualRow {
  readonly date: string;
  readonly checkins?: ReadonlyArray<string>;
  readonly _checkin_origins?: ReadonlyMap<Micros, Basis>;
  readonly [field: string]: unknown;
}

export interface WorkoutRow {
  readonly id: string;
  readonly date: string;
  readonly type: string;
  /** Glanceable label such as "Run 8k"; the cell falls back to the type when it is null. */
  readonly title?: string | null;
}

/** A workout as read for the live dashboard; only its pop-up shows the details. */
export interface WorkoutRecord extends WorkoutRow {
  readonly details: string;
  /** Its time (schema version 13); a store before it reads none, with no basis. */
  readonly started_at?: string | null;
  readonly ended_at?: string | null;
  readonly basis?: string | null;
  /** Where a data_recorded time was read (recordedTime.ts); none for any other, or on a store not yet opened for writing. */
  readonly time_source?: string | null;
  /** When he told it (told.ts); none from before the store kept it. */
  readonly received_at?: string | null;
}

export interface Records {
  /** The store's habits, by id (habits.ts). */
  readonly habits: Habits;
  readonly rituals: ReadonlyArray<RitualRow>;
  readonly workouts: ReadonlyArray<WorkoutRecord>;
  readonly exceptions: ReadonlyArray<ExceptionRow>;
  /** Every habit event, for the habits with a deadline; absent reads as none. */
  readonly events?: ReadonlyArray<HabitEvent>;
}

interface ChangeRow {
  readonly entity_id: string;
  readonly action: string;
  readonly before_json: string | null;
  readonly after_json: string | null;
  readonly source_text: string;
}

export const readOnlyClient = (root: string) =>
  SqliteClient.make({
    filename: "file:" + join(root, "data", "ritual.sqlite3") + "?mode=ro",
    readonly: true,
    disableWAL: true,
  }).pipe(Effect.provide(Reactivity.layer));

/** Every ritual and workout row the dashboard needs, read in one read-only transaction. */
export const readRecords = (root: string): Effect.Effect<Records, SqlError | RequiresReview> =>
  Effect.scoped(
    Effect.gen(function* () {
      const sql = yield* readOnlyClient(root);
      return yield* sql.withTransaction(
        Effect.gen(function* () {
          // A store before version 14 keeps its habits as columns: it is read once migrated (HANDOFF.md).
          const listed = yield* sql`SELECT 1 FROM sqlite_schema WHERE type='table' AND name='habits'`;
          if (listed.length === 0)
            return yield* Effect.fail(reject("This store needs the reviewed migration to version 14 (bin/ritualctl --migrate --habits FILE) before it can be read"));
          const habits = yield* readHabits(sql);
          const rows = yield* readDays(sql, habits);
          const history = yield* sql<ChangeRow>`SELECT entity_id,action,before_json,after_json,source_text
            FROM changes WHERE entity='rituals'
            AND COALESCE(json_extract(before_json,'$.checkins'),'[]')
                != COALESCE(json_extract(after_json,'$.checkins'),'[]') ORDER BY id`;
          const origins = yield* Effect.fromResult(checkinOrigins(history));
          const rituals = rows.map((row) => ({
            ...row,
            _checkin_origins: origins.get(row.date) ?? new Map<Micros, Basis>(),
          }));
          const workouts = (yield* sql.unsafe<WorkoutRecord>(`SELECT id,date,type,title,details,started_at,ended_at,basis${yield* timeSourceOf(sql, "workouts")}${yield* receivedAtOf(sql, "workouts")} FROM workouts ORDER BY date,id`)).map(
            (r) => ({ ...r }),
          );
          const exceptions =
            (yield* sql<ExceptionRow>`SELECT * FROM applicability_exceptions ORDER BY habit,start_date,id`).map(
              (r) => ({ ...r }),
            );
          // The times habits were done, for a habit's deadline (deadlines.ts).
          const events = (yield* sql<HabitEvent>`SELECT id,date,habit,done_at,basis FROM habit_events ORDER BY date,id`).map(
            (r) => ({ ...r }),
          );
          return { habits, rituals, workouts, exceptions, events };
        }),
      );
    }),
  );

/** Weekly target progress for the week holding `asOf`'s logical date and the weeks before it; none before version 8. */
export const readTargetProgress = (root: string, asOf: Micros): Effect.Effect<Progress, SqlError> =>
  Effect.scoped(
    Effect.gen(function* () {
      const sql = yield* readOnlyClient(root);
      const { targets, entries } = yield* sql.withTransaction(readTargets(sql));
      return targetProgress(targets, entries, ritualDate(asOf));
    }),
  );

export const checkinInstant = (value: string): Result.Result<Micros, RequiresReview> => {
  const parsed = parseDateTime(value.replace("Z", "+00:00"));
  if (Result.isFailure(parsed)) return Result.fail(reject(parsed.failure));
  if (parsed.success.offsetSeconds === null) return Result.fail(reject("Check-in timestamp has no timezone"));
  return Result.succeed(parsed.success.micros);
};

const instantSet = (json: string | null): Result.Result<Set<Micros>, RequiresReview> => {
  const parsed = JSON.parse(json ?? "{}") as { checkins?: Array<string> };
  const out = new Set<Micros>();
  for (const stamp of parsed.checkins ?? []) {
    const instant = checkinInstant(stamp);
    if (Result.isFailure(instant)) return Result.fail(instant.failure);
    out.add(instant.success);
  }
  return Result.succeed(out);
};

/**
 * Qualify only timestamps actually introduced by each audit entry.
 *
 * Sources stay private. A labelled receipt instant must match the check-in; later habit reports
 * and their receipt times cannot create or relabel it. Historical midday checkpoints are
 * deliberately never queried.
 */
export const checkinOrigins = (
  history: ReadonlyArray<ChangeRow>,
): Result.Result<Map<string, Map<Micros, Basis>>, RequiresReview> => {
  const origins = new Map<string, Map<Micros, Basis>>();
  for (const change of history) {
    const before = instantSet(change.before_json);
    if (Result.isFailure(before)) return Result.fail(before.failure);
    const after = instantSet(change.after_json);
    if (Result.isFailure(after)) return Result.fail(after.failure);
    const receiptTimes = new Set<Micros>();
    for (const match of change.source_text.matchAll(RECEIPT_STAMP)) {
      const instant = checkinInstant(match[1] as string);
      if (Result.isSuccess(instant)) receiptTimes.add(instant.success);
    }
    const day = origins.get(change.entity_id) ?? new Map<Micros, Basis>();
    origins.set(change.entity_id, day);
    for (const stamp of before.success) if (!after.success.has(stamp)) day.delete(stamp);
    for (const stamp of after.success) {
      if (before.success.has(stamp)) continue;
      day.set(
        stamp,
        receiptTimes.has(stamp) ? "message_received" : change.action === "import" ? "source_recorded" : "recorded",
      );
    }
  }
  return Result.succeed(origins);
};

export interface CheckinItem {
  readonly datetime: string;
  readonly text: string;
  readonly day_offset: number;
  readonly day_label: string;
  readonly basis: Basis;
  readonly label: string;
}

const QUALIFICATION: Record<Basis, string> = {
  message_received: "Check-in message receipt time",
  source_recorded: "Evening check-in recorded in the imported source",
  recorded: "Recorded evening check-in",
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

/** Display the first recorded evening show-up; retain all stored history. */
export const checkinTimes = (row: RitualRow): Result.Result<Array<CheckinItem>, RequiresReview> => {
  const instants = new Set<Micros>();
  for (const stamp of row.checkins ?? []) {
    const instant = checkinInstant(stamp);
    if (Result.isFailure(instant)) return Result.fail(instant.failure);
    instants.add(instant.success);
  }
  const origins = row._checkin_origins ?? new Map<Micros, Basis>();
  const result: Array<CheckinItem> = [];
  for (const stamp of [...instants].toSorted((a, b) => a - b).slice(0, 1)) {
    const local = localParts(stamp);
    const offset = dateToDays(local.date) - dateToDays(row.date);
    const dayLabel =
      offset === 0 ? "" : `${offset > 0 ? "+" : ""}${offset} ` + (Math.abs(offset) === 1 ? "day" : "days");
    const basis = origins.get(stamp) ?? "recorded";
    result.push({
      datetime: isoformatLocal(stamp),
      text: hhmm(local),
      day_offset: offset,
      day_label: dayLabel,
      basis,
      label:
        `${pad2(local.day)} ${MONTHS_SHORT[local.month - 1]} ${local.year}, ${hhmm(local)}:${pad2(local.second)} ${localAbbreviation(stamp)}` +
        " · " +
        QUALIFICATION[basis],
    });
  }
  return Result.succeed(result);
};

export const checkinCell = (row: RitualRow): Result.Result<string, RequiresReview> =>
  Result.map(checkinTimes(row), (times) => {
    if (times.length === 0) return '<span class="none" title="No evening check-in recorded">—</span>';
    return times
      .map(
        (item) =>
          `<div class="checkin-entry"><time datetime="${escape(item.datetime)}" title="${escape(item.label)}" aria-label="${escape(item.label)}">${escape(item.text)}</time></div>`,
      )
      .join("");
  });

/** What the matrix knows of a day beside its habits: its workouts' labels and count, and whether it has a ritual record. */
export interface MatrixDay {
  readonly activities: Array<string>;
  readonly workout_count: number;
  readonly has_ritual: boolean;
}

/**
 * A day of the matrix: its ritual record's fields (each habit's among them) and, apart under `_day`, what the matrix
 * adds, so a habit kept under a name the dashboard uses (workout, has_ritual, activities, workout_count; habits.ts's
 * isKeptHabitName) is never overwritten by it: a habit's id and field start with a letter, so none is `_day`.
 */
export interface MatrixRow extends RitualRow {
  readonly _day: MatrixDay;
}

/** A day with no record: no habit answered (every field absent reads as null). */
const emptyDay = (day: string): MatrixRow => ({
  date: day,
  _day: { activities: [], workout_count: 0, has_ritual: false },
});

/** Every day from the first ritual or workout to the last, newest first; through `through` too, when that is later (it alone with neither). */
export const matrix = (rituals: ReadonlyArray<RitualRow>, workouts: ReadonlyArray<WorkoutRow>, through?: string): Array<MatrixRow> => {
  const rows = new Map<string, MatrixRow>();
  for (const r of rituals) {
    rows.set(r.date, { ...r, _day: { activities: [], workout_count: 0, has_ritual: true } });
  }
  for (const workout of workouts) {
    const row = rows.get(workout.date) ?? emptyDay(workout.date);
    rows.set(workout.date, row);
    (row._day as { workout_count: number }).workout_count += 1;
    row._day.activities.push(workout.title ?? workout.type);
  }
  const dates = [...rows.keys()].toSorted();
  const first = dates[0] ?? through;
  const latest = dates.at(-1);
  const last = latest === undefined || (through !== undefined && through > latest) ? through : latest;
  if (first !== undefined && last !== undefined) {
    for (let day = first; day <= last; day = addDays(day, 1)) {
      if (!rows.has(day)) rows.set(day, emptyDay(day));
    }
  }
  return [...rows.values()].toSorted((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
};

/** A time held, "1:15" for 75 seconds. */
export const held = (value: number | null | undefined): string | null =>
  value === null || value === undefined ? null : `${Math.floor(value / 60)}:${pad2(value % 60)}`;

export const mark = (value: boolean | number | null | undefined): string => {
  const [kind, label, glyph] =
    value === null || value === undefined
      ? ["unknown", "Unreported", "·"]
      : value
        ? ["done", "Done", "✓"]
        : ["not-done", "Not done", "×"];
  return `<span class="mark ${kind}" role="img" aria-label="${label}" title="${label}">${glyph}</span>`;
};

const STATUS_LABEL: Record<string, string> = {
  done: "Done",
  not_done: "Not done",
  not_applicable: "Not applicable",
  unreported: "Open — not reported",
};
const BASIS_LABEL: Record<CellBasis, string> = {
  missing_after_close: `No report by the next-day ${DAY_START_CLOCK} cutoff; stored value remains unknown`,
  exception: "Outside the habit expectation",
  not_started: "Before the habit joined the ritual",
  ended: "After the habit was stopped",
  source_report: "Imported source report",
  explicit_report: "Explicit report",
  open_day: "Open period; excluded from percentages",
};
const STATUS_GLYPH: Record<string, [string, string]> = {
  done: ["done", "✓"],
  not_done: ["not-done", "×"],
  not_applicable: ["na", "N/A"],
  unreported: ["unknown", "·"],
};

export const statusMark = (cell: Cell, seconds: number | null = null): string => {
  const state = cell.status;
  const label = STATUS_LABEL[state] as string;
  const basis = BASIS_LABEL[cell.basis];
  if (state === "done" && seconds !== null)
    return `<span class="time" title="${seconds} seconds">${held(seconds)}</span>`;
  const [kind, glyph] = STATUS_GLYPH[state] as [string, string];
  return `<span class="mark ${kind}" role="img" aria-label="${label}" title="${escape(label + ": " + basis)}">${glyph}</span>`;
};

export const rate = (value: { readonly percentage: number | null }): string =>
  value.percentage === null ? "—" : `${fixed1(value.percentage)}%`;

export let CSS = `
:root{color-scheme:light;--ink:#243c36;--subtle:#64736b;--line:#dce5df;--paper:#fff;--wash:#f3f6f2;--green:#256449}
*{box-sizing:border-box}body{margin:0;background:var(--wash);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{max-width:1440px;margin:auto;padding:34px 32px 24px}.eyebrow{font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:650;color:var(--subtle);margin:0 0 9px}header{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}h1{margin:0;font:550 32px/1.2 -apple-system,BlinkMacSystemFont,sans-serif;letter-spacing:-1px}.subhead{margin:8px 0 0;color:var(--subtle)}.snapshot{margin:0;text-align:right;font-size:12px;line-height:1.8;color:var(--subtle)}.snapshot strong{font-weight:550;color:var(--ink)}.toolbar{display:flex;justify-content:space-between;align-items:end;gap:18px;margin:28px 0 14px;flex-wrap:wrap}.filters{display:flex;gap:10px;align-items:end}label{display:block;font-size:11px;font-weight:650;letter-spacing:.04em;color:var(--subtle)}select,button{font:inherit;color:var(--ink);background:var(--paper);border:1px solid #cbd7ce;border-radius:6px;padding:8px 12px;margin-top:5px;min-height:38px}select{min-width:150px}button{cursor:pointer;background:transparent}button:hover{background:#e9efe9}button:focus-visible,select:focus-visible{outline:2px solid var(--green);outline-offset:2px}.legend{display:flex;align-items:center;gap:16px;font-size:12px;color:var(--subtle);flex-wrap:wrap}.legend span{display:inline-flex;align-items:center;gap:6px}.legend .mark{width:23px;height:23px;font-size:17px}.sheet{margin-top:28px;border:1px solid #cfdbd2;border-radius:9px;background:var(--paper);overflow:hidden;box-shadow:0 2px 4px #173c2310}.scroll{max-height:calc(100vh - 260px);min-height:280px;overflow:auto}table{border-collapse:separate;border-spacing:0;width:100%;min-width:945px;table-layout:fixed}thead th{position:sticky;top:0;z-index:3;background:#e7eee7;border-bottom:1px solid #bccdbe;height:48px;font-size:12px;font-weight:650;color:#4d6255}th,td{border-right:1px solid var(--line);text-align:center;padding:7px 14px}th:last-child,td:last-child{border-right:0}tbody td,tbody th{border-bottom:1px solid var(--line);height:48px}tbody tr:last-child td,tbody tr:last-child th{border-bottom:0}tbody tr{--row-bg:#fff;background:var(--row-bg)}tbody tr:nth-child(even){--row-bg:#fafcf9}tbody tr:first-child{--row-bg:#f0f6ec}tbody tr:hover{--row-bg:#edf4ef}th.date,td.date{position:sticky;left:0;z-index:2;background:var(--row-bg,#e7eee7);width:156px;text-align:left}thead th.date{z-index:4;background:#e7eee7}.date time{font-weight:600;font-variant-numeric:tabular-nums}.weekday{font-size:11px;color:var(--subtle);font-weight:400;margin-left:7px}.date small{display:block;font-size:10px;font-weight:400;color:var(--subtle)}.check-col{width:113px}.seconds-col{width:110px}.activities{text-align:left;width:auto;min-width:210px}.activity-text{line-height:1.4;overflow-wrap:anywhere}.mark{display:inline-flex;justify-content:center;align-items:center;border-radius:5px;width:27px;height:27px;font-size:19px;font-weight:500}.done{background:#e0eee0;color:#2d6949}.not-done{background:#f9e9d8;color:#9d5e28}.unknown{color:#9aa79e;font-size:24px}.time{font:600 14px ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;color:#354d40}.none{color:#9aa79e}.table-foot{padding:10px 14px;display:flex;justify-content:space-between;border-top:1px solid var(--line);font-size:11px;color:var(--subtle);gap:12px}.footnote{font-size:12px;color:var(--subtle);margin:14px 0 0;max-width:950px}.empty{text-align:center;padding:28px;color:var(--subtle)}[hidden]{display:none!important}details{margin-top:16px;font-size:12px;color:var(--subtle)}summary{cursor:pointer}code{font-size:11px;overflow-wrap:anywhere}details p{max-width:1000px}noscript{display:block;padding:10px;color:#9d5e28}@media(max-width:760px){main{padding:22px 14px}header{display:block}.snapshot{text-align:left;margin-top:12px}.toolbar{margin-top:20px}.legend{gap:12px}.scroll{max-height:65vh}.filters{flex-wrap:wrap}select{min-width:125px}.table-foot{flex-wrap:wrap}}@media print{body{background:white}main{padding:0}.filters,details{display:none}.scroll{max-height:none;overflow:visible}table{min-width:0;font-size:10px}.sheet{overflow:visible}th.date,td.date,thead th{position:static}}
`;
CSS +=
  ".na{font-size:10px;color:#637588;background:#edf0f4}.open-badge{color:#346883!important}.period-note{padding:10px 12px;border:1px solid #d4e0dc;background:#eef4f0;border-radius:6px;margin-top:18px;font-size:12px}.completion-note{font-size:12px;color:var(--subtle);margin:10px 0}.completion-note strong{color:var(--ink)}.header-metric{display:block;font-variant-numeric:tabular-nums;font-weight:500;color:#4d6255;margin-top:2px}";

CSS += theme.CSS;
CSS +=
  "table{min-width:1105px}.checkin-col{width:160px}.checkin{font-variant-numeric:tabular-nums;vertical-align:middle}.checkin-entry{white-space:nowrap}.checkin-entry+.checkin-entry{margin-top:5px}.checkin-entry time{font-weight:550}.checkin-offset{margin-left:6px;color:var(--subtle);font-size:11px}.checkin-basis{display:block;color:var(--subtle);font-size:10px;font-weight:400}.checkin-zone{display:block;color:var(--subtle);font-size:10px;font-weight:400}@media print{table{min-width:0}}";
export const CHECKIN_HEADER = '<th class="checkin-col" scope="col">Check-in time</th>';
// iOS 26 home-screen web apps report a 0 top inset yet blur about 40pt at the top of the page; only there, start the title bar below it.
// display-mode needs a manifest in WebKit, so the theme script also flags navigator.standalone (iOS web clips).
CSS += `:root{--web-app-top:0px}
@media (display-mode:standalone),(display-mode:fullscreen){:root{--web-app-top:10px}}
:root[data-web-app]{--web-app-top:10px}
`;
CSS += `
@media screen and (max-width:760px){
html,body{height:100%;overflow:hidden}
main{width:100%;max-width:none;height:100vh;height:100dvh;margin:0;padding:0;display:flex;flex-direction:column}
header{display:flex;flex:none;align-items:center;justify-content:space-between;gap:12px;padding:calc(4px + var(--web-app-top) + env(safe-area-inset-top)) calc(8px + env(safe-area-inset-right)) 4px calc(12px + env(safe-area-inset-left));background:var(--paper);border-bottom:1px solid var(--border)}
header h1{font-size:18px;font-weight:600;letter-spacing:-.3px}
.header-actions{margin:0}
header .snapshot{display:none}
.sheet{flex:1;min-height:0;margin:0;border:0;border-radius:0;box-shadow:none}
.scroll{width:100%;height:100%;max-height:none;min-height:0;overflow:auto;overscroll-behavior:contain;padding-bottom:env(safe-area-inset-bottom)}
table{min-width:680px;font-size:12px}
th,td{padding:4px 6px}
thead th{height:42px;font-size:10px}
tbody td,tbody th{height:34px}
th.date,td.date{width:108px;padding-left:8px;line-height:1.3}
.date small{font-size:9px;line-height:1.2}
.checkin-col{width:80px}
.check-col{width:74px}
.seconds-col{width:62px}
.activities{min-width:120px}
.mark{width:22px;height:22px;font-size:16px}
.na{font-size:9px}
.time{font-size:12px}
.header-metric{margin-top:1px}
.theme-toggle{width:44px;height:44px;min-width:44px;min-height:44px;margin:0;padding:0;border:1px solid var(--border);border-radius:50%;font-size:0;background:var(--paper)}
.theme-toggle::before{content:'◐';font-size:21px;line-height:1}
:root[data-theme="light"] .theme-toggle::before{content:'☀'}
:root[data-theme="dark"] .theme-toggle::before{content:'☾'}
}
`;

CSS += `
.ritual-switch{position:relative;display:inline-flex;align-items:center;gap:6px;min-width:0;border-radius:8px}
.ritual-switch h1{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.picker-icon{display:inline-flex;flex:none;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;color:var(--subtle)}
.picker-icon svg{width:18px;height:18px}
.ritual-switch:hover .picker-icon{background:var(--hover);color:var(--ink)}
.ritual-switch select{position:absolute;inset:0;width:100%;height:100%;min-width:0;min-height:0;margin:0;padding:0;border:0;opacity:0;cursor:pointer;font-size:16px;-webkit-appearance:none;appearance:none}
.ritual-switch:has(select:focus-visible){outline:2px solid var(--green);outline-offset:3px}
.scroll:has(.targets){min-height:0}
@media screen and (max-width:760px){.ritual-switch{min-height:44px;gap:2px}.picker-icon{width:28px;height:28px}}
@media print{.picker-icon{display:none}}
`;

// The weekly page's targets: one card per target with its bar or icons; met targets are green and marked.
CSS += `
.targets{padding:18px 20px 20px}
.targets-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.targets-head h2{margin:0;font-size:15px;line-height:22px;font-weight:650}
.targets-week{margin:0;font-size:12px;line-height:18px;color:var(--subtle);font-variant-numeric:tabular-nums}
.target-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.target{min-width:0;padding:12px 14px;border:1px solid var(--line);border-radius:8px;background:var(--row)}
.target.met{border-color:var(--done-bg);background:color-mix(in srgb,var(--done-bg) 35%,var(--row))}
.target-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.target-name{margin:0;font-size:14px;font-weight:600;line-height:20px;overflow-wrap:anywhere}
.target-badge{flex:none;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:650;line-height:20px;white-space:nowrap}
.target-badge.met{background:var(--done-bg);color:var(--done-ink)}
.target-badge.to-go{background:var(--header);color:var(--header-ink)}
.target-count{margin:6px 0 8px;font:600 20px/24px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
.target-bar{height:8px;border-radius:4px;background:var(--line);overflow:hidden}
.target-bar span{display:block;height:100%;border-radius:4px;background:var(--subtle)}
.target.met .target-bar span{background:var(--green)}
.target-icons{display:flex;flex-wrap:wrap;gap:4px;margin:0 -2px;color:var(--subtle)}
.target.met .target-icons{color:var(--green)}
.target-icon{width:32px;height:32px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linejoin:round;opacity:.45}
.target-icon.logged{fill:currentColor;stroke:none;opacity:1}
.target-entries{margin:8px 0 0;font-size:12px;line-height:18px;color:var(--subtle);overflow-wrap:anywhere}
.target-weeks{list-style:none;display:flex;gap:4px;margin:8px 0 0;padding:0}
.target-weeks .mark{width:20px;height:20px;font-size:13px;border-radius:4px}
@media screen and (max-width:760px){.targets{padding:12px 12px 14px}.target-list{grid-template-columns:1fr;gap:8px}.target{padding:10px 12px}.target-count{font-size:18px;line-height:22px;margin:4px 0 6px}}
`;

// Live daily page only: the workout cell opens a pop-up with that day's workouts. The cell looks unchanged at rest.
CSS += `
.workout-open{display:block;width:100%;min-height:0;margin:0;padding:0;border:0;border-radius:4px;background:none;color:inherit;font:inherit;line-height:inherit;text-align:left;cursor:pointer}
.workout-open:hover{background:none}.workout-open:hover .activity-text{text-decoration:underline;text-underline-offset:3px}
td.has-workouts{cursor:pointer}
.workout-dialog{width:min(440px,calc(100vw - 32px));max-height:min(560px,calc(100dvh - 48px));margin:auto;padding:0;overflow:auto;border:1px solid var(--border);border-radius:12px;background:var(--paper);color:var(--ink);box-shadow:0 18px 48px #0b1a1240}
.workout-dialog::backdrop{background:#0e18138c}
.dialog-body{padding:16px 18px 20px}
.dialog-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:10px}
.dialog-head h2{margin:0;font-size:17px;font-weight:600;line-height:1.35}
.dialog-count{margin:0 0 2px;font-size:11px;font-weight:650;letter-spacing:.06em;text-transform:uppercase;color:var(--subtle)}
.dialog-close{flex:none;width:44px;height:44px;min-height:44px;margin:-8px -10px 0 0;padding:0;border:0;border-radius:50%;background:none;color:var(--subtle);font-size:24px;line-height:1}
.dialog-close:hover{background:var(--hover);color:var(--ink)}
.workout-list{list-style:none;margin:0;padding:0}
.workout-list li+li{margin-top:12px;padding-top:12px;border-top:1px solid var(--line)}
.workout-type{margin:0;font-size:14px;font-weight:600}
.workout-details{margin:3px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}
@media (prefers-reduced-motion:no-preference){.workout-dialog[open]{animation:workout-dialog-in .16s ease-out}.workout-dialog[open]::backdrop{animation:workout-backdrop-in .16s ease-out}}
@keyframes workout-dialog-in{from{opacity:0;transform:translateY(8px) scale(.98)}}
@keyframes workout-backdrop-in{from{opacity:0}}
@media print{.workout-dialog{display:none}}
`;

// Each ritual is its own page; the title opens a native picker between them.
export type Ritual = "daily" | "weekly";
export const RITUALS: ReadonlyArray<readonly [Ritual, string]> = [
  ["daily", "Daily rituals"],
  ["weekly", "Weekly targets"],
];
export const RITUAL_NAMES: Record<Ritual, string> = { daily: "Daily rituals", weekly: "Weekly targets" };
// Relative to the app's base, so the live pages work at the root and under a Tailscale Serve path mount alike.
export const LIVE_PATHS: Record<Ritual, string> = { daily: "./", weekly: "weekly" };
export const SNAPSHOT_FILES: Record<Ritual, string> = { daily: "ritual-dashboard.html", weekly: "weekly-targets.html" };
export const CHEVRON =
  '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export const titleBar = (current: Ritual, links: Record<Ritual, string>, snapshot: string): string => {
  const options = RITUALS.map(
    ([key, name]) =>
      `<option value="${escape(links[key])}"${key === current ? " selected" : ""}>${escape(name)}</option>`,
  ).join("");
  return (
    `<header><div class="ritual-switch"><h1>${escape(RITUAL_NAMES[current])}</h1><span class="picker-icon">${CHEVRON}</span>` +
    `<select id="ritual-picker" aria-label="Choose a ritual">${options}</select></div>` +
    `<div class="header-actions">${snapshot}${theme.BUTTON}</div></header>`
  );
};

export const page = (
  current: Ritual,
  csp: string,
  body: string,
  links: Record<Ritual, string> = SNAPSHOT_FILES,
  snapshot = "",
): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="${escape(csp)}"><title>${escape(RITUAL_NAMES[current])}</title><script>${theme.SCRIPT}</script><style>${CSS}</style></head><body><main>
${titleBar(current, links, snapshot)}
${body}</main></body></html>`;

export const STATIC_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-" +
  theme.HASH +
  "'; base-uri 'none'; form-action 'none'";
export const TARGETS_EMPTY = "No weekly targets this week.";

/** How a target's entries read under its bar: "Tue 27 · Thu 29" for single counts, else "Tue 27 1 h 30 min". */
export const entriesText = (target: TargetProgress): string =>
  target.entries.length === 0
    ? "Nothing logged yet"
    : target.entries
        .map((e) => (target.unit === "count" && e.amount === 1 ? e.display_date : `${e.display_date} ${e.amount_text}`))
        .join(" · ");

/**
 * Count targets whose noun has an icon show one icon per unit of the week's minimum instead of a bar, filled in order as
 * they're logged, plus any logged beyond it. Keyed by noun, not name, so a rename keeps the icons. Each value is the
 * `d` of one 24x24 path drawn inline (filled when done, outlined when not), never fetched.
 */
export const TARGET_ICONS: Readonly<Record<string, string>> = {
  // A fish facing right: body, forked tail, and the eye as a hole (even-odd).
  fish: "M8 12C10 7.5 13.5 6 16 6c3 0 5.5 2.5 6.5 6-1 3.5-3.5 6-6.5 6-2.5 0-6-1.5-8-6ZM8 12 2.5 7.5q1.3 4.5 0 9ZM17.3 10.5a1.2 1.2 0 1 0 2.4 0 1.2 1.2 0 1 0-2.4 0Z",
};

/** The icon a target's progress is drawn with, if any: only a count whose noun is in TARGET_ICONS. */
export const targetIcon = (target: Pick<TargetProgress, "unit" | "noun">): string | undefined =>
  target.unit === "count" && target.noun !== null && Object.hasOwn(TARGET_ICONS, target.noun)
    ? TARGET_ICONS[target.noun]
    : undefined;

/** One icon per unit of the minimum, or of the total once past it; the first `total` are filled. */
const iconRow = (target: TargetProgress, d: string): string =>
  Array.from(
    { length: Math.max(target.minimum, target.total) },
    (_, i) =>
      `<svg class="target-icon${i < target.total ? " logged" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${d}"/></svg>`,
  ).join("");

/** One target's card: name and met/to-go badge, "1 / 2 laps", its bar or icons, entries, and a mark for each earlier week. */
const targetCard = (target: TargetProgress, earlier: ReadonlyArray<readonly [string, TargetProgress]>): string => {
  const percent = Math.round(target.fraction * 100);
  const icon = targetIcon(target);
  const badge = target.met
    ? '<span class="target-badge met">✓ Met</span>'
    : `<span class="target-badge to-go">${escape(target.remaining_text)} to go</span>`;
  const marks = earlier
    .map(([week, t]) => {
      const label = `${week}: ${t.progress_text}, ${t.met ? "met" : "not met"}`;
      return `<li class="mark ${t.met ? "done" : "not-done"}" title="${escape(label)}" aria-label="${escape(label)}">${t.met ? "✓" : "×"}</li>`;
    })
    .join("");
  return (
    `<li class="target${target.met ? " met" : ""}" data-target="${escape(target.id)}"><div class="target-top"><h3 class="target-name">${escape(target.name)}</h3>${badge}</div>` +
    `<p class="target-count">${escape(target.progress_text)}</p>` +
    `<div class="${icon === undefined ? "target-bar" : "target-icons"}" role="progressbar" aria-label="${escape(target.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="${escape(target.progress_text)}">` +
    (icon === undefined ? `<span style="width:${percent}%"></span>` : iconRow(target, icon)) +
    "</div>" +
    `<p class="target-entries">${escape(entriesText(target))}</p>` +
    (marks ? `<ol class="target-weeks" aria-label="Earlier weeks">${marks}</ol>` : "") +
    "</li>"
  );
};

/** The current week's targets, the weekly page's content; nothing at all when no target applies this week. */
export const renderTargets = (data: Progress): string => {
  const current = data.weeks.find((w) => w.current);
  if (current === undefined) return "";
  const cards = current.targets.map((target) => {
    const earlier = data.weeks
      .filter((w) => !w.current)
      .flatMap((w) => {
        const t = w.targets.find((candidate) => candidate.id === target.id);
        return t === undefined ? [] : [[w.display, t] as const];
      })
      .toReversed();
    return targetCard(target, earlier);
  });
  return (
    `<section class="targets" id="targets" aria-labelledby="targets-title"><div class="targets-head"><h2 id="targets-title">This week</h2>` +
    `<p class="targets-week"><time datetime="${current.week_start}" title="${escape(current.full)}">${escape(current.display)}</time> · <span id="targets-met">${current.met} of ${current.targets.length} met</span></p></div>` +
    `<ul class="target-list">${cards.join("")}</ul></section>`
  );
};

export const renderWeekly = (targets: Progress, generatedAt: Micros): string => {
  const stamp = updatedDisplay(generatedAt);
  const section = renderTargets(targets);
  return page(
    "weekly",
    STATIC_CSP,
    `<div class="sheet"><div class="scroll">${section}<p class="empty"${section ? " hidden" : ""}>${TARGETS_EMPTY}</p></div></div>
`,
    SNAPSHOT_FILES,
    `<p class="snapshot">Updated ${escape(stamp)}</p>`,
  );
};

export const dateLabels = (day: string): { display: string; full: string } => {
  const civil = civilFromDays(dateToDays(day));
  const dow = (((dateToDays(day) + 3) % 7) + 7) % 7;
  return {
    display: `${DAYS_SHORT[dow]} · ${MONTHS_SHORT[civil.month - 1]} ${civil.day}`,
    full: `${DAYS_LONG[dow]}, ${civil.day} ${MONTHS_LONG[civil.month - 1]} ${civil.year}`,
  };
};

/** The note under a date: open or upcoming days are named (not counted yet); closed days without a report say so. */
export const dayNote = (state: StatusRow, row: MatrixRow): string =>
  state.period !== "closed"
    ? state.period.charAt(0).toUpperCase() + state.period.slice(1)
    : row._day.has_ritual
      ? ""
      : row._day.workout_count > 0
        ? "Activities only"
        : "No report";

export const render = (
  habits: Habits,
  rows: ReadonlyArray<MatrixRow>,
  generatedAt: Micros,
  report?: StatusReport,
): Result.Result<string, RequiresReview | ApplicabilityConflict> => {
  const columns = byPosition(habits);
  if (report === undefined) {
    const computed = statusReport(habits, rows, [], [], generatedAt);
    if (Result.isFailure(computed)) return Result.fail(computed.failure);
    report = computed.success;
  }
  const derived = new Map(report.records.map((r) => [r.date, r] as const));
  const stamp = updatedDisplay(generatedAt);
  const body: Array<string> = [];
  let workoutDays = 0;
  let closedDays = 0;
  for (const row of rows) {
    const state = derived.get(row.date);
    if (state === undefined) return Result.fail(reject(`No derived status for ${row.date}`));
    const labels = dateLabels(row.date);
    let dateCell = `<time datetime="${row.date}" title="${escape(labels.full)}" aria-label="${escape(labels.full)}">${labels.display}</time>`;
    const note = dayNote(state, row);
    if (note) dateCell += `<small${state.period === "closed" ? "" : ' class="open-badge"'}>${note}</small>`;
    const cells = [`<th scope="row" class="date">${dateCell}</th>`];
    const checkin = checkinCell(row);
    if (Result.isFailure(checkin)) return Result.fail(checkin.failure);
    cells.push(`<td class="checkin">${checkin.success}</td>`);
    for (const habit of columns) {
      const cell = state.habits[habit.id] as Cell;
      const seconds = habit.measure === "seconds" ? ((row[habit.field] as number | null | undefined) ?? null) : null;
      cells.push(`<td data-field="${habit.field}" data-status="${cell.status}">${statusMark(cell, seconds)}</td>`);
    }
    const categories =
      row._day.activities.length > 0
        ? escape(row._day.activities.join(", "))
        : '<span class="none" title="No activities recorded">—</span>';
    cells.push(
      `<td class="activities"><span class="activity-text" title="${row._day.workout_count} recorded workouts">${categories}</span></td>`,
    );
    const closed = state.period === "closed";
    workoutDays += closed && row._day.workout_count > 0 ? 1 : 0;
    closedDays += closed ? 1 : 0;
    body.push(`<tr data-date="${row.date}" data-period="${state.period}">` + cells.join("") + "</tr>");
  }
  const habitHeaders = columns.map(({ id: h, name, measure }) => {
    const metric = report.by_habit[h]!;
    return `<th class="${measure === "seconds" ? "seconds-col" : "check-col"}" scope="col">${escape(name)} <span class="header-metric">(<span data-rate-habit="${h}" title="${metric.done} of ${metric.applicable} applicable closed days">${rate(metric)}</span>)</span></th>`;
  }).join("");
  const workoutRate = rate({ percentage: closedDays > 0 ? (100 * workoutDays) / closedDays : null });
  const workoutHeader = `<th class="activities" scope="col">Workout <span class="header-metric">(<span data-rate-workout title="${workoutDays} of ${closedDays} closed days with a recorded workout">${workoutRate}</span>)</span></th>`;
  return Result.succeed(
    page(
      "daily",
      STATIC_CSP,
      `<div class="sheet"><div class="scroll"><table aria-label="Daily ritual and workout matrix"><thead><tr><th class="date" scope="col">Date <span class="header-metric">(<span id="visible-count" aria-live="polite">${rows.length} ${rows.length === 1 ? "day" : "days"}</span>)</span></th>${CHECKIN_HEADER}${habitHeaders}${workoutHeader}</tr></thead><tbody>${body.join("")}</tbody></table><p class="empty"${rows.length > 0 ? " hidden" : ""}>No dates recorded yet.</p></div></div>
`,
      SNAPSHOT_FILES,
      `<p class="snapshot">Updated ${escape(stamp)}</p>`,
    ),
  );
};

export interface GenerateResult {
  readonly updated: true;
  readonly path: string;
  readonly weekly_path: string;
  readonly generated_at: string;
  readonly days: number;
  readonly workouts: number;
}

export type GenerateError = SqlError | PlatformError | RequiresReview | ApplicabilityConflict;

/** Regenerate both static snapshots under data/views, one writer at a time. */
export const generate = (root: string): Effect.Effect<GenerateResult, GenerateError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const resolved = resolve(root);
    const folder = join(resolved, "data", "views");
    yield* fs.makeDirectory(folder, { recursive: true, mode: 0o700 });
    const lock = join(folder, ".dashboard.lock");
    yield* ensureFile(lock, 0o600);
    const target = join(folder, SNAPSHOT_FILES.daily);
    const weekly = join(folder, SNAPSHOT_FILES.weekly);
    const outcome = yield* withFileLock(
      lock,
      true,
      Effect.gen(function* () {
        const records = yield* readRecords(resolved);
        const rows = matrix(records.rituals, records.workouts);
        const stamp = yield* nowMicros;
        const report = yield* Effect.fromResult(
          statusReport(records.habits, records.rituals, records.workouts, records.exceptions, stamp),
        );
        const targets = yield* readTargetProgress(resolved, stamp);
        yield* atomicWrite(target, yield* Effect.fromResult(render(records.habits, rows, stamp, report)), { prefix: ".dashboard-" });
        yield* atomicWrite(weekly, renderWeekly(targets, stamp), { prefix: ".dashboard-" });
        return { stamp, days: rows.length, workouts: records.workouts.length };
      }),
    );
    const done = Option.getOrThrow(outcome);
    return {
      updated: true,
      path: target,
      weekly_path: weekly,
      generated_at: isoformatUtc(done.stamp),
      days: done.days,
      workouts: done.workouts,
    };
  });

