// The places a plan's words are found by (db.ts's place), taught once by name by him, or by an agent on his word, that
// knows its coordinates (the plans_place_teach tool): taught once, every plan that names it is found from then on.
//
// A plan's place (checks.ts's placeOf) is, in order:
//   1. the taught place whose name its location names, as whole words in any case ("Sampletown" in "Cafe, 12 Sample Street,
//      Sampletown"), the longest name when several do (a taught street address before its suburb); else the same in
//      its title, when its location says none of them ("Coffee in Cremorne");
//   2. failing that, its location's first part (up to the first comma) as the location history knows a place by name:
//      home, work, or a place Google named a visit (the LocationNear service), within NAMED_RADIUS_M;
//   3. failing that, the venue its words were looked up as near where he was through it, for that plan alone (spots.ts,
//      venues.ts: in the open places list kept on the Mac, then on a map, by a few of its words and a coarse area, never
//      anything else of his), kept with how; an area only for a plan that lasts days.

import type { DatabaseSync } from "node:sqlite";
import type { NamedSpot } from "../services.ts";

/** How near counts for a place the location history named (a building, home or work), in metres: its own default. */
export const NAMED_RADIUS_M = 250;
/** How near counts for a taught place when the teacher does not say, in metres. */
export const TAUGHT_RADIUS_M = 250;

/** A place taught by name. */
export interface TaughtPlace {
  /** As it was taught ("Cremorne"); matched in any case. */
  label: string;
  lat: number;
  lng: number;
  radiusM: number;
  taughtAt: number;
  taughtBy: string;
}

/** A box on the map, in degrees. */
export interface Box {
  readonly south: number;
  readonly north: number;
  readonly west: number;
  readonly east: number;
}

/** Where a plan is, and how it was found. */
export interface FoundPlace {
  label: string;
  lat: number;
  lng: number;
  radiusM: number;
  /** The box it fills when it is an area (a town, a park), which being in it is measured by; none for a spot. */
  box?: Box;
  /** A place taught by name (found in the plan's location or title), the location history's, or the venue its words were looked up as near where he was. */
  from: "taught-location" | "taught-title" | NamedSpot["from"] | "looked-up";
  /** How it was found, in a line: the evidence a day review shows. */
  how: string;
}

/** Teaches place `label` at `lat`, `lng`, near within `radiusM`, in place of any taught by that name before. */
export function teachPlace(db: DatabaseSync, place: { label: string; lat: number; lng: number; radiusM?: number }, by: string, now: number): TaughtPlace {
  const label = place.label.trim();
  const radiusM = Math.round(place.radiusM ?? TAUGHT_RADIUS_M);
  db.prepare(
    `INSERT INTO place (name, label, lat, lng, radius_m, taught_at, taught_by) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (name) DO UPDATE SET label = excluded.label, lat = excluded.lat, lng = excluded.lng, radius_m = excluded.radius_m, taught_at = excluded.taught_at, taught_by = excluded.taught_by`,
  ).run(label.toLowerCase(), label, place.lat, place.lng, radiusM, now, by);
  return { label, lat: place.lat, lng: place.lng, radiusM, taughtAt: now, taughtBy: by };
}

/** Forgets the place taught as `label`; whether there was one. */
export const forgetPlace = (db: DatabaseSync, label: string): boolean => Number(db.prepare("DELETE FROM place WHERE name = ?").run(label.trim().toLowerCase()).changes) > 0;

/** Every place taught, by name. */
export const taughtPlaces = (db: DatabaseSync): TaughtPlace[] =>
  db.prepare("SELECT label, lat, lng, radius_m AS radiusM, taught_at AS taughtAt, taught_by AS taughtBy FROM place ORDER BY name").all() as unknown as TaughtPlace[];

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `words` names `name` as whole words, in any case. */
export const names = (words: string, name: string): boolean => new RegExp(`(^|[^\\p{L}\\p{N}])${escaped(name)}($|[^\\p{L}\\p{N}])`, "iu").test(words);

/** The taught place `words` names (the longest name of those it names), or null. */
export function taughtIn(places: readonly TaughtPlace[], words: string): TaughtPlace | null {
  if (!words.trim()) return null;
  return places.filter((place) => names(words, place.label)).sort((a, b) => b.label.length - a.label.length)[0] ?? null;
}

/** A plan's location's first part, as a place is named before its address ("Market hall, Sample Street, …" names "Market hall"). */
export const firstPart = (location: string): string => location.split(/[,\n]/)[0].trim();

/** Where a plan is by its taught places (see the top), or null; the location history's names are asked by the caller. */
export function taughtPlaceOf(places: readonly TaughtPlace[], plan: { title: string; location: string }): FoundPlace | null {
  const inLocation = taughtIn(places, plan.location);
  const found = inLocation ?? taughtIn(places, plan.title);
  if (!found) return null;
  return { label: found.label, lat: found.lat, lng: found.lng, radiusM: found.radiusM, from: inLocation ? "taught-location" : "taught-title", how: `taught as "${found.label}" by ${found.taughtBy}, named in its ${inLocation ? "location" : "title"}` };
}
