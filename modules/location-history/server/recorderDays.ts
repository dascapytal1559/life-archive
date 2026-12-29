// The iPhone recorder's events as the Location page reads them, apart from Google's exports (timeline.ts reads those,
// and lays these beside them): what it holds in all, the time its events reach, each day's counts, and one day's
// points and visits. A visit covers its arrival (else when the phone made it, or its departure when that is earlier) to
// its departure; while its departure is not known, to the next event that begins after the phone made it and says the
// phone left, from its own installation or from any other registered under the same device name (a reinstall makes a
// new installation): a visit, or a point outside the visit's place (wire.ts's staysWithin: a point within it says the
// phone is still there, as the recorder's points taken while he stays at home do); else to `now` (it is still there),
// so a stay begun yesterday evening is on today's page before the phone leaves. A visit is on every archive day it
// overlaps. A rough fix (a point less precise than ROUGH_FIX_M, wire.ts) is kept and sent to the page apart, but counts
// as no point, ends no visit and joins no line: it says little of where the phone was, and nothing of whether it moved.

import type { DatabaseSync } from "node:sqlite";
import { isRoughFix, ROUGH_FIX_M, staysWithin, type RecorderInfo, type RecorderPoint, type RecorderVisit } from "../wire.ts";

/** Whether event `row` may end the open visit `e`, in SQL: a visit, or a point that is no rough fix and lies outside the visit's place (staysWithin, as recorder_stays_within). */
const leaves = (row: "n"): string =>
  `(${row}.kind = 'visit' OR (${row}.accuracy_m <= ${ROUGH_FIX_M} AND NOT recorder_stays_within(e.lat, e.lng, e.accuracy_m, ${row}.lat, ${row}.lng, ${row}.accuracy_m)))`;

/** The connections recorder_stays_within is known to; it is added to each the first time its visits are read. */
const withStaysWithin = new WeakSet<DatabaseSync>();

/** Gives `db` recorder_stays_within(visit lat, lng, accuracy, point lat, lng, accuracy): wire.ts's staysWithin, 1 or 0, so the rule is written once. */
function staysWithinSql(db: DatabaseSync): void {
  if (withStaysWithin.has(db)) return;
  db.function("recorder_stays_within", { deterministic: true }, (lat, lng, accuracyM, pointLat, pointLng, pointAccuracyM) =>
    staysWithin({ place: [Number(lat), Number(lng)], accuracyM: Number(accuracyM) }, { place: [Number(pointLat), Number(pointLng)], accuracyM: Number(pointAccuracyM) }) ? 1 : 0,
  );
  withStaysWithin.add(db);
}

/**
 * When event `row` begins, in SQL: a point's fix; a visit's arrival, else when the phone made it, or its departure when
 * that is earlier (the phone makes the event that knows it at or after it left). The index recorder_event_by_installation
 * (db.ts) is on this very expression.
 */
const beginsAt = (row: "e" | "n"): string => `coalesce(${row}.arrived_at, min(${row}.captured_at, coalesce(${row}.departed_at, ${row}.captured_at)))`;

/** A visit with the name of the device that delivered it: whose visits follow one another (recorderTrips.ts). Never sent out: a device's name may name his machine. */
export type DeviceVisit = RecorderVisit & { device: string };

/**
 * Every visit (or those `where` keeps, a condition on `e`, the visit's row, with its own arguments), each with its span
 * at `now`: the next event after the phone made it that says it left (`leaves`), of its own installation (found by
 * recorder_event_by_installation) or of any device registered under the same name as the one that delivered it (by
 * recorder_event_by_device), whichever begins first; a rough fix or a point within its place never one.
 */
function visits(db: DatabaseSync, now: number, where = "1", ...args: number[]): RecorderVisit[] {
  return deviceVisits(db, now, where, ...args).map(({ device: _device, ...visit }) => visit);
}

/** The visits as `visits` gives them, each with the name of the device that delivered it. */
export function deviceVisits(db: DatabaseSync, now: number, where = "1", ...args: number[]): DeviceVisit[] {
  staysWithinSql(db);
  const rows = db
    .prepare(
      `SELECT e.event_id AS id, e.captured_at AS capturedAt, e.arrived_at AS arrivedAt, e.departed_at AS departedAt, e.lat, e.lng, e.accuracy_m AS accuracyM,
              (SELECT name FROM recorder_device WHERE id = e.device_id) AS device,
              ${beginsAt("e")} AS fromAt,
              CASE WHEN e.departed_at IS NULL THEN
                (SELECT min(at) FROM (
                   SELECT ${beginsAt("n")} AS at FROM recorder_event n
                   WHERE n.installation = e.installation AND ${leaves("n")} AND ${beginsAt("n")} > max(${beginsAt("e")}, e.captured_at)
                   UNION ALL
                   SELECT ${beginsAt("n")} FROM recorder_device d JOIN recorder_event n ON n.device_id = d.id
                   WHERE d.name = (SELECT name FROM recorder_device WHERE id = e.device_id) AND ${leaves("n")} AND ${beginsAt("n")} > max(${beginsAt("e")}, e.captured_at))) END AS nextAt
       FROM recorder_event e WHERE e.kind = 'visit' AND (${where})`,
    )
    .all(...args) as Array<{ id: string; capturedAt: number; arrivedAt: number | null; departedAt: number | null; lat: number; lng: number; accuracyM: number; device: string; fromAt: number; nextAt: number | null }>;
  return rows.map((row) => ({
    device: row.device,
    id: row.id, capturedAt: row.capturedAt, arrivedAt: row.arrivedAt, departedAt: row.departedAt, place: [row.lat, row.lng], accuracyM: row.accuracyM,
    from: row.fromAt, to: Math.max(row.fromAt, row.departedAt ?? row.nextAt ?? Math.max(now, row.capturedAt)),
    ends: row.departedAt !== null ? "departure" : row.nextAt !== null ? "next-event" : "now",
  }));
}

