// The plans module's own test: it loads as the server loads it, writes its made-up plans, puts each it should on the
// calendar as a plan and lists it in its table, keeps a cancellation, answers plans_to_confirm with the other sources
// made up here (the location history's and the photos module's own are held to the same answers in the shipped set,
// shipped/modules/plans/corroboration.test.ts), and names everything another module could meet by its id.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Stream } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, Clock, Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import { NO_FILTERS, rowsOf, setClock, tabOf, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { GOOGLE_TICK, PLANS_KIND, plansChoices } from "./calendarKind.ts";
import type { PlansEventEvent } from "./events.ts";
import { firstMadeUpDay, MADE_UP_ACCOUNT, madeUpPlanEvents, stoppedAt, writeMadeUpPlans } from "./fixtures/plans.ts";
import plansModule from "./module.ts";
import { plansAgents } from "./server/agents.ts";
import { applyPlans } from "./server/apply.ts";
import { keepChecks } from "./server/kept.ts";
import { PLAN_ROW_KIND, plansEvents, rowsOf as rowsOfPlans } from "./server/plans.ts";
import { teachPlace } from "./server/places.ts";
import { LocationNear, PhotoPlaces, type NearAnswer } from "./services.ts";
import { planRowsOf } from "./settings.ts";
import { PLANS } from "./wire.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
// Fixed in the small hours before 06:00, so the made-up plans and the module's tools are held to the archive's day there too.
const NOW = wallClock("2026-12-05", "00:38");
const FIRST = firstMadeUpDay(calendarDayOf(NOW));
const CLOCK = Layer.succeed(Clock.Clock, stoppedAt(NOW));

let root: string;
let life: TestingLifeArchive;
const day = (n: number) => addDays(FIRST, n);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLANS}-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root, NOW);
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

/** The module's tools, as the server gives them, adding no event (server/adding.test.ts adds them). */
const agents = () => plansAgents(planRowsOf(life.module.db!), life.module.context.calendar, { closed: Effect.succeed("switched off in this test"), accounts: Effect.succeed([]), api: () => Effect.succeed(null) });

const tableRows = () => rowsOf(life.reads(), tabOf(plansModule.tabs!, PLANS), NO_FILTERS, { offset: 0, limit: 20, sort: "when", direction: "asc", after: null }).rows;

