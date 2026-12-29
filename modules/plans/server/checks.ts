// The plans checked against the other sources (corroborate.ts's rule), at the Effect edge where the services are asked
// for: each plan's place (places.ts: a taught one, else the location history's name for its location's first part, else
// the venue its words were looked up as near where he was, spots.ts),
// then the location history and his photographs over its window. A source whose module is off says nothing; its absence
// is said in the plan's `why`. His word on a plan (words.ts) wins over what they say, and with them says when it ran
// (times.ts).
//
// Each check is kept (kept.ts) and a plan whose check says something new is pushed into the calendar, so its row shows
// where it stands (standing.ts): checkAndKeep, for a span (the day reconcile, plans_to_confirm), and recheckNaming, for
// every plan that names a place just taught, so a place taught today confirms the plans there years ago.

import type { DatabaseSync } from "node:sqlite";
import { Clock, Effect, Option, PHOTOS_WAIT_MS, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { LocationNear, PhotoPlaces } from "../services.ts";
import { check, metresBetween, planWords, uncheckable, windowOf, type Checked } from "./corroborate.ts";
import { lastsDays } from "./days.ts";
import { holdsHome, homeAndWork, homeTimeAt, nearAwayFromHomes } from "./homes.ts";
import { keepChecks, keptOf } from "./kept.ts";
import { firstPart, NAMED_RADIUS_M, names, taughtPlaceOf, taughtPlaces, type FoundPlace } from "./places.ts";
import { planNumbered, plansBetween, plansOn, rowsOf, type Plan, type PlanRows } from "./plans.ts";
import { ranOf, type Ran } from "./times.ts";
import { heard, hisWordsOn, wordsOn, wordsStamp, type SettledWord, type WouldSay } from "./words.ts";

/** A plan as checked, with his word on it, what the rule said and why before his word (`rule`, `ruleWhy`), and when it ran (times.ts). */
export type HeardCheck = Checked & { word: SettledWord | null; rule: Checked["verdict"]; ruleWhy: Checked["why"]; ran: Ran };

/** The rules a venue is looked for by now (spots.ts, venues.ts), raised when they find what they did not: 1, the open places list first, and an area for a plan that lasts days (21 December 2026). */
export const LOOK_RULES = 1;

/**
 * Whether a look for `plan`'s venue (`look`, its place_look row) still stands: while its title and location read as
 * then, and, for one that found no venue, his words on it too (`said`, their wordsStamp) and the rules it was made by, so
 * words he says of it later are looked up, and so is it all when the rules change. A venue found stands whatever he says of it after.
 */
export const lookStands = (look: { title: string; location: string; label: string | null; said: string; rules: number }, plan: Pick<Plan, "title" | "location">, said: string): boolean =>
  look.title === plan.title && look.location === plan.location && (look.label !== null || (look.said === said && look.rules === LOOK_RULES));

/** What `plan`'s words were looked up as near where he was (spots.ts), while that look stands (lookStands): the venue found, or why none; null when never looked for. */
export function lookOf(db: DatabaseSync, plan: Pick<Plan, "id" | "title" | "location">): { found: FoundPlace | null; how: string } | null {
  const row = db.prepare("SELECT title, location, said, rules, label, lat, lng, radius_m AS radiusM, south, north, west, east, how FROM place_look WHERE plan_id = ?").get(plan.id) as
    | { title: string; location: string; said: string; rules: number; label: string | null; lat: number | null; lng: number | null; radiusM: number | null; south: number | null; north: number | null; west: number | null; east: number | null; how: string }
    | undefined;
  if (row === undefined || !lookStands(row, plan, wordsStamp(hisWordsOn(db, [plan.id]).get(plan.id) ?? []))) return null;
  if (row.label === null || row.lat === null || row.lng === null || row.radiusM === null) return { found: null, how: row.how };
  const { south, north, west, east } = row;
  const box = south === null || north === null || west === null || east === null ? {} : { box: { south, north, west, east } };
  return { found: { label: row.label, lat: row.lat, lng: row.lng, radiusM: row.radiusM, ...box, from: "looked-up" as const, how: row.how }, how: row.how };
}

/** Where `plan` is (places.ts): a taught place it names, else the location history's for its location's first part, else the venue its words were looked up as; null for none. */
export const placeOf = (db: DatabaseSync, plan: Plan): Effect.Effect<FoundPlace | null> =>
  Effect.gen(function* () {
    const location = Option.getOrNull(yield* Effect.serviceOption(LocationNear));
    const taught = taughtPlaceOf(taughtPlaces(db), plan);
    if (taught) return taught;
    const words = firstPart(plan.location);
    const named = location && words ? yield* location.named(words, plan.end) : null;
    if (named) return { label: named.label, lat: named.lat, lng: named.lng, radiusM: NAMED_RADIUS_M, from: named.from, how: `${named.from === "google-place" ? "a place Google named a visit" : `his ${named.from} as Google marked it`}, by its location's first words ("${words}")` };
    return lookOf(db, plan)?.found ?? null;
  });

/** Each of `plans` checked at `now`, with his word on it where he gave one (words.ts; as it would be with `would`) and when it ran (times.ts), in their order. */
export const checkedPlans = (db: DatabaseSync, plans: readonly Plan[], now: number, would?: WouldSay): Effect.Effect<HeardCheck[]> =>
  Effect.gen(function* () {
    const location = Option.getOrNull(yield* Effect.serviceOption(LocationNear));
    const photos = Option.getOrNull(yield* Effect.serviceOption(PhotoPlaces));
    const words = wordsOn(db, plans.map((plan) => plan.id), would);
    const checked = yield* Effect.forEach(plans, (plan) =>
      Effect.gen(function* () {
        const place = yield* placeOf(db, plan);
        if (uncheckable(plan, place, now) !== null || !place) return check(plan, place, { near: null, photos: null }, now, lookOf(db, plan)?.how ?? null);
        const window = windowOf(plan);
        // His time at home or at work is no evidence (homes.ts): cut from his stretches near its place, and his photographs there.
        const homes = yield* homeAndWork(location, plan.end);
        if (lastsDays(plan) && holdsHome(place, homes) !== null) return { ...check(plan, place, { near: null, photos: null }, now), why: `${place.label} holds his home, so being in it says nothing of this plan` };
        const near = location ? yield* nearAwayFromHomes(location, homes, place, window.from, window.to) : null;
        const taken = photos ? (yield* photos.between(window.from, window.to))?.filter((photo) => homeTimeAt(homes, photo.lat, photo.lng, place.box ? Number.POSITIVE_INFINITY : metresBetween(photo.lat, photo.lng, place.lat, place.lng)) === null) ?? null : null;
        const checked = check(plan, place, { near: near?.near ?? null, photos: taken }, now);
        const cut = near?.cut ?? null;
        if (cut === null || checked.verdict === "likely") return checked;
        // Near its place only while at home or at work: it stays a plan, never his phone elsewhere.
        const why = `his location has him near ${place.label} only while at ${cut.from === "home" ? "home" : "work"}, which never confirms a plan${checked.verdict === "plan" && checked.why !== null && checked.why.startsWith("near ") ? `; away from it, ${checked.why}` : ""}`;
        return { ...checked, verdict: "plan" as const, why, line: `calendar: ${planWords(plan, place)}` };
      }),
    );
    return checked.map((one) => {
      const withWord = heard(one, words.get(one.plan.id) ?? null);
      return { ...withWord, ran: ranOf(one.plan, withWord.word, one.evidence) };
    });
  });

/** The plans on the archive days [from, to) reaches (plans.ts's plansOn), each checked at `now`, with his word on it where he gave one (words.ts; as it would be with `would`), by start. */
export const checkedBetween = (db: DatabaseSync, from: number, to: number, now: number, would?: WouldSay): Effect.Effect<HeardCheck[]> =>
  checkedPlans(db, plansOn(db, from, to), now, would);

/** Keeps each of `checked` (kept.ts) and pushes into `calendar` each plan whose check says something new. */
export function keep(rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, checked: readonly HeardCheck[], now: number): void {
  const changed = keepChecks(rows.db, checked.map((one) => keptOf(one, now)));
  if (changed.length > 0) calendar.push(rowsOf(rows, changed));
}

/** The plans on the archive days [from, to) reaches, checked now (checkedBetween), each check kept and its row pushed when it says something new. */
export const checkAndKeep = (rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, from: number, to: number): Effect.Effect<HeardCheck[]> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const checked = yield* checkedBetween(rows.db, from, to, now);
    keep(rows, calendar, checked, now);
    return checked;
  });

