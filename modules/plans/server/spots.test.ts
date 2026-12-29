// A plan placed by its words near where he was (spots.ts, through dayPlans.ts's DayPlans), over the made-up plans and
// a made-up map: the Lampworks case (an evening plan with no address, his phone's stay at the venue) found by the words
// named for it, placing that plan alone, nothing taught, checked again at once with the evidence kept, and asked once;
// a suburb's name never a venue, the plan kept as looked for with why; words its plan does not say finding nothing; a
// plan placed since left alone, and one gone since passed over; the map unreachable leaving the plan to be asked again; the lookup off; and a part of another event kept through a change that moves nothing and unmade once Google moves the plan.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Stream } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, Clock, dayStart, Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_PLACES, madeUpMap, madeUpPlace } from "../fixtures/madeUpMap.ts";
import { firstMadeUpDay, MADE_UP_ACCOUNT, stoppedAt, writeMadeUpPlans } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { DayPlans, LocationNear, PlacesByName, type ListedPlace } from "../services.ts";
import { planRowsOf } from "../settings.ts";
import { PLANS } from "../wire.ts";
import { applyPlans } from "./apply.ts";
import { dayPlansLayer } from "./dayPlans.ts";
import { LookupFailed, type PlaceMap } from "./lookup.ts";
import { keepParts, partsOn } from "./parts.ts";
import { metresBetween } from "./corroborate.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");
const FIRST = firstMadeUpDay(calendarDayOf(NOW));
const CLOCK = Layer.succeed(Clock.Clock, stoppedAt(NOW));

