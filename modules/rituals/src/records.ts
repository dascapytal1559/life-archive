// The store's records and what a record may hold: each entity's fields, the checks every written value passes
// (`validated`), a row as read back (`decode`), and a ritual day's habit events with the time rules they keep. The store
// (store.ts) writes only what passes here.
import { Effect, Result, Schema } from "effect";
import { validateException } from "./applicability.ts";
import { AttachmentRole, AttachmentWeekday, checkId } from "./attachments.ts";
import { isRecord } from "./encoding.ts";
import { reject, type RequiresReview } from "./errors.ts";
import { BASES, checkTime, eventIdOf, eventInput, type HabitEvent, isBasis, needsTime, newlyTicked } from "./habitEvents.ts";
import { checkSource, TIME_SOURCE_LIMIT } from "./recordedTime.ts";
import {
  checkValue,
  habitByField,
  habitById,
  type Habits,
  isCalendarDate,
  isClock,
  isKeptHabitName,
  isMeasure,
  KEPT_HABIT_NAME_RULE,
  ticked,
} from "./habits.ts";
import { instantZ, parseDate, parseDateTime, ZONE_PLACE } from "./instants.ts";
import { isUnit, validMinimums } from "./weeklyTargets.ts";
import { asTold } from "./told.ts";
import { normaliseCategory, WORKOUT_TIME_FIELDS } from "./workouts.ts";

/** Each entity's fields; a ritual day's are these and each habit's field (dayFields). */
export const FIELDS: Record<string, ReadonlyArray<string>> = {
  rituals: ["date", "checkins", "notes"],
  habits: ["id", "field", "name", "doing", "measure", "since", "until", "due_by", "journal", "position"],
  workouts: ["id", "date", "type", "details", "title", ...WORKOUT_TIME_FIELDS, "received_at"],
  reminders: ["id", "text", "due_at", "status"],
  applicability_exceptions: ["id", "habit", "start_date", "end_date", "reason"],
  ritual_attachments: ["id", "ritual", "text", "start_date", "end_date", "role", "weekday"],
  ritual_attachment_checks: ["id", "attachment_id", "date", "done", "done_at", "basis", "time_source", "received_at"],
  habit_events: ["id", "date", "habit", "done_at", "basis", "time_source", "received_at"],
  weekly_targets: ["id", "name", "unit", "noun", "start_date", "active", "position", "minimums"],
  weekly_target_entries: ["id", "target_id", "date", "amount", "note", "logged_by", "done_at", "basis", "time_source", "received_at"],
};
// received_at, when each record that keeps a time was told, is the store's own (told.ts): a request cannot set it, but a
// ritual day's correction that restores an earlier state (an undo) puts its events' back as first recorded, null included.
// The records whose time fields are null on a row written before its schema kept them (basis null: never asked).
const TIMED_LATER: ReadonlySet<string> = new Set(["ritual_attachment_checks", "workouts", "weekly_target_entries"]);
// The records that keep a time with a basis, and so a time_source with a data_recorded one.
const TIMED: ReadonlySet<string> = new Set([...TIMED_LATER, "habit_events"]);

const REMINDER_STATUSES = ["pending", "delivered", "done", "cancelled"];

const REQUIRED: Record<string, ReadonlyArray<string>> = {
  rituals: ["date", "checkins"],
  habits: FIELDS.habits as ReadonlyArray<string>,
  workouts: ["id", "date", "type", "details"],
  reminders: ["id", "text", "due_at", "status"],
  applicability_exceptions: FIELDS.applicability_exceptions as ReadonlyArray<string>,
  ritual_attachments: (FIELDS.ritual_attachments as ReadonlyArray<string>).filter((field) => field !== "weekday"),
  ritual_attachment_checks: ["id", "attachment_id", "date", "done"],
  habit_events: ["id", "date", "habit", "done_at", "basis"],
  weekly_targets: FIELDS.weekly_targets as ReadonlyArray<string>,
  weekly_target_entries: ["id", "target_id", "date", "amount", "note", "logged_by"],
};