describe("the plans", () => {
  it("are on the calendar as plans, but the one he declined, and in the Plans table", () => {
    expect(life.archive.calendar.sink.rowsOf(PLANS).map((row) => row.kind)).toEqual(Array(6).fill(PLAN_ROW_KIND));
    const titles = tableRows().map((row) => row.cells.what);
    expect(titles.toSorted()).toEqual(["Call with Bruno Example", "Day off", "Dentist", "Groceries", "Lunch with Bruno Example", "Picnic with Ada Sample"]);
    const picnic = tableRows().find((row) => row.cells.what === "Picnic with Ada Sample")!;
    expect(picnic.cells).toMatchObject({ where: "Sampletown Park", calendar: "Riley Self", answer: "Going" });
    expect(tableRows().find((row) => row.cells.what === "Day off")!.cells.when).toBeNull();
  });

  // The captain (6 December 2026): "the Google calendar events do not give legitimacy to the times. So we want to use
  // our location for that." The made-up picnic is planned 6:15–7:30 pm and the recorder has him at the park 6:22–7:28 pm.
  it("are at when his location had him there, not when the calendar planned them, the plan's times kept beside", () => {
    const row = life.archive.calendar.sink.rowsOf(PLANS).find((one) => one.facts.title === "Picnic with Ada Sample")!;
    expect({ at: row.at, atEnd: row.atEnd }).toEqual({ at: wallClock(day(8), "18:22"), atEnd: wallClock(day(8), "19:28") });
    expect(row.facts).toMatchObject({ plannedAt: wallClock(day(8), "18:15"), plannedEnd: wallClock(day(8), "19:30"), startFrom: "location", endFrom: "location" });
    const picnic = tableRows().find((one) => one.cells.what === "Picnic with Ada Sample")!;
    expect(picnic.cells).toMatchObject({ when: wallClock(day(8), "18:22"), length: 66 * 60, times: "His location", asPlanned: null, planned: wallClock(day(8), "18:15"), plannedLength: 75 * 60 });
    const card = PLANS_KIND.cards!.of([picnic], {})[0];
    expect({ at: card.at, length: card.length, detail: card.detail }).toEqual({ at: wallClock(day(8), "18:22"), length: 66 * 60, detail: "Sampletown Park · Going" });
    // The call: he said when it ended (10 pm), nothing of when it began, and nothing places it: it began as planned, and its card says so.
    const call = tableRows().find((one) => one.cells.what === "Call with Bruno Example")!;
    expect(call.cells).toMatchObject({ when: wallClock(day(8), "20:30"), length: 90 * 60, times: "As planned, then his word", asPlanned: "Start as planned", standing: "Confirmed" });
    expect(PLANS_KIND.cards!.of([call], {})[0].details).toContain("Start as planned");
    // A plan only planned keeps the plan's times, which are all there is, and its card no mark.
    const lunch = tableRows().find((one) => one.cells.what === "Lunch with Bruno Example")!;
    expect(lunch.cells).toMatchObject({ times: "As planned", standing: "Unproven" });
    expect(PLANS_KIND.cards!.of([lunch], {})[0].details).not.toContain("Times as planned");
  });

  it("keep the plan's times, said so, when only his photographs confirm one: a photograph says he was there, not when", () => {
    const db = life.module.db!;
    const groceries = (db.prepare("SELECT id FROM plan WHERE google_id = 'made-up-4'").get() as { id: number }).id;
    keepChecks(db, [{ planId: groceries, rule: "likely", why: null, place: "Market hall", evidence: [{ source: "photos", from: wallClock(day(9), "09:40"), to: wallClock(day(9), "09:52"), count: 3, words: "photos: 3 taken there 9:40–9:52 am" }], checkedAt: NOW }]);
    life.module.context.calendar.push(rowsOfPlans(planRowsOf(db), [groceries]));
    const row = tableRows().find((one) => one.cells.what === "Groceries")!;
    expect(row.cells).toMatchObject({ when: wallClock(day(9), "09:15"), length: 90 * 60, times: "As planned", asPlanned: "Times as planned", standing: "Confirmed", sources: "His calendar, His photos" });
    expect(PLANS_KIND.cards!.of([row], {})[0].details).toEqual(["Times as planned", "Market hall, Sample Street, Sampletown"]);
    const detail = plansEvents(planRowsOf(db)).detail(PLAN_ROW_KIND, PLANS, `plan/${groceries}`);
    expect(detail?.more[0]).toEqual({ label: "When it ran", kind: "text", value: "9:15 am–10:45 am as planned: neither his word nor his location says when it ran" });
  });

  it("leave the calendar when cancelled, and come back if Google brings them back", () => {
    const db = life.module.db!;
    const source = { id: 1, platform: "google-calendar", kind: "live" as const, seenAt: NOW, folder: root };
    const gone = applyPlans([{ kind: "plans-gone", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id: "made-up-2" }], db, source);
    expect(gone.replace).toEqual({ kinds: [PLAN_ROW_KIND] });
    expect(gone.rows.map((row) => row.facts.title)).not.toContain("Picnic with Ada Sample");
    expect(db.prepare("SELECT gone FROM plan WHERE google_id = 'made-up-2'").get()).toEqual({ gone: 1 });
  });

  it("forget a plan's kept check when Google moves it, so the check of where it was no longer places or confirms it", () => {
    const db = life.module.db!;
    const source = { id: 1, platform: "google-calendar", kind: "live" as const, seenAt: NOW, folder: root };
    const picnic = (db.prepare("SELECT id FROM plan WHERE google_id = 'made-up-2'").get() as { id: number }).id;
    const checked = () => db.prepare("SELECT count(*) AS n FROM plan_check WHERE plan_id = ?").get(picnic);
    const event = madeUpPlanEvents(calendarDayOf(NOW)).find((one): one is PlansEventEvent => one.kind === "plans-event" && one.id === "made-up-2")!;
    // Read again with only a later stamp: its check stands.
    applyPlans([{ ...event, updated: event.updated + 1 }], db, source);
    expect(checked()).toEqual({ n: 1 });
    const week = 7 * 86_400_000;
    const moved = applyPlans([{ ...event, start: event.start + week, end: event.end + week, updated: event.updated + 2 }], db, source);
    expect(checked()).toEqual({ n: 0 });
    expect(moved.rows.find((row) => row.facts.title === "Picnic with Ada Sample")).toMatchObject({ at: event.start + week, facts: { startFrom: "plan", endFrom: "plan" } });
  });

  it("leave the calendar when a read of their calendar from the top no longer gives them, deleted at Google", () => {
    const db = life.module.db!;
    const source = { id: 1, platform: "google-calendar", kind: "live" as const, seenAt: NOW, folder: root };
    const kept = (db.prepare("SELECT google_id AS id FROM plan WHERE gone = 0 ORDER BY id").all() as Array<{ id: string }>).map(({ id }) => id);
    const read = applyPlans([{ kind: "plans-read-whole", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, ids: kept.filter((id) => id !== "made-up-2") }], db, source);
    expect(read.counts.events["plans-read-whole"]).toEqual({ added: 0, updated: 1, unchanged: 0 });
    expect(read.replace).toEqual({ kinds: [PLAN_ROW_KIND] });
    expect(db.prepare("SELECT google_id AS id FROM plan WHERE gone = 1").all()).toEqual([{ id: "made-up-2" }]);
    // Another calendar's read takes nothing from this one.
    expect(applyPlans([{ kind: "plans-read-whole", account: MADE_UP_ACCOUNT, calendar: "other@example.com", ids: [] }], db, source).counts.events["plans-read-whole"]).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect(db.prepare("SELECT count(*) AS n FROM plan WHERE gone = 1").get()).toEqual({ n: 1 });
  });

  it("show on the calendar, unless his whole Google calendar is ticked in, only those confirmed and those unproven, each with its look", () => {
    const shown = (ticked: string[]) => rowsOf(life.reads(), tabOf(plansModule.tabs!, PLANS), { ...NO_FILTERS, choices: plansChoices(new Set(ticked)) }, { offset: 0, limit: 20, sort: "when", direction: "asc", after: null }).rows;
    expect(shown([]).map((row) => row.cells.what).toSorted()).toEqual(["Call with Bruno Example", "Day off", "Groceries", "Lunch with Bruno Example", "Picnic with Ada Sample"]);
    expect(shown([GOOGLE_TICK]).map((row) => row.cells.what)).toContain("Dentist");
    const cards = PLANS_KIND.cards!.of(shown([GOOGLE_TICK]), {});
    expect(Object.fromEntries(cards.map((card) => [card.title, card.cardLook]))).toMatchObject({ "Picnic with Ada Sample": "confirmed", Dentist: "missed", "Day off": "unproven" });
    // A day off spans its day and took no hours of his: no length, so the Plans chip's time in all is the timed plans' alone.
    const dayOff = cards.find((card) => card.title === "Day off")!;
    expect({ allDay: dayOff.allDay, length: dayOff.length, spans: dayOff.until > dayOff.at }).toEqual({ allDay: true, length: 0, spans: true });
    expect(shown([]).find((row) => row.cells.what === "Picnic with Ada Sample")!.cells).toMatchObject({ standing: "Confirmed", sources: "His calendar, His location" });
  });

  it("say in their drawer where each stands and what each source says", () => {
    const picnic = (life.module.db!.prepare("SELECT id FROM plan WHERE google_id = 'made-up-2'").get() as { id: number }).id;
    const detail = plansEvents(planRowsOf(life.module.db!)).detail(PLAN_ROW_KIND, PLANS, `plan/${picnic}`);
    expect(detail?.more.map((field) => [field.label, field.value])).toEqual([
      ["When it ran", "6:22 pm–7:28 pm, by his location (planned 6:15 pm–7:30 pm)"],
      ["His calendar", "calendar: Picnic with Ada Sample at Sampletown Park 6:15 pm–7:30 pm"],
      ["His location", "phone: Sampletown Park 6:22–7:28 pm"],
    ]);
  });

  it("are on the calendar as plans, never as things he did", () => {
    expect(life.archive.calendar.sink.rowsOf(PLANS).map((row) => row.self)).toEqual(Array(6).fill(false));
  });
});

