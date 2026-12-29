// The location history as the Location page reads it: every archive day the kept exports cover (06:00 to 06:00 in the
// archive's time zone, as the Events calendar's days run: calendarDayOf, calendarDayStart), each read from one export by
// the precedence rule below, with its counts; the gaps between path points; and one day's visits, trips and points.
//
// The precedence rule (README.md's "Exports and precedence"). Google revises what it inferred and forgets what is older
// than its auto-delete setting, so two exports can disagree about a day, and a newer one can stop short of days an
// older one holds. Every export is kept whole (apply.ts), and each day is read from exactly one of them, so nothing is
// counted twice and nothing is lost:
//   1. the newest export whose span covers the whole day (its first record starts at or before the day's 06:00 and its
//      last ends at or after the next 06:00);
//   2. failing that (the first and last days of an export, a day only part of one reaches), the newest export with a
//      record on the day;
//   3. failing that, none: the day is in no export, or in a stretch where none recorded anything.
// "Newest" is the export that reaches latest (its last record's end), then the one imported later: an old export
// imported after a new one does not take the new one's days.
//
// The iPhone recorder's events (recorderDays.ts), and the trips between its visits (recorderTrips.ts), lie beside
// Google's, never mixed with them and never counted in Google's totals or gaps: the days run over both, so a day the
// recorder alone holds is a day too, and each day carries the recorder's counts and points apart.

import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf, calendarDayStart } from "life-archive/sdk/server.ts";
import { recorderCounts, recorderDay, recorderInfo, recorderSpan } from "./recorderDays.ts";
import { recorderTrips, type TripWorkout } from "./recorderTrips.ts";
import {
  LONG_GAP_MS,
  LONG_TRIP_MS,
  MODE_UNSURE,
  type DayAnswer,
  type NamedPlace,
  type Gap,
  type LatLng,
  type RecorderInfo,
  type PathPoint,
  type SnapshotInfo,
  type TimelineDay,
  type TripEntry,
  type VisitEntry,
} from "../wire.ts";

/** An export as the reads need it. */
export interface Snapshot {
  id: number;
  importedAt: number;
  firstAt: number;
  lastAt: number;
  visits: number;
  trips: number;
  points: number;
}

/** The days, their exports and their gaps, and the recorder's: what TimelineAnswer holds but the maps. */
export interface Timeline {
  days: TimelineDay[];
  gaps: Gap[];
  totals: { days: number; visits: number; trips: number; points: number };
  snapshots: SnapshotInfo[];
  recorder: RecorderInfo;
}

/** Newest first: the one that reaches latest, then the one imported later. */
const newestFirst = (a: Snapshot, b: Snapshot): number => b.lastAt - a.lastAt || b.id - a.id;

/** Every export kept, newest first. */
export function snapshots(db: DatabaseSync): Snapshot[] {
  return (
    db.prepare("SELECT id, imported_at AS importedAt, first_at AS firstAt, last_at AS lastAt, visits, trips, points FROM snapshot").all() as unknown as Snapshot[]
  ).sort(newestFirst);
}