/** Every plan whose location or title names `label` (as places.ts finds a taught place), checked now, kept and pushed; how many. */
export const recheckNaming = (rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, label: string): Effect.Effect<number> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const naming = plansBetween(rows.db, Number.MIN_SAFE_INTEGER, now).filter((plan) => plan.end <= now && (names(plan.location, label) || names(plan.title, label)));
    const checked = yield* checkedPlans(rows.db, naming, now);
    keep(rows, calendar, checked, now);
    return checked.length;
  });

/** How long the module's work waits before asking recheckMarked again while his photographs are still to come, in ms. */
export const RECHECK_WAIT_MS = 60_000;

/**
 * The plans marked to be checked again, checked once his photographs have come (recheckMarked): asked again each
 * RECHECK_WAIT_MS, at most the SDK's PHOTOS_WAIT_MS (the wait the day reconcile gives them too), the wait and its end
 * said by `log`. How many were marked; null when his photographs did not come by then, every mark kept for the next
 * start.
 */
export const recheckWhenPhotos = (rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, log: (line: string) => void): Effect.Effect<number | null> =>
  Effect.gen(function* () {
    const first = yield* recheckMarked(rows, calendar);
    if (first !== null) return first;
    const minutes = PHOTOS_WAIT_MS / 60_000;
    log(`the plans marked to be checked again wait for his photos to be loaded, at most ${minutes} minutes`);
    const until = (yield* Clock.currentTimeMillis) + PHOTOS_WAIT_MS;
    while ((yield* Clock.currentTimeMillis) < until) {
      yield* Effect.sleep(RECHECK_WAIT_MS);
      const rechecked = yield* recheckMarked(rows, calendar);
      if (rechecked !== null) return rechecked;
    }
    log(`his photos were not loaded within ${minutes} minutes: the plans marked to be checked again stay marked, checked as the server next starts`);
    return null;
  });

