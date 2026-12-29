// The walks his journal tells of (walks.ts), on made-up days with stand-ins for the AI and the modules (../testing/
// standIns.ts): a walk his phone recorded and is not sure of, which the location history asks him of, is confirmed when
// his journal says he walked; one written already is left, his sentence its source too; his words alone never make one;
// one he said was none is left as he said; one his journal does not tell of stays asked; and the dry run says the walk it would confirm, confirming none. No AI is asked, and nobody's
// day is real.

import { describe, expect, it } from "vitest";
import { Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import type { ToldWalk } from "../services.ts";
import { counted } from "./ai.ts";
import { planDay } from "./dryRun.ts";
import { runDay } from "./run.ts";
import type { ReadWalk, WordsInput } from "./read.ts";
import { walkEntry } from "./walks.ts";
import { standInAi, standInCalendar, standInJournal, standInLogbook, standInPhotos, standInWalks, storeOf } from "../testing/standIns.ts";

const DAY = "2026-03-09";
const WALKED = "Took a made-up stroll along the canal once the rain stopped, and picked up bread from the corner shop just before heading home.";
const JOURNAL = `Dinner was at home.\n${WALKED}`;

/** The walk his phone's motion shows, 21:45 to 22:50, 2.3 km along its fixes, asked of. */
const EVENING: ToldWalk = { id: "walk-from-00000000-0000-4000-8000-000000003004", start: wallClock(DAY, "21:45"), end: wallClock(DAY, "22:50"), meters: 2_275, standing: "asked" };
/** A walk to the market in the morning, asked of. */
const MORNING: ToldWalk = { id: "walk-from-00000000-0000-4000-8000-000000003001", start: wallClock(DAY, "08:58"), end: wallClock(DAY, "09:22"), meters: 1_400, standing: "asked" };

/** The AI, stood in for: his journal's walk matched to the listed walk that began after 21:00, as the real one matches by time; none when none is listed then. */
const matching = () =>
  standInAi({
    walks: (input: WordsInput): ReadWalk[] => {
      const evening = input.walks.find((walk) => walk.start >= wallClock(DAY, "21:00"));
      return evening && input.journals.some((one) => one.text.includes(WALKED)) ? [{ id: evening.id, quote: WALKED, journalDay: DAY, saidAt: 1 }] : [];
    },
  });

/** A day's run and its dry run with his journal `journal` and the location history's walks `walks`. */
function setUp(walks: ToldWalk[], journal = JOURNAL) {
  const store = storeOf();
  const offered = standInWalks(walks);
  const { ai, asked } = matching();
  const inputs: WordsInput[] = [];
  const read: typeof ai.read = (input) => (inputs.push(input), ai.read(input));
  const layer = Layer.mergeAll(standInJournal({ [DAY]: journal }), standInLogbook([]).layer, standInPhotos([]).layer, offered.layer) as Layer.Layer<never>;
  const parts = () => {
    const calls = { calls: 0 };
    return { store, ai: counted({ ...ai, read }, calls), calendar: standInCalendar(), pictures: true, asked: calls };
  };
  return {
    store, offered, asked, inputs,
    run: () => Effect.runPromise(runDay(parts(), DAY).pipe(Effect.provide(layer))),
    plan: () => Effect.runPromise(planDay(parts(), DAY).pipe(Effect.provide(layer))),
  };
}

describe("a walk his journal tells of", () => {
  it("is confirmed when his phone recorded it: the location history's walk, matched by its time, his sentence kept as its source", async () => {
    const day = setUp([{ ...MORNING }, { ...EVENING }]);
    const ran = await day.run();
    expect(ran).toMatchObject({ walks: 1, error: null });
    // The question listed his phone's walks of the day, however each stands.
    expect(day.inputs[0]!.walks.map((walk) => walk.id)).toEqual([MORNING.id, EVENING.id]);
    expect(day.offered.confirmed).toEqual([EVENING.id]);
    expect(day.offered.walks.map((walk) => [walk.id, walk.standing])).toEqual([[MORNING.id, "asked"], [EVENING.id, "written"]]);
    expect(day.store.sourcesOf([walkEntry(EVENING.id)]).map(({ kind, source, role, how, words }) => ({ kind, source, role, how, words }))).toEqual([
      { kind: "exercise", source: "journal", role: "identity", how: "said", words: `his journal: ${WALKED}` },
    ]);
    // Run again: confirmed already, so asked of no one again; his sentence stays its source.
    expect(await day.run()).toMatchObject({ walks: 0, error: null });
    expect(day.offered.confirmed).toEqual([EVENING.id]);
    expect(day.store.sourcesOf([walkEntry(EVENING.id)])).toHaveLength(1);
  });

  it("is never made from his words alone: with no walk of his phone's, nothing is logged", async () => {
    const day = setUp([]);
    expect(await day.run()).toMatchObject({ walks: 0, error: null });
    expect(day.inputs[0]!.walks).toEqual([]);
    expect(day.offered.confirmed).toEqual([]);
    expect(day.store.sourcesOn(DAY)).toEqual([]);
  });

  it("leaves a walk he said was none as he said", async () => {
    const day = setUp([{ ...EVENING, standing: "neither" }]);
    expect(await day.run()).toMatchObject({ walks: 0, error: null });
    expect(day.offered.confirmed).toEqual([]);
    expect(day.offered.walks[0]!.standing).toBe("neither");
    expect(day.store.sourcesOn(DAY)).toEqual([]);
  });

  it("leaves a walk his journal does not tell of asked, for him to say", async () => {
    const day = setUp([{ ...MORNING }, { ...EVENING }], "Dinner was at home.");
    expect(await day.run()).toMatchObject({ walks: 0, error: null });
    expect(day.offered.walks.map((walk) => walk.standing)).toEqual(["asked", "asked"]);
  });

  it("asks nothing with no journal: no walk is read of words not written", async () => {
    const store = storeOf();
    const offered = standInWalks([{ ...EVENING }]);
    const { ai, asked } = matching();
    const layer = Layer.mergeAll(standInJournal({}), standInLogbook([]).layer, standInPhotos([]).layer, offered.layer) as Layer.Layer<never>;
    const ran = await Effect.runPromise(runDay({ store, ai, calendar: standInCalendar(), pictures: true, asked: { calls: 0 } }, DAY).pipe(Effect.provide(layer)));
    expect(ran).toMatchObject({ walks: 0, journals: "none" });
    expect(asked.filter((one) => one.kind === "read")).toEqual([]);
    expect(offered.confirmed).toEqual([]);
  });

  it("as a dry run is said as a walk it would confirm, and none is confirmed", async () => {
    const day = setUp([{ ...EVENING }]);
    const would = await day.plan();
    expect(day.offered.confirmed).toEqual([]);
    expect(day.offered.walks[0]!.standing).toBe("asked");
    expect(would.counts.walks).toBe(1);
    const walk = would.events.find((event) => event.does.includes("confirm"))!;
    expect(walk).toMatchObject({
      kind: "exercise", entry: null, does: ["confirm"], title: "Walk, 2.3 km", time: "21:45", basis: "data_recorded", confidence: "words",
      timeSource: `location history: the phone's walking motion ${EVENING.id}, 21:45 to 22:50`,
    });
    expect(walk.sources).toEqual([{ source: "journal", role: "identity", how: "said", taken: null, words: `his journal: ${WALKED}` }]);
  });
});
