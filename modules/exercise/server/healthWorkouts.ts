// The Apple Health workouts the iPhone recorder sent (../services.ts's HealthWorkouts), which the location history
// stores as the phone sent them and hands here (modules/location-history/server/healthWorkouts.ts): each kept as a copy
// of origin apple-health in the module's index (workoutIndex.ts's WorkoutWriter), as a connector's copy is kept, so it
// joins Polar's and Garmin's copies of the same activity (workouts.ts's sameActivity), is listed on the Fitness page and
// pushed to the calendar, and gives a recorder trip it covers its mode. An app such as a bike's (Bosch's eBike Flow)
// writes its rides to Health, so this is how a ride with no watch reaches the archive.
//
// Its family comes from HealthKit's activity type (FAMILIES), and its span is the workout's moving span (movingSpan): a
// ride left running in its app after he got off ends at the pause he never resumed from, so it labels no drive after.
// Its copy (`platform-exports/apple-health/<uuid>.json` in the archive's folder) is the workout whole, its route and
// times as the phone wrote them, written again only when it differs. Each hand-over that writes anything is a run of
// its own in the module's `source` table (connector iphone-recorder), as a live connector's batch is.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Effect, emptyCounts, isMissingFile, transaction, type CalendarRow, type ModuleLive } from "life-archive/sdk/server.ts";
import type { SportFamily, WorkoutEvent } from "../events.ts";
import { HEALTH_ORIGIN, type HealthWorkout, type HealthWorkouts } from "../services.ts";
import { isDeletedIn } from "./deletedWorkouts.ts";
import { WorkoutWriter } from "./workoutIndex.ts";

/** The run each hand-over is recorded as, in the module's `source` table. */
export const HEALTH_CONNECTOR = "iphone-recorder";

/** The family of each activity type that has one; every other is `other`. */
const FAMILIES: ReadonlyMap<string, SportFamily> = new Map([
  ["cycling", "ride"],
  ["walking", "walk"],
  ["running", "run"],
  ["swimming", "swim"],
]);

/** A HealthKit activity type's family of sport. */
export const familyOf = (activityType: string): SportFamily => FAMILIES.get(activityType) ?? "other";

/**
 * The span a workout moved over: from its start to its end, or to the moment it stopped and never moved again. It is
 * stopped while he has paused it (pause to resume) or the device has (motion-paused to motion-resumed), either alone.
 */
export function movingSpan(workout: Pick<HealthWorkout, "start" | "end" | "events">): { at: number; endAt: number } {
  let paused = false;
  let motionPaused = false;
  let stoppedAt: number | null = null;
  for (const event of [...workout.events].sort((a, b) => a.at - b.at)) {
    const moving = !paused && !motionPaused;
    if (event.type === "pause") paused = true;
    else if (event.type === "resume") paused = false;
    else if (event.type === "motion-paused") motionPaused = true;
    else motionPaused = false;
    const movingNow = !paused && !motionPaused;
    if (moving && !movingNow) stoppedAt = event.at;
    else if (movingNow) stoppedAt = null;
  }
  return { at: workout.start, endAt: Math.min(stoppedAt ?? workout.end, workout.end) };
}

/** Where a workout's copy is kept in the archive's folder `folder`. */
export const healthCopyFile = (folder: string, uuid: string): string => join(folder, "platform-exports", HEALTH_ORIGIN, `${uuid}.json`);

/** A workout's copy as it is written: the workout whole, its times as the phone wrote them, and the span the index keeps. */
function copyText(workout: HealthWorkout): string {
  const { at, endAt } = movingSpan(workout);
  return JSON.stringify({
    uuid: workout.uuid, start: workout.startText, end: workout.endText, moving: { from: new Date(at).toISOString(), to: new Date(endAt).toISOString() },
    activityType: workout.activityType, sourceName: workout.sourceName, sourceBundleId: workout.sourceBundleId,
    distanceM: workout.distanceM, energyKcal: workout.energyKcal, events: workout.events.map(({ type, text }) => ({ type, at: text })), route: workout.route,
  });
}

