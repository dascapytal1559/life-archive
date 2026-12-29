// Whether a plan on his calendar happened: the captain (4 December 2026): "just because something's on the calendar, it
// doesn't mean I actually go. So when there's multiple data pointing to it, You can be much more sure. For example,
// there will be an event on my calendar that says it's in Cremorne. And my location says that I'm in Cremorne. Then,
// you know, it's very likely that I actually did go."
//
// A plan is never taken to have happened on its own word. It is proposed as likely only when another source agrees, the
// evidence named; with none it stays a plan. Worked out as it is read, never stored, so a source imported later counts.
//
// The rule, its thresholds named below:
//   - Only a plan that can be checked is: one that has ended, that he did not decline, and whose place is found
//     (places.ts: a place taught by name, one the location history names, or one its words were looked up as). Any other
//     stays a plan, saying why.
//   - The window is the plan's time widened by SLACK_MS each side (he arrives early, or leaves late).
//   - His location agrees when either source of his location history (his iPhone's recorder, Google's Timeline) has him
//     within the place's radius, in the window, for at least min(MIN_NEAR_MS, half the plan's length), and never less
//     than LEAST_NEAR_MS (a plan of no length is not taken on one moment): a stretch of moments near it, first to last
//     (range.ts's stretches). Its evidence is each of its stretches near the place in the window, as it was (clipped to
//     the window), so a gap he stepped away for is never counted as being there (the day reconcile's outings.ts reads
//     when he was at the place from them); when he arrived and when he left are the first's first moment and the last's
//     last (times.ts).
//   - His photographs agree when one of his own (not a screenshot, nor saved by an app) was taken in the window within
//     the place's radius.
//   - Likely: either agrees. Elsewhere: neither agrees, his location history covers the whole of the plan (a hole of more
//     than MOST_UNKNOWN_MS inside it, in what both sources recorded, is time not known: a phone that died is no word of
//     where he was), and no stretch near the place reaches into the window: his phone was somewhere else all through.
//     Otherwise it stays a plan (no record over it, records over only part of it, or near only briefly), saying why.
//
// A plan that lasts days (days.ts: all day, or longer than an outing: a trip away) has no time to be anywhere at, so:
//   - its window is its days, whole;
//   - it is likely when one photograph of his was taken in its place on any of them, or one stretch of his location there
//     lasts MIN_NEAR_MS; its place may be an area (a town, a park: a box), never one that holds his home (checks.ts),
//     where he would be whatever his calendar said;
//   - his phone is never said to be elsewhere: he may have gone for an hour the records do not cover.

import { calendarDayOf, timeText } from "life-archive/sdk/server.ts";
import type { NearAnswer, NearStretch, PlacedPhoto } from "../services.ts";
import { daysSpan, lastsDays } from "./days.ts";
import type { Box, FoundPlace } from "./places.ts";
import type { Plan } from "./plans.ts";

/** How far either side of a plan's time evidence still counts: half an hour. */
export const SLACK_MS = 30 * 60_000;
/** How long he must be near the place for his location to agree: twenty minutes, or half the plan when it is shorter. */
export const MIN_NEAR_MS = 20 * 60_000;
/** The least he must be near it, however short the plan: five minutes. */
export const LEAST_NEAR_MS = 5 * 60_000;
/** The longest hole in his location history inside a plan that is still taken as covered (the captain, 9 December 2026); the recorder takes a point every five minutes while he moves. */
export const MOST_UNKNOWN_MS = 15 * 60_000;

/**
 * What became of a plan: he says he went, he says he missed it (his word, words.ts, which wins over the rest), likely
 * to have happened, his phone elsewhere, or still only a plan. The rule here gives the last three alone.
 */