/** Whether `snapshot` has a visit, a trip or a path point on [start, end). */
function hasRecord(db: DatabaseSync, snapshot: number, start: number, end: number): boolean {
  return (
    db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM visit WHERE snapshot_id = ?1 AND start_at < ?3 AND end_at > ?2)
             OR EXISTS (SELECT 1 FROM trip WHERE snapshot_id = ?1 AND start_at < ?3 AND end_at > ?2)
             OR EXISTS (SELECT 1 FROM point p JOIN path h ON h.id = p.path_id WHERE h.snapshot_id = ?1 AND p.at >= ?2 AND p.at < ?3) AS found`,
      )
      .get(snapshot, start, end) as { found: number }
  ).found === 1;
}

/** The export day [start, end) is read from, of `kept` (newest first), by the precedence rule; null for none. */
export function chosenSnapshot(db: DatabaseSync, kept: readonly Snapshot[], start: number, end: number): number | null {
  const whole = kept.find((snapshot) => snapshot.firstAt <= start && snapshot.lastAt >= end);
  if (whole) return whole.id;
  return kept.find((snapshot) => snapshot.firstAt < end && snapshot.lastAt > start && hasRecord(db, snapshot.id, start, end))?.id ?? null;
}

/** Every archive day the kept exports or the recorder's events reach, oldest first, each with its bounds. */
function daysSpanned(kept: readonly Snapshot[], recorder: { firstAt: number; lastAt: number } | null): Array<{ day: string; start: number; end: number }> {
  // An export's span ends where its last record does (the instant after it); the recorder's at its last instant.
  const spans = [...kept.map(({ firstAt, lastAt }) => ({ firstAt, lastAt: lastAt - 1 })), ...(recorder ? [recorder] : [])];
  if (spans.length === 0) return [];
  const first = calendarDayOf(Math.min(...spans.map((span) => span.firstAt)));
  const last = calendarDayOf(Math.max(...spans.map((span) => span.lastAt)));
  const days: Array<{ day: string; start: number; end: number }> = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push({ day, start: calendarDayStart(day), end: calendarDayStart(addDays(day, 1)) });
  return days;
}

/** The index of the day of `days` (oldest first, end to end) that `at` falls on, or the one before the first: -1. */
function dayIndexOf(days: readonly { start: number }[], at: number): number {
  let low = 0;
  let high = days.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (days[middle].start <= at) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

/**
 * Every day the kept exports or the recorder reach, each read from its export, with the gaps between path points over
 * a day and the totals (Google's alone), and each day's recorder counts. Each export's records are read once, each
 * counted on every day it overlaps that is read from that export; a visit or a trip is counted in the totals once, on
 * the day it starts. `now` is the archive's clock, which a recorder visit whose departure is not yet known may last to.
 */
export function timeline(db: DatabaseSync, now: number): Timeline {
  const kept = snapshots(db);
  const spanned = daysSpanned(kept, recorderSpan(db, now));
  const chosen = spanned.map(({ start, end }) => (kept.length === 0 ? null : chosenSnapshot(db, kept, start, end)));
  const recorded = recorderCounts(db, now, spanned, (at) => dayIndexOf(spanned, at));
  const days = spanned.map(({ day, start, end }, n): TimelineDay => ({ day, start, end, visits: 0, trips: 0, points: 0, snapshot: chosen[n], recorder: recorded[n] }));
  const totals = { days: days.length, visits: 0, trips: 0, points: 0 };
  const chosenDays = new Map<number, number>();
  for (const snapshot of chosen) if (snapshot !== null) chosenDays.set(snapshot, (chosenDays.get(snapshot) ?? 0) + 1);
  const read: Array<{ path: number; at: number }> = [];
  const visitsOf = db.prepare("SELECT start_at AS start, end_at AS end FROM visit WHERE snapshot_id = ?");
  const tripsOf = db.prepare("SELECT start_at AS start, end_at AS end FROM trip WHERE snapshot_id = ?");
  const pointsOf = db.prepare("SELECT p.path_id AS path, p.at FROM point p JOIN path h ON h.id = p.path_id WHERE h.snapshot_id = ?");
  const count = (snapshot: number, records: Array<{ start: number; end: number }>, kind: "visits" | "trips") => {
    for (const { start, end } of records) {
      const first = dayIndexOf(days, start);
      if (first >= 0 && start < days[first].end && chosen[first] === snapshot) totals[kind]++;
      for (let n = Math.max(first, 0); n < days.length && days[n].start < end; n++) {
        if (days[n].end > start && chosen[n] === snapshot) days[n][kind]++;
      }
    }
  };
  for (const snapshot of chosenDays.keys()) {
    count(snapshot, visitsOf.all(snapshot) as Array<{ start: number; end: number }>, "visits");
    count(snapshot, tripsOf.all(snapshot) as Array<{ start: number; end: number }>, "trips");
    for (const point of pointsOf.all(snapshot) as Array<{ path: number; at: number }>) {
      const n = dayIndexOf(days, point.at);
      if (n < 0 || point.at >= days[n].end || chosen[n] !== snapshot) continue;
      days[n].points++;
      read.push(point);
    }
  }
  totals.points = read.length;
  return {
    days,
    gaps: gapsBetween(read).filter((gap) => gap.to - gap.from > LONG_GAP_MS).sort((a, b) => b.to - b.from - (a.to - a.from)),
    totals,
    snapshots: kept.map((snapshot) => ({ ...snapshot, days: chosenDays.get(snapshot.id) ?? 0 })),
    recorder: recorderInfo(db, now),
  };
}

/**
 * The gaps between path points read (each with its stretch of the export, its path): each stretch spans its first point
 * to its last, stretches that overlap or touch are one, and a gap is the time between one and the next. The steps
 * inside a stretch are no gap: Google kept that stretch as one.
 */
export function gapsBetween(points: ReadonlyArray<{ path: number; at: number }>): Gap[] {
  const spans = new Map<number, { from: number; to: number }>();
  for (const { path, at } of points) {
    const span = spans.get(path);
    if (span) {
      span.from = Math.min(span.from, at);
      span.to = Math.max(span.to, at);
    } else spans.set(path, { from: at, to: at });
  }
  const merged: Array<{ from: number; to: number }> = [];
  for (const span of [...spans.values()].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && span.from <= last.to) last.to = Math.max(last.to, span.to);
    else merged.push({ ...span });
  }
  return merged.slice(1).map((span, n) => ({ from: merged[n].to, to: span.from }));
}

/** What the page calls a visit: "Home" or "Work" by Google's semantic type, else the place's name, else "Unknown place". */
export function visitLabel(semantic: string | null, name: string | null): { label: string; labelled: boolean } {
  if (semantic && /home/i.test(semantic)) return { label: "Home", labelled: true };
  if (semantic && /work/i.test(semantic)) return { label: "Work", labelled: true };
  return { label: name ?? "Unknown place", labelled: false };
}

/** What the page calls a trip by Google's mode: "in passenger vehicle" as "Passenger vehicle"; "Travel" with none. */
export function tripLabel(mode: string | null): string {
  const words = mode?.replace(/^in\s+/i, "").replaceAll("_", " ").trim().toLowerCase();
  return !words || /^unknown/.test(words) ? "Travel" : words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * One archive day: its visits and trips (from its export, any that overlaps the day), by start, and its path points;
 * and the recorder's, apart, its trips' modes read from `workouts` (workoutsOver.ts gives them).
 */
export function dayOf(db: DatabaseSync, day: string, now: number, workouts: readonly TripWorkout[] = []): DayAnswer {
  const start = calendarDayStart(day);
  const end = calendarDayStart(addDays(day, 1));
  const kept = snapshots(db);
  const snapshot = chosenSnapshot(db, kept, start, end);
  const recorder = { ...recorderDay(db, now, start, end), trips: recorderTrips(db, now, start, end, workouts) };
  // A day no export holds names home and work by the newest export's, so the recorder's points there are named too.
  if (snapshot === null) return { day, start, end, snapshot, entries: [], points: [], named: kept.length > 0 ? namedPlaces(db, kept[0].id) : [], recorder };
  const pointsIn = db.prepare(
    "SELECT p.at, p.lat, p.lng FROM point p JOIN path h ON h.id = p.path_id WHERE h.snapshot_id = ? AND p.at >= ? AND p.at < ? ORDER BY p.at, p.rowid",
  );
  const pathIn = (from: number, to: number): PathPoint[] => (pointsIn.all(snapshot, from, to) as Array<{ at: number; lat: number; lng: number }>).map((p) => [p.at, p.lat, p.lng]);
  const countIn = db.prepare("SELECT count(*) AS n FROM point p JOIN path h ON h.id = p.path_id WHERE h.snapshot_id = ? AND p.at >= ? AND p.at < ?");

  const visits = db
    .prepare(
      `SELECT id, start_at AS start, end_at AS end, lat, lng, place_id AS placeId, name, address, semantic, level, probability, place_probability AS placeProbability
       FROM visit WHERE snapshot_id = ? AND start_at < ? AND end_at > ?`,
    )
    .all(snapshot, end, start) as Array<{ id: number; start: number; end: number; lat: number; lng: number; placeId: string | null; name: string | null; address: string | null; semantic: string | null; level: number | null; probability: number | null; placeProbability: number | null }>;
  const trips = db
    .prepare(
      `SELECT id, start_at AS start, end_at AS end, from_lat AS fromLat, from_lng AS fromLng, to_lat AS toLat, to_lng AS toLng, meters, mode, probability,
              mode_probability AS modeProbability
       FROM trip WHERE snapshot_id = ? AND start_at < ? AND end_at > ?`,
    )
    .all(snapshot, end, start) as Array<{ id: number; start: number; end: number; fromLat: number; fromLng: number; toLat: number; toLng: number; meters: number | null; mode: string | null; probability: number | null; modeProbability: number | null }>;

  const entries = [
    ...visits.map((v): VisitEntry => ({
      kind: "visit", id: `visit-${v.id}`, start: v.start, end: v.end, ...visitLabel(v.semantic, v.name), semantic: v.semantic, placeId: v.placeId, address: v.address,
      level: v.level, probability: v.probability, placeProbability: v.placeProbability, place: [v.lat, v.lng] as LatLng,
      points: (countIn.get(snapshot, v.start, v.end) as { n: number }).n,
    })),
    ...trips.map((t): TripEntry => ({
      kind: "trip", id: `trip-${t.id}`, start: t.start, end: t.end, mode: t.mode, label: tripLabel(t.mode),
      modeUncertain: t.mode === null || tripLabel(t.mode) === "Travel" || (t.modeProbability !== null && t.modeProbability < MODE_UNSURE),
      long: t.end - t.start > LONG_TRIP_MS, meters: t.meters, probability: t.probability, modeProbability: t.modeProbability,
      from: [t.fromLat, t.fromLng], to: [t.toLat, t.toLng], path: pathIn(t.start, t.end),
    })),
  ].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
  return { day, start, end, snapshot, entries, points: pathIn(start, end), named: namedPlaces(db, snapshot), recorder };
}

/** The export's home and work places: each visit Google marked so, its place once (to about ten metres). */
export function namedPlaces(db: DatabaseSync, snapshot: number): NamedPlace[] {
  const marked = db.prepare("SELECT DISTINCT round(lat, 4) AS lat, round(lng, 4) AS lng, semantic FROM visit WHERE snapshot_id = ? AND semantic IS NOT NULL").all(snapshot) as Array<{ lat: number; lng: number; semantic: string }>;
  const named = new Map<string, NamedPlace>();
  for (const { lat, lng, semantic } of marked) {
    const { label, labelled } = visitLabel(semantic, null);
    if (labelled) named.set(`${label} ${lat} ${lng}`, { label: label as NamedPlace["label"], place: [lat, lng] });
  }
  return [...named.values()];
}