/** Where the made-up sources have him: the recorder at the park on day 8's evening and at the market on day 9's morning, at home otherwise. */
const PARK = { lat: 50.5321, lng: 10.4712 };
const MARKET = { lat: 50.4876, lng: 10.5193 };
const madeUpLocation = Layer.succeed(LocationNear, {
  near: (spot, from, to) =>
    Effect.sync((): NearAnswer => {
      const there = (place: { lat: number; lng: number }) => Math.abs(place.lat - spot.lat) < 0.002 && Math.abs(place.lng - spot.lng) < 0.002;
      const stays = [
        { place: PARK, first: wallClock(day(8), "18:22"), last: wallClock(day(8), "19:28") },
        { place: MARKET, first: wallClock(day(9), "09:22"), last: wallClock(day(9), "10:38") },
      ].filter((stay) => there(stay.place) && stay.last > from && stay.first < to);
      return { covered: [{ first: from, last: to }], stretches: stays.map((stay) => ({ source: "recorder", first: Math.max(stay.first, from), last: Math.min(stay.last, to), before: null, after: null })), closestM: stays.length > 0 ? 20 : 2100 };
    }),
  named: (name) => Effect.succeed(name.toLowerCase() === "market hall" ? { label: "Market hall", ...MARKET, from: "google-place" as const } : null),
  stays: () => Effect.succeed([]),
  changes: Stream.empty,
});
const noPhotos = Layer.succeed(PhotoPlaces, { canLoad: Effect.succeed(true), between: () => Effect.succeed([]) });

