// What the recorder's phone says beside its places and its motion, read over a span of time as the agents'
// location_history_range answers it (agents.ts): its step counter's intervals, and its diary of tracking and sending,
// with how long location ran at each accuracy. Nothing else reads them yet: no trip, walk or mode is judged by them.

import type { DatabaseSync } from "node:sqlite";
import type { DiaryEvent, TrackingAccuracy } from "./recorderBatch.ts";

/** An interval of the step counter's, its times as the phone wrote them beside their instants; null what iOS did not give. */
export interface StepsInterval {
  id: string;
  from: number;
  to: number;
  fromText: string;
  toText: string;
  steps: number;
  distanceM: number | null;
  paceSPerM: number | null;
  floorsUp: number | null;
  floorsDown: number | null;
}

/**
 * The step counter's intervals that overlap [from, to), by time, each whole and none over another: an app installed
 * again reads iOS's week once more, so of two that overlap the first is kept (the one with steps, then the longer, of
 * two that begin together).
 */
export function stepsOver(db: DatabaseSync, from: number, to: number): StepsInterval[] {
  const rows = db
    .prepare(
      `SELECT event_id AS id, started_at AS "from", ended_at AS "to", started_text AS fromText, ended_text AS toText, steps, distance_m AS distanceM, pace_s_per_m AS paceSPerM,
              floors_up AS floorsUp, floors_down AS floorsDown
       FROM recorder_steps WHERE started_at < ? AND ended_at > ? ORDER BY started_at, steps DESC, ended_at DESC, event_id`,
    )
    .all(to, from) as unknown as StepsInterval[];
  let reached = -Infinity;
  return rows.filter((row) => {
    if (row.from < reached) return false;
    reached = row.to;
    return true;
  });
}

/** How far the step counter reaches: the latest interval's end; null with none. */
export const stepsReach = (db: DatabaseSync): number | null => (db.prepare("SELECT max(ended_at) AS at FROM recorder_steps").get() as { at: number | null }).at;

/** An entry of the phone's diary, each field its kind does not carry null. */
export interface DiaryEntry extends Omit<DiaryEvent, "capturedAt" | "endedAt"> {
  at: number;
  atText: string;
  endedAt: number | null;
  endedText: string | null;
}

const entries = (db: DatabaseSync, where: string, ...args: Array<string | number>): DiaryEntry[] =>
  (
    db
      .prepare(
        `SELECT y.event_id AS id, y.kind, y.at, y.at_text AS atText, y.ended_at AS endedAt, y.ended_text AS endedText, y.accuracy, y.cause, y.on_screen AS onScreen, y.route, y.events, y.status, y.failure
         FROM recorder_diary y JOIN recorder_device d ON d.id = y.device_id WHERE ${where}`,
      )
      .all(...args) as unknown as Array<Omit<DiaryEntry, "onScreen"> & { onScreen: number | null }>
  ).map((row) => ({ ...row, onScreen: row.onScreen === null ? null : row.onScreen === 1 }));

/** The diary's entries that overlap [from, to), by time. */
export const diaryOver = (db: DatabaseSync, from: number, to: number): DiaryEntry[] => entries(db, "y.at < ? AND coalesce(y.ended_at, y.at) >= ? ORDER BY y.at, y.event_id", to, from);

/**
 * How long, ms, location ran at each accuracy over [from, to), as the diary says it: each `tracking` entry holds to the
 * same device's next or to its next launch, the last of them to the device's last contact, after which nothing is
 * known; the time the app was asleep is `asleep` and no accuracy's. What is in none is not known.
 */
export function accuracyMs(db: DatabaseSync, from: number, to: number): Partial<Record<TrackingAccuracy | "asleep", number>> {
  const total: Partial<Record<TrackingAccuracy | "asleep", number>> = {};
  const add = (what: TrackingAccuracy | "asleep", ms: number) => {
    if (ms > 0) total[what] = (total[what] ?? 0) + ms;
  };
  const devices = db.prepare("SELECT d.name, max(max(coalesce(d.last_used_at, 0), y.received_at)) AS lastAt FROM recorder_device d JOIN recorder_diary y ON y.device_id = d.id GROUP BY d.name").all() as Array<{ name: string; lastAt: number }>;
  for (const { name, lastAt } of devices) {
    const until = Math.min(to, lastAt);
    const held = entries(db, "d.name = ? AND y.kind IN ('tracking', 'launch') AND y.at < ? ORDER BY y.at DESC, y.kind DESC, y.event_id LIMIT 1", name, from + 1);
    const changes = [...held, ...entries(db, "d.name = ? AND y.kind IN ('tracking', 'launch') AND y.at > ? AND y.at < ? ORDER BY y.at, y.kind, y.event_id", name, from, until)];
    const sleeps = entries(db, "d.name = ? AND y.kind = 'asleep' AND y.at < ? AND y.ended_at > ? ORDER BY y.at, y.event_id", name, until, from);
    const within = (a: number, b: number) => Math.max(0, Math.min(b, until) - Math.max(a, from));
    for (const sleep of sleeps) add("asleep", within(sleep.at, sleep.endedAt!));
    changes.forEach(({ at, accuracy }, n) => {
      if (accuracy === null) return;
      const end = changes[n + 1]?.at ?? until;
      const asleep = sleeps.reduce((sum, sleep) => sum + within(Math.max(at, sleep.at), Math.min(end, sleep.endedAt!)), 0);
      add(accuracy, within(at, end) - asleep);
    });
  }
  return total;
}