export type Row = Record<string, unknown>;

const codePointLength = (value: string): number => Array.from(value).length;

/** Python `text(x, name, limit, empty)`: a string within the limit, non-blank unless empty is allowed. */
export const text = (
  value: unknown,
  name: string,
  limit = 20000,
  empty = false,
): Effect.Effect<string, RequiresReview> =>
  typeof value !== "string" || codePointLength(value) > limit || (!empty && value.trim() === "")
    ? Effect.fail(reject(`${name} must be a non-empty string of at most ${limit} characters`))
    : Effect.succeed(value);

/** A calendar date YYYY-MM-DD; `field`, when given, leads the refusal. */
export const date = (value: unknown, field?: string): Effect.Effect<string, RequiresReview> => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return Effect.fail(reject(`${field === undefined ? "" : `${field}: `}Use a ${ZONE_PLACE} calendar date YYYY-MM-DD`));
  }
  const parsed = parseDate(value);
  return Result.isFailure(parsed) ? Effect.fail(reject(parsed.failure)) : Effect.succeed(value);
};

/** An offset-bearing timestamp, normalised to whole UTC seconds with a Z suffix. */
export const instant = (value: unknown): Effect.Effect<string, RequiresReview> =>
  Effect.gen(function* () {
    const raw = yield* text(value, "timestamp", 50);
    const parsed = parseDateTime(raw.replace("Z", "+00:00"));
    if (Result.isFailure(parsed)) return yield* Effect.fail(reject(parsed.failure));
    if (parsed.success.offsetSeconds === null) {
      return yield* Effect.fail(reject("Timestamp must include UTC offset; resolve local timing before saving"));
    }
    return instantZ(parsed.success.micros);
  });

/** A ritual day's fields with these habits: its own and each habit's. */
export const dayFields = (habits: Habits): ReadonlyArray<string> => [...(FIELDS.rituals as ReadonlyArray<string>), ...habits.map((h) => h.field)];

/**
 * A record of `entity` checked field by field (and, `complete`, as a whole); a ritual day's fields are those of
 * `habits`, the store's list.
 */