/** `file`'s text, or null when it is not there. */
function textOf(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/** Writes `text` to `file` through a temporary file beside it, so a reader never sees half of it. */
function writeWhole(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.writing`;
  writeFileSync(temporary, text);
  renameSync(temporary, file);
}

/** The workout event a copy is in the index as. */
function eventOf(workout: HealthWorkout, file: string, bytes: number): WorkoutEvent {
  const { at, endAt } = movingSpan(workout);
  return {
    kind: "workout", id: workout.uuid, sport: workout.activityType, family: familyOf(workout.activityType), at, endAt,
    ...(workout.distanceM === null ? {} : { distanceMeters: workout.distanceM }), recorder: workout.sourceName,
    // No stream, though its copy holds the route: copies.ts reads no apple-health copy, and a route declared would rank
    // it over a watch's copy that has none (workouts.ts's gps rule), an activity then shown with no route at all.
    streams: {}, file, bytes,
  };
}

/**
 * Keeps `workouts` in the index on `db` at `now`, each copy written to the archive's folder `folder` first: how many
 * were written (added or changed), unchanged and left out (deleted by the captain). A hand-over that wrote none leaves
 * no run.
 */
export function keepHealthWorkouts(db: DatabaseSync, folder: string, workouts: readonly HealthWorkout[], now: number): { written: number; unchanged: number; deleted: number } {
  const copies: WorkoutEvent[] = [];
  let deleted = 0;
  for (const workout of workouts) {
    const file = healthCopyFile(folder, workout.uuid);
    const text = copyText(workout);
    const copy = eventOf(workout, file, Buffer.byteLength(text));
    // Before its file is written: one he deleted from the Fitness page leaves no file behind when the phone sends it changed.
    if (isDeletedIn(db, { origin: HEALTH_ORIGIN, id: copy.id, family: copy.family, at: copy.at, endAt: copy.endAt })) {
      deleted++;
      continue;
    }
    if (textOf(file) !== text) writeWhole(file, text);
    copies.push(copy);
  }
  return transaction(db, () => {
    const source = Number(
      db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES (?, ?, 'live', 'recorder', ?, ?, 'ok')")
        .run(HEALTH_ORIGIN, HEALTH_CONNECTOR, now, now).lastInsertRowid,
    );
    const writer = new WorkoutWriter(db, HEALTH_ORIGIN, source, folder);
    for (const copy of copies) writer.workout(copy);
    const { added, updated, unchanged } = writer.counts;
    if (added + updated === 0) db.prepare("DELETE FROM source WHERE id = ?").run(source);
    else {
      const counts = emptyCounts();
      counts.events.workout = { added, updated, unchanged };
      db.prepare("UPDATE source SET counts_json = ? WHERE id = ?").run(JSON.stringify(counts), source);
    }
    return { written: added + updated, unchanged, deleted: deleted + writer.counts.deleted };
  });
}

/** Takes away the copies of `uuids` from the index on `db`, then their files from the archive's folder `folder`: how many copies there were. */
export function withdrawHealthWorkouts(db: DatabaseSync, folder: string, uuids: readonly string[]): number {
  if (uuids.length === 0) return 0;
  const withdrawn = Number(db.prepare("DELETE FROM workout WHERE origin = ? AND native_id IN (SELECT value FROM json_each(?))").run(HEALTH_ORIGIN, JSON.stringify(uuids)).changes);
  // By its name, not its row: a file a hand-over wrote before its transaction failed has no row, and goes too.
  for (const uuid of uuids) rmSync(healthCopyFile(folder, uuid), { force: true });
  return withdrawn;
}

/** The service over the module's database `db` and the archive's folder `folder`, its calendar rows made whole again (`rows`, calendar.ts's exerciseRows) when anything changed. */
export function healthWorkouts(db: DatabaseSync, folder: string, { calendar }: Pick<ModuleLive, "calendar">, rows: () => CalendarRow[], now: () => number = Date.now): HealthWorkouts["Service"] {
  return {
    keep: (workouts) =>
      Effect.sync(() => {
        const kept = keepHealthWorkouts(db, folder, workouts, now());
        if (kept.written > 0) calendar.replace(rows());
        return kept;
      }),
    withdraw: (uuids) =>
      Effect.sync(() => {
        const withdrawn = withdrawHealthWorkouts(db, folder, uuids);
        if (withdrawn > 0) calendar.replace(rows());
        return { withdrawn };
      }),
  };
}