/** What plans_to_confirm answers, as these tests read it. */
interface Confirmed {
  from: string;
  to: string;
  went: number;
  missed: number;
  likely: number;
  elsewhere: number;
  plans: Array<{
    plan: number; title: string; start: string; end: string; timesFrom: { start: string; end: string }; planned: { start: string; end: string };
    verdict: string; why: string | null; line: string; his: { word: number; went: string | null; words: string; from: string } | null;
  }>;
}

describe("plans_to_confirm", () => {
  const confirm = (input: { from?: string; to?: string }, layer: Layer.Layer<LocationNear | PhotoPlaces> | null = Layer.merge(madeUpLocation, noPhotos)) => {
    const run = agents().tools.find((tool) => tool.name === "plans_to_confirm")!.run(input as never, { agent: "made-up", grants: [] }) as Effect.Effect<Confirmed>;
    return Effect.runPromise((layer ? Effect.provide(run, layer) : run).pipe(Effect.provide(CLOCK)));
  };

  it("proposes a plan his location agrees with, says one his phone was elsewhere for, and keeps the rest plans, saying why", async () => {
    const answer = await confirm({ from: day(8), to: day(9) });
    expect({ likely: answer.likely, elsewhere: answer.elsewhere, missed: answer.missed, went: answer.went }).toEqual({ likely: 2, elsewhere: 1, missed: 0, went: 1 });
    const by = Object.fromEntries(answer.plans.map((one) => [one.title, one]));
    expect(by["Picnic with Ada Sample"]).toMatchObject({ verdict: "likely", line: "calendar: Picnic with Ada Sample in Sampletown Park 6:15 pm–7:30 pm; phone: Sampletown Park 6:22 pm–7:28 pm", his: null });
    expect(by["Groceries"]).toMatchObject({ verdict: "likely", line: "calendar: Groceries in Market hall 9:15 am–10:45 am; phone: Market hall 9:22 am–10:38 am" });
    expect(by["Dentist"]).toMatchObject({ verdict: "elsewhere", why: "his location history has him elsewhere, 2.1 km from Sample Street Dental at the closest" });
    // The call names no place, so the rule leaves it a plan; he told an agent he had it (the made-up word): his word wins.
    expect(by["Call with Bruno Example"]).toMatchObject({
      verdict: "went", why: null,
      line: "calendar: Call with Bruno Example 8:30 pm–9:30 pm; what he told made up: went, until 10:00 pm, “The made-up call with Bruno ran long, we talked till ten.”",
      his: { went: "yes", words: "The made-up call with Bruno ran long, we talked till ten.", from: "what he told made up" },
    });
    expect(by["Day off"]).toMatchObject({ verdict: "plan", why: "it names no place" });
    // When each ran, for an agent that logs one: the picnic by his phone, the call's end by his word, its start only as
    // planned; the dentist he missed keeps the plan's times.
    const times = (title: string) => ({ start: Date.parse(by[title].start), end: Date.parse(by[title].end), from: by[title].timesFrom, planned: [Date.parse(by[title].planned.start), Date.parse(by[title].planned.end)] });
    expect(times("Picnic with Ada Sample")).toEqual({ start: wallClock(day(8), "18:22"), end: wallClock(day(8), "19:28"), from: { start: "location", end: "location" }, planned: [wallClock(day(8), "18:15"), wallClock(day(8), "19:30")] });
    expect(times("Call with Bruno Example")).toMatchObject({ start: wallClock(day(8), "20:30"), end: wallClock(day(8), "22:00"), from: { start: "plan", end: "word" } });
    expect(times("Dentist")).toMatchObject({ start: wallClock(day(9), "14:00"), end: wallClock(day(9), "15:00"), from: { start: "plan", end: "plan" } });
    // The declined lunch is kept, and said so.
    expect(by["Team lunch"]).toMatchObject({ verdict: "plan", why: "he declined it" });
  });

  it("is yesterday when no day is given, and says a plan still to come", async () => {
    expect((await confirm({})).from).toBe(addDays(calendarDayOf(NOW), -1));
    expect((await confirm({ from: addDays(calendarDayOf(NOW), 1) })).plans).toMatchObject([{ title: "Lunch with Bruno Example", verdict: "plan", why: "it has not ended yet" }]);
  });

  it("finds a plan by a place taught later", async () => {
    // The call, with his made-up word taken back, so the rule alone says.
    life.module.db!.prepare("DELETE FROM plan_word").run();
    const before = await confirm({ from: day(8) });
    expect(before.plans.find((one) => one.title === "Call with Bruno Example")).toMatchObject({ verdict: "plan", why: "it names no place" });
    teachPlace(life.module.db!, { label: "Bruno Example", lat: PARK.lat, lng: PARK.lng, radiusM: 300 }, "made up", NOW);
    const after = await confirm({ from: day(8) });
    // Found by its title now; the made-up location history has him at home then.
    expect(after.plans.find((one) => one.title === "Call with Bruno Example")).toMatchObject({ verdict: "elsewhere", place: { label: "Bruno Example", from: "taught-title" } });
  });

  it("checks again, as a place is taught, every plan naming it, and keeps where each now stands", async () => {
    life.module.db!.prepare("DELETE FROM plan_word").run();
    const teach = agents().tools.find((tool) => tool.name === "plans_place_teach")!.run({ label: "Bruno Example", lat: PARK.lat, lng: PARK.lng, radiusM: 300 } as never, { agent: "made-up", grants: [] }) as Effect.Effect<{ checked: number }>;
    expect((await Effect.runPromise(Effect.provide(teach, Layer.mergeAll(madeUpLocation, noPhotos, CLOCK)))).checked).toBe(1);
    // The call is found by its title, his phone at home through it: missed. The lunch to come is checked only once it has ended.
    const row = life.archive.calendar.sink.rowsOf(PLANS).find((one) => one.facts.title === "Call with Bruno Example")!;
    expect(row.facts).toMatchObject({ standing: "missed", sources: "calendar" });
  });

  it("stays a plan with the other modules off", async () => {
    const off = await confirm({ from: day(8), to: day(9) }, null);
    expect(off.likely).toBe(0);
    expect(off.plans.find((one) => one.title === "Picnic with Ada Sample")).toMatchObject({ verdict: "plan", why: "the location history is off, and no photograph of his was taken there" });
    // A place only the location history names is not found while it is off.
    expect(off.plans.find((one) => one.title === "Groceries")).toMatchObject({ verdict: "plan", place: null });
  });
});