export const VERDICTS = ["went", "missed", "likely", "elsewhere", "plan"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** One piece of a source's agreement (a stretch near the place, or its photographs there): where it came from, from when to when, and in words. */
export interface Evidence {
  source: "recorder" | "google" | "photos";
  from: number;
  to: number;
  /** How many photographs; for location, none. */
  count: number | null;
  words: string;
}

/** A plan as checked. */
export interface Checked {
  plan: Plan;
  place: FoundPlace | null;
  verdict: Verdict;
  /** Why it is still a plan, elsewhere or missed; null when likely or went. */
  why: string | null;
  evidence: Evidence[];
  /** The plan and what agrees, in one line ("calendar: Coffee in Cremorne 3:30–5:30 pm; phone: Cremorne 3:33–5:19 pm"). */
  line: string;
}

/** What could be read of the other sources over the plan's window: null where the module is off or nothing is loaded. */
export interface Sources {
  near: NearAnswer | null;
  photos: readonly PlacedPhoto[] | null;
}

const range = (from: number, to: number) => (from === to ? timeText(from) : `${timeText(from)}–${timeText(to)}`);

const EARTH_M = 6_371_000;
/** The distance between two places, metres (haversine). */
export function metresBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(a));
}

/** How far a point is from the nearest point of a box, in metres (0 inside it). */
export const metresToBox = (point: { readonly lat: number; readonly lng: number }, box: Box): number =>
  metresBetween(point.lat, point.lng, Math.min(Math.max(point.lat, box.south), box.north), Math.min(Math.max(point.lng, box.west), box.east));

/** Whether a point is at `place`: inside its box, or within its radius where it has none. */
export const isAt = (place: Pick<FoundPlace, "lat" | "lng" | "radiusM" | "box">, point: { readonly lat: number; readonly lng: number }): boolean =>
  place.box ? metresToBox(point, place.box) === 0 : metresBetween(point.lat, point.lng, place.lat, place.lng) <= place.radiusM;

/** The plan's own words: "Coffee in Cremorne 3:30–5:30 pm", its place's label where one was found. */
export function planWords(plan: Plan, place: FoundPlace | null): string {
  const what = plan.title || "Untitled";
  const where = place ? ` in ${place.label}` : plan.location ? ` at ${plan.location}` : "";
  return `${what}${where} ${plan.allDay ? "all day" : range(plan.start, plan.end)}`;
}

/** Why a plan cannot be checked at `now`, or null when it can; `looked`, why looking its words up near where he was found no venue, when it was looked for. */
export function uncheckable(plan: Plan, place: FoundPlace | null, now: number, looked: string | null = null): string | null {
  if (plan.end > now) return "it has not ended yet";
  if (plan.answer === "declined") return "he declined it";
  if (!place && looked !== null) return `no place found by its words: ${looked}`;
  if (!place) return plan.location ? `no place is known by its location's words ("${plan.location}"): teach one of them with its coordinates` : "it names no place";
  return null;
}

/** The plan's window: its time, SLACK_MS wider each side; the whole of its days when it lasts days. */
export const windowOf = (plan: Pick<Plan, "start" | "end" | "allDay">): { from: number; to: number } => (lastsDays(plan) ? daysSpan(plan) : { from: plan.start - SLACK_MS, to: plan.end + SLACK_MS });

/** How long a stretch is within the window. */
const within = (stretch: NearStretch, window: { from: number; to: number }) => Math.max(0, Math.min(stretch.last, window.to) - Math.max(stretch.first, window.from));

/** The days of `times` (ms), in words: "2026-12-12", "2026-12-12 to 2026-12-14 (3 days)". */
function onDays(times: readonly number[]): string {
  const days = [...new Set(times.map((at) => calendarDayOf(at)))].sort();
  return days.length === 1 ? days[0]! : `${days[0]} to ${days.at(-1)} (${days.length} days)`;
}

/** Checks a plan that lasts days, found at `place`, against what the other sources say over its days (see the top). */
function checkDays(plan: Plan, place: FoundPlace, sources: Sources, said: string): Checked {
  const window = windowOf(plan);
  const evidence: Evidence[] = [];
  for (const source of ["recorder", "google"] as const) {
    const there = (sources.near?.stretches ?? []).filter((stretch) => stretch.source === source && within(stretch, window) >= MIN_NEAR_MS).sort((a, b) => a.first - b.first);
    if (there.length === 0) continue;
    const from = Math.max(there[0]!.first, window.from);
    const to = Math.min(Math.max(...there.map((stretch) => stretch.last)), window.to);
    const words = onDays(there.flatMap((stretch) => [Math.max(stretch.first, window.from), Math.min(stretch.last, window.to) - 1]));
    evidence.push({ source, from, to, count: null, words: `${source === "recorder" ? "phone" : "Google Timeline"}: ${place.label}, ${words}` });
  }
  const taken = (sources.photos ?? []).filter((photo) => photo.taken >= window.from && photo.taken < window.to && isAt(place, photo));
  if (taken.length > 0) evidence.push({ source: "photos", from: taken[0]!.taken, to: taken.at(-1)!.taken, count: taken.length, words: `photos: ${taken.length} taken there, ${onDays(taken.map((photo) => photo.taken))}` });
  const line = [said, ...evidence.map((one) => one.words)].join("; ");
  if (evidence.length > 0) return { plan, place, verdict: "likely", why: null, evidence, line };
  return { plan, place, verdict: "plan", why: `no photograph of his and no ${MIN_NEAR_MS / 60_000} minutes of his phone in ${place.label} on its days`, evidence, line };
}

