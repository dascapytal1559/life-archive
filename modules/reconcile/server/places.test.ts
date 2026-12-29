// A run's places (places.ts) and a run of a day's plans alone (run.ts's runPlansDay), on made-up plans and journals
// with stand-ins (../testing/standIns.ts): the question lists each plan with its title, location and his words, and no
// coordinate or time of his; the answer is read to the words naming each one's venue, a plan left out answered as
// naming none; a run reads his journals and keeps his words on his plans before it asks about the plans no name places,
// and hands the words back to the plans module to look up; a run of the plans alone reads nothing on a day with no
// plan, and otherwise keeps his journal's words and the plan sources in place of the last run's plan sources, its
// meals' staying.

import { describe, expect, it } from "vitest";
import { Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import type { UnplacedPlan } from "../services.ts";
import { counted } from "./ai.ts";
import { placesFrom, placesQuestion, UnreadPlaces } from "./places.ts";
import { runDay, runPlansDay } from "./run.ts";
import type { Fact } from "./store.ts";
import { planOf, standInAi, standInCalendar, standInJournal, standInPhotos, standInPlans, storeOf } from "../testing/standIns.ts";

const DAY = "2026-03-12";
const TALK = "Went to the made-up talk after all.";

const unplaced = (id: number, location = "Community Hall, 12 Sample Street, Exampleton", words: string[] = []): UnplacedPlan => ({
  id, title: `Made-up plan ${id}`, location, start: wallClock(DAY, "18:15"), end: wallClock(DAY, "19:30"), lastsDays: false, words,
});

describe("the question of which words name a plan's venue", () => {
  it("lists each plan with its title, its location and his words on it, and nothing of where or when he was", () => {
    const lanterns = { ...unplaced(7, "", ["Lanterns at the lampworks were lovely."]), title: "Lampworks Winter Lanterns" };
    const { prompt, instructions, schema } = placesQuestion(DAY, [lanterns, unplaced(8)]);
    expect(prompt).toContain("Plan 7 (2026-03-12): Lampworks Winter Lanterns\n  location: (none)\n  his words: Lanterns at the lampworks were lovely.");
    expect(prompt).toContain("Plan 8 (2026-03-12): Made-up plan 8\n  location: Community Hall, 12 Sample Street, Exampleton");
    expect(prompt).not.toMatch(/\d+\.\d{3}|18:15|19:30/);
    expect(instructions).toMatch(/Never a suburb/);
    expect(schema).toMatchObject({ required: ["plans"] });
  });

  it("reads the words named for each plan's venue, the first answer of a plan standing; a plan left out names none", () => {
    const plans = [unplaced(7), unplaced(8, "Exampleton", ["Made-up words on it."]), unplaced(9)];
    const answer = JSON.stringify({
      plans: [
        { plan: 7, venue: " Community Hall ", why: "its location's first words" },
        { plan: 7, venue: "Another", why: "asked twice: the first stands" },
        { plan: 8, venue: "", why: "a suburb alone" },
        { plan: 99, venue: "Nowhere", why: "no such plan" },
      ],
    });
    expect(placesFrom(answer, plans)).toEqual([
      { planId: 7, venue: "Community Hall", why: "its location's first words", words: [] },
      { planId: 8, venue: "", why: "a suburb alone", words: ["Made-up words on it."] },
      { planId: 9, venue: "", why: "the AI said nothing of it", words: [] },
    ]);
    expect(() => placesFrom("not JSON", plans)).toThrow(UnreadPlaces);
    expect(() => placesFrom("{}", plans)).toThrow(UnreadPlaces);
  });
});

/** A made-up day: one plan the plans module has no place for, his journal (none unless said) with his word on it. */
function dayOf(journal: Record<string, string> = {}) {
  const store = storeOf();
  const plan = planOf(7, DAY, "18:15", "19:30", "plan", { location: "Community Hall" });
  const planned = standInPlans([plan], [unplaced(7)]);
  const { ai, asked } = standInAi({
    places: () => "Community Hall",
    plans: () => [{ planId: 7, went: "yes", start: null, end: null, words: TALK, journalDay: DAY, saidAt: 50 }],
  });
  const calls = { calls: 0 };
  const parts = { store, ai: counted(ai, calls), calendar: standInCalendar(), pictures: true, asked: calls };
  const layer = Layer.mergeAll(planned.layer, standInJournal(journal), standInPhotos([]).layer) as Layer.Layer<never>;
  return { store, planned, asked, plan, parts, layer };
}

describe("a run's places", () => {
  it("reads his journal and keeps his words on his plans first, then asks which words name the unplaced plans' venues, and hands them back to look up", async () => {
    const day = dayOf({ [DAY]: `# A made-up day\n\n${TALK}\n` });
    const run = await Effect.runPromise(runDay(day.parts, DAY).pipe(Effect.provide(day.layer)));
    expect(run).toMatchObject({ error: null, calls: 2, planWords: 1 });
    expect(day.asked.map((one) => one.kind)).toEqual(["read", "places"]);
    expect(day.planned.journalWords).toHaveLength(1);
    expect(day.planned.named).toEqual([{ planId: 7, venue: "Community Hall", why: "made up", words: [] }]);
    // Asked once: a run again finds it looked for.
    await Effect.runPromise(runDay(day.parts, DAY).pipe(Effect.provide(day.layer)));
    expect(day.asked.map((one) => one.kind)).toEqual(["read", "places", "read"]);
  });
});

describe("a run of a day's plans alone", () => {
  it("reads nothing on a day with no plan, and takes away the plan sources and open plan conflicts a run kept there, its meals' staying", async () => {
    const day = dayOf({ [DAY]: TALK });
    const moved = "2026-03-20";
    const meal: Fact = { entry: { module: "logbook", origin: "logbook", nativeId: "entry/3" }, kind: "meal", source: "journal", ref: moved, role: "identity", taken: null, how: "said", words: "his journal: made-up soup" };
    day.store.keepFacts(moved, [meal, { ...meal, entry: day.plan.key, kind: "plan", source: "journal", how: "said", words: `went: ${TALK}` }], 1);
    day.store.keepConflicts(moved, ["plan"], [{ kind: "plan", day: moved, event: day.plan.key, photos: [], title: "Made-up plan 7", told: { went: "yes", words: TALK, source: "journal", saidAt: 50, planId: 7 }, data: "his location history has him elsewhere" }], 1);
    expect(day.store.conflictsOn(moved)).toHaveLength(1);
    const run = await Effect.runPromise(runPlansDay(day.parts, moved).pipe(Effect.provide(day.layer)));
    expect(run).toMatchObject({ day: moved, plans: 0, journals: "none", calls: 0, error: null });
    expect(day.asked).toEqual([]);
    expect(day.store.conflictsOn(moved)).toEqual([]);
    expect(day.store.sourcesOn(moved).map((row) => [row.kind, row.words])).toEqual([["meal", "his journal: made-up soup"]]);
  });

  it("places, reads his journal's words on the plans, keeps them checked, and makes the plan sources again with its meals' staying", async () => {
    const day = dayOf({ [DAY]: `# A made-up day\n\n${TALK}\n` });
    const meal: Fact = { entry: { module: "logbook", origin: "logbook", nativeId: "entry/3" }, kind: "meal", source: "journal", ref: DAY, role: "identity", taken: null, how: "said", words: "his journal: made-up soup" };
    day.store.keepFacts(DAY, [meal, { ...meal, entry: day.plan.key, kind: "plan", source: "location", how: "inferred", words: "went: an old run's" }], 1);
    const run = await Effect.runPromise(runPlansDay(day.parts, DAY).pipe(Effect.provide(day.layer)));
    expect(run).toMatchObject({ plans: 1, journals: "day", placesAsked: 1, placed: ["Community Hall"], unreached: 0, planWords: 1, calls: 2, error: null });
    expect(day.asked.map((one) => one.kind)).toEqual(["read", "places"]);
    expect(day.planned.kept).toHaveLength(1);
    expect(day.planned.plans[0]!.word).toMatchObject({ went: "yes", source: "journal" });
    expect(day.store.sourcesOn(DAY).map((row) => [row.kind, row.words])).toEqual([["meal", "his journal: made-up soup"], ["plan", `went: ${TALK}`]]);
    expect(day.store.runOf(DAY)).toBeNull();
  });
});