/**
 * The plans marked to be checked again (db.ts's plan_recheck: those whose kept check rested on a place since
 * forgotten, or on a rule since changed), checked now, each check kept and its row pushed, and unmarked: how many were marked. Null, with nothing
 * checked and the marks kept, while his photographs are still to come (the photos module on, a library loadable here
 * and none loaded yet), as a check without them keeps a verdict they could change.
 */
export const recheckMarked = (rows: PlanRows, calendar: Pick<ModuleCalendar, "push">): Effect.Effect<number | null> =>
  Effect.gen(function* () {
    const ids = (rows.db.prepare("SELECT plan_id AS id FROM plan_recheck ORDER BY plan_id").all() as Array<{ id: number }>).map(({ id }) => id);
    if (ids.length === 0) return 0;
    const photos = Option.getOrNull(yield* Effect.serviceOption(PhotoPlaces));
    if (photos && (yield* photos.between(0, 0)) === null && (yield* photos.canLoad)) return null;
    const now = yield* Clock.currentTimeMillis;
    const plans = ids.map((id) => planNumbered(rows.db, id)).filter((plan): plan is NonNullable<typeof plan> => plan !== null && !plan.gone);
    keep(rows, calendar, yield* checkedPlans(rows.db, plans, now), now);
    rows.db.prepare("DELETE FROM plan_recheck WHERE plan_id IN (SELECT value FROM json_each(?))").run(JSON.stringify(ids));
    return ids.length;
  });