/** Every point's time, rough fixes left out. */
const pointTimes = (db: DatabaseSync): number[] =>
  (db.prepare(`SELECT captured_at AS at FROM recorder_event WHERE kind = 'point' AND accuracy_m <= ${ROUGH_FIX_M}`).all() as Array<{ at: number }>).map(({ at }) => at);

/**
 * The earliest and latest time the recorder's events reach at `now` (a point's fix, a visit's span); null with none. A
 * rough fix counts here, so the day that holds one is on the page and its circle can be seen.
 */
export function recorderSpan(db: DatabaseSync, now: number): { firstAt: number; lastAt: number } | null {
  const points = db.prepare("SELECT min(captured_at) AS first, max(captured_at) AS last FROM recorder_event WHERE kind = 'point'").get() as { first: number | null; last: number | null };
  const spans = visits(db, now);
  const firsts = [...(points.first === null ? [] : [points.first]), ...spans.map((visit) => visit.from)];
  const lasts = [...(points.last === null ? [] : [points.last]), ...spans.map((visit) => visit.to)];
  return firsts.length === 0 ? null : { firstAt: Math.min(...firsts), lastAt: Math.max(...lasts) };
}

/** What the recorder holds in all, at `now`: its points and its rough fixes apart. */
export function recorderInfo(db: DatabaseSync, now: number): RecorderInfo {
  const counts = db
    .prepare(
      `SELECT count(*) FILTER (WHERE kind = 'point' AND accuracy_m <= ${ROUGH_FIX_M}) AS points, count(*) FILTER (WHERE kind = 'point' AND accuracy_m > ${ROUGH_FIX_M}) AS rough,
              count(*) FILTER (WHERE kind = 'visit') AS visits, count(DISTINCT installation) AS installations FROM recorder_event`,
    )
    .get() as { points: number; rough: number; visits: number; installations: number };
  const span = recorderSpan(db, now);
  return { ...counts, firstAt: span?.firstAt ?? null, lastAt: span?.lastAt ?? null };
}

/** Whether [from, to] (a visit's span, maybe a single instant) overlaps the day [start, end). */
export const overlaps = (from: number, to: number, start: number, end: number): boolean => from < end && (to > start || from >= start);

/**
 * Each day's recorder counts at `now`, for `days` (oldest first, end to end): its points by when their fix was taken
 * (rough fixes left out), and its visits that overlap it. `dayIndexOf` finds the day an instant falls on (-1 before the first).
 */
export function recorderCounts(db: DatabaseSync, now: number, days: ReadonlyArray<{ start: number; end: number }>, dayIndexOf: (at: number) => number): Array<{ points: number; visits: number }> {
  const counts = days.map(() => ({ points: 0, visits: 0 }));
  if (days.length === 0) return counts;
  for (const at of pointTimes(db)) {
    const n = dayIndexOf(at);
    if (n >= 0 && at < days[n].end) counts[n].points++;
  }
  for (const { from, to } of visits(db, now)) {
    for (let n = Math.max(dayIndexOf(from), 0); n < days.length && days[n].start <= to; n++) {
      if (overlaps(from, to, days[n].start, days[n].end)) counts[n].visits++;
    }
  }
  return counts;
}

/**
 * One day [start, end) of the recorder's at `now`: its points, oldest first, its rough fixes apart from them, and its
 * visits that overlap it, by arrival. The trips between its visits are recorderTrips.ts's.
 */
export function recorderDay(db: DatabaseSync, now: number, start: number, end: number): { points: RecorderPoint[]; rough: RecorderPoint[]; visits: RecorderVisit[] } {
  const fixes = (
    db
      .prepare("SELECT event_id AS id, captured_at AS at, lat, lng, accuracy_m AS accuracyM FROM recorder_event WHERE kind = 'point' AND captured_at >= ? AND captured_at < ? ORDER BY captured_at, event_id")
      .all(start, end) as Array<{ id: string; at: number; lat: number; lng: number; accuracyM: number }>
  ).map(({ id, at, lat, lng, accuracyM }): RecorderPoint => ({ id, at, place: [lat, lng], accuracyM }));
  // Those begun before the day ends, and not known to have departed before it began; the open ones' spans then decide.
  const onDay = visits(db, now, `${beginsAt("e")} < ? AND (e.departed_at IS NULL OR e.departed_at >= ?)`, end, start)
    .filter((visit) => overlaps(visit.from, visit.to, start, end))
    .sort((a, b) => a.from - b.from || a.id.localeCompare(b.id));
  return { points: fixes.filter((fix) => !isRoughFix(fix)), rough: fixes.filter(isRoughFix), visits: onDay };
}
