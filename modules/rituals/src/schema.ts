// What a rituals store is made of: the tables a new store is made with, at the current schema version (NEW_STORE_SQL:
// the core tables here, each part's beside the code that keeps it, in the order the versions added them), the tables
// each version the store reads has, and the columns a store gains as it opens (addTimeColumns: when each record was
// told, told.ts, and a time read from his recorded data, recordedTime.ts), which move no data and need no version.
import { Effect } from "effect";
import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type { SqlError } from "effect/sql/SqlError";
import { TABLE_SQL } from "./applicability.ts";
import { ATTACHMENT_CHECK_TIME_SQL, ATTACHMENT_SQL, ATTACHMENT_WEEKDAY_SQL } from "./attachments.ts";
import type { RequiresReview } from "./errors.ts";
import { HABIT_EVENT_SQL } from "./habitEvents.ts";
import { HABITS_SQL } from "./habits.ts";
import { FROM_VERSION, SCHEMA_VERSION } from "./migrations.ts";
import { addRecordedTime } from "./recordedTime.ts";
import { addReceivedAt } from "./told.ts";
import { ENTRY_TIME_SQL, MINIMUMS_ADD_SQL, MINIMUMS_DROP_SQL, WEEKLY_TARGET_SQL } from "./weeklyTargets.ts";
import { WORKOUT_TIME_SQL, WORKOUT_TITLE_SQL } from "./workouts.ts";

export const SCHEMA = `
CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE rituals(
 date TEXT PRIMARY KEY,
 checkins TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(checkins)),
 notes TEXT
);
CREATE TABLE workouts(id TEXT PRIMARY KEY, date TEXT NOT NULL, type TEXT NOT NULL, details TEXT NOT NULL);
CREATE INDEX idx_workouts_date ON workouts(date);
CREATE INDEX idx_workouts_type_date ON workouts(type,date);
CREATE TABLE reminders(id TEXT PRIMARY KEY, text TEXT NOT NULL, due_at TEXT, status TEXT NOT NULL CHECK(status IN ('pending','delivered','done','cancelled')));
CREATE INDEX idx_reminders_status_due ON reminders(status,due_at);
CREATE TABLE source_documents(id TEXT PRIMARY KEY, path TEXT NOT NULL, sha256 TEXT NOT NULL, content TEXT NOT NULL);
CREATE TABLE legacy_checkpoints(id TEXT PRIMARY KEY, date TEXT NOT NULL, checkpoint TEXT NOT NULL CHECK(checkpoint IN ('midday','evening')), source_id TEXT NOT NULL REFERENCES source_documents(id), text TEXT NOT NULL);
CREATE INDEX idx_legacy_checkpoints_date ON legacy_checkpoints(date);
CREATE TABLE imports(id TEXT PRIMARY KEY, imported_at TEXT NOT NULL, manifest TEXT NOT NULL);
CREATE TABLE changes(id INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL, recorded_at TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, before_json TEXT, after_json TEXT, source_text TEXT NOT NULL, reason TEXT, response_json TEXT NOT NULL);
CREATE INDEX idx_changes_entity ON changes(entity,entity_id,id);
`;
// The tables of a version 13 store (each habit a column of rituals), which only status, backup, export and the
// migration read, and of the current one, in an order that keeps every reference to a row written before it.
const TABLES_V13 = [
  "rituals",
  "workouts",
  "reminders",
  "source_documents",
  "legacy_checkpoints",
  "imports",
  "changes",
  "applicability_exceptions",
  "ritual_attachments",
  "ritual_attachment_checks",
  "habit_events",
  "weekly_targets",
  "weekly_target_entries",
];
export const TABLES: ReadonlyArray<string> = ["habits", "rituals", "habit_answers", ...TABLES_V13.slice(1)];
export const TABLES_BY_VERSION: Record<number, ReadonlyArray<string>> = { [FROM_VERSION]: TABLES_V13, [SCHEMA_VERSION]: TABLES };

/** The script that makes a new store at the current schema, short of its version's row (the store stamps that). */
export const NEW_STORE_SQL =
  SCHEMA +
  HABITS_SQL +
  TABLE_SQL +
  ATTACHMENT_SQL +
  ATTACHMENT_WEEKDAY_SQL +
  ATTACHMENT_CHECK_TIME_SQL +
  WORKOUT_TITLE_SQL +
  HABIT_EVENT_SQL +
  WEEKLY_TARGET_SQL +
  ";" +
  MINIMUMS_ADD_SQL +
  ";" +
  MINIMUMS_DROP_SQL +
  ";" +
  WORKOUT_TIME_SQL +
  ENTRY_TIME_SQL;

/** The columns a store gains as it opens for writing: when each record was told, and a time read from his recorded data. */
export const addTimeColumns = (sql: SqliteClient.SqliteClient): Effect.Effect<void, SqlError | RequiresReview> =>
  Effect.andThen(addReceivedAt(sql), addRecordedTime(sql));