const MARKET = { lat: 50.4876, lng: 10.5193 };
const LAMPWORKS = { lat: 50.525, lng: 10.48 };
const LANTERNS = "Lampworks Winter Lanterns";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  lanternsAt = LAMPWORKS;
  root = await mkdtemp(join(tmpdir(), `${PLANS}-spots-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root, NOW);
  // The lanterns, from a calendar shared with him: a title and no address.
  const day9 = addDays(FIRST, 9);
  const source = (life.module.db!.prepare("SELECT id FROM source").get() as { id: number }).id;
  applyPlans([{ kind: "plans-event", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id: "made-up-lanterns", status: "confirmed", title: LANTERNS, location: "", start: wallClock(day9, "18:00"), end: wallClock(day9, "20:30"), allDay: null, answer: "accepted", others: 3, recurring: false, fromGmail: false, free: false, updated: wallClock(FIRST, "08:00") }], life.module.db!, { id: source, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;
const idOf = (title: string) => (db().prepare("SELECT id FROM plan WHERE title = ?").get(title) as { id: number }).id;
const row = (title: string) => life.archive.calendar.sink.rowsOf(PLANS).find((one) => one.facts.title === title)!;
const span = () => ({ from: dayStart(addDays(FIRST, 8)), to: dayStart(addDays(FIRST, 10)) });
const at = (time: string) => wallClock(addDays(FIRST, 9), time);

/** A made-up location history that names no place, with his phone at the market hall through the groceries and at the lampworks through the lanterns. */
let lanternsAt = LAMPWORKS;
const stays = () => [
  { from: at("09:22"), to: at("10:38"), ...MARKET },
  { from: at("18:10"), to: at("20:40"), ...lanternsAt },
];
const location = Layer.succeed(LocationNear, {
  near: (spot, from, to) =>
    Effect.succeed({
      covered: [{ first: from, last: to }],
      stretches: stays().filter((stay) => stay.from < to && stay.to > from && metresBetween(stay.lat, stay.lng, spot.lat, spot.lng) <= spot.radiusM).map((stay) => ({ source: "recorder" as const, first: stay.from, last: stay.to, before: null, after: null })),
      closestM: 20,
    }),
  named: () => Effect.succeed(null),
  stays: (from, to) => Effect.succeed(stays().filter((stay) => stay.from < to && stay.to >= from).map((stay) => ({ source: "recorder" as const, what: "visit" as const, ...stay, name: null }))),
  changes: Stream.empty,
});

/** The made-up town's map, the lampworks on it, counting what it is asked; failing while `down`. */
const mapOf = () => {
  const state = { asked: 0, down: false };
  const made = madeUpMap([...MADE_UP_PLACES, madeUpPlace("way/10", "Sampletown Lampworks", { category: "leisure", type: "park", addressType: "park" }, [LAMPWORKS.lat, LAMPWORKS.lng], 240)]);
  const map: PlaceMap = { name: made.name, search: (words, area) => Effect.suspend(() => (state.asked++, state.down ? Effect.fail(new LookupFailed({ message: "could not reach the map" })) : made.search(words, area))), anywhere: made.anywhere };
  return { map, state };
};
const using = <A, E>(map: PlaceMap | null, use: (plans: DayPlans["Service"]) => Effect.Effect<A, E>, listed: readonly ListedPlace[] = []) =>
  Effect.runPromise(Effect.gen(function* () { return yield* use(yield* DayPlans); }).pipe(Effect.provide(Layer.mergeAll(dayPlansLayer(planRowsOf(db()), life.module.context.calendar, map), location, CLOCK, Layer.succeed(PlacesByName, { near: () => Effect.succeed(listed) })))));
const look = () => db().prepare("SELECT plan_id AS planId, title, location, words, label, radius_m AS radiusM, how, looked_by AS lookedBy FROM place_look").all();

describe("the plans to place by their words", () => {
  it("answers those no name places that have a spot of his, with his words: a title alone counts; not one placed, declined or to come", async () => {
    const { map } = mapOf();
    const unplaced = await using(map, (one) => one.unplaced(span().from, span().to));
    expect(unplaced.map((plan) => [plan.title, plan.location, plan.words])).toEqual([["Day off", "", []], ["Groceries", "Market hall, Sample Street, Sampletown", []], [LANTERNS, "", []]]);
  });
});

describe("a plan's venue looked up near where he was", () => {
  it("finds the Lampworks for the lanterns with no address, placing that plan alone, nothing taught, checked at once and asked once", async () => {
    const { map, state } = mapOf();
    const looked = await using(map, (one) => one.lookUp([{ planId: idOf(LANTERNS), venue: "Lampworks", why: "its title's venue", words: [] }], "reconcile"));
    expect(looked).toEqual({ placed: [{ planId: idOf(LANTERNS), label: "Sampletown Lampworks", how: expect.stringMatching(/^looked up "Lampworks" on the made-up map: Sampletown Lampworks \(park\), where he was \(his phone's visit /) }], unreached: 0 });
    expect(state.asked).toBe(1);
    expect(db().prepare("SELECT count(*) AS n FROM place WHERE taught_by = 'reconcile'").get()).toEqual({ n: 0 });
    expect(look()).toEqual([{ planId: idOf(LANTERNS), title: LANTERNS, location: "", words: "Lampworks", label: "Sampletown Lampworks", radiusM: expect.any(Number), how: looked.placed[0]!.how, lookedBy: "reconcile" }]);
    expect(row(LANTERNS).facts).toMatchObject({ standing: "confirmed", sources: "calendar,location" });
    const [lanterns] = (await using(map, (one) => one.checked(at("17:00"), at("19:00")))).filter((plan) => plan.title === LANTERNS);
    expect(lanterns).toMatchObject({ rule: "likely", place: { label: "Sampletown Lampworks", from: "looked-up", how: looked.placed[0]!.how } });
    // Asked once: it is placed now, and no other plan naming the lampworks is placed by it.
    expect((await using(map, (one) => one.unplaced(span().from, span().to))).map((plan) => plan.title)).toEqual(["Day off", "Groceries"]);
  });

  // The captain's approved plan (21 December 2026): a venue is looked up first in the open places list kept on the Mac.
  it("finds it in the open places list kept on this Mac first, the map then asked nothing", async () => {
    const { map, state } = mapOf();
    const listed = [{ id: "made-up-0020", name: "The Lampworks", what: "arts centre", ...LAMPWORKS, exact: false }];
    const looked = await using(map, (one) => one.lookUp([{ planId: idOf(LANTERNS), venue: "Lampworks", why: "its title's venue", words: [] }], "reconcile"), listed);
    expect(looked.placed).toMatchObject([{ label: "The Lampworks", how: expect.stringMatching(/^looked up "Lampworks" on the open places list: The Lampworks/) }]);
    expect(state.asked).toBe(0);
    expect(row(LANTERNS).facts).toMatchObject({ standing: "confirmed", sources: "calendar,location" });
  });

  it("looks for a plan again once his location says he was somewhere else through it, as a late export does, and not while it says the same", async () => {
    const { map } = mapOf();
    const lanterns = async () => (await using(map, (one) => one.unplaced(span().from, span().to))).some((plan) => plan.title === LANTERNS);
    lanternsAt = { lat: 50.7, lng: 10.2 };
    expect((await using(map, (one) => one.lookUp([{ planId: idOf(LANTERNS), venue: "Lampworks", why: "its title's venue", words: [] }], "reconcile"))).placed).toEqual([]);
    expect(await lanterns()).toBe(false);
    lanternsAt = LAMPWORKS;
    expect(await lanterns()).toBe(true);
  });

  it("never takes a suburb for the venue: the plan is kept as looked for, with why, and its check says it", async () => {
    const { map } = mapOf();
    const groceries = idOf("Groceries");
    expect(await using(map, (one) => one.lookUp([{ planId: groceries, venue: "Sampletown", why: "made-up guess", words: [] }], "reconcile"))).toEqual({ placed: [], unreached: 0 });
    expect(look()).toMatchObject([{ planId: groceries, words: "Sampletown", label: null, how: '"Sampletown" names a suburb on the made-up map, not one venue' }]);
    const [checked] = (await using(map, (one) => one.checked(at("09:00"), at("10:00")))).filter((plan) => plan.id === groceries);
    expect(checked).toMatchObject({ rule: "plan", place: null, why: 'no place found by its words: "Sampletown" names a suburb on the made-up map, not one venue' });
    expect(await using(map, (one) => one.unplaced(span().from, span().to))).toMatchObject([{ title: "Day off" }, { title: LANTERNS }]);
  });

  it("finds nothing by words its plan does not say, leaves a plan placed since, and fails for a plan there is none of", async () => {
    const { map, state } = mapOf();
    expect(await using(map, (one) => one.lookUp([{ planId: idOf("Groceries"), venue: "Community Hall", why: "made-up guess", words: [] }, { planId: idOf("Picnic with Ada Sample"), venue: "Sampletown Park", why: "taught already", words: [] }], "reconcile"))).toEqual({ placed: [], unreached: 0 });
    expect(state.asked).toBe(0);
    expect(look()).toMatchObject([{ planId: idOf("Groceries"), words: "", label: null, how: '"Community Hall" is not in its title, its location or his words as whole words' }]);
    expect((await using(map, (one) => Effect.flip(one.lookUp([{ planId: 99_999, venue: "", why: "none", words: [] }], "reconcile")))).message).toMatch(/no plan 99999/);
  });

  it("passes over a plan gone from his calendar since it was named, and still looks up the rest", async () => {
    const { map } = mapOf();
    const groceries = idOf("Groceries");
    const { google_id: id } = db().prepare("SELECT google_id FROM plan WHERE id = ?").get(groceries) as { google_id: string };
    const source = (db().prepare("SELECT id FROM source").get() as { id: number }).id;
    applyPlans([{ kind: "plans-gone", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id }], db(), { id: source, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
    const looked = await using(map, (one) => one.lookUp([{ planId: groceries, venue: "Market hall", why: "its location's venue", words: [] }, { planId: idOf(LANTERNS), venue: "Lampworks", why: "its title's venue", words: [] }], "reconcile"));
    expect(looked).toMatchObject({ placed: [{ planId: idOf(LANTERNS), label: "Sampletown Lampworks" }], unreached: 0 });
    expect(look()).toMatchObject([{ planId: idOf(LANTERNS) }]);
  });

  it("forgets what was looked up for a plan Google moves, so the plan is looked for again over its new window", async () => {
    const { map } = mapOf();
    await using(map, (one) => one.lookUp([{ planId: idOf(LANTERNS), venue: "Lampworks", why: "its title's venue", words: [] }], "reconcile"));
    expect((await using(map, (one) => one.unplaced(span().from, span().to))).map((plan) => plan.title)).toEqual(["Day off", "Groceries"]);
    const source = (db().prepare("SELECT id FROM source").get() as { id: number }).id;
    const moved = { kind: "plans-event" as const, account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id: "made-up-lanterns", status: "confirmed" as const, title: LANTERNS, location: "", start: at("18:30"), end: at("21:00"), allDay: null, answer: "accepted" as const, others: 3, recurring: false, fromGmail: false, free: false, updated: wallClock(FIRST, "09:00") };
    applyPlans([moved], db(), { id: source, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
    expect(look()).toEqual([]);
    expect((await using(map, (one) => one.unplaced(span().from, span().to))).map((plan) => plan.title)).toEqual(["Day off", "Groceries", LANTERNS]);
  });

  it("unmakes a plan's part of another event once Google moves the plan, and keeps it through a change that moves nothing", () => {
    const part = { planId: idOf(LANTERNS), event: { module: "friend-map", origin: "friend-map", nativeId: "58" }, what: "the hangout at 6:00 pm", why: "at the lampworks through the hangout" };
    keepParts(db(), [idOf(LANTERNS)], [part], "reconcile", NOW);
    const source = (db().prepare("SELECT id FROM source").get() as { id: number }).id;
    const lanterns = { kind: "plans-event" as const, account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id: "made-up-lanterns", status: "confirmed" as const, title: LANTERNS, location: "", start: at("18:00"), end: at("20:30"), allDay: null, answer: "accepted" as const, others: 4, recurring: false, fromGmail: false, free: false, updated: wallClock(FIRST, "09:00") };
    applyPlans([lanterns], db(), { id: source, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
    expect([...partsOn(db(), [idOf(LANTERNS)]).keys()]).toEqual([idOf(LANTERNS)]);
    applyPlans([{ ...lanterns, start: at("18:30"), end: at("21:00"), updated: wallClock(FIRST, "10:00") }], db(), { id: source, platform: "google-calendar", kind: "live", seenAt: NOW, folder: root });
    expect([...partsOn(db(), [idOf(LANTERNS)]).keys()]).toEqual([]);
  });

  it("looks for a plan again when his words on it come after a look that found nothing, and keeps a venue found whatever he says after", async () => {
    const { map } = mapOf();
    const lanterns = idOf(LANTERNS);
    const unplacedTitles = async () => (await using(map, (one) => one.unplaced(span().from, span().to))).filter((plan) => plan.id === lanterns).map((plan) => plan.words);
    const journal = (words: string) => using(map, (one) => one.journalWords({ planIds: [lanterns], journalDays: [addDays(FIRST, 9)], words: [{ planId: lanterns, went: "yes", start: null, end: null, words, journalDay: addDays(FIRST, 9), saidAt: wallClock(addDays(FIRST, 9), "21:00") }], holds: () => true }, "reconcile"));
    // The 06:00 backstop runs before his journal is filed: no venue named, so it is kept as looked for.
    await using(map, (one) => one.lookUp([{ planId: lanterns, venue: "", why: "made-up: nothing names it", words: [] }], "reconcile"));
    expect(await unplacedTitles()).toEqual([]);
    // His journal is filed later: his words have it looked for again, and the same words kept again do not.
    await journal("Lanterns at the Lampworks with the made-up band.");
    expect(await unplacedTitles()).toEqual([["Lanterns at the Lampworks with the made-up band."]]);
    await using(map, (one) => one.lookUp([{ planId: lanterns, venue: "", why: "made-up: still nothing", words: ["Lanterns at the Lampworks with the made-up band."] }], "reconcile"));
    await journal("Lanterns at the Lampworks with the made-up band.");
    expect(await unplacedTitles()).toEqual([]);
    // What he tells an agent after counts too; once found, a venue stands whatever he says.
    await using(map, (one) => one.agentWord({ planId: lanterns, went: "yes", words: "The lanterns were at the Lampworks.", saidAt: wallClock(addDays(FIRST, 9), "22:00") }, "albert"));
    expect(await unplacedTitles()).toHaveLength(1);
    expect((await using(map, (one) => one.lookUp([{ planId: lanterns, venue: "Lampworks", why: "his words' venue", words: ["The lanterns were at the Lampworks.", "Lanterns at the Lampworks with the made-up band."] }], "reconcile"))).placed).toHaveLength(1);
    await using(map, (one) => one.agentWord({ planId: lanterns, went: "yes", words: "Loved the made-up lanterns.", saidAt: wallClock(addDays(FIRST, 9), "23:00") }, "albert"));
    expect(await unplacedTitles()).toEqual([]);
    expect(row(LANTERNS).facts).toMatchObject({ standing: "confirmed" });
  });

  it("looks for a plan again when his words on it come while its venue is being asked about, those words not looked at", async () => {
    const { map } = mapOf();
    const lanterns = idOf(LANTERNS);
    const asked = (await using(map, (one) => one.unplaced(span().from, span().to))).find((plan) => plan.id === lanterns)!;
    expect(asked.words).toEqual([]);
    await using(map, (one) => one.journalWords({ planIds: [lanterns], journalDays: [addDays(FIRST, 9)], words: [{ planId: lanterns, went: "yes", start: null, end: null, words: "Lanterns at the Lampworks with the made-up band.", journalDay: addDays(FIRST, 9), saidAt: wallClock(addDays(FIRST, 9), "21:00") }], holds: () => true }, "reconcile"));
    await using(map, (one) => one.lookUp([{ planId: lanterns, venue: "", why: "made-up: nothing names it", words: asked.words }], "reconcile"));
    expect((await using(map, (one) => one.unplaced(span().from, span().to))).filter((plan) => plan.id === lanterns).map((plan) => plan.words)).toEqual([["Lanterns at the Lampworks with the made-up band."]]);
  });

  it("leaves a plan the map could not be asked about now to be asked again, and looks up nothing with the lookup off", async () => {
    const { map, state } = mapOf();
    state.down = true;
    const named = [{ planId: idOf(LANTERNS), venue: "Lampworks", why: "its title's venue", words: [] }];
    expect(await using(map, (one) => one.lookUp(named, "reconcile"))).toEqual({ placed: [], unreached: 1 });
    expect(await using(null, (one) => one.lookUp(named, "reconcile"))).toEqual({ placed: [], unreached: 0 });
    expect(look()).toEqual([]);
    expect((await using(map, (one) => one.unplaced(span().from, span().to))).map((plan) => plan.title)).toEqual(["Day off", "Groceries", LANTERNS]);
  });
});