export const validated = (entity: string, row: unknown, complete = false, habits: Habits = []): Effect.Effect<Row, RequiresReview> =>
  Effect.gen(function* () {
    const fields = entity === "rituals" ? dayFields(habits) : (FIELDS[entity] as ReadonlyArray<string>);
    if (!isRecord(row) || Object.keys(row).some((k) => !fields.includes(k))) {
      if (entity === "rituals")
        return yield* Effect.fail(reject(`Unknown day fields; a day takes checkins, notes and each habit's field (${habits.map((h) => h.field).join(", ") || "none yet: add habits with habit_add"})`));
      return yield* Effect.fail(reject("Unknown record fields; add an explicit migration when a new column is needed"));
    }
    const out: Row = { ...row };
    for (const [k, v] of Object.entries(row)) {
      if (k === "date") out[k] = yield* date(v);
      else if (entity === "rituals" && habitByField(habits, k))
        out[k] = yield* Effect.fromResult(checkValue(habitByField(habits, k)!, v));
      else if (k === "id") out[k] = yield* text(v, "id", 180);
      else if (k === "attachment_id") out[k] = yield* text(v, k, 180);
      else if (k === "ritual") out[k] = yield* text(v, k, 120);
      else if (k === "role") {
        const role = Schema.decodeUnknownResult(AttachmentRole)(v);
        if (Result.isFailure(role)) return yield* Effect.fail(reject("role must be required_check or reminder_only"));
        out[k] = role.success;
      } else if (k === "weekday") {
        const day = Schema.decodeUnknownResult(AttachmentWeekday)(v);
        if (Result.isFailure(day)) return yield* Effect.fail(reject("weekday must be null or an ISO weekday 1–7"));
        out[k] = day.success;
      } else if (k === "done") {
        if (v !== null && typeof v !== "boolean")
          return yield* Effect.fail(reject("done must be true, false, or null"));
      } else if (k === "checkins") {
        if (!Array.isArray(v) || v.length > 200)
          return yield* Effect.fail(reject("checkins must be a timestamp array"));
        const instants = yield* Effect.forEach(v, instant);
        out[k] = [...new Set(instants)].toSorted();
      } else if (k === "field") out[k] = yield* text(v, k, 40);
      else if (k === "doing") out[k] = v === null ? null : (yield* text(v, k, 120)).trim();
      else if (k === "measure") {
        if (!isMeasure(v)) return yield* Effect.fail(reject("measure must be tick or seconds"));
      } else if (k === "since" || k === "until") {
        if (v !== null && !isCalendarDate(v)) return yield* Effect.fail(reject(`${k} must be a calendar date YYYY-MM-DD or null`));
      } else if (k === "due_by") {
        if (v !== null && !isClock(v)) return yield* Effect.fail(reject("due_by must be a clock time HH:MM or null"));
      } else if (k === "journal") {
        if (typeof v !== "boolean") return yield* Effect.fail(reject("journal must be true or false"));
      } else if (k === "title") {
        if (v !== null) out[k] = (yield* text(v, k, 120)).trim();
      } else if (k === "notes" || k === "details") {
        if (v !== null) yield* text(v, k, 30000, true);
        if (k === "details" && v === null) return yield* Effect.fail(reject("details must be text"));
      } else if (k === "type") out[k] = normaliseCategory(yield* text(v, k, 120));
      else if (k === "text") out[k] = yield* text(v, k, 10000);
      else if (k === "due_at" || k === "done_at" || k === "started_at" || k === "ended_at" || k === "received_at")
        out[k] = v === null ? null : yield* instant(v);
      else if (k === "basis") {
        // A check that is not done, or a record from before its schema kept times, has no basis.
        if (!isBasis(v) && !(v === null && TIMED_LATER.has(entity)))
          return yield* Effect.fail(reject(`basis must be ${BASES.join(", ")}`));
      } else if (k === "time_source") out[k] = v === null ? null : (yield* text(v, k, TIME_SOURCE_LIMIT)).trim(); else if (k === "status") {
        if (!REMINDER_STATUSES.includes(v as string)) return yield* Effect.fail(reject("Unknown reminder status"));
      } else if (k === "habit") {
        if (entity !== "habit_events" && entity !== "applicability_exceptions") return yield* Effect.fail(reject("Unknown habit"));
        if (!habitById(habits, v)) return yield* Effect.fail(reject("Unknown habit"));
      } else if (k === "start_date" || k === "end_date") {
        out[k] = v === null && (k === "start_date" || entity === "ritual_attachments") ? null : yield* date(v);
      } else if (k === "reason") out[k] = yield* text(v, "reason", 2000);
      else if (k === "name") out[k] = (yield* text(v, k, 120)).trim();
      else if (k === "unit") {
        if (!isUnit(v)) return yield* Effect.fail(reject("unit must be count, km or minutes"));
      } else if (k === "noun") out[k] = v === null ? null : (yield* text(v, k, 40)).trim();
      else if (k === "minimums") {
        // Its shape and first week are checked with the whole record (validMinimums); a patch never carries it.
        if (!Array.isArray(v)) return yield* Effect.fail(reject("minimums must be the dated minimum history"));
      } else if (k === "amount") {
        // Already in the target's unit (see inUnit); here only its outer bounds.
        if (typeof v !== "number" || !Number.isFinite(v) || v <= 0)
          return yield* Effect.fail(reject(`${k} must be a positive amount`));
      } else if (k === "active") {
        if (typeof v !== "boolean") return yield* Effect.fail(reject("active must be true or false"));
      } else if (k === "position") {
        if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 10000)
          return yield* Effect.fail(reject("position must be a whole number from 0 to 10000"));
      } else if (k === "target_id") out[k] = yield* text(v, k, 180);
      else if (k === "note") out[k] = v === null ? null : yield* text(v, k, 2000);
      else if (k === "logged_by") out[k] = (yield* text(v, k, 120)).trim();
    }
    if (complete) {
      const required = REQUIRED[entity] as ReadonlyArray<string>;
      if (!required.every((k) => k in out)) return yield* Effect.fail(reject("Required record fields are missing"));
      if (entity === "applicability_exceptions") yield* Effect.fromResult(validateException(out, [], habits));
      if (entity === "habits") {
        for (const key of ["id", "field"] as const)
          if (!isKeptHabitName(out[key])) return yield* Effect.fail(reject(`A habit's ${key} is ${KEPT_HABIT_NAME_RULE}`));
        if (out.since !== null && out.until !== null && (out.since as string) > (out.until as string))
          return yield* Effect.fail(reject("A habit's until cannot come before its since"));
      }
      if (
        entity === "ritual_attachments" &&
        (out.start_date === null || (out.end_date !== null && (out.start_date as string) > (out.end_date as string)))
      )
        return yield* Effect.fail(reject("Attachment date range must have an inclusive start and a valid end"));
      if (entity === "ritual_attachment_checks" && out.id !== checkId(out.attachment_id as string, out.date as string))
        return yield* Effect.fail(reject("Attachment check identity must match attachment and logical date"));
      if (entity === "ritual_attachment_checks") {
        const basis = out.basis ?? null;
        if (basis !== null && out.done !== true) return yield* Effect.fail(reject("Only a done check has a time"));
        if ((out.done_at ?? null) !== null && (basis === null || basis === "unknown"))
          return yield* Effect.fail(reject("A check's done_at needs its basis, user_stated, message_received or data_recorded"));
      }
      if (entity === "habit_events" && (out.done_at === null) !== (out.basis === "unknown"))
        return yield* Effect.fail(reject("An event's done_at is null exactly when its basis is unknown"));
      if (entity === "weekly_target_entries" && (out.done_at ?? null) !== null && !["user_stated", "message_received", "data_recorded"].includes(out.basis as string))
        return yield* Effect.fail(reject("An entry's done_at needs its basis, user_stated, message_received or data_recorded"));
      // A time read from his recorded data names where; no other has a source (recordedTime.ts).
      if (TIMED.has(entity)) yield* Effect.fromResult(checkSource(out));
      if (entity === "weekly_targets" && out.start_date === null)
        return yield* Effect.fail(reject("A target needs the start_date it counts from"));
      if (entity === "weekly_targets" && out.noun !== null && out.unit !== "count")
        return yield* Effect.fail(reject("Only a count target has a noun; km and minutes name their own unit"));
      if (entity === "weekly_targets")
        out.minimums = yield* Effect.fromResult(validMinimums(out.minimums, out.start_date as string));
    }
    return out;
  });

