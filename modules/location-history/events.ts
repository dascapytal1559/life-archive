// The location history's own kinds of event (module.ts's `connectors`, its `kinds`; sdk/server.ts's ModuleConnectors):
// what its connector writes (connectors/google-timeline-export) and its writer reads (server/apply.ts). One export file
// is a `location-snapshot`, written first, then each of its records: a `location-visit`, a `location-trip` or a
// `location-path`, each naming its export by the file's SHA-256. Each kind has its check, which the host runs on every
// event of it, naming the field wrong and never quoting its value (a coordinate is never said in a refusal or a log).
// Imported by the connector's process and the server half alike.

import { contentFree, count, optional, text, time, type EventCheck } from "life-archive/sdk/server.ts";
import type { LatLng } from "./wire.ts";

export const SNAPSHOT = "location-snapshot";
export const VISIT = "location-visit";
export const TRIP = "location-trip";
export const PATH = "location-path";

/** One export file, as read whole and checked before any of its records is written: its content's hash and what it holds. */
export interface SnapshotEvent {
  kind: typeof SNAPSHOT;
  /** The file's SHA-256, in hex: the export's identity, so the same file is kept once however often it is imported. */
  sha256: string;
  /** Its records of each kind, and the entries of a kind it does not read (counted, never guessed at). */
  visits: number;
  trips: number;
  paths: number;
  points: number;
  skipped: number;
  /** Its earliest record's start and its latest record's end, ms. */
  firstAt: number;
  lastAt: number;
}

/** What every record carries: its export, and when it ran, in ms and as the export wrote it (its own offset kept). */
interface Timed {
  snapshot: string;
  startAt: number;
  endAt: number;
  start: string;
  end: string;
}

/** A visit Google inferred: the place it picked (its id, its name and address when given, its semantic type) and how sure. */
export interface VisitEvent extends Timed {
  kind: typeof VISIT;
  place: LatLng;
  placeId?: string;
  name?: string;
  address?: string;
  semantic?: string;
  level?: number;
  probability?: number;
  placeProbability?: number;
}

/** A trip Google inferred: its two ends, its distance, the mode it picked and how sure. */
export interface TripEvent extends Timed {
  kind: typeof TRIP;
  from: LatLng;
  to: LatLng;
  meters?: number;
  mode?: string;
  probability?: number;
  modeProbability?: number;
}

/** A stretch of path points: each [minutes after the start, latitude, longitude], as the export keeps them. */
export interface PathEvent extends Timed {
  kind: typeof PATH;
  points: Array<[minutes: number, lat: number, lng: number]>;
}

export type LocationEvent = SnapshotEvent | VisitEvent | TripEvent | PathEvent;
export type LocationRecord = VisitEvent | TripEvent | PathEvent;

const SHA256 = /^[0-9a-f]{64}$/;
/** A timestamp as the export writes one: a date, a time and its offset (or Z). */
export const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

const isLatLng = (value: unknown): value is LatLng =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number" && Math.abs(value[0]) <= 90 && Math.abs(value[1]) <= 180;

function hash(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "string" && SHA256.test(e[key]) ? null : `${key} must be a SHA-256 in hex`;
}
function stamp(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "string" && STAMP.test(e[key]) ? null : `${key} must be a timestamp with its offset`;
}
function latLng(e: Record<string, unknown>, key: string): string | null {
  return isLatLng(e[key]) ? null : `${key} must be a latitude and a longitude in degrees`;
}
function share(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "number" && e[key] >= 0 && e[key] <= 1 ? null : `${key} must be a number from 0 to 1`;
}
function length(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "number" && Number.isFinite(e[key]) && e[key] >= 0 ? null : `${key} must be a length in metres`;
}
function ordered(e: Record<string, unknown>): string | null {
  return (e.endAt as number) < (e.startAt as number) ? "endAt must not be before startAt" : null;
}
function timed(e: Record<string, unknown>): string | null {
  return contentFree(e) ?? hash(e, "snapshot") ?? time(e, "startAt") ?? time(e, "endAt") ?? stamp(e, "start") ?? stamp(e, "end") ?? ordered(e);
}
function points(e: Record<string, unknown>, key: string): string | null {
  const value = e[key];
  const span = ((e.endAt as number) - (e.startAt as number)) / 60_000;
  return Array.isArray(value) &&
    value.length > 0 &&
    value.every((p) => Array.isArray(p) && p.length === 3 && Number.isSafeInteger(p[0]) && p[0] >= 0 && p[0] <= span && isLatLng([p[1], p[2]]))
    ? null
    : `${key} must be a list of [minutes within the stretch, latitude, longitude]`;
}

/** Each kind's check: what is wrong with the event as the connector wrote it, naming fields and never quoting a value, or null. */
export const LOCATION_KINDS: { readonly [K in LocationEvent["kind"]]: EventCheck } = {
  [SNAPSHOT]: (e) =>
    contentFree(e) ?? hash(e, "sha256") ?? count(e, "visits") ?? count(e, "trips") ?? count(e, "paths") ?? count(e, "points") ?? count(e, "skipped") ??
    time(e, "firstAt") ?? time(e, "lastAt") ?? ((e.lastAt as number) < (e.firstAt as number) ? "lastAt must not be before firstAt" : null),
  [VISIT]: (e) =>
    timed(e) ?? latLng(e, "place") ?? optional(e, "placeId", text) ?? optional(e, "name", text) ?? optional(e, "address", text) ?? optional(e, "semantic", text) ??
    optional(e, "level", count) ?? optional(e, "probability", share) ?? optional(e, "placeProbability", share),
  [TRIP]: (e) =>
    timed(e) ?? latLng(e, "from") ?? latLng(e, "to") ?? optional(e, "meters", length) ?? optional(e, "mode", text) ?? optional(e, "probability", share) ??
    optional(e, "modeProbability", share),
  [PATH]: (e) => timed(e) ?? points(e, "points"),
};
