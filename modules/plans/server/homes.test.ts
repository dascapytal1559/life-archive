// His home and his work never confirm a plan (homes.ts), over the made-up plans with a made-up evening at home: a drinks
// plan at a made-up pub a street from his home, while he stayed home all evening, is neither placed by his home stay nor
// confirmed by it, nor by a photograph he took at home that evening, and stays a plan saying why, never his phone
// elsewhere; while an evening at a made-up friend's place a block from home, nearer it than his home, confirms a plan
// there and finds its venue.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Stream } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, Clock, Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_PLACES, madeUpMap, madeUpPlace } from "../fixtures/madeUpMap.ts";
import { firstMadeUpDay, MADE_UP_ACCOUNT, stoppedAt, writeMadeUpPlans } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { DayPlans, LocationNear, PhotoPlaces, type NearSpot } from "../services.ts";
import { planRowsOf } from "../settings.ts";
import { PLANS } from "../wire.ts";
import { applyPlans } from "./apply.ts";
import { recheckMarked } from "./checks.ts";
import { PLANS_DATABASE } from "./db.ts";
import { keepChecks } from "./kept.ts";
import { metresBetween } from "./corroborate.ts";
import { dayPlansLayer } from "./dayPlans.ts";
import { awayFrom, homeTimeAt, nearAwayFromHomes } from "./homes.ts";
import { teachPlace } from "./places.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");
const FIRST = firstMadeUpDay(calendarDayOf(NOW));
const CLOCK = Layer.succeed(Clock.Clock, stoppedAt(NOW));