/**
 * A ritual_put's or a ritual day correction's `events` for ritual date `day`, each checked by the time rules. A
 * correction that `restores` an earlier state of the day (an undo) puts each back as first recorded: its time and basis
 * as given, and its received_at as the audit of the doings removed from that day before the change it undoes kept it
 * (`removed`, latest first, each taken once): null when none of them was that doing, or when it had none.
 */
export const eventsOf = (habits: Habits, req: Row, day: string, requestId: string, source: string, now: number, removed: ReadonlyArray<Row> | null = null) =>
  Effect.gen(function* () {
    const inputs = "events" in req ? req.events : [];
    if (!Array.isArray(inputs) || inputs.length > 50)
      return yield* Effect.fail(reject("events must be an array of at most 50 events"));
    const events: Array<HabitEvent> = [];
    const unclaimed = [...(removed ?? [])];
    for (const [index, raw] of inputs.entries()) {
      const input = yield* Effect.fromResult(eventInput(raw, habits));
      const event = (yield* validated("habit_events", { id: eventIdOf(requestId, index), date: day, ...input }, true, habits)) as unknown as Row;
      yield* Effect.fromResult(checkTime(event as unknown as HabitEvent, source, now));
      const told = asTold("habit_events", event, null, source, now);
      if (removed === null) {
        events.push(told as unknown as HabitEvent);
        continue;
      }
      const at = unclaimed.findIndex((r) => r.habit === event.habit && (r.done_at ?? null) === (event.done_at ?? null) && r.basis === event.basis);
      const received = at < 0 ? null : (unclaimed.splice(at, 1)[0]!.received_at ?? null);
      events.push({ ...told, received_at: received } as unknown as HabitEvent);
    }
    return events;
  });

