// What the Location page works out from its answers, apart from drawing: what is selected and what the map shows for
// it (Google's layer, the iPhone recorder's, or both), the lines between path points (joined only up to ten minutes
// apart, as the reviewed map drew them), which map kept on this Mac holds a day, and the words for times, lengths and
// Google's confidences.

import { countText, dateText, LOCALE, timeText } from "life-archive/sdk/viewer.ts";
import { addDays, timeOfDay, wallClock } from "life-archive/sdk/wire.ts";
import {
  EARTH_M,
  JOIN_MS,
  namedNear,
  type DayAnswer,
  type Gap,
  type LatLng,
  type MapRegionInfo,
  type NamedPlace,
  type PathPoint,
  type RecorderPoint,
  type RecorderTrip,
  type RecorderVisit,
  type TimelineEntry,
  type TripEntry,
  type TripWorkoutRef,
} from "../wire.ts";

/**
 * What is selected: nothing (the day), one of Google's entries, a path point (in the trip it was picked from, if any),
 * a gap, or one of the recorder's visits, trips or points.
 */
export type Selection =
  | null
  | { kind: "entry"; entry: TimelineEntry }
  | { kind: "point"; point: PathPoint; trip: TripEntry | null }
  | { kind: "gap"; gap: Gap }
  | { kind: "recorder-visit"; visit: RecorderVisit }
  | { kind: "recorder-trip"; trip: RecorderTrip }
  | { kind: "recorder-point"; point: RecorderPoint };

/** Which layers the map draws: Google's and the recorder's, or one alone. */
export type Layers = "both" | "google" | "recorder";

/** Whether `layers` draws Google's layer, and the recorder's. */
export const showsGoogle = (layers: Layers): boolean => layers !== "recorder";
export const showsRecorder = (layers: Layers): boolean => layers !== "google";

/** The layer a selection belongs to; null for none. */
export const layerOf = (selection: Selection): "google" | "recorder" | null =>
  selection === null ? null : selection.kind.startsWith("recorder-") ? "recorder" : "google";

/** The recorder's points as path points ([at, lat, lng]), for the lines between them and the strips. */
export const recorderPath = (points: readonly RecorderPoint[]): PathPoint[] => points.map(({ at, place: [lat, lng] }) => [at, lat, lng]);

/** A recorder visit's span, or a trip's. */
const spanOf = (record: RecorderVisit | RecorderTrip): { from: number; to: number } => ("fromVisit" in record ? { from: record.start, to: record.end } : record);

/** The part of a recorder visit's or trip's span on `day`, for its strip: the day's points are all the page has of its points. */
export const onDay = (day: DayAnswer, record: RecorderVisit | RecorderTrip): { from: number; to: number } => {
  const { from, to } = spanOf(record);
  return { from: Math.max(from, day.start), to: Math.min(to, day.end) };
};

/** The recorder's points on `day` in a visit's or a trip's span, for its strip and the map. */
export const recorderPointsIn = (day: DayAnswer, record: RecorderVisit | RecorderTrip): RecorderPoint[] => {
  const { from, to } = onDay(day, record);
  return day.recorder.points.filter(({ at }) => at >= from && at <= to);
};

/** One of the recorder's visits or trips, as its list shows them. */
export type RecorderEntry = { kind: "visit"; visit: RecorderVisit } | { kind: "trip"; trip: RecorderTrip };

/** When a recorder entry begins (a visit's span, a trip's start), and its id. */
const beginsAt = (entry: RecorderEntry): number => (entry.kind === "visit" ? entry.visit.from : entry.trip.start);
export const entryId = (entry: RecorderEntry): string => (entry.kind === "visit" ? entry.visit.id : entry.trip.id);

/** The recorder's visits and trips on `day`, in one list by when each begins, as its list shows them. */
export function recorderEntries(day: DayAnswer): RecorderEntry[] {
  const entries: RecorderEntry[] = [...day.recorder.visits.map((visit) => ({ kind: "visit" as const, visit })), ...day.recorder.trips.map((trip) => ({ kind: "trip" as const, trip }))];
  return entries.sort((a, b) => beginsAt(a) - beginsAt(b) || entryId(a).localeCompare(entryId(b)));
}

/** A workout over a recorder trip, in a few words: "A ride (polar), 07:58 to 08:14"; a sport of no family "A workout". */
export const workoutText = (workout: TripWorkoutRef): string =>
  `A ${workout.family === "other" ? "workout" : workout.family} (${workout.origin}), ${timeText(workout.start)} to ${timeText(workout.end)}`;

