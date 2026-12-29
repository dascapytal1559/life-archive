// Private SQLite store behind bin/ritualctl. No listener, credentials or network calls.
//
// The schema, validation rules, idempotency guard, revision guard, audit rows, backups, import, export, restore and
// the reviewed migration are exactly the Python store's; the same database file carries over untouched. Everything
// here returns Effects; the SQLite connection is an @effect/sql-sqlite-node client open for the store's lifetime.
import { Context, Effect, FileSystem, Layer, Result, type Scope } from "effect";
import type { PlatformError } from "effect/PlatformError";
import type { SqlError } from "effect/sql/SqlError";
import * as Reactivity from "effect/reactivity/Reactivity";
import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  applies,
  dailyStatus,
  type ExceptionRow,
  period as ritualPeriod,
  statusReport,
  stoppedExceptions,
  validateException,
} from "./applicability.ts";
import {
  byPosition,
  checkHabitChange,
  habitAsked,
  checkHabitRemove,
  habitById,
  idFromName,
  newHabitDefaults,
  type Habit,
  type Habits,
  habitStarted,
  journalHabit,
  readDay,
  readDays,
  readHabits,
  writeDay,
} from "./habits.ts";
import {
  checkWorkoutTime,
  deriveTitle,
  groupWorkouts,
  normaliseCategory,
  WORKOUT_NEEDS_TIME,
  WORKOUT_TIME_FIELDS,
} from "./workouts.ts";
import { checkTime, eventIdOf, type HabitEvent, ticked } from "./habitEvents.ts";
import { asTold, TOLD_TIMES } from "./told.ts";
import { addTimeColumns, NEW_STORE_SQL, TABLES, TABLES_BY_VERSION } from "./schema.ts";
import {
  attachmentApplies,
  attachmentDays,
  attachmentViews,
  checkAttachmentCorrection,
  checkId,
  dayChecklist,
  fullCompletion,
  ritualChecklistPart,
  type Attachment,
  type AttachmentCheck,
} from "./attachments.ts";
import {
  DEFAULT_WEEKS,
  ENTRY_NEEDS_TIME,
  isUnit,
  type MinimumFrom,
  minimumFor,
  parseAmount,
  progress as targetProgress,
  readTargets,
  startingAt,
  type Unit,
  withMinimum,
} from "./weeklyTargets.ts";
import { dumps, isRecord, pack, sameJson, sha } from "./encoding.ts";
import {
  date,
  decode,
  eventsOf,
  FIELDS,
  instant,
  requireTimes,
  restoring,
  type Row,
  text,
  tickEvents,
  validated,
} from "./records.ts";
import {
  FROM_VERSION,
  migrateTo13,
  migrateTo14,
  parseDefinitions,
  runScript as runScriptIn,
  SCHEMA_VERSION,
} from "./migrations.ts";
import { dateRange } from "./dateRange.ts";
import { type ApplicabilityConflict, reject, RequiresReview } from "./errors.ts";
import {
  compactStamp,
  nowMicros,
  parseDate,
  stampZ,
  TIMEZONE,
  weekStart as mondayOf,
} from "./instants.ts";

export { SCHEMA_VERSION };
const KEYS: Record<string, string> = { rituals: "date" };
// Each removal names the table it removes from; the removed record stays readable in its audit.
export const REMOVES: Readonly<Record<string, string>> = {
  habit_event_remove: "habit_events",
  target_entry_remove: "weekly_target_entries",
  attachment_remove: "ritual_attachments",
  habit_remove: "habits",
};
export const WRITES: ReadonlySet<string> = new Set([
  ...["ritual_put", "workout_add", "reminder_add", "correct", "reminder_mark", "exception_add"],
  ...["attachment_add", "attachment_check", "target_add", "target_log", "habit_add", ...Object.keys(REMOVES)],
]);
const MIGRATION_REQUIRED = (version: number) =>
  `Schema version ${version} needs the reviewed migration: back up, then run bin/ritualctl --migrate --habits FILE (HANDOFF.md)`;
const ENTITY_OF_ADD: Record<string, string> = {
  workout_add: "workouts",
  reminder_add: "reminders",
  exception_add: "applicability_exceptions",
  attachment_add: "ritual_attachments",
  target_add: "weekly_targets",
  target_log: "weekly_target_entries",
  habit_add: "habits",
};
const ID_PREFIX: Record<string, string> = {
  workouts: "w_",
  reminders: "r_",
  applicability_exceptions: "ae_",
  ritual_attachments: "ra_",
  weekly_targets: "wt_",
  weekly_target_entries: "wte_",
};

export type StoreError = RequiresReview | ApplicabilityConflict | SqlError | PlatformError;

const MINIMUMS_DERIVED =
  "A target's minimums are its dated history, kept by the store: give minimum (with effective_week to choose the week it starts)";

const isCalendarDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Result.isSuccess(parseDate(value));

export const keyOf = (entity: string): string => KEYS[entity] ?? "id";

const isEntity = (value: unknown): value is string => typeof value === "string" && Object.hasOwn(FIELDS, value);

const dbValue = (value: unknown): unknown =>
  typeof value === "object" && value !== null ? pack(value) : typeof value === "boolean" ? (value ? 1 : 0) : value;

const randomSuffix = Effect.sync(() => randomUUID().replace(/-/g, "").slice(0, 8));

/** A previously acknowledged request is answered again only when its content is byte-identical. */
const replayedResponse = (old: { request_hash: string; response_json: string }, requestHash: string) =>
  old.request_hash !== requestHash
    ? Effect.fail(reject("request_id already used for different content"))
    : Effect.succeed({ ...(JSON.parse(old.response_json) as Row), replayed: true });

export interface MigrateResult {
  readonly migrated: boolean;
  readonly from_version?: number;
  readonly schema_version: number;
  readonly backup?: string;
  readonly backup_sha256?: string;
}

export interface StoreShape {
  readonly directory: string;
  readonly path: string;
  readonly sql: SqliteClient.SqliteClient;
  readonly frozen: () => boolean;
  readonly schemaVersion: () => number;
  readonly migrationRequired: () => boolean;
  readonly tableNames: () => ReadonlyArray<string>;
  readonly request: (request: unknown) => Effect.Effect<unknown, StoreError>;
  /** Version 13 to 14 with the owner's definitions of its habit columns (migrations.ts), after a backup. */
  readonly migrate: (definitions: unknown) => Effect.Effect<MigrateResult, StoreError>;
  /** Version 14 back to 13, after a backup, while the list is as the migration left it. */
  readonly migrateDown: Effect.Effect<MigrateResult, StoreError>;
  readonly habits: Effect.Effect<Array<Habit>, StoreError>;
  readonly backup: Effect.Effect<string, StoreError>;
  readonly counts: Effect.Effect<Record<string, number>, StoreError>;
  readonly get: (entity: string, key: string) => Effect.Effect<Row | null, StoreError>;
  readonly revision: (entity: string, key: string) => Effect.Effect<number, StoreError>;
  readonly exceptions: Effect.Effect<Array<ExceptionRow>, StoreError>;
}