/** Whether `covered` (in time order) has him somewhere through all of `plan`: something recorded during it, and no hole inside it longer than MOST_UNKNOWN_MS. */
function coversAll(covered: NearAnswer["covered"], plan: Pick<Plan, "start" | "end">): boolean {
  const during = covered.filter((one) => one.first <= plan.end && one.last >= plan.start);
  let known = plan.start;
  for (const one of during) {
    if (one.first - known > MOST_UNKNOWN_MS) return false;
    known = Math.max(known, one.last);
  }
  return during.length > 0 && plan.end - known <= MOST_UNKNOWN_MS;
}

/** Checks `plan` found at `place`, at `now`, against what the other sources say over its window (see the top); `looked` as uncheckable takes it. */
export function check(plan: Plan, place: FoundPlace | null, sources: Sources, now: number, looked: string | null = null): Checked {
  const said = `calendar: ${planWords(plan, place)}`;
  const not = uncheckable(plan, place, now, looked);
  if (not !== null || !place) return { plan, place, verdict: "plan", why: not, evidence: [], line: said };
  if (lastsDays(plan)) return checkDays(plan, place, sources, said);
  const window = windowOf(plan);
  const need = Math.max(LEAST_NEAR_MS, Math.min(MIN_NEAR_MS, (plan.end - plan.start) / 2));
  const evidence: Evidence[] = [];

  const stretches = sources.near?.stretches ?? [];
  for (const source of ["recorder", "google"] as const) {
    const near = stretches.filter((stretch) => stretch.source === source && within(stretch, window) > 0);
    if (!near.some((stretch) => within(stretch, window) >= need)) continue;
    for (const stretch of [...near].sort((a, b) => a.first - b.first)) {
      const from = Math.max(stretch.first, window.from);
      const to = Math.min(stretch.last, window.to);
      evidence.push({ source, from, to, count: null, words: `${source === "recorder" ? "phone" : "Google Timeline"}: ${place.label} ${range(from, to)}` });
    }
  }

  const there = (sources.photos ?? []).filter((photo) => photo.taken >= window.from && photo.taken < window.to && metresBetween(photo.lat, photo.lng, place.lat, place.lng) <= place.radiusM);
  if (there.length > 0) {
    const from = there[0].taken;
    const to = there[there.length - 1].taken;
    evidence.push({ source: "photos", from, to, count: there.length, words: `photos: ${there.length} taken there ${range(from, to)}` });
  }

  const line = [said, ...evidence.map((one) => one.words)].join("; ");
  if (evidence.length > 0) return { plan, place, verdict: "likely", why: null, evidence, line };

  const covered = sources.near?.covered ?? [];
  const nearInWindow = stretches.some((stretch) => stretch.last >= window.from && stretch.first < window.to);
  if (coversAll(covered, plan) && !nearInWindow) {
    const closest = sources.near?.closestM;
    const why = `his location history has him elsewhere${closest === null || closest === undefined ? "" : `, ${closest >= 1000 ? `${(closest / 1000).toFixed(1)} km` : `${closest} m`} from ${place.label} at the closest`}`;
    return { plan, place, verdict: "elsewhere", why, evidence, line: `${said}; ${why}` };
  }
  const why =
    sources.near === null ? "the location history is off, and no photograph of his was taken there"
    : covered.length === 0 ? "no location record over it, and no photograph of his was taken there"
    : !nearInWindow ? "his location history covers only part of it, and no photograph of his was taken there"
    : `near ${place.label} for less than ${Math.round(need / 60_000)} minutes`;
  return { plan, place, verdict: "plan", why, evidence, line };
}
