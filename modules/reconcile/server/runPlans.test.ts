// The day reconcile's plans and the photos it attaches to what he was doing (run.ts, plans.ts, attach.ts), on made-up
// plans and photos with stand-ins (../testing/standIns.ts). It holds the precedence agreed on 5 December 2026: his
// journal's word on a plan is kept as his word; with none, the plans rule's likely is went and elsewhere is missed, and a
// plan slept through is missed, all inferred and kept as the reconcile's sources, never as his word; a plan with no data
// stays a plan; his word against the data waits for his answer, which is kept as his word. A photo of his taken at a
// plan's place in its window joins the plan, one taken during a hangout joins the hangout, and nothing else is attached.

import { describe, expect, it } from "vitest";
import { Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { CheckedPlan } from "../services.ts";
import type { ConflictAnswer } from "../wire.ts";
import { counted } from "./ai.ts";
import { planDay } from "./dryRun.ts";
import { dropGone } from "./gone.ts";
import { runDay } from "./run.ts";
import { settle } from "./settle.ts";
import { planOf, spanRow, standInAi, standInCalendar, standInJournal, standInPhotos, standInPlans, storeOf, type MadeUpPhoto } from "../testing/standIns.ts";

const DAY = "2026-03-12";
const TALK = "Went to the made-up talk after all, it ran late.";
const JOURNAL = `# A made-up day\n\n${TALK}\n`;
const PLACE = { label: "A made-up hall", lat: -37.8, lng: 144.96, radiusM: 150, from: "taught" as const, how: "taught as \"A made-up hall\" by made up, named in its location" };

/** A day of `plans` with his journal `journal` (none unless said) whose words on the plans are `words`; `rows` the calendar's nights and hangouts, `people` the names of those its rows name; `photos` his photos. */
function dayOf({ plans, journal = {} as Record<string, string>, words = [] as Array<{ planId: number; went: "yes" | "no" }>, rows = [] as ReturnType<typeof spanRow>[], people = {} as Record<number, string>, photos = [] as MadeUpPhoto[] }: { plans: CheckedPlan[]; journal?: Record<string, string>; words?: Array<{ planId: number; went: "yes" | "no" }>; rows?: ReturnType<typeof spanRow>[]; people?: Record<number, string>; photos?: MadeUpPhoto[] }) {
  const store = storeOf();
  const planned = standInPlans(plans);
  const { ai } = standInAi({ plans: () => words.map((one) => ({ ...one, start: null, end: null, words: TALK, journalDay: DAY, saidAt: 50 })) });
  const calendar = standInCalendar({ rows, people });
  const layer = Layer.mergeAll(planned.layer, standInJournal(journal), standInPhotos(photos).layer) as Layer.Layer<never>;
  const parts = () => ({ store, ai: counted(ai, { calls: 0 }), calendar, pictures: true, asked: { calls: 0 } });
  return {
    store, planned,
    run: () => Effect.runPromise(runDay(parts(), DAY).pipe(Effect.provide(layer))),
    plan: () => Effect.runPromise(planDay(parts(), DAY).pipe(Effect.provide(layer))),
    gone: () => Effect.runPromise(dropGone(store).pipe(Effect.provide(layer))),
    settle: (id: number, answer: ConflictAnswer, said: string | null = null) =>
      Effect.runPromise(settle(store, id, answer, said, () => true).pipe(Effect.provide(layer))),
  };
}

const sources = (day: ReturnType<typeof dayOf>, key: EntryKey) => day.store.sourcesOf([key]).map((row) => [row.source, row.how, row.words]);

describe("the day's plans", () => {
  it("keeps his journal's word on a plan as his word, and asks nothing when the data agrees", async () => {
    const plan = planOf(1, DAY, "18:00", "20:00", "likely");
    const day = dayOf({ plans: [plan], journal: { [DAY]: JOURNAL }, words: [{ planId: 1, went: "yes" }] });
    expect(await day.run()).toMatchObject({ planWords: 1, inferred: 0, conflicts: 0, error: null });
    expect(day.planned.plans[0]!.word).toMatchObject({ went: "yes", source: "journal", words: TALK });
    expect(sources(day, plan.key)).toEqual([["journal", "said", `went: ${TALK}`]]);
  });

  it("with no word of his, says a likely plan went and an elsewhere one missed, a plan slept through missed, all inferred; a plan with no data stays a plan", async () => {
    const plans = [
      planOf(1, DAY, "10:00", "11:00", "likely"),
      planOf(2, DAY, "12:00", "13:00", "elsewhere"),
      planOf(3, DAY, "07:00", "07:30", "plan"),
      planOf(4, DAY, "15:00", "16:00", "plan"),
    ];
    const night = spanRow("sleep_night", "health", "night/1", wallClock(DAY, "00:30") - 2 * 3_600_000, wallClock(DAY, "08:00"));
    const day = dayOf({ plans, rows: [night] });
    const would = await day.plan();
    expect(would.counts).toMatchObject({ inferred: 3, conflicts: 0 });
    expect(day.store.sourcesOn(DAY)).toEqual([]);
    expect(await day.run()).toMatchObject({ planWords: 0, inferred: 3, conflicts: 0 });
    expect(sources(day, plans[0]!.key)).toEqual([["location", "inferred", "went: his phone there"]]);
    expect(sources(day, plans[1]!.key)).toEqual([["location", "inferred", "missed: his phone was 3.2 km away the whole time"]]);
    expect(sources(day, plans[2]!.key)).toEqual([["sleep", "inferred", expect.stringMatching(/^missed: he was asleep/)]]);
    expect(sources(day, plans[3]!.key)).toEqual([]);
    // Never kept as his word.
    expect(day.planned.agentWords).toEqual([]);
    expect(day.planned.plans.every((one) => one.word === null)).toBe(true);
  });

  it("keeps how a plan's venue was looked up by its words as its place's source, beside what was inferred, so the day review shows why", async () => {
    const how = 'looked up "Lampworks" on the made-up map: Sampletown Lampworks (park), where he was (his phone\'s visit 6:21 pm–9:44 pm)';
    const plan = planOf(5, DAY, "18:00", "20:30", "likely", { title: "Lampworks Winter Lanterns", place: { ...PLACE, label: "Sampletown Lampworks", from: "looked-up", how } });
    const day = dayOf({ plans: [plan] });
    expect(await day.run()).toMatchObject({ inferred: 1, error: null });
    expect(day.store.sourcesOf([plan.key]).map((row) => [row.source, row.role, row.how, row.words])).toEqual([
      ["location", "place", "looked up", `Sampletown Lampworks: ${how}`],
      ["location", "identity", "inferred", "went: his phone there"],
    ]);
    // The dry run shows it too, as the plan's place, not as what it would infer.
    expect((await day.plan()).events).toMatchObject([{ kind: "plan", does: ["infer"], sources: expect.arrayContaining([expect.objectContaining({ role: "place", words: `Sampletown Lampworks: ${how}` })]) }]);
  });

  it("keeps a plan his photographs alone say he went to as theirs, by the plan, through every look for photos gone", async () => {
    const counted3 = { source: "photos" as const, from: wallClock(DAY, "10:10"), to: wallClock(DAY, "10:40"), count: 3, words: "3 photos at it" };
    const plan = planOf(12, DAY, "10:00", "11:00", "likely", { evidence: [counted3] });
    const day = dayOf({ plans: [plan], photos: [{ id: "NOWHERE", taken: wallClock(DAY, "08:00") }] });
    expect(await day.run()).toMatchObject({ inferred: 1, error: null });
    expect(sources(day, plan.key)).toEqual([["photos", "inferred", "went: 3 photos at it"]]);
    expect(day.store.photoIds()).toEqual([]);
    expect(await day.gone()).toEqual({ dropped: 0, erased: 0, kept: 0 });
    expect(sources(day, plan.key)).toEqual([["photos", "inferred", "went: 3 photos at it"]]);
  });

  it("asks him when his word is against the data, once however often the day runs, and keeps his answer as his word", async () => {
    const plan = planOf(2, DAY, "18:00", "20:00", "elsewhere");
    const day = dayOf({ plans: [plan], journal: { [DAY]: JOURNAL }, words: [{ planId: 2, went: "yes" }] });
    expect(await day.run()).toMatchObject({ conflicts: 1 });
    await day.run();
    const conflicts = day.store.conflictsOn(DAY);
    expect(conflicts).toEqual([expect.objectContaining({ kind: "plan", event: plan.key, told: expect.objectContaining({ went: "yes", words: TALK, planId: 2 }), data: "his phone was 3.2 km away the whole time", answer: null })]);
    await expect(day.settle(conflicts[0]!.id, "one")).rejects.toThrow(/answered "went" or "missed"/);
    await day.settle(conflicts[0]!.id, "missed", "My phone was right: I stayed home.");
    expect(day.planned.agentWords).toEqual([{ planId: 2, went: "no", words: "My phone was right: I stayed home." }]);
    expect(day.store.conflictAt(conflicts[0]!.id)).toMatchObject({ answer: "missed" });
  });

  it("asks nothing of what he pressed in the plan's drawer, where he sees what the data says", async () => {
    const plan = planOf(2, DAY, "18:00", "20:00", "elsewhere", { word: { went: "yes", start: null, end: null, words: "I went", source: "agent", journalDay: null, keptBy: "page", saidAt: 60 } });
    const day = dayOf({ plans: [plan] });
    expect(await day.run()).toMatchObject({ conflicts: 0, error: null });
  });

  // The captain's approved plan (21 December 2026): an all-day event is checked against his journal too.
  it("asks his journal about an all-day plan, keeps its word, and infers nothing of it from the night he slept", async () => {
    const days = { planned: { start: wallClock(DAY, "00:00"), end: wallClock("2026-03-13", "00:00") }, start: wallClock(DAY, "00:00"), end: wallClock("2026-03-13", "00:00"), allDay: true, lastsDays: true };
    const plans = [planOf(8, DAY, "00:00", "00:00", "plan", days), planOf(9, DAY, "00:00", "00:00", "plan", days)];
    const night = spanRow("sleep_night", "health", "night/1", wallClock(DAY, "00:00") - 3_600_000, wallClock("2026-03-13", "08:00"));
    const day = dayOf({ plans, rows: [night], journal: { [DAY]: JOURNAL }, words: [{ planId: 8, went: "yes" }] });
    expect(await day.run()).toMatchObject({ planWords: 1, inferred: 0, conflicts: 0, error: null });
    expect(day.planned.plans.map((one) => one.word?.went ?? null)).toEqual(["yes", null]);
  });
});

describe("a plan the same outing as a hangout he logged", () => {
  it("is folded into the hangout, said in the dry run first, and made part of nothing once the hangout no longer is the same outing", async () => {
    const plan = planOf(6, DAY, "17:00", "21:00", "likely", { title: "Lampworks Winter Lanterns", place: { ...PLACE, label: "Sampletown Lampworks" } });
    const there = { ...plan, evidence: [{ source: "recorder" as const, from: wallClock(DAY, "18:21"), to: wallClock(DAY, "21:44"), count: null, words: "his phone there" }] };
    const evening = spanRow("hangout", "friend-map", "58", wallClock(DAY, "18:21"), wallClock(DAY, "21:44"), [4]);
    const day = dayOf({ plans: [there], rows: [evening], people: { 4: "Cleo" } });
    const would = await day.plan();
    expect(would.counts).toMatchObject({ folded: 1 });
    expect(would.folded).toEqual(["Lampworks Winter Lanterns at 17:00: part of the hangout with Cleo at 6:21 pm (at Sampletown Lampworks through the hangout (6:21 pm–9:44 pm): his phone there)"]);
    expect(would.events).toMatchObject([{ kind: "plan", does: expect.arrayContaining(["fold"]) }]);
    expect(day.planned.parts.size).toBe(0);

    expect(await day.run()).toMatchObject({ folded: 1, error: null });
    expect(day.planned.parts.get(6)).toMatchObject({ event: { module: "friend-map", origin: "friend-map", nativeId: "58" }, what: "the hangout with Cleo at 6:21 pm" });
    // His phone no longer at the place through it (say the location was read again): the part goes.
    day.planned.plans[0] = { ...day.planned.plans[0]!, evidence: [] };
    expect(await day.run()).toMatchObject({ folded: 0 });
    expect(day.planned.parts.size).toBe(0);
  });
});

describe("photos attached to what he was doing", () => {
  it("joins a photo taken at a plan's place in its window to the plan, one taken during a hangout to the hangout, and no other", async () => {
    const plan = planOf(1, DAY, "18:00", "20:00", "likely", { place: PLACE });
    const hangout = spanRow("hangout", "friend-map", "hangout/9", wallClock(DAY, "13:00"), wallClock(DAY, "15:00"));
    const photos: MadeUpPhoto[] = [
      { id: "AT-PLAN", taken: wallClock(DAY, "18:30"), lat: PLACE.lat + 0.0005, lng: PLACE.lng },
      { id: "FAR-FROM-PLAN", taken: wallClock(DAY, "18:40"), lat: PLACE.lat + 0.05, lng: PLACE.lng },
      { id: "AT-HANGOUT", taken: wallClock(DAY, "14:00") },
      { id: "SAVED-AT-HANGOUT", taken: wallClock(DAY, "14:10"), own: false },
      { id: "NOWHERE", taken: wallClock(DAY, "11:00") },
    ];
    const day = dayOf({ plans: [plan], rows: [hangout], photos });
    expect(await day.run()).toMatchObject({ attached: 2 });
    expect(day.store.linksOn(DAY).map((link) => [link.uuid, link.kind, link.entry.nativeId, link.how])).toEqual([
      ["AT-HANGOUT", "hangout", "hangout/9", "inside"],
      ["AT-PLAN", "plan", "plan/1", "inside"],
    ]);
  });
});