describe("his word on a plan, as he tells an agent (plans_word)", () => {
  const call = (name: string, input: object, agent: string) => (agents().tools.find((one) => one.name === name)!.run(input as never, { agent, grants: [] }) as Effect.Effect<Kept, { message: string }>).pipe(Effect.provide(CLOCK));
  type Kept = { kept: { word: number; went: string | null; from: string } };
  const tool = (name: string, input: object, agent = "made-up") => Effect.runPromise(call(name, input, agent));
  const refusal = (input: object) => Effect.runPromise(Effect.flip(call("plans_word", input, "made-up"))).then((error) => error.message);
  const planOf = (title: string) => (life.module.db!.prepare("SELECT id FROM plan WHERE title = ?").get(title) as { id: number }).id;
  const picnicRow = () => life.archive.calendar.sink.rowsOf(PLANS).find((row) => row.facts.title === "Picnic with Ada Sample")!;
  const verdictOf = async (title: string) => (await Effect.runPromise(Effect.provide(agents().tools.find((one) => one.name === "plans_to_confirm")!.run({ from: day(8), to: day(9) } as never, { agent: "made-up", grants: [] }) as Effect.Effect<Confirmed>, Layer.mergeAll(madeUpLocation, noPhotos, CLOCK)))).plans.find((one) => one.title === title)!;

  it("wins over his location, shows on the calendar and in the table, and is taken back", async () => {
    const picnic = planOf("Picnic with Ada Sample");
    const word = (await tool("plans_word", { plan: picnic, went: "no", words: "Rained out, no made-up picnic in the end.", said: `${day(8)}T21:00:00+11:00` }, "albert")).kept;
    expect(word).toMatchObject({ went: "no", from: "what he told albert" });
    expect(await verdictOf("Picnic with Ada Sample")).toMatchObject({ verdict: "missed", why: "he says he did not go (what he told albert)" });
    expect(picnicRow().facts).toMatchObject({ went: "no", heard: "Rained out, no made-up picnic in the end.", startFrom: "plan", endFrom: "plan" });
    // Missed, it did not run: its row is the plan, at the plan's times, whatever his phone said.
    expect(picnicRow().at).toBe(wallClock(day(8), "18:15"));
    expect(tableRows().find((row) => row.cells.what === "Picnic with Ada Sample")!.cells.word).toBe("Missed: “Rained out, no made-up picnic in the end.”");

    // A later word is his word: he went after all, from 18:40, and the small hours are the night ending its day.
    const later = await tool("plans_word", { plan: picnic, went: "yes", start: "18:40", end: "01:10", words: "Went after all, from 6:40, home past 1." }, "albert");
    expect(later.kept).toMatchObject({ went: "yes" });
    const times = life.module.db!.prepare("SELECT start_at AS start, end_at AS end FROM plan_word WHERE went = 'yes' AND kept_by = 'albert'").get();
    expect(times).toEqual({ start: wallClock(day(8), "18:40"), end: wallClock(addDays(day(8), 1), "01:10") });
    const went = await verdictOf("Picnic with Ada Sample");
    expect(went).toMatchObject({ verdict: "went", why: null, his: { went: "yes" } });
    expect(went.line).toContain("what he told albert: went, 6:40 pm–1:10 am, “Went after all, from 6:40, home past 1.”");
    // The times he gave come before his location's.
    expect({ at: picnicRow().at, atEnd: picnicRow().atEnd, from: [picnicRow().facts.startFrom, picnicRow().facts.endFrom] }).toEqual({ at: wallClock(day(8), "18:40"), atEnd: wallClock(addDays(day(8), 1), "01:10"), from: ["word", "word"] });

    // Taking the later back leaves the earlier his word; taking that back leaves the rule.
    await tool("plans_word_remove", { word: later.kept.word });
    expect(await verdictOf("Picnic with Ada Sample")).toMatchObject({ verdict: "missed" });
    await tool("plans_word_remove", { word: word.word });
    expect(await verdictOf("Picnic with Ada Sample")).toMatchObject({ verdict: "likely", his: null });
    expect(picnicRow().facts).not.toHaveProperty("went");
    expect(picnicRow().at).toBe(wallClock(day(8), "18:22"));
  });

  it("takes the end he gave of a long plan at the one nearest the plan's end, though more than twelve hours after its start", async () => {
    // The review of 6 December 2026 found this untested here: taken nearest the plan's start, 21:30 would be the evening before.
    const groceries = planOf("Groceries");
    life.module.db!.prepare("UPDATE plan SET start_at = ?, end_at = ? WHERE id = ?").run(wallClock(day(9), "09:00"), wallClock(day(9), "19:00"), groceries);
    await tool("plans_word", { plan: groceries, end: "21:30", words: "The made-up market day went on until half past nine." });
    expect(life.module.db!.prepare("SELECT start_at AS start, end_at AS end FROM plan_word WHERE plan_id = ?").get(groceries)).toEqual({ start: null, end: wallClock(day(9), "21:30") });
  });

  it("refuses a word that says nothing, a plan there is not, a time that is not one, and an end before its start", async () => {
    const picnic = planOf("Picnic with Ada Sample");
    expect(await refusal({ plan: picnic, words: "Something about it." })).toMatch(/whether he went, or when it began or ended/);
    expect(await refusal({ plan: 9999, went: "no", words: "Missed it." })).toMatch(/there is no plan 9999/);
    expect(await refusal({ plan: picnic, start: "6pm", words: "From six." })).toMatch(/start is a time, 24-hour HH:MM/);
    expect(await refusal({ plan: picnic, start: "19:00", end: "18:00", words: "Seven to six." })).toMatch(/cannot end before it began/);
    expect(await refusal({ plan: picnic, went: "no", words: "  " })).toMatch(/his words are the word/);
    expect(life.module.db!.prepare("SELECT count(*) AS n FROM plan_word WHERE plan_id = ?").get(picnic)).toEqual({ n: 0 });
  });
});

it("names everything another module could meet by its own id", async () => {
  const its = (name: string) => name === PLANS || name.startsWith(`${PLANS}-`) || name.startsWith(`${PLANS}_`);
  expect(JSON.parse(await readFile(new URL("package.json", import.meta.url), "utf8")).name).toBe(`life-archive-${PLANS}`);
  expect(plansModule.database?.file).toBe(`${PLANS}.sqlite`);
  expect(plansModule.tabs!.map((tab) => tab.spec.kind).filter((kind) => !its(kind))).toEqual([]);
  expect(plansModule.calendar!.map((kind) => kind.kind).filter((kind) => !its(kind))).toEqual([]);
  expect(agents().tools.map((tool) => tool.name).filter((name) => !its(name))).toEqual([]);
  expect([...new Set(life.archive.calendar.sink.rowsOf(PLANS).map((row) => row.kind))].filter((kind) => !its(kind))).toEqual([]);
});
