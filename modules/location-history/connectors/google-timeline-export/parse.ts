// Google Maps' Timeline export from the iPhone (Maps, Settings, Location & Privacy, Export Timeline data), read by its
// structure whatever the file is called: one JSON list, each entry a visit, an activity or a stretch of path points,
// with its start and end as written (its own offset, or Z). Read whole and checked before anything is written: a list
// that is not this shape, or an entry of a kind it reads that is wrong, refuses the file, naming the entry's place in
// the list and the field, never a value (no coordinate reaches a log). An entry of another kind (Google adds some, a
// "timelineMemory" among them) is counted as skipped and left out, never guessed at.
//
//   { "startTime": "...+11:00", "endTime": "...", "visit": { "hierarchyLevel": "0", "probability": "0.9",
//       "topCandidate": { "placeID": "...", "placeLocation": "geo:<lat>,<lng>", "semanticType": "Home", "probability": "0.5" } } }
//   { "startTime": ..., "endTime": ..., "activity": { "start": "geo:...", "end": "geo:...", "distanceMeters": "1200.5",
//       "probability": "0.9", "topCandidate": { "type": "walking", "probability": "0.8" } } }
//   { "startTime": ..., "endTime": ..., "timelinePath": [{ "point": "geo:...", "durationMinutesOffsetFromStartTime": "12" }] }
//
// Numbers come as strings; a coordinate as "geo:<lat>,<lng>" (or "<lat>°, <lng>°", as Google's Android export writes it).

import { PATH, SNAPSHOT, STAMP, TRIP, VISIT, type LocationRecord, type PathEvent, type SnapshotEvent, type TripEvent, type VisitEvent } from "../../events.ts";
import type { LatLng } from "../../wire.ts";

/** A file that is not Google's iPhone Timeline export, or one with an entry it cannot read: why, never quoting a value. */
export class TimelineFormatError extends Error {}

/** An export read whole: its snapshot (written first) and its records, by start. */
export interface ReadExport {
  snapshot: SnapshotEvent;
  records: LocationRecord[];
}

const KINDS = ["visit", "activity", "timelinePath"] as const;
const COORDINATE = /^\s*(?:geo:)?([-+]?\d+(?:\.\d+)?)°?\s*,\s*([-+]?\d+(?:\.\d+)?)°?\s*$/;

type Entry = Record<string, unknown>;
const isObject = (value: unknown): value is Entry => typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads `text`, an export's contents, whose SHA-256 is `sha256`; throws TimelineFormatError when it cannot. */
export function readExport(text: string, sha256: string): ReadExport {
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    throw new TimelineFormatError("the file is not JSON");
  }
  if (!Array.isArray(list)) {
    throw new TimelineFormatError(
      isObject(list) && "semanticSegments" in list
        ? "this is Google's Android Timeline export (semanticSegments), which this connector does not read yet: export from the iPhone's Google Maps"
        : "the file is not a list of Timeline entries: export it from the iPhone's Google Maps (Settings, Location & Privacy, Export Timeline data)",
    );
  }
  const records: LocationRecord[] = [];
  let skipped = 0;
  list.forEach((entry, index) => {
    const read = readEntry(entry, index, sha256);
    if (read) records.push(read);
    else skipped++;
  });
  if (records.length === 0) throw new TimelineFormatError("the list has no visit, activity or path: is it Google's Timeline export?");
  records.sort((a, b) => a.startAt - b.startAt || a.endAt - b.endAt);
  const count = (kind: LocationRecord["kind"]) => records.filter((record) => record.kind === kind).length;
  const snapshot: SnapshotEvent = {
    kind: SNAPSHOT,
    sha256,
    visits: count(VISIT),
    trips: count(TRIP),
    paths: count(PATH),
    points: records.reduce((sum, record) => sum + (record.kind === PATH ? record.points.length : 0), 0),
    skipped,
    firstAt: records[0].startAt,
    lastAt: records.reduce((last, record) => Math.max(last, record.endAt), records[0].endAt),
  };
  return { snapshot, records };
}

/** One entry of the list as its record; null for an entry of a kind this does not read. */
function readEntry(entry: unknown, index: number, snapshot: string): LocationRecord | null {
  const at = `entry ${index + 1}`;
  if (!isObject(entry)) throw new TimelineFormatError(`${at} is not an object`);
  const kinds = KINDS.filter((kind) => kind in entry);
  if (kinds.length === 0) return null;
  if (kinds.length > 1) throw new TimelineFormatError(`${at} is more than one of ${KINDS.join(", ")}`);
  const start = stampOf(entry.startTime, `${at}'s startTime`);
  const end = stampOf(entry.endTime, `${at}'s endTime`);
  if (end.at < start.at) throw new TimelineFormatError(`${at} ends before it starts`);
  const timed = { snapshot, startAt: start.at, endAt: end.at, start: start.text, end: end.text };
  const kind = kinds[0];
  if (kind === "visit") return visitOf(entry.visit, timed, at);
  if (kind === "activity") return tripOf(entry.activity, timed, at);
  return pathOf(entry.timelinePath, timed, at);
}