/** What the phone's motion called a recorder trip, whatever its mode: each activity it said and for how long, the longest first. */
export function phoneText({ phone }: RecorderTrip): string {
  const said = Object.entries(phone?.seconds ?? {}).filter(([, seconds]) => seconds > 0).sort(([, a], [, b]) => b - a);
  return said.length === 0 ? "Nothing" : said.map(([activity, seconds]) => `${activity} ${spanText(seconds * 1000)}`).join(", ");
}

/** How a recorder trip's mode is known, in a few words: inferred, never as if recorded. */
export function modeFromText(trip: RecorderTrip): string {
  const from = trip.modeFrom;
  if (from.by === "workout") return `${trip.workout ? workoutText(trip.workout) : "A workout"} covers it`;
  if (from.by === "activity") return "What the phone's motion said";
  if (from.by === "speed") return `Its speed along the recorder's fixes, ${from.kmh.toLocaleString(LOCALE)} km/h${trip.mode === "in a vehicle" ? ": too fast to be a walk" : ""}`;
  return `Not known: ${from.why}`;
}

/**
 * What the recorder's layer draws: with a selection of Google's, nothing; with one of its own, that alone; else the
 * day's, and its rough fixes (drawn as circles, never as points) only when `rough` asks for them: they are hidden by
 * default.
 */
export function shownRecorder(day: DayAnswer, selection: Selection, layers: Layers, rough: boolean): { points: RecorderPoint[]; rough: RecorderPoint[]; visits: RecorderVisit[] } {
  if (!showsRecorder(layers) || layerOf(selection) === "google") return { points: [], rough: [], visits: [] };
  if (selection?.kind === "recorder-visit") return { points: recorderPointsIn(day, selection.visit), rough: [], visits: [selection.visit] };
  if (selection?.kind === "recorder-trip") return { points: recorderPointsIn(day, selection.trip), rough: [], visits: [] };
  if (selection?.kind === "recorder-point") return { points: [selection.point], rough: [], visits: [] };
  return { points: day.recorder.points, rough: rough ? day.recorder.rough : [], visits: day.recorder.visits };
}

/** The entry a selection is about: the entry itself, or the trip a point was picked from. */
export function selectedEntry(selection: Selection): TimelineEntry | null {
  if (selection?.kind === "entry") return selection.entry;
  if (selection?.kind === "point") return selection.trip;
  return null;
}

/** Google's path points the map draws: a trip's own when one is selected, none for a visit or the recorder's, the day's otherwise. */
export function shownPoints(day: DayAnswer, selection: Selection, layers: Layers = "both"): PathPoint[] {
  if (!showsGoogle(layers) || layerOf(selection) === "recorder") return [];
  const entry = selectedEntry(selection);
  if (entry?.kind === "trip") return entry.path;
  if (entry) return [];
  return day.points;
}

/** The lines between successive points no further apart than JOIN_MS: a visual aid, never drawn across a gap. */
export function joinedLines(points: readonly PathPoint[]): Array<[LatLng, LatLng]> {
  const lines: Array<[LatLng, LatLng]> = [];
  for (let n = 1; n < points.length; n++) {
    const [before, after] = [points[n - 1], points[n]];
    if (after[0] > before[0] && after[0] - before[0] <= JOIN_MS) lines.push([[before[1], before[2]], [after[1], after[2]]]);
  }
  return lines;
}

/**
 * Every place the map frames for what is selected, in the layers drawn: the points it draws, and the selected entry's
 * places or every entry's, and the recorder's visits shown, and the whole circle of each rough fix shown (only the
 * day's), so a circle drawn is a circle seen.
 */
export function framed(day: DayAnswer, selection: Selection, layers: Layers, rough: boolean): LatLng[] {
  if (selection?.kind === "point" && !selection.trip) return [[selection.point[1], selection.point[2]]];
  const entry = selectedEntry(selection);
  const places: LatLng[] = shownPoints(day, selection, layers).map(([, lat, lng]) => [lat, lng]);
  const of = (e: TimelineEntry): LatLng[] => (e.kind === "visit" ? [e.place] : [e.from, e.to]);
  if (showsGoogle(layers) && layerOf(selection) !== "recorder") for (const e of entry ? [entry] : day.entries) places.push(...of(e));
  const recorder = shownRecorder(day, selection, layers, rough);
  places.push(...recorder.points.map((p) => p.place), ...recorder.visits.map((v) => v.place));
  if (selection?.kind === "recorder-trip") places.push(selection.trip.from, ...(selection.trip.to ? [selection.trip.to] : []));
  // A circle's north, east, south and west: its box.
  for (const fix of recorder.rough) places.push(...circleAround(fix.place, fix.accuracyM, 4).slice(0, 4).map(([lng, lat]): LatLng => [lat, lng]));
  return places;
}