/**
 * An event is a doing of the habit, so it sets the day's tick; a recorded "not done" needs correct first, and a seconds
 * habit's event needs the day's reported seconds, because a bare completion has no duration.
 */
export const tickEvents = (habits: Habits, after: Row, events: ReadonlyArray<HabitEvent>) =>
  Effect.gen(function* () {
    for (const event of events) {
      const habit = habitById(habits, event.habit)!;
      if (habit.measure === "seconds") {
        if (!ticked(after, habit))
          return yield* Effect.fail(
            reject(`A ${habit.id} event needs the day's ${habit.field} reported; a bare completion has no duration`),
          );
      } else if (after[habit.field] === false) {
        return yield* Effect.fail(reject("Changing a recorded value requires correct with expected_revision and reason"));
      } else after[habit.field] = true;
    }
  });

/**
 * A habit newly ticked done comes with its time, or an explicit statement that it is unknown (habitEvents.ts's
 * newlyTicked), unless the request puts back a state the day already had (`restoring`): that is no new report.
 */
export const requireTimes = (habits: Habits, patch: Row, before: Row | null, events: ReadonlyArray<HabitEvent>, restored: Row | null = null) =>
  Effect.forEach(restored === null ? newlyTicked(habits, patch, before) : [], (habit) =>
    events.some((e) => e.habit === habit.id) ? Effect.void : Effect.fail(reject(needsTime(habit))),
    { discard: true },
  );

/**
 * What a ritual day's `correct` puts back when it `restores` an earlier change of that day (an undo, as the life
 * archive's tables make one): that change's before, which must already hold every value the patch sets, so the day
 * returns to a state it had, a habit ticked there with no events included; null for a correct that restores nothing.
 */
export const restoring = <E>(
  req: Row,
  day: string,
  patch: Row,
  changeAt: (id: number) => Effect.Effect<ReadonlyArray<Row>, E>,
): Effect.Effect<Row | null, E | RequiresReview> =>
  Effect.gen(function* () {
    if (!("restores" in req)) return null;
    const id = req.restores;
    if (!Number.isInteger(id)) return yield* Effect.fail(reject("restores is the revision of the change of this day it undoes"));
    const change = (yield* changeAt(id as number))[0];
    if (!change || change.entity !== "rituals" || change.entity_id !== day || typeof change.before_json !== "string")
      return yield* Effect.fail(reject(`restores names no earlier change of ritual day ${day} with a state before it`));
    const earlier = JSON.parse(change.before_json) as Row;
    const differs = Object.keys(patch).filter((field) => JSON.stringify(earlier[field] ?? null) !== JSON.stringify(patch[field] ?? null));
    if (differs.length > 0)
      return yield* Effect.fail(reject(`A restore puts back only what the day had before change ${id as number}; ${differs.join(", ")} differ`));
    return earlier;
  });


export const decode = (entity: string, row: Row | null | undefined): Row | null => {
  if (row === null || row === undefined) return null;
  const obj: Row = { ...row };
  if (entity === "rituals" && typeof obj.checkins === "string") obj.checkins = JSON.parse(obj.checkins);
  if (entity === "habits") obj.journal = Boolean(obj.journal);
  if (entity === "ritual_attachment_checks") obj.done = obj.done === null ? null : Boolean(obj.done);
  if (entity === "weekly_targets") {
    obj.active = Boolean(obj.active);
    if (typeof obj.minimums === "string") obj.minimums = JSON.parse(obj.minimums);
  }
  return obj;
};