const HOME = { lat: 50.5, lng: 10.5 };
/** The made-up pub, 150 m north of his home. */
const PUB = { lat: 50.5 + 150 / 111_320, lng: 10.5 };
const DRINKS = "Drinks at The Placeholder Arms";
/** The made-up friend's place, 200 m south of his home: within NAMED_RADIUS_M of it, and a block away. */
const FRIENDS = { lat: 50.5 - 200 / 111_320, lng: 10.5 };

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLANS}-homes-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root, NOW);
  const source = (life.module.db!.prepare("SELECT id FROM source").get() as { id: number }).id;
  applyPlans([{ kind: "plans-event", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id: "made-up-drinks", status: "confirmed", title: DRINKS, location: "", start: at("19:00"), end: at("21:00"), allDay: null, answer: "accepted", others: 2, recurring: false, fromGmail: false, free: false, updated: wallClock(FIRST, "08:00") }], life.module.db!, { id: source, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;
const at = (time: string) => wallClock(addDays(FIRST, 9), time);
/** The migration that marks every kept check of `rule` to be checked again once. */
const markingKept = (where: string) => PLANS_DATABASE.migrations.find((migration) => migration.includes(`FROM plan_check WHERE ${where};`))!;
const drinks = () => (db().prepare("SELECT id FROM plan WHERE title = ?").get(DRINKS) as { id: number }).id;

/** A made-up location history: he stays home all evening, 5 pm to 11 pm (or, `atFriends`, at the friend's place), and his home is where Google marked it. */
let atFriends = false;
const evening = () => ({ from: at("17:00"), to: at("23:00"), ...(atFriends ? FRIENDS : HOME) });
const near = (stay: { lat: number; lng: number }, spot: NearSpot) => {
  const metres = metresBetween(stay.lat, stay.lng, spot.lat, spot.lng);
  return metres <= spot.radiusM && (spot.nearerThan === undefined || metres <= metresBetween(stay.lat, stay.lng, spot.nearerThan.lat, spot.nearerThan.lng));
};
const location = Layer.succeed(LocationNear, {
  near: (spot, from, to) =>
    Effect.succeed({
      covered: [{ first: from, last: to }],
      stretches: [evening()].filter((stay) => stay.from < to && stay.to > from && near(stay, spot)).map((stay) => ({ source: "recorder" as const, first: Math.max(stay.from, from), last: Math.min(stay.to, to), before: null, after: null })),
      closestM: 0,
    }),
  named: (name) => Effect.succeed(name === "home" ? { label: "Home", ...HOME, from: "home" as const } : null),
  stays: (from, to) => Effect.succeed([evening()].filter((stay) => stay.from < to && stay.to >= from).map((stay) => ({ source: "recorder" as const, what: "visit" as const, ...stay, name: null }))),
  changes: Stream.empty,
});
const map = madeUpMap([
  ...MADE_UP_PLACES,
  madeUpPlace("node/20", "The Placeholder Arms", { category: "amenity", type: "pub", addressType: "amenity" }, [PUB.lat, PUB.lng], 30),
  madeUpPlace("node/21", "The Placeholder Arms Rooms", { category: "amenity", type: "pub", addressType: "amenity" }, [FRIENDS.lat, FRIENDS.lng], 30),
]);
/** His photographs: one of dinner at home at 7:30 pm, within the pub's radius. */
const photos = Layer.succeed(PhotoPlaces, { canLoad: Effect.succeed(true), between: (from, to) => Effect.succeed([{ taken: at("19:30"), ...HOME, place: null }].filter((photo) => photo.taken >= from && photo.taken < to)) });
const using = <A, E>(use: (plans: DayPlans["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.gen(function* () { return yield* use(yield* DayPlans); }).pipe(Effect.provide(Layer.mergeAll(dayPlansLayer(planRowsOf(db()), life.module.context.calendar, map), location, photos, CLOCK))));

beforeEach(() => {
  atFriends = false;
});

describe("his home and his work", () => {
  it("find no venue: the pub a street from home is not found by his evening in, and the look says why", async () => {
    expect(await using((one) => one.lookUp([{ planId: drinks(), venue: "The Placeholder Arms", why: "its title's venue", words: [] }], "reconcile"))).toEqual({ placed: [], unreached: 0 });
    const how = (db().prepare("SELECT how FROM place_look WHERE plan_id = ?").get(drinks()) as { how: string }).how;
    expect(how).toContain("near where he was only while at home");
  });

  it("are no cut of his time at a place a block away, nearer it than his home: that place confirms a plan there, and is found", async () => {
    atFriends = true;
    teachPlace(db(), { label: "The Placeholder Arms", lat: FRIENDS.lat, lng: FRIENDS.lng, radiusM: 100 }, "made up", NOW);
    const [checked] = (await using((one) => one.checked(at("18:00"), at("22:00")))).filter((plan) => plan.title === DRINKS);
    expect(checked).toMatchObject({ rule: "likely", place: { label: "The Placeholder Arms" } });
  });

  it("are no cut of a spot a block away when looking its venue up: the friend's place is found by his evening there", async () => {
    atFriends = true;
    const placed = await using((one) => one.lookUp([{ planId: drinks(), venue: "The Placeholder Arms", why: "its title's venue", words: [] }], "reconcile"));
    expect(placed.placed).toEqual([expect.objectContaining({ planId: drinks(), label: "The Placeholder Arms Rooms" })]);
  });

  it("never confirm a plan at a place near either: it stays a plan, saying so, never his phone elsewhere", async () => {
    teachPlace(db(), { label: "The Placeholder Arms", lat: PUB.lat, lng: PUB.lng, radiusM: 200 }, "made up", NOW);
    const [checked] = (await using((one) => one.checked(at("18:00"), at("22:00")))).filter((plan) => plan.title === DRINKS);
    expect(checked).toMatchObject({ rule: "plan", place: { label: "The Placeholder Arms" }, why: expect.stringContaining("only while at home, which never confirms a plan") });
    expect(metresBetween(HOME.lat, HOME.lng, PUB.lat, PUB.lng)).toBeLessThan(200);
    expect(checked.evidence).toEqual([]);
  });

  // The captain's approved plan (21 December 2026): "An area that holds home does not count."
  it("never confirm a plan that lasts days in an area that holds his home, which he is in whatever he did", async () => {
    const day = addDays(FIRST, 9);
    const source = (db().prepare("SELECT id FROM source").get() as { id: number }).id;
    applyPlans([{ kind: "plans-event", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id: "made-up-fair", status: "confirmed", title: "Sampletown fair", location: "", start: at("00:00"), end: wallClock(addDays(day, 1), "00:00"), allDay: { startDay: day, endDay: addDays(day, 1) }, answer: "own", others: 0, recurring: false, fromGmail: false, free: true, updated: at("00:00") }], db(), { id: source, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
    teachPlace(db(), { label: "Sampletown", ...HOME, radiusM: 5000 }, "made up", NOW);
    const [fair] = (await using((one) => one.checked(at("06:00"), at("23:00")))).filter((plan) => plan.title === "Sampletown fair");
    expect(fair).toMatchObject({ rule: "plan", why: "Sampletown holds his home, so being in it says nothing of this plan", evidence: [] });
  });

  it("take nothing from a stretch near a place that only meets his time at home, and are not said to", async () => {
    const venue = { source: "recorder" as const, first: 100, last: 200, before: null, after: null };
    const home = { label: "Home", ...HOME, from: "home" as const };
    const answer = (stretches: (typeof venue)[]) => ({ covered: [{ first: 0, last: 300 }], stretches, closestM: 0 });
    const near = (atHome: (typeof venue)[]): LocationNear["Service"] => ({
      near: (spot) => Effect.succeed(answer(spot.lat === HOME.lat && spot.lng === HOME.lng ? atHome : [venue])),
      named: () => Effect.succeed(null),
      stays: () => Effect.succeed([]),
      changes: Stream.empty,
    });
    const spot = { ...PUB, radiusM: 200 };
    expect(await Effect.runPromise(nearAwayFromHomes(near([{ ...venue, first: 0, last: 100 }]), [home], spot, 0, 300))).toEqual({ near: answer([venue]), cut: null });
    expect((await Effect.runPromise(nearAwayFromHomes(near([{ ...venue, first: 0, last: 150 }]), [home], spot, 0, 300))).cut).toEqual(home);
  });

  it("never leave a plan confirmed by them before they were cut: every kept confirmation is checked again once", async () => {
    teachPlace(db(), { label: "The Placeholder Arms", lat: PUB.lat, lng: PUB.lng, radiusM: 200 }, "made up", NOW);
    // The drinks as an older rule kept them: confirmed by his evening at home.
    keepChecks(db(), [{ planId: drinks(), rule: "likely", why: null, place: "The Placeholder Arms", evidence: [{ source: "recorder", from: at("19:00"), to: at("21:00"), count: null, words: "phone: The Placeholder Arms" }], checkedAt: NOW }]);
    const confirmed = db().prepare("SELECT plan_id AS id FROM plan_check WHERE rule = 'likely' ORDER BY plan_id").all();
    expect(confirmed).toContainEqual({ id: drinks() });
    db().exec(markingKept("rule = 'likely'"));
    expect(db().prepare("SELECT plan_id AS id FROM plan_recheck ORDER BY plan_id").all()).toEqual(confirmed);
    const rechecked = await Effect.runPromise(recheckMarked(planRowsOf(db()), life.module.context.calendar).pipe(Effect.provide(Layer.merge(location, CLOCK))));
    expect(rechecked).toBe(confirmed.length);
    expect(db().prepare("SELECT rule FROM plan_check WHERE plan_id = ?").get(drinks())).toEqual({ rule: "plan" });
    expect(db().prepare("SELECT count(*) AS n FROM plan_recheck").get()).toEqual({ n: 0 });
  });

  it.each([
    { rule: "plan" as const, why: "his location has him near The Placeholder Arms only while at home, which never confirms a plan" },
    { rule: "elsewhere" as const, why: "his phone was elsewhere" },
  ])("never leave a check kept by a cut since narrowed ($rule): every kept check it can change is checked again once", async ({ rule, why }) => {
    atFriends = true;
    teachPlace(db(), { label: "The Placeholder Arms", lat: FRIENDS.lat, lng: FRIENDS.lng, radiusM: 100 }, "made up", NOW);
    // The drinks as the broader cut kept them: his evening at the friend's place, a block from home, taken for time at home.
    keepChecks(db(), [{ planId: drinks(), rule, why, place: "The Placeholder Arms", evidence: [], checkedAt: NOW }]);
    const plans = db().prepare("SELECT plan_id AS id FROM plan_check WHERE rule IN ('plan', 'elsewhere') ORDER BY plan_id").all();
    expect(plans).toContainEqual({ id: drinks() });
    db().exec(markingKept("rule IN ('plan', 'elsewhere')"));
    expect(db().prepare("SELECT plan_id AS id FROM plan_recheck ORDER BY plan_id").all()).toEqual(plans);
    const rechecked = await Effect.runPromise(recheckMarked(planRowsOf(db()), life.module.context.calendar).pipe(Effect.provide(Layer.merge(location, CLOCK))));
    expect(rechecked).toBe(plans.length);
    expect(db().prepare("SELECT rule FROM plan_check WHERE plan_id = ?").get(drinks())).toEqual({ rule: "likely" });
    expect(db().prepare("SELECT count(*) AS n FROM plan_recheck").get()).toEqual({ n: 0 });
  });

  it("hold a point as his time there (a photograph's, a spot's) only when it is no farther from home than from the plan's place", () => {
    const homes = [{ label: "Home", ...HOME, from: "home" as const }];
    const metresTo = (point: { lat: number; lng: number }, place: { lat: number; lng: number }) => metresBetween(point.lat, point.lng, place.lat, place.lng);
    // A photograph of dinner at home, with the pub a street away the plan's place: home time.
    expect(homeTimeAt(homes, HOME.lat, HOME.lng, metresTo(HOME, PUB))).toMatchObject({ label: "Home" });
    // One taken at the friend's place a block from home, the plan's place: not.
    expect(homeTimeAt(homes, FRIENDS.lat, FRIENDS.lng, metresTo(FRIENDS, FRIENDS))).toBeNull();
  });

  it("are cut from a stretch near a place, leaving the moments away from them", () => {
    const stretch = { source: "recorder" as const, first: 0, last: 100, before: null, after: null };
    expect(awayFrom([stretch], [{ ...stretch, first: 20, last: 40 }])).toEqual([{ ...stretch, last: 20, after: 20 }, { ...stretch, first: 40, before: 40 }]);
    expect(awayFrom([stretch], [{ ...stretch, source: "google", first: 0, last: 100 }])).toEqual([stretch]);
    expect(awayFrom([stretch], [{ ...stretch, first: -10, last: 200 }])).toEqual([]);
  });
});