function visitOf(value: unknown, timed: Omit<VisitEvent, "kind" | "place">, at: string): VisitEvent {
  if (!isObject(value) || !isObject(value.topCandidate)) throw new TimelineFormatError(`${at}'s visit has no topCandidate`);
  const top = value.topCandidate;
  const visit: VisitEvent = { kind: VISIT, ...timed, place: coordinate(top.placeLocation, `${at}'s visit placeLocation`) };
  const placeId = word(top.placeID ?? top.placeId);
  const name = word(top.name ?? top.displayName);
  const address = word(top.address);
  const semantic = word(top.semanticType);
  const level = optionalNumber(value.hierarchyLevel, `${at}'s visit hierarchyLevel`);
  if (level !== undefined && !(Number.isSafeInteger(level) && level >= 0)) throw new TimelineFormatError(`${at}'s visit hierarchyLevel is not a whole number`);
  const probability = share(value.probability, `${at}'s visit probability`);
  const placeProbability = share(top.probability, `${at}'s visit topCandidate probability`);
  return {
    ...visit,
    ...(placeId && { placeId }),
    ...(name && { name }),
    ...(address && { address }),
    ...(semantic && { semantic }),
    ...(level !== undefined && { level }),
    ...(probability !== undefined && { probability }),
    ...(placeProbability !== undefined && { placeProbability }),
  };
}

function tripOf(value: unknown, timed: Omit<TripEvent, "kind" | "from" | "to">, at: string): TripEvent {
  if (!isObject(value)) throw new TimelineFormatError(`${at}'s activity is not an object`);
  const trip: TripEvent = { kind: TRIP, ...timed, from: coordinate(value.start, `${at}'s activity start`), to: coordinate(value.end, `${at}'s activity end`) };
  const meters = optionalNumber(value.distanceMeters, `${at}'s activity distanceMeters`);
  if (meters !== undefined && meters < 0) throw new TimelineFormatError(`${at}'s activity distanceMeters is below zero`);
  const top = isObject(value.topCandidate) ? value.topCandidate : {};
  const mode = word(top.type);
  const probability = share(value.probability, `${at}'s activity probability`);
  const modeProbability = share(top.probability, `${at}'s activity topCandidate probability`);
  return {
    ...trip,
    ...(meters !== undefined && { meters }),
    ...(mode && { mode }),
    ...(probability !== undefined && { probability }),
    ...(modeProbability !== undefined && { modeProbability }),
  };
}

function pathOf(value: unknown, timed: Omit<PathEvent, "kind" | "points">, at: string): PathEvent {
  if (!Array.isArray(value) || value.length === 0) throw new TimelineFormatError(`${at}'s timelinePath is not a list of points`);
  const span = (timed.endAt - timed.startAt) / 60_000;
  const points = value.map((point, n): [number, number, number] => {
    const where = `${at}'s timelinePath point ${n + 1}`;
    if (!isObject(point)) throw new TimelineFormatError(`${where} is not an object`);
    const minutes = optionalNumber(point.durationMinutesOffsetFromStartTime, `${where}'s durationMinutesOffsetFromStartTime`);
    if (minutes === undefined || !Number.isSafeInteger(minutes) || minutes < 0 || minutes > span) {
      throw new TimelineFormatError(`${where}'s durationMinutesOffsetFromStartTime is not a whole number of minutes within its stretch`);
    }
    const [lat, lng] = coordinate(point.point, `${where}'s point`);
    return [minutes, lat, lng];
  });
  return { kind: PATH, ...timed, points };
}

/** A timestamp as written, and its instant; refused unless it has a date, a time and an offset. */
function stampOf(value: unknown, what: string): { text: string; at: number } {
  const at = typeof value === "string" && STAMP.test(value) ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(at)) throw new TimelineFormatError(`${what} is not a timestamp with its offset`);
  return { text: value as string, at };
}

function coordinate(value: unknown, what: string): LatLng {
  const text = typeof value === "string" ? value : isObject(value) && typeof value.latLng === "string" ? value.latLng : null;
  const match = text === null ? null : COORDINATE.exec(text);
  const lat = match ? Number(match[1]) : Number.NaN;
  const lng = match ? Number(match[2]) : Number.NaN;
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw new TimelineFormatError(`${what} is not a latitude and longitude`);
  return [lat, lng];
}

/** A number written as a number or a string; undefined when left out. */
function optionalNumber(value: unknown, what: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(number)) throw new TimelineFormatError(`${what} is not a number`);
  return number;
}

/** A probability, 0 to 1; undefined when left out. */
function share(value: unknown, what: string): number | undefined {
  const number = optionalNumber(value, what);
  if (number !== undefined && !(number >= 0 && number <= 1)) throw new TimelineFormatError(`${what} is not from 0 to 1`);
  return number;
}

/** A non-empty string, else undefined. */
const word = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);