/** The places a day's map is chosen by: every precise place of the day, or the rough fixes' own when it has no other. */
export function placesOf(day: DayAnswer): LatLng[] {
  const precise = framed(day, null, "both", false);
  return precise.length > 0 ? precise : day.recorder.rough.map((fix) => fix.place);
}

/** The first map kept on this Mac whose box holds every place in `places`; null when none does (or there are none). */
export function regionHolding(maps: readonly MapRegionInfo[] | null, places: readonly LatLng[]): MapRegionInfo | null {
  if (!maps || places.length === 0) return null;
  return maps.find(({ bbox: [west, south, east, north] }) => places.every(([lat, lng]) => lng >= west && lng <= east && lat >= south && lat <= north)) ?? null;
}

/** "4 d 12 h 50 min", "2 h 7 min", "18 min", "0 min": a span as people say it, days and all. */
export function spanText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days && `${days} d`, hours && `${hours} h`, (rest || (!days && !hours)) && `${rest} min`].filter(Boolean).join(" ");
}

/** A confidence from Google, 0 to 1, as a percentage ("84%"); "Not given" when the export has none. */
export const percentText = (share: number | null): string => (share === null ? "Not given" : `${Math.round(share * 100)}%`);

/** A distance in metres as people say it: "850 m", "12.4 km". */
export const metresText = (metres: number): string =>
  metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} km`;

/** "3 path points", "1 path point", "No path points". */
export const pointsText = (n: number): string => (n === 0 ? "No path points" : `${countText(n)} path point${n === 1 ? "" : "s"}`);

/** "2 rough fixes", "1 rough fix": the recorder's fixes less precise than ROUGH_FIX_M. */
export const roughText = (n: number): string => `${countText(n)} rough fix${n === 1 ? "" : "es"}`;

/** "3 visits", "1 trip". */
export const countOf = (n: number, one: string): string => `${countText(n)} ${one}${n === 1 ? "" : "s"}`;

/** When an entry starts as its day's list says it: "Earlier" for one begun before the day's 06:00, else its time. */
export const startText = (entry: TimelineEntry, day: DayAnswer): string => (entry.start < day.start ? "Earlier" : timeText(entry.start));

/** When a departure is, as its day's list says it: its time on the day, "the next day" on the archive day after, else its date. */
export function untilText(departedAt: number, day: DayAnswer): string {
  if (departedAt < day.end) return timeText(departedAt);
  return departedAt < wallClock(addDays(day.day, 2), timeOfDay(day.end)) ? "the next day" : dateText(departedAt);
}

/** A place's coordinates to six decimals, as the export writes them. */
export const coordinatesText = ([lat, lng]: LatLng): string => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

/**
 * The ring of places `metres` from `place`, as a GeoJSON polygon's ring ([lng, lat], closed): a rough fix's circle,
 * drawn on the ground at its true size whatever the zoom (a circle layer's radius is in pixels).
 */
export function circleAround([lat, lng]: LatLng, metres: number, steps = 64): Array<[number, number]> {
  const rad = Math.PI / 180;
  const angle = metres / EARTH_M;
  const ring: Array<[number, number]> = [];
  for (let n = 0; n <= steps; n++) {
    const bearing = ((n % steps) / steps) * 2 * Math.PI;
    // The destination point at `bearing` along a great circle.
    const lat2 = Math.asin(Math.sin(lat * rad) * Math.cos(angle) + Math.cos(lat * rad) * Math.sin(angle) * Math.cos(bearing));
    const lng2 = lng * rad + Math.atan2(Math.sin(bearing) * Math.sin(angle) * Math.cos(lat * rad), Math.cos(angle) - Math.sin(lat * rad) * Math.sin(lat2));
    ring.push([lng2 / rad, lat2 / rad]);
  }
  return ring;
}

/** What the page says of a place: its home or work label when it is one (never its coordinates), else its coordinates. */
export const placeText = (place: LatLng, named: readonly NamedPlace[]): string => namedNear(place, named) ?? coordinatesText(place);
