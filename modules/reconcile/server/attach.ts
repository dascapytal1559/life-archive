// His photos that are no meal's, attached to what he was doing when he took them (run.ts): a workout he took them
// during (exercise.ts: his word of 1 December 2026), else a plan they were taken during as it ran (the plans module's
// times: his word's, else his location's, else as planned) at its place (within its place's radius: the plans rule's
// photo test), else a hangout or a call they were taken during. Only his own
// photographs (not a screenshot, nor what a chat or social app saved: their place and time are not his), each to one
// event, and never one he took out of an event of that kind. Plain rules over times and places; nothing here sees a
// picture.

import type { CalendarRow } from "life-archive/sdk/server.ts";
import type { CheckedPlan, DayPhoto, ExerciseSession } from "../services.ts";
import type { EventKind } from "../wire.ts";
import { duringWorkouts } from "./exercise.ts";
import type { NewLink } from "./meals.ts";

/** The distance between two points on the Earth, in metres. */
export function metresApart(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** What the photos may be attached to. */
export interface AttachTo {
  readonly sessions: readonly ExerciseSession[];
  readonly plans: readonly CheckedPlan[];
  /** His hangouts and calls of the day, as the calendar holds them. */
  readonly spans: readonly CalendarRow[];
}

/** The links of `photos` (none a meal's, none in an event already) to what they were taken during, each to one event; `keptOut` the photos he took out of each kind. */
export function attach(day: string, photos: readonly DayPhoto[], to: AttachTo, keptOut: (kind: EventKind) => ReadonlySet<string>): NewLink[] {
  const links: NewLink[] = [];
  const free = (kind: EventKind) => photos.filter((photo) => photo.own && !keptOut(kind).has(photo.id) && !links.some((link) => link.uuid === photo.id));
  for (const one of duringWorkouts(free("exercise").map((photo) => ({ uuid: photo.id, taken: photo.taken })), to.sessions)) {
    links.push({ uuid: one.uuid, kind: "exercise", entry: one.entry, day, taken: one.taken, how: "during" });
  }
  for (const photo of free("plan")) {
    const plan = to.plans.find((one) => one.place !== null && photo.lat !== null && photo.lng !== null && photo.taken >= one.start && photo.taken <= one.end && metresApart({ lat: photo.lat, lng: photo.lng }, one.place) <= one.place.radiusM);
    if (plan) links.push({ uuid: photo.id, kind: "plan", entry: plan.key, day, taken: photo.taken, how: "inside" });
  }
  for (const kind of ["hangout", "call"] as const) {
    for (const photo of free(kind)) {
      const row = to.spans.find((one) => one.kind === kind && one.atEnd !== null && photo.taken >= one.at && photo.taken <= one.atEnd);
      if (row) links.push({ uuid: photo.id, kind, entry: { module: row.module, origin: row.origin, nativeId: row.nativeId }, day, taken: photo.taken, how: "inside" });
    }
  }
  return links;
}
