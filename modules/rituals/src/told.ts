// When a report was told: the time a doing, a workout, a check or an entry reached the store, kept beside its own time
// (`received_at`), as the life archive's calendar keeps a told event's told-at (the captain, 18 November 2026: "message
// time gets stored anyway ... The event time might be the same as message time, but message time gets stored anyway").
//
// A record's own time (done_at, or a workout's started_at and ended_at) is what he stated or clearly implied (basis
// user_stated; "just now" is his message's receipt), else, when his message states no time, that message's receipt
// (basis message_received, the instant source_text gives as "Received at …"): a report is placed when he told it (the
// captain, 19 November 2026: "It's B, for sure it's B"). Only a record whose words put it earlier than his message
// without saying when ("this morning", "yesterday"; its receipt still its received_at), or with no receipt at all (an
// import with no time), has none: done_at null, basis unknown. received_at is the message's receipt as source_text gives it ("Received at …",
// the latest when it names several), else the instant the store wrote it; it is set once, when the record is made, and
// a correction keeps it.
//
// From 18 November 2026 until its fix ran, the store kept a receipt sent as the time as no time at all (basis unknown,
// the receipt only its received_at); `bin/ritualctl --repair-receipt-times` (receiptRepair.ts) puts those back at their receipts.
//
// The column is added as the store opens (addReceivedAt), on the four tables that keep a time: it moves and removes no
// data, so unlike a reviewed migration (HANDOFF.md "Schema migrations") it needs no hand step and no version, and a
// store without it (a frozen copy, read-only) reads as having none.
import { Effect, Result } from "effect";
import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type { SqlError } from "effect/sql/SqlError";
import { microsOf } from "./habitEvents.ts";
import { instantZ, type Micros, RECEIPT_STAMP } from "./instants.ts";

type Row = Record<string, unknown>;

/** The records that keep a time, each with its own time's fields. */
export const TOLD_TIMES: Readonly<Record<string, ReadonlyArray<string>>> = {
  habit_events: ["done_at"],
  workouts: ["started_at", "ended_at"],
  ritual_attachment_checks: ["done_at"],
  weekly_target_entries: ["done_at"],
};

/** Adds received_at to each table that keeps a time and lacks it; a store that has it already is left as it is. */
export const addReceivedAt = (sql: SqliteClient.SqliteClient): Effect.Effect<void, SqlError> =>
  Effect.forEach(
    Object.keys(TOLD_TIMES),
    (table) =>
      Effect.flatMap(sql.unsafe<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`), (columns) =>
        columns.length === 0 || columns.some((column) => column.name === "received_at")
          ? Effect.void
          : Effect.asVoid(sql.unsafe(`ALTER TABLE ${table} ADD COLUMN received_at TEXT`)),
      ),
    { discard: true },
  );

/** `,received_at` for a SELECT of `table` when it has the column, else nothing: a store this release has not opened for writing lacks it. */
export const receivedAtOf = (sql: SqliteClient.SqliteClient, table: string): Effect.Effect<string, SqlError> =>
  Effect.map(sql.unsafe(`SELECT 1 FROM pragma_table_info('${table}') WHERE name='received_at'`), (rows) => (rows.length > 0 ? ",received_at" : ""));

/** The latest receipt source_text names ("Received at …"), or null. */
export const receiptOf = (sourceText: string): Micros | null => {
  const receipts = [...sourceText.matchAll(RECEIPT_STAMP)].flatMap((match) => {
    const at = microsOf(match[1] as string);
    return Result.isSuccess(at) ? [at.success] : [];
  });
  return receipts.length === 0 ? null : Math.max(...receipts);
};

/**
 * `after` with when it was told. A record made now gets its received_at: the receipt this write gives as its time (basis
 * message_received), else the latest source_text names, else `now`. One corrected keeps its own, or, having none (a
 * record from before the store kept it), takes the receipt a correction of its time gives. Its own time is never
 * changed here. Any record that keeps no time comes back as it is.
 */
export const asTold = (entity: string, after: Row, before: Row | null, sourceText: string, now: Micros): Row => {
  const fields = TOLD_TIMES[entity];
  if (fields === undefined) return after;
  const retold = before === null || ["basis", ...fields].some((field) => (after[field] ?? null) !== (before[field] ?? null));
  const given = retold && after.basis === "message_received" ? ((fields.map((field) => after[field]).findLast((at) => typeof at === "string") as string | undefined) ?? null) : null;
  const received = before === null ? (given ?? instantZ(receiptOf(sourceText) ?? now)) : ((before.received_at as string | null | undefined) ?? given);
  return { ...after, received_at: received };
};