export const openStore = (
  directory: string,
): Effect.Effect<StoreShape, StoreError, Scope.Scope | FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, "ritual.sqlite3");
    const frozenMarker = join(directory, "FROZEN_BACKUP.json");
    const state = {
      frozen: yield* fs.exists(frozenMarker),
      schemaVersion: 0,
      migrationRequired: false,
      tableNames: [] as ReadonlyArray<string>,
    };
    const sql = yield* SqliteClient.make({
      filename: state.frozen ? `file:${path}?mode=ro` : path,
      readonly: state.frozen,
      disableWAL: true,
      busyTimeout: "30 seconds",
    }).pipe(Effect.provide(Reactivity.layer));
    yield* sql.unsafe("PRAGMA foreign_keys=ON");
    if (!state.frozen) yield* fs.chmod(path, 0o600);

    const versions = sql<{ version: number }>`SELECT version FROM schema_migrations ORDER BY version`.pipe(
      Effect.map((rows) => rows.map((r) => r.version)),
    );
    const runScript = (script: string) => runScriptIn(sql, script);

    const backup: Effect.Effect<string, StoreError> = Effect.gen(function* () {
      const folder = join(directory, "backups");
      yield* fs.makeDirectory(folder, { recursive: true, mode: 0o700 });
      const target = join(folder, `ritual-${compactStamp(yield* nowMicros)}-${yield* randomSuffix}.sqlite3`);
      yield* sql.backup(target);
      yield* fs.chmod(target, 0o600);
      return target;
    });

    const existing = yield* sql<{ x: number }>`SELECT 1 AS x FROM sqlite_schema WHERE name='schema_migrations'`;
    if (existing.length === 0) {
      // A new store starts at the current schema; there is nothing to back up or move.
      const stamp = stampZ(yield* nowMicros);
      const inserts = `\nINSERT INTO schema_migrations VALUES(${SCHEMA_VERSION},'${stamp}');`;
      yield* sql.withTransaction(
        runScript(NEW_STORE_SQL + inserts),
      );
    }
    const found = yield* versions;
    if (!Object.hasOwn(TABLES_BY_VERSION, String(found.at(-1))))
      return yield* Effect.fail(
        reject(`Unsupported schema version ${found.at(-1)}: this release moves only version ${FROM_VERSION} (bin/ritualctl --migrate); migrate an older store to ${FROM_VERSION} with an earlier release first`),
      );
    if (!state.frozen) yield* addTimeColumns(sql);
    state.schemaVersion = found[found.length - 1] as number;
    state.tableNames = TABLES_BY_VERSION[state.schemaVersion] as ReadonlyArray<string>;
    // Migrations move or remove data, so they never run implicitly: until --migrate, only status, backup and export work.
    state.migrationRequired = state.schemaVersion < SCHEMA_VERSION && !state.frozen;

    /** The habit list, read afresh (inside the caller's transaction, when it has one). */
    const habits: Effect.Effect<Array<Habit>, StoreError> = readHabits(sql);

    /** A record by its key; a ritual day as its record, composed with the store's habits (habits.ts). */
    const get = (entity: string, key: string): Effect.Effect<Row | null, StoreError> =>
      entity === "rituals"
        ? Effect.flatMap(habits, (list) => readDay(sql, list, key))
        : sql
            .unsafe<Row>(`SELECT * FROM ${entity} WHERE ${keyOf(entity)}=?`, [key])
            .pipe(Effect.map((rows) => decode(entity, rows[0])));

    const revision = (entity: string, key: string): Effect.Effect<number, StoreError> =>
      sql<{ r: number }>`SELECT COALESCE(MAX(id),0) AS r FROM changes WHERE entity=${entity} AND entity_id=${key}`.pipe(
        Effect.map((rows) => (rows[0] as { r: number }).r),
      );

    const save = (entity: string, row: Row, replacing = false) => {
      const fields = Object.keys(row);
      const verb = replacing ? "INSERT OR REPLACE" : "INSERT";
      return sql.unsafe(
        `${verb} INTO ${entity} (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})`,
        fields.map((k) => dbValue(row[k])),
      );
    };

    const counts: Effect.Effect<Record<string, number>, StoreError> = Effect.gen(function* () {
      const result: Record<string, number> = {};
      for (const table of state.tableNames) {
        const rows = yield* sql.unsafe<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table}`);
        result[table] = (rows[0] as { c: number }).c;
      }
      return result;
    });

    const recordChange = (
      requestId: string,
      requestHash: string,
      action: string,
      entity: string,
      key: string,
      before: Row | null,
      after: Row | null,
      source: string,
      reason: string | null,
      extra?: Row,
    ) =>
      Effect.gen(function* () {
        const stamp = stampZ(yield* nowMicros);
        const inserted =
          (yield* sql`INSERT INTO changes(request_id,request_hash,recorded_at,action,entity,entity_id,before_json,after_json,source_text,reason,response_json) VALUES(${requestId},${requestHash},${stamp},${action},${entity},${key},${before === null ? null : pack(before)},${after === null ? null : pack(after)},${source},${reason},${"{}"})`
            .raw) as { lastInsertRowid: number | bigint };
        const id = Number(inserted.lastInsertRowid);
        const response: Row = { record: after, revision: id, recorded_at: stamp, ...extra };
        yield* sql`UPDATE changes SET response_json=${pack(response)} WHERE id=${id}`;
        return response;
      });

    const exceptions: Effect.Effect<Array<ExceptionRow>, StoreError> =
      sql<ExceptionRow>`SELECT * FROM applicability_exceptions ORDER BY habit,start_date,id`.pipe(
        Effect.map((rows) => rows.map((r) => ({ ...r }))),
      );

    const checkApplicability = (entity: string, row: Row): Effect.Effect<void, StoreError> =>
      Effect.gen(function* () {
        if (entity === "ritual_attachment_checks") {
          const item = yield* get("ritual_attachments", row.attachment_id as string);
          if (!item || !attachmentApplies(item as unknown as Attachment, item.ritual as string, row.date as string))
            return yield* Effect.fail(reject("Attachment does not apply to that logical date"));
          if (item.role !== "required_check")
            return yield* Effect.fail(reject("Reminder-only attachment has no tick or required response"));
        } else if (entity === "applicability_exceptions") {
          const list = yield* habits;
          const others = (yield* exceptions).filter((r) => r.id !== row.id);
          yield* Effect.fromResult(validateException(row, others as unknown as Array<Row>, list));
          const habit = habitById(list, row.habit) as Habit;
          const start = (row.start_date as string | null) ?? "0001-01-01";
          const end = row.end_date as string;
          const positive = yield* sql<{ date: string }>`SELECT date FROM habit_answers
            WHERE habit=${habit.id} AND date>=${start} AND date<=${end} AND value>0 ORDER BY date LIMIT 1`;
          if (positive.length > 0) {
            return yield* Effect.fail(
              reject(
                `Positive report on ${(positive[0] as { date: string }).date} conflicts with applicability exception; resolve explicitly`,
              ),
            );
          }
          // An imported evening checkpoint that said the habit done ("<id> yes", "<id> ✓", the id a word) is a positive report too.
          const word = habit.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const reported = new RegExp(`\\b${word}\\s+(?:yes|✓)`, "i");
          const checkpoints = yield* sql<{ date: string; text: string }>`SELECT date,text FROM legacy_checkpoints WHERE checkpoint='evening' AND date>=${start} AND date<=${end}`;
          const said = checkpoints.find((checkpoint) => reported.test(checkpoint.text));
          if (said) return yield* Effect.fail(reject(`Positive source ${habit.id} report on ${said.date} conflicts with applicability exception; resolve explicitly`));
        } else if (entity === "rituals") {
          // A day a habit was not asked (before its since, after its until) takes no answer for it.
          const list = yield* habits;
          for (const habit of list) {
            const value = row[habit.field];
            if (value !== null && value !== undefined && !habitAsked(habit, row.date as string))
              return yield* Effect.fail(
                reject(
                  habitStarted(habit, row.date as string)
                    ? `${habit.id} was stopped after ${habit.until as string}; ${row.date as string} was not asked it`
                    : `${habit.id} is part of the ritual from ${habit.since as string}; ${row.date as string} was not asked it`,
                ),
              );
          }
          for (const exception of yield* exceptions) {
            const habit = habitById(list, exception.habit);
            const value = habit ? row[habit.field] : null;
            if (
              value !== null &&
              value !== undefined &&
              Number(value) > 0 &&
              applies(exception, exception.habit, row.date as string)
            ) {
              return yield* Effect.fail(
                reject(
                  "Positive report conflicts with applicability exception; correct the exception explicitly first",
                ),
              );
            }
          }
        }
      });

    /** A reviewed move between versions 13 and 14, one way or the other: backed up first, in one transaction. */
    const move = (from: number, to: number, step: Effect.Effect<void, StoreError>): Effect.Effect<MigrateResult, StoreError> =>
      Effect.gen(function* () {
        if (state.frozen)
          return yield* Effect.fail(reject("Frozen backup copy: migrate the authoritative store, never this copy."));
        if (state.schemaVersion === to) return { migrated: false, schema_version: state.schemaVersion };
        if (state.schemaVersion !== from) return yield* Effect.fail(reject(`This store is at version ${state.schemaVersion}, not ${from}`));
        const backupPath = yield* backup;
        yield* sql.withTransaction(
          Effect.gen(function* () {
            if ((yield* versions).at(-1) !== state.schemaVersion) {
              return yield* Effect.fail(reject("Schema changed during migration; reopen and retry"));
            }
            yield* step;
          }),
        );
        state.schemaVersion = to;
        state.tableNames = TABLES_BY_VERSION[to] as ReadonlyArray<string>;
        state.migrationRequired = to < SCHEMA_VERSION;
        return {
          migrated: true,
          from_version: from,
          schema_version: to,
          backup: backupPath,
          backup_sha256: sha(yield* fs.readFile(backupPath)),
        };
      });

    const migrate = (definitions: unknown): Effect.Effect<MigrateResult, StoreError> =>
      state.schemaVersion === SCHEMA_VERSION
        ? Effect.succeed({ migrated: false, schema_version: state.schemaVersion })
        : Effect.flatMap(Effect.fromResult(parseDefinitions(definitions)), (list) =>
            move(FROM_VERSION, SCHEMA_VERSION, migrateTo14(sql, list)),
          );

    const migrateDown: Effect.Effect<MigrateResult, StoreError> = move(SCHEMA_VERSION, FROM_VERSION, migrateTo13(sql));

    const existingChange = (requestId: string) =>
      sql<{
        request_hash: string;
        response_json: string;
      }>`SELECT request_hash,response_json FROM changes WHERE request_id=${requestId}`.pipe(
        Effect.map((rows) => rows[0] ?? null),
      );

    const attachmentRecords = Effect.gen(function* () {
      const items = (yield* sql<Attachment>`SELECT * FROM ritual_attachments ORDER BY ritual,start_date,id`).map(
        (r) => ({ ...r }),
      );
      const checks: Array<AttachmentCheck> = [];
      for (const row of yield* sql<Row>`SELECT * FROM ritual_attachment_checks ORDER BY date,id`) {
        const decoded = decode("ritual_attachment_checks", row) as unknown as AttachmentCheck;
        checks.push({ ...decoded, revision: yield* revision("ritual_attachment_checks", decoded.id) });
      }
      return { items, checks };
    });

    const currentDate = Effect.gen(function* () {
      return (yield* Effect.fromResult(ritualPeriod(stampZ(yield* nowMicros)))).active_date;
    });

    const targetOf = (id: unknown) =>
      Effect.gen(function* () {
        const target = yield* get("weekly_targets", yield* text(id, "target_id", 180));
        if (!target)
          return yield* Effect.fail(reject('Unknown target_id; list the targets with {"op":"weekly_targets"}'));
        return target;
      });

    /** An entry's amount, as written ("1h30m", "5km"), in the unit it is stored in. */
    const inUnit = (row: unknown, unit: unknown) =>
      Effect.gen(function* () {
        if (!isRecord(row) || !("amount" in row) || !isUnit(unit)) return row;
        return { ...row, amount: yield* Effect.fromResult(parseAmount(unit, row.amount, "amount")) };
      });

    /** An entry counts for a logical date from its target's first week up to the current logical date. */
    const checkEntryDate = (target: Row, day: string) =>
      Effect.gen(function* () {
        const first = mondayOf(target.start_date as string);
        if (day < first)
          return yield* Effect.fail(
            reject(
              `Entry date ${day} is before the first week of this target (from ${first}); correct the target's start_date first`,
            ),
          );
        const today = yield* currentDate;
        if (day > today)
          return yield* Effect.fail(reject(`Entry date ${day} is after the current logical ritual date ${today}`));
      });

    /**
     * A target correction's patch, with the minimum history it implies: a start_date correction re-anchors the history
     * at the new first week, and a minimum is in force from `effective_week` (any date, read as its Monday; by default
     * the current week, or the first week for a target not started yet) on. Weeks before it keep their minimum.
     */
    const targetPatch = (req: Row, before: Row) =>
      Effect.gen(function* () {
        if (!isRecord(req.patch)) return yield* validated("weekly_targets", req.patch);
        if ("minimums" in req.patch) return yield* Effect.fail(reject(MINIMUMS_DERIVED));
        const { minimum: given, ...rest } = req.patch;
        const patch = yield* validated("weekly_targets", rest);
        if (given === undefined && "effective_week" in req)
          return yield* Effect.fail(reject("effective_week only goes with a minimum in the patch"));
        const start = (patch.start_date === undefined ? before.start_date : patch.start_date) as string | null;
        if (start === null) return patch;
        const first = mondayOf(start);
        let minimums = before.minimums as Array<MinimumFrom>;
        if ("start_date" in patch) minimums = startingAt(minimums, first);
        if (given !== undefined) {
          const minimum = yield* Effect.fromResult(parseAmount(before.unit as Unit, given, "minimum"));
          const current = mondayOf(yield* currentDate);
          const from =
            "effective_week" in req ? mondayOf(yield* date(req.effective_week)) : current > first ? current : first;
          if (from < first)
            return yield* Effect.fail(
              reject(`effective_week ${from} is before the first week of this target (from ${first})`),
            );
          minimums = withMinimum(minimums, from, minimum);
        }
        if (given !== undefined || "start_date" in patch) patch.minimums = minimums;
        return patch;
      });

    const habitDefaults = (values: Row) => Effect.flatMap(currentDate, (today) => newHabitDefaults(sql, values, today));
    const checkHabit = (list: Habits, after: Row, before?: Row) => Effect.flatMap(currentDate, (today) => checkHabitChange(sql, list, after, before && { before, today }));

    const mutate = (req: Row): Effect.Effect<unknown, StoreError> =>
      Effect.gen(function* () {
        const requestId = yield* text(req.request_id, "request_id", 180);
        const source = yield* text(req.source_text, "source_text", 30000);
        const requestHash = sha(pack(req));
        const old = yield* existingChange(requestId);
        if (old) return yield* replayedResponse(old, requestHash);
        const backupPath = yield* backup;
        return yield* sql.withTransaction(
          Effect.gen(function* () {
            // Recheck after obtaining the write lock to make concurrent retries safe.
            const again = yield* existingChange(requestId);
            if (again) return yield* replayedResponse(again, requestHash);
            const op = req.op as string;
            const now = yield* nowMicros;
            const list = yield* habits;
            let reason: string | null = null;
            let entity: string;
            let key: string;
            let before: Row | null;
            let after: Row | null;
            const events: Array<HabitEvent> = [];
            const notAsked: Array<ExceptionRow> = [];
            if (op === "ritual_put") {
              entity = "rituals";
              key = yield* date(req.date);
              before = yield* get(entity, key);
              const patch = yield* validated(entity, req.patch, false, list);
              const journalEntryAt = "journal_entry_at" in req ? yield* instant(req.journal_entry_at) : null;
              events.push(...(yield* eventsOf(list, req, key, requestId, source, now)));
              if (
                (Object.keys(patch).length === 0 && journalEntryAt === null && events.length === 0) ||
                "date" in patch
              ) {
                return yield* Effect.fail(
                  reject("Patch must contain reported fields, events or journal_entry_at, without date"),
                );
              }
              after = before
                ? { ...before }
                : { date: key, checkins: [], notes: null, ...Object.fromEntries(list.map((habit) => [habit.field, null])) };
              for (const [k, v] of Object.entries(patch)) {
                if (k === "checkins")
                  after[k] = [...new Set([...(after[k] as Array<string>), ...(v as Array<string>)])].toSorted();
                else if (k === "notes" && v) after[k] = [after[k], v].filter((part) => Boolean(part)).join("\n");
                else if (before && after[k] !== null && after[k] !== undefined && after[k] !== v) {
                  return yield* Effect.fail(
                    reject("Changing a recorded value requires correct with expected_revision and reason"),
                  );
                } else after[k] = v;
              }
              yield* tickEvents(list, after, events);
              // The caller supplies an authorized journal's original timestamp. Decide under the write lock so a
              // default cannot replace a check-in saved by another agent or an explicit patch.
              if (journalEntryAt !== null && (after.checkins as Array<string>).length === 0)
                after.checkins = [journalEntryAt];
              // The journal's own instant is also when its habit (the one marked journal) was done: record it as that
              // habit's event unless the request names one or the day already has one. It never ticks the habit itself
              // (an empty patch with journal_entry_at still only sets the check-in), so it applies only when it is done.
              const journal = journalHabit(list);
              if (
                journalEntryAt !== null &&
                journal !== undefined &&
                ticked(after, journal) &&
                !events.some((e) => e.habit === journal.id) &&
                (yield* sql`SELECT 1 AS found FROM habit_events WHERE date=${key} AND habit=${journal.id} LIMIT 1`)
                  .length === 0
              ) {
                // The words say "Received at" this instant when it is a message receipt; otherwise the writer vouches for it.
                const journalEvent = (basis: string) =>
                  validated(
                    "habit_events",
                    {
                      id: eventIdOf(requestId, events.length),
                      date: key,
                      habit: journal.id,
                      done_at: journalEntryAt,
                      basis,
                      time_source: null,
                    },
                    true,
                    list,
                  ).pipe(Effect.map((row) => row as unknown as HabitEvent));
                let event = yield* journalEvent("message_received");
                if (Result.isFailure(checkTime(event, source, now))) {
                  event = yield* journalEvent("user_stated");
                  yield* Effect.fromResult(checkTime(event, source, now));
                }
                events.push(asTold("habit_events", event as unknown as Row, null, source, now) as unknown as HabitEvent);
              }
              yield* requireTimes(list, patch, before, events);
            } else if (op === "attachment_check") {
              entity = "ritual_attachment_checks";
              const attachmentId = yield* text(req.attachment_id, "attachment_id", 180);
              const day = yield* date(req.date);
              key = checkId(attachmentId, day);
              before = yield* get(entity, key);
              // Restating a tick keeps its time; a different time, like a different answer, is a correction.
              const restated = before?.done === true && req.done === true;
              after = yield* validated(
                entity,
                {
                  id: key,
                  attachment_id: attachmentId,
                  date: day,
                  done: req.done,
                  done_at: "done_at" in req ? req.done_at : restated ? before?.done_at : null,
                  basis: "basis" in req ? req.basis : restated ? before?.basis : null,
                  time_source: "basis" in req ? (req.time_source ?? null) : restated ? (before?.time_source ?? null) : null,
                },
                true,
              );
              if (
                before &&
                before.done !== null &&
                (before.done !== after.done ||
                  (restated && (before.done_at !== after.done_at || before.basis !== after.basis || (before.time_source ?? null) !== after.time_source)))
              )
                return yield* Effect.fail(
                  reject("Changing a recorded check requires correct with expected_revision and reason"),
                );
            } else if (op in ENTITY_OF_ADD) {
              entity = ENTITY_OF_ADD[op] as string;
              const record = req.record ?? {};
              if (!isRecord(record)) {
                return yield* Effect.fail(
                  reject("Unknown record fields; add an explicit migration when a new column is needed"),
                );
              }
              const values: Row = { ...record };
              if (entity === "habits") Object.assign(values, yield* habitDefaults(values));
              if (!("id" in values)) values.id = ID_PREFIX[entity] + sha(requestId).slice(0, 24);
              if (entity === "reminders") {
                if (!("due_at" in values)) values.due_at = null;
                if (!("status" in values)) values.status = "pending";
              }
              if (entity === "ritual_attachments" && !("weekday" in values)) values.weekday = null;
              let target: Row | null = null;
              if (entity === "weekly_targets") {
                if (!("noun" in values)) values.noun = null;
                if (!("active" in values)) values.active = true;
                if (!("position" in values)) {
                  const last = yield* sql<{ p: number | null }>`SELECT MAX(position) AS p FROM weekly_targets`;
                  values.position = ((last[0] as { p: number | null }).p ?? -1) + 1;
                }
                if ("minimums" in values) return yield* Effect.fail(reject(MINIMUMS_DERIVED));
                if ("minimum" in values) {
                  // A new target's minimum is in force from its first week.
                  const minimum = isUnit(values.unit)
                    ? yield* Effect.fromResult(parseAmount(values.unit, values.minimum, "minimum"))
                    : values.minimum;
                  delete values.minimum;
                  values.minimums = isCalendarDate(values.start_date)
                    ? [{ week_start: mondayOf(values.start_date), minimum }]
                    : [];
                }
              }
              if (entity === "weekly_target_entries") {
                target = yield* targetOf(values.target_id);
                if (!target.active)
                  return yield* Effect.fail(
                    reject("Target is retired; correct it to active:true before logging against it"),
                  );
                if (!("amount" in values)) {
                  if (target.unit !== "count")
                    return yield* Effect.fail(reject(`A ${target.unit as string} entry needs its amount`));
                  values.amount = 1;
                }
                if (!("note" in values)) values.note = null;
                Object.assign(values, yield* inUnit(values, target.unit));
              }
              // A new entry or workout carries its time, or says it is unknown, so no time is left out by accident.
              if (entity === "workouts" || entity === "weekly_target_entries") {
                if (values.basis === undefined || values.basis === null)
                  return yield* Effect.fail(reject(entity === "workouts" ? WORKOUT_NEEDS_TIME : ENTRY_NEEDS_TIME));
                for (const field of entity === "workouts" ? ["started_at", "ended_at"] : ["done_at"])
                  if (!(field in values)) values[field] = null;
              }
              if (entity === "workouts") {
                // The category (`type`) is normalised by validation; the title is explicit or derived, else null.
                const category = typeof values.type === "string" ? normaliseCategory(values.type) : "";
                if (!("title" in values) || values.title === undefined)
                  values.title = deriveTitle(category, typeof values.details === "string" ? values.details : "");
              }
              after = yield* validated(entity, values, true, list);
              key = after.id as string;
              before = yield* get(entity, key);
              if (before) return yield* Effect.fail(reject("Record already exists; use correct instead"));
              if (entity === "habits") yield* checkHabit(list, after);
              if (target !== null) yield* checkEntryDate(target, after.date as string);
            } else {
              const named = REMOVES[op] ?? (op === "reminder_mark" ? "reminders" : req.entity);
              if (!isEntity(named)) return yield* Effect.fail(reject("Unknown entity"));
              entity = named;
              key = yield* text(req.id, "id", 180);
              before = yield* get(entity, key);
              if (!before) return yield* Effect.fail(reject("Record not found"));
              const expected = req.expected_revision;
              if (!Number.isInteger(expected) || expected !== (yield* revision(entity, key))) {
                return yield* Effect.fail(reject("Revision conflict; read current record before changing it"));
              }
              reason = yield* text(req.reason, "reason", 2000);
              if (op in REMOVES) {
                if (entity === "habits") yield* checkHabitRemove(sql, key);
                // The removed record stays readable in its audit (history), like every earlier value; an item's
                // checks go with it, kept in that same audit row, so no answer is lost without a trace.
                if (entity === "ritual_attachments") {
                  const checks = yield* sql`SELECT * FROM ritual_attachment_checks WHERE attachment_id=${key} ORDER BY date`;
                  before = { ...before, checks };
                  yield* sql`DELETE FROM ritual_attachment_checks WHERE attachment_id=${key}`;
                }
                yield* sql.unsafe(`DELETE FROM ${entity} WHERE id=?`, [key]);
                return yield* recordChange(requestId, requestHash, op, entity, key, before, null, source, reason, {
                  backup: backupPath,
                  replayed: false,
                });
              }
              if (entity !== "weekly_targets" && "effective_week" in req)
                return yield* Effect.fail(reject("effective_week only goes with a weekly target's minimum"));
              const patch =
                entity === "weekly_targets"
                  ? yield* targetPatch(req, before)
                  : yield* validated(
                      entity,
                      op === "reminder_mark"
                        ? { status: req.status }
                        : entity === "weekly_target_entries"
                          ? yield* inUnit(req.patch, (yield* targetOf(before.target_id)).unit)
                          : req.patch,
                      false,
                      list,
                    );
              if (Object.keys(patch).length === 0 || keyOf(entity) in patch) {
                return yield* Effect.fail(reject("Cannot change record identity; correct fields only"));
              }
              if (entity === "ritual_attachments") yield* checkAttachmentCorrection(sql, key, before, patch, yield* currentDate);
              if (
                entity === "ritual_attachment_checks" &&
                Object.keys(patch).some((k) => !["done", "done_at", "basis", "time_source"].includes(k))
              )
                return yield* Effect.fail(reject("Cannot change an attachment check's identity or logical date"));
              if (entity === "habit_events" && Object.keys(patch).some((k) => !["done_at", "basis", "time_source"].includes(k)))
                return yield* Effect.fail(
                  reject("An event's habit and date are its identity; remove it and record a new one"),
                );
              if (entity === "weekly_targets") {
                if ("unit" in patch && patch.unit !== before.unit)
                  return yield* Effect.fail(
                    reject("A target's unit is fixed, because its entries are in it; retire it and add a new target"),
                  );
                if (
                  "start_date" in patch &&
                  patch.start_date !== null &&
                  mondayOf(patch.start_date as string) > mondayOf(before.start_date as string)
                ) {
                  const earlier =
                    yield* sql`SELECT id FROM weekly_target_entries WHERE target_id=${key} AND date<${mondayOf(patch.start_date as string)} LIMIT 1`;
                  if (earlier.length)
                    return yield* Effect.fail(reject("Start-date correction would exclude a logged entry"));
                }
              }
              if (entity === "habits" && ["id", "field", "measure"].some((k) => k in patch))
                return yield* Effect.fail(reject("A habit's id, field and measure are fixed, because its answers are kept by them; stop it and add a new habit"));
              if (entity === "weekly_target_entries") {
                if (Object.keys(patch).some((k) => !["amount", "note", "date", "done_at", "basis", "time_source"].includes(k)))
                  return yield* Effect.fail(
                    reject("Only an entry's amount, note, date and time can change; remove it and log a new one"),
                  );
                if ("date" in patch) yield* checkEntryDate(yield* targetOf(before.target_id), patch.date as string);
              }
              after = { ...before, ...patch };
              // A time moved without its source keeps none: one read from his recorded data names where again (recordedTime.ts).
              const timeFields = TOLD_TIMES[entity];
              if (timeFields !== undefined && !("time_source" in patch) && ["basis", ...timeFields].some((field) => field in patch))
                after = { ...after, time_source: null };
              // A ritual day's correction takes its habits' times as ritual_put does (`events`, never dropped), or puts back a state it had (`restores`).
              const dayOnly = ["events", "restores"].find((field) => field in req);
              if (dayOnly && entity !== "rituals") return yield* Effect.fail(reject(`${dayOnly} go with a ritual day (entity rituals), not ${entity}`));
              if (entity === "rituals") {
                const restored = yield* restoring(req, key, patch, (id) => sql<Row>`SELECT * FROM changes WHERE id=${id}`);
                events.push(...(yield* eventsOf(list, req, key, requestId, source, now, restored === null ? null : (yield* sql<{ before_json: string }>`SELECT before_json FROM changes WHERE action='habit_event_remove' AND id<${req.restores as number} AND id>(SELECT coalesce(max(id),0) FROM changes WHERE entity='rituals' AND entity_id=${key} AND id<${req.restores as number}) AND json_extract(before_json,'$.date')=${key} ORDER BY id DESC`).map((c) => JSON.parse(c.before_json) as Row))));
                yield* tickEvents(list, after, events);
                yield* requireTimes(list, patch, before, events, restored);
              }
              if (entity === "habits") {
                after = yield* validated(entity, after, true, list);
                yield* checkHabit(list, after, before);
                notAsked.push(...stoppedExceptions(before as unknown as Habit, after as unknown as Habit, yield* currentDate, yield* exceptions, requestId));
              }
              // A tick taken back no longer has a time; its audit keeps the one it had. A time given with it is refused.
              if (entity === "ritual_attachment_checks" && before.done === true && after.done !== true)
                after = { ...after, done_at: patch.done_at ?? null, basis: patch.basis ?? null, time_source: patch.time_source ?? null };
              if (entity === "weekly_targets" || entity === "weekly_target_entries")
                after = yield* validated(entity, after, true);
              if (entity === "habit_events") {
                after = yield* validated(entity, after, true, list);
                yield* Effect.fromResult(checkTime(after as unknown as HabitEvent, source, now));
              }
              if (entity === "rituals") {
                // A tick cannot be taken back while that day's events of the habit remain.
                const recorded = yield* sql<{
                  habit: HabitEvent["habit"];
                }>`SELECT DISTINCT habit FROM habit_events WHERE date=${key} ORDER BY habit`;
                const unticked = recorded
                  .map((r) => habitById(list, r.habit) as Habit)
                  .filter((habit) => !ticked(after, habit));
                if (unticked.length > 0)
                  return yield* Effect.fail(
                    reject(
                      `Remove the ${unticked.map((h) => h.id).join(", ")} events of ${key} with habit_event_remove before un-ticking ${unticked.map((h) => h.field).join(", ")}`,
                    ),
                  );
              }
            }
            if (entity === "ritual_attachments" || entity === "ritual_attachment_checks")
              after = yield* validated(entity, after, true);
            yield* checkApplicability(entity, after);
            if (entity === "ritual_attachment_checks" && after.done === true) {
              // As for a habit: a new tick comes with its time, or an explicit statement that it is unknown, so a time
              // is never left out by accident. A tick from before version 11 has neither until it is corrected.
              if (before?.done !== true && after.basis === null)
                return yield* Effect.fail(
                  reject(
                    `Ticking ${after.attachment_id as string} needs its time: add "done_at":"<offset-bearing instant>","basis":"user_stated"|"message_received" (user_stated for a time he stated or clearly implied, "just now" being the instant source_text gives as "Received at …"; with none stated, message_received at that message's receipt; data_recorded, with "time_source" naming the data and record, only when he asks for the time to be read from his own recorded data), or "done_at":null,"basis":"unknown" only when his words put it earlier than his message without saying when (\"this morning\") or no receipt is known`,
                  ),
                );
              if (after.done_at !== before?.done_at || after.basis !== before?.basis || (after.time_source ?? null) !== (before?.time_source ?? null))
                yield* Effect.fromResult(checkTime(after as unknown as HabitEvent, source, now));
            }
            // A workout's or an entry's time, when written or moved to another date, by the same rules as an event's.
            const retimed = (fields: ReadonlyArray<string>) =>
              ["date", ...fields].some((field) => after?.[field] !== before?.[field]);
            if (entity === "workouts" && retimed(WORKOUT_TIME_FIELDS))
              yield* Effect.fromResult(checkWorkoutTime(after as { date: string }, source, now));
            if (entity === "weekly_target_entries" && after.basis !== null && retimed(["done_at", "basis", "time_source"]))
              yield* Effect.fromResult(checkTime(after as unknown as HabitEvent, source, now));
            if (entity === "rituals") yield* writeDay(sql, list, after);
            else yield* save(entity, (after = asTold(entity, after, before, source, now)), before !== null);
            // Each event is its own audited record, created by this request (history entity habit_events).
            const recorded: Array<Row> = [];
            for (const event of events) {
              yield* save("habit_events", event as unknown as Row);
              const ack = yield* recordChange(
                `${requestId}:habit_events:${event.id}`,
                sha(pack(event)),
                op,
                "habit_events",
                event.id,
                null,
                event as unknown as Row,
                source,
                null,
              );
              recorded.push({ ...event, revision: ack.revision });
            }
            // A habit asked again keeps the days it was stopped not asked, each such exception its own audited record.
            for (const row of notAsked) {
              yield* save("applicability_exceptions", row as unknown as Row);
              yield* recordChange(`${requestId}:applicability_exceptions:${row.id}`, sha(pack(row)), op, "applicability_exceptions", row.id, null, row as unknown as Row, source, null);
            }
            return yield* recordChange(requestId, requestHash, op, entity, key, before, after, source, reason, {
              ...(recorded.length > 0 ? { events: recorded } : {}),
              backup: backupPath,
              replayed: false,
            });
          }),
        );
      });

    const query = (req: Row): Effect.Effect<unknown, StoreError> =>
      Effect.gen(function* () {
        const entity = req.op as string;
        const [start, end] = yield* dateRange(req);
        const params: Array<unknown> = [start, end];
        let where = "date BETWEEN ? AND ?";
        if (entity === "workouts" && req.type !== null && req.type !== undefined) {
          where += " AND type=?";
          params.push(normaliseCategory(yield* text(req.type, "type", 120)));
        }
        if (entity === "weekly_target_entries" && req.target_id !== null && req.target_id !== undefined) {
          where += " AND target_id=?";
          params.push(yield* text(req.target_id, "target_id", 180));
        }
        const list = yield* habits;
        if (entity === "habit_events" && req.habit !== null && req.habit !== undefined) {
          if (!habitById(list, req.habit)) return yield* Effect.fail(reject("Unknown habit"));
          where += " AND habit=?";
          params.push(req.habit);
        }
        const order =
          { workouts: ",id", habit_events: ",done_at IS NULL,done_at,id", weekly_target_entries: ",target_id,id" }[
            entity
          ] ?? "";
        const rows =
          entity === "rituals"
            ? yield* readDays(sql, list, start, end)
            : yield* sql.unsafe<Row>(`SELECT * FROM ${entity} WHERE ${where} ORDER BY date${order}`, params);
        const records: Array<Row> = [];
        for (const raw of rows) {
          const r = decode(entity, raw) as Row;
          r.revision = yield* revision(entity, r[keyOf(entity)] as string);
          records.push(r);
        }
        const result: Row = { records, count: records.length };
        if (entity === "workouts") {
          result.active_days = new Set(records.map((r) => r.date)).size;
          const grouping = req.group_by;
          if (grouping !== undefined && grouping !== null && grouping !== "week" && grouping !== "month") {
            return yield* Effect.fail(reject("group_by must be week or month"));
          }
          if (grouping) result.groups = groupWorkouts(records, grouping);
        }
        return result;
      });

    const reminders = (req: Row): Effect.Effect<unknown, StoreError> =>
      Effect.gen(function* () {
        const asOf = yield* instant("as_of" in req ? req.as_of : stampZ(yield* nowMicros));
        const mode = "mode" in req ? req.mode : "due";
        let rows: ReadonlyArray<Row>;
        if (mode === "due") {
          rows =
            yield* sql<Row>`SELECT * FROM reminders WHERE status='pending' AND due_at IS NOT NULL AND due_at<=${asOf} ORDER BY due_at,id`;
        } else if (mode === "review") {
          rows =
            yield* sql<Row>`SELECT * FROM reminders WHERE status IN ('pending','delivered') ORDER BY due_at IS NOT NULL,due_at,id`;
        } else if (mode === "all") {
          rows = yield* sql<Row>`SELECT * FROM reminders ORDER BY due_at,id`;
        } else return yield* Effect.fail(reject("mode must be due, review, or all"));
        const records: Array<Row> = [];
        for (const row of rows) {
          const item: Row = { ...row };
          item.revision = yield* revision("reminders", item.id as string);
          item.is_due = Boolean(item.due_at && (item.due_at as string) <= asOf && item.status === "pending");
          records.push(item);
        }
        return { as_of: asOf, records, delivery_performed: false };
      });

    const importBundle = (req: Row): Effect.Effect<unknown, StoreError> =>
      Effect.gen(function* () {
        const bundle = req.bundle;
        if (!isRecord(bundle) || bundle.format !== "ritual-source-import-v1") {
          return yield* Effect.fail(reject("Unsupported import format"));
        }
        const batchId = sha(pack(bundle));
        const previousImport = (id: string) =>
          sql<{ manifest: string }>`SELECT manifest FROM imports WHERE id=${id}`.pipe(
            Effect.map((rows) => rows[0] ?? null),
          );
        const previous = yield* previousImport(batchId);
        if (previous) return { import_id: batchId, replayed: true, manifest: JSON.parse(previous.manifest) };
        const required = ["documents", "checkpoints", "rituals", "workouts", "uncertainties"] as const;
        if (required.some((k) => !Array.isArray(bundle[k]))) return yield* Effect.fail(reject("Incomplete import"));
        const documents = bundle.documents as Array<Row>;
        const checkpoints = bundle.checkpoints as Array<Row>;
        for (const source of documents) {
          const keys = isRecord(source) ? Object.keys(source) : [];
          if (keys.length !== 4 || !["id", "path", "sha256", "content"].every((k) => keys.includes(k))) {
            return yield* Effect.fail(reject("Invalid source document"));
          }
          if (sha(source.content as string) !== source.sha256)
            return yield* Effect.fail(reject("Source hash mismatch"));
        }
        // A bundle may bring the habits its days answer (`habits`, as habit_add takes them): each the store has not, added.
        const brought = bundle.habits ?? [];
        if (!Array.isArray(brought)) return yield* Effect.fail(reject("A bundle's habits are a list"));
        const list: Array<Habit> = yield* habits;
        const added: Array<Row> = [];
        for (const raw of brought as Array<unknown>) {
          const given = yield* validated("habits", raw);
          const same = habitById(list, "id" in given ? given.id : typeof given.name === "string" ? idFromName(given.name) : null) as Row | undefined;
          if (same && Object.keys(given).some((k) => !sameJson(same[k], given[k]))) return yield* Effect.fail(reject(`Import conflicts with habit ${same.id as string}`));
          if (same) continue;
          const habit = yield* validated("habits", { ...(yield* habitDefaults(given)), ...given }, true);
          yield* checkHabit(list, habit);
          added.push(habit);
          list.push(habit as unknown as Habit);
        }
        // A day of the bundle names each habit by its field, every one the store has; one it leaves out is unanswered.
        const fill = (row: Row): Row => ({ ...Object.fromEntries(list.map((habit) => [habit.field, null])), ...row });
        for (const row of bundle.rituals as Array<unknown>) yield* validated("rituals", row, true, list);
        for (const row of bundle.workouts as Array<unknown>) yield* validated("workouts", row, true);
        const ids = new Set(documents.map((s) => s.id));
        for (const row of checkpoints) {
          const keys = isRecord(row) ? Object.keys(row) : [];
          if (
            keys.length !== 5 ||
            !["id", "date", "checkpoint", "source_id", "text"].every((k) => keys.includes(k)) ||
            !ids.has(row.source_id) ||
            !["midday", "evening"].includes(row.checkpoint as string)
          ) {
            return yield* Effect.fail(reject("Invalid source checkpoint"));
          }
          yield* date(row.date);
        }
        const backupPath = yield* backup;
        const result = yield* sql.withTransaction(
          Effect.gen(function* () {
            const again = yield* previousImport(batchId);
            if (again) return { import_id: batchId, replayed: true, manifest: JSON.parse(again.manifest) };
            for (const habit of added) yield* save("habits", habit);
            // A later import may add evidence, but it must never silently overwrite edited records.
            for (const entity of ["rituals", "workouts"] as const) {
              for (const raw of bundle[entity] as Array<unknown>) {
                const checked = yield* validated(entity, raw, true, list);
                const row = entity === "rituals" ? fill(checked) : checked;
                const key = (entity === "rituals" ? row.date : row.id) as string;
                const current = yield* get(entity, key);
                if (current && !sameJson(current, row)) {
                  return yield* Effect.fail(reject(`Import conflicts with existing ${entity} record ${key}`));
                }
                yield* checkApplicability(entity, row);
                if (!current) yield* entity === "rituals" ? writeDay(sql, list, row) : save(entity, row);
              }
            }
            for (const [entity, key] of [
              ["source_documents", "documents"],
              ["legacy_checkpoints", "checkpoints"],
            ] as const) {
              for (const row of bundle[key] as Array<Row>) {
                const current = yield* sql.unsafe<Row>(`SELECT * FROM ${entity} WHERE id=?`, [row.id]);
                if (current.length > 0 && !sameJson({ ...current[0] }, row)) {
                  return yield* Effect.fail(reject("Source evidence identity conflict"));
                }
                if (current.length === 0) yield* save(entity, row);
              }
            }
            const stamp = stampZ(yield* nowMicros);
            const manifest = {
              documents: documents.length,
              checkpoints: checkpoints.length,
              midday_checkpoints: checkpoints.filter((r) => r.checkpoint === "midday").length,
              evening_checkpoints: checkpoints.filter((r) => r.checkpoint === "evening").length,
              rituals: (bundle.rituals as Array<unknown>).length,
              workouts: (bundle.workouts as Array<unknown>).length,
              reminders_created: 0,
              uncertainties: bundle.uncertainties,
            };
            yield* sql`INSERT INTO imports VALUES(${batchId},${stamp},${pack(manifest)})`;
            for (const [entity, rows] of [["habits", added], ["rituals", bundle.rituals], ["workouts", bundle.workouts]] as const) {
              for (const row of rows as Array<Row>) {
                const key = (entity === "rituals" ? row.date : row.id) as string;
                const requestId = `import:${batchId}:${entity}:${key}`;
                yield* sql`INSERT INTO changes(request_id,request_hash,recorded_at,action,entity,entity_id,before_json,after_json,source_text,reason,response_json) VALUES(${requestId},${sha(pack(row))},${stamp},${"import"},${entity},${key},${null},${pack(row)},${"Preserved source import " + batchId},${"Source snapshot, no completion inference"},${"{}"})`;
              }
            }
            return { import_id: batchId, replayed: false, manifest, backup: backupPath };
          }),
        );
        if (!result.replayed) yield* sql.unsafe("PRAGMA optimize");
        return result;
      });

    const exportStore = (saveFile: boolean): Effect.Effect<Row, StoreError> =>
      Effect.gen(function* () {
        const tables = yield* sql.withTransaction(
          Effect.gen(function* () {
            const collected: Record<string, Array<Row>> = {};
            for (const table of state.tableNames) {
              const rows = yield* sql.unsafe<Row>(`SELECT * FROM ${table} ORDER BY ${table === "habit_answers" ? "date,habit" : keyOf(table)}`);
              collected[table] = rows.map((r) => decode(table, r) as Row);
            }
            return collected;
          }),
        );
        const result: Row = {
          format: "ritual-database-export-v1",
          schema_version: state.schemaVersion,
          timezone: TIMEZONE,
          exported_at: stampZ(yield* nowMicros),
          data_sha256: sha(pack(tables)),
          tables,
        };
        if (!saveFile) return result;
        const folder = join(directory, "exports");
        yield* fs.makeDirectory(folder, { recursive: true, mode: 0o700 });
        const target = join(folder, `ritual-export-${compactStamp(yield* nowMicros)}-${yield* randomSuffix}.json`);
        yield* fs.writeFileString(target, dumps(result, 2) + "\n");
        yield* fs.chmod(target, 0o600);
        const rowCounts: Record<string, number> = {};
        for (const [k, v] of Object.entries(tables)) rowCounts[k] = v.length;
        return {
          export: target,
          sha256: sha(yield* fs.readFile(target)),
          data_sha256: result.data_sha256,
          counts: rowCounts,
        };
      });

    const restore = (req: Row): Effect.Effect<unknown, StoreError> =>
      Effect.gen(function* () {
        const snap = req.snapshot;
        if (!isRecord(snap) || snap.format !== "ritual-database-export-v1" || snap.schema_version !== SCHEMA_VERSION) {
          return yield* Effect.fail(
            reject(`Unsupported snapshot: this release restores a version ${SCHEMA_VERSION} export (restore an older one with the release it came from, then migrate)`),
          );
        }
        if (Object.values(yield* counts).some((n) => n > 0)) {
          return yield* Effect.fail(reject("Restore requires an empty store; originals will not be overwritten"));
        }
        const restored = (isRecord(snap.tables) ? snap.tables : {}) as Record<string, Array<Row>>;
        const tableNames = Object.keys(restored);
        if (
          tableNames.length !== TABLES.length ||
          !TABLES.every((t) => tableNames.includes(t)) ||
          sha(pack(restored)) !== snap.data_sha256
        ) {
          return yield* Effect.fail(reject("Snapshot hash or tables mismatch"));
        }
        // Validate shape before parameterized inserts. Never execute SQL from an export.
        const list: Array<Habit> = [];
        for (const row of restored.habits ?? []) list.push((yield* validated("habits", row, true)) as unknown as Habit);
        for (const table of TABLES) {
          const cols = (yield* sql.unsafe<{ name: string }>(`PRAGMA table_info(${table})`)).map((r) => r.name);
          for (const row of restored[table] ?? []) {
            const keys = Object.keys(row);
            if (keys.length !== cols.length || !cols.every((c) => keys.includes(c))) {
              return yield* Effect.fail(reject("Snapshot record shape mismatch"));
            }
            if (table in FIELDS) yield* validated(table, row, true, list);
            if (table === "habit_answers") {
              const habit = habitById(list, row.habit);
              const valid = habit && (habit.measure === "tick" ? row.value === 0 || row.value === 1 : Number.isInteger(row.value) && (row.value as number) >= 0);
              if (!valid) return yield* Effect.fail(reject(`Snapshot answer of ${String(row.habit)} on ${String(row.date)} is not one of its habit`));
            }
            if (table === "source_documents" && sha(row.content as string) !== row.sha256) {
              return yield* Effect.fail(reject("Snapshot source hash mismatch"));
            }
          }
        }
        yield* sql.withTransaction(
          Effect.gen(function* () {
            for (const table of TABLES) for (const row of restored[table] ?? []) yield* save(table, row);
            for (const row of yield* exceptions)
              yield* checkApplicability("applicability_exceptions", row as unknown as Row);
            const checks = yield* sql<Row>`SELECT * FROM ritual_attachment_checks`;
            for (const check of checks)
              yield* checkApplicability("ritual_attachment_checks", decode("ritual_attachment_checks", check) as Row);
            for (const event of yield* sql<HabitEvent>`SELECT * FROM habit_events`)
              if (!ticked(yield* get("rituals", event.date), habitById(list, event.habit) as Habit))
                return yield* Effect.fail(reject(`Snapshot event ${event.id} has no done tick on ${event.date}`));
          }),
        );
        return {
          restored: true,
          counts: yield* counts,
          data_sha256: (yield* exportStore(false)).data_sha256,
          source_data_sha256: snap.data_sha256,
        };
      });

    const request = (raw: unknown): Effect.Effect<unknown, StoreError> =>
      Effect.gen(function* () {
        if (!isRecord(raw)) return yield* Effect.fail(reject("Send one JSON object"));
        const req = raw;
        const op = req.op;
        state.frozen = state.frozen || (yield* fs.exists(frozenMarker));
        if (state.frozen && (op === "import" || op === "restore" || WRITES.has(op as string))) {
          return yield* Effect.fail(
            reject("Frozen backup copy: writes go to the authoritative store. Do not sync back to this copy."),
          );
        }
        if (state.schemaVersion < SCHEMA_VERSION && op !== "status" && op !== "backup" && op !== "export") {
          return yield* Effect.fail(reject(MIGRATION_REQUIRED(state.schemaVersion)));
        }
        switch (op) {
          case "status": {
            const integrity = yield* sql.unsafe<{ integrity_check: string }>("PRAGMA integrity_check");
            return {
              schema_version: state.schemaVersion,
              migration_required: state.migrationRequired,
              timezone: TIMEZONE,
              counts: yield* counts,
              integrity: (integrity[0] as { integrity_check: string }).integrity_check,
              storage_role: state.frozen ? "frozen_backup" : "authoritative",
              scheduler_managed_externally: true,
            };
          }
          case "backup": {
            const target = yield* backup;
            return { backup: target, sha256: sha(yield* fs.readFile(target)) };
          }
          case "export":
            return yield* exportStore(Boolean(req.save ?? false));
          case "import":
            return yield* importBundle(req);
          case "restore":
            return yield* restore(req);
          case "rituals":
          case "workouts":
          case "habit_events":
          case "weekly_target_entries":
            return yield* query(req);
          case "habits": {
            // The habit list in its order on the page, each with its revision.
            const records: Array<Row> = [];
            for (const habit of byPosition(yield* habits)) records.push({ ...habit, revision: yield* revision("habits", habit.id) });
            return { records };
          }
          case "weekly_targets": {
            // Each record adds `minimum`, the one in force this week, to its stored dated history (`minimums`).
            const week = mondayOf(yield* currentDate);
            const records: Array<Row> = [];
            for (const row of yield* sql<Row>`SELECT * FROM weekly_targets ORDER BY active DESC,position,id`) {
              const target = decode("weekly_targets", row) as Row;
              records.push({
                ...target,
                minimum: minimumFor(target.minimums as Array<MinimumFrom>, week),
                revision: yield* revision("weekly_targets", target.id as string),
              });
            }
            return { records };
          }
          case "weekly_progress": {
            const weeks = "weeks" in req ? req.weeks : DEFAULT_WEEKS;
            if (!Number.isInteger(weeks) || (weeks as number) < 1 || (weeks as number) > 520)
              return yield* Effect.fail(reject("weeks must be a whole number from 1 to 520"));
            const asOf = yield* instant("as_of" in req ? req.as_of : stampZ(yield* nowMicros));
            const today = (yield* Effect.fromResult(ritualPeriod(asOf))).active_date;
            const { targets, entries } = yield* sql.withTransaction(readTargets(sql));
            return targetProgress(targets, entries, today, weeks as number);
          }
          case "applicability_exceptions": {
            const records: Array<Row> = [];
            for (const r of yield* exceptions)
              records.push({ ...r, revision: yield* revision("applicability_exceptions", r.id) });
            return { records };
          }
          case "ritual_attachments": {
            const ritual = yield* text(req.ritual, "ritual", 120);
            const records: Array<Row> = [];
            for (const item of (yield* attachmentRecords).items.filter((candidate) => candidate.ritual === ritual))
              records.push({ ...item, revision: yield* revision("ritual_attachments", item.id) });
            return { records };
          }
          case "attachment_days": {
            const [start, end] = yield* dateRange(req);
            const ritual = "ritual" in req ? yield* text(req.ritual, "ritual", 120) : null;
            const { items, checks } = yield* sql.withTransaction(attachmentRecords);
            const chosen = items.filter((item) => ritual === null || item.ritual === ritual);
            const records = attachmentDays(chosen, checks, start, end);
            return { records, count: records.length };
          }
          case "ritual_checklist": {
            const day = yield* date(req.date);
            const ritual = req.ritual === undefined || req.ritual === null ? null : yield* text(req.ritual, "ritual", 120);
            const asOf = yield* instant("as_of" in req ? req.as_of : stampZ(yield* nowMicros));
            return yield* sql.withTransaction(
              Effect.gen(function* () {
                const context = yield* Effect.fromResult(ritualPeriod(asOf));
                const original = yield* get("rituals", day);
                const activity = yield* sql`SELECT id FROM workouts WHERE date=${day} LIMIT 1`;
                const list = yield* habits;
                const core = yield* Effect.fromResult(
                  dailyStatus(
                    list,
                    day,
                    (original ?? undefined) as { date: string } | undefined,
                    activity.length > 0,
                    yield* exceptions,
                    context,
                  ),
                );
                const { items, checks } = yield* attachmentRecords;
                const checkins = (original?.checkins as ReadonlyArray<unknown> | undefined) ?? [];
                if (ritual === null) return dayChecklist(context, core, checkins, list, items, checks);
                return { ...context, ...core, ...ritualChecklistPart(ritual, core, checkins, items, checks) };
              }),
            );
          }
          case "ritual_status": {
            const [start, end] = yield* dateRange(req);
            const asOf = yield* instant("as_of" in req ? req.as_of : stampZ(yield* nowMicros));
            return yield* sql.withTransaction(
              Effect.gen(function* () {
                const list = yield* habits;
                const rituals = yield* readDays(sql, list);
                const workouts = (yield* sql<{
                  id: string;
                  date: string;
                  type: string;
                }>`SELECT id,date,type FROM workouts`).map((r) => ({ ...r }));
                const report = yield* Effect.fromResult(
                  statusReport(list, rituals, workouts, yield* exceptions, asOf, start, end),
                );
                const { items, checks } = yield* attachmentRecords;
                const includeAttachments = (row: typeof report.active_period) => {
                  const attached = attachmentViews(items, checks, "evening", row.date);
                  return {
                    ...row,
                    ritual: "evening",
                    attachments: attached,
                    full_completion: fullCompletion(row, attached),
                  };
                };
                return {
                  ...report,
                  records: report.records.map(includeAttachments),
                  active_period: includeAttachments(report.active_period),
                };
              }),
            );
          }
          case "reminders":
            return yield* reminders(req);
          case "source": {
            const ident = yield* text(req.id, "id", 200);
            const rows = yield* sql<Row>`SELECT * FROM source_documents WHERE id=${ident}`;
            return rows.length > 0 ? { ...rows[0] } : null;
          }
          case "history": {
            const entity = req.entity;
            if (!isEntity(entity)) return yield* Effect.fail(reject("Unknown entity"));
            const ident = yield* text(req.id, "id", 180);
            const rows =
              yield* sql<Row>`SELECT * FROM changes WHERE entity=${entity} AND entity_id=${ident} ORDER BY id`;
            return rows.map((r) => ({ ...r }));
          }
          default:
            if (WRITES.has(op as string)) return yield* mutate(req);
            return yield* Effect.fail(
              reject(
                "Unknown operation; arbitrary SQL and shell commands are not supported (bin/ritualctl --help lists every request)",
              ),
            );
        }
      });

    return {
      directory,
      path,
      sql,
      frozen: () => state.frozen,
      schemaVersion: () => state.schemaVersion,
      migrationRequired: () => state.migrationRequired,
      tableNames: () => state.tableNames,
      request,
      migrate,
      migrateDown,
      habits,
      backup,
      counts,
      get,
      revision,
      exceptions,
    };
  });

/** The store as a service: `yield* Store` inside an Effect provided with `Store.layer(directory)`. */
export class Store extends Context.Service<Store, StoreShape>()("rituals/Store") {
  static readonly open = openStore;
  static readonly layer = (directory: string): Layer.Layer<Store, StoreError, FileSystem.FileSystem> =>
    Layer.effect(Store, openStore(directory));
}
