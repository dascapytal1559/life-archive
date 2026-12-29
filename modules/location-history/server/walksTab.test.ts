// The Walks and rides table (walksTab.ts), the calendar's Walked? cards read from it (calendarKind.ts) and its editor
// (walksEdits.ts), on the made-up town's recorder batches and Google export alone (fixtures/), never anyone's location,
// with a stand-in for the exercise module (testing/exercise.ts) whose workouts are rows in the calendar.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, Effect, wallClock, type Reads } from "life-archive/sdk/server.ts";
import { facetsOf, NO_FILTERS, rowsOf, setClock, testingLifeArchive, volumeOf, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { ASKED } from "../calendarKind.ts";
import { recorderBatches } from "../fixtures/recorder.ts";
import { exportText, newerExport } from "../fixtures/timeline.ts";
import { keepExport, keepRecorderBatches } from "../fixtures/write.ts";
import locationModule from "../module.ts";
import { exerciseStandIn } from "../testing/exercise.ts";
import { LOCATION_ASPECT, LOCATION_HISTORY } from "../wire.ts";
import { EXERCISE_OFF, recordNumber } from "./walksAndRides.ts";
import { WALKS_AND_RIDES, walksTab } from "./walksTab.ts";

const FIRST = "2026-03-02";
const day = (n: number) => addDays(FIRST, n);
const at = (n: number, time: string) => wallClock(day(n), time);
const NOW = at(10, "12:00");

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-walks-tab-`));
  life = await testingLifeArchive(root, locationModule);
  const db = life.module.db!;
  keepExport(db, exportText(newerExport(FIRST)), "made-up/Timeline.json", at(10, "09:00"));
  keepRecorderBatches(db, recorderBatches(FIRST), NOW);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

/** The viewer's reads with the exercise module on (its database open, as the viewer's would be: the table reads only that it is). */
const withExercise = (): Reads => ({ ...life.reads(), modules: new Map([...life.reads().modules, ["exercise", life.module.db!]]) });

const tab = walksTab();
const PAGE = { sort: "when", direction: "asc" as const, offset: 0, limit: 50, after: null };
const rows = (reads: Reads, choices: Record<string, string[]> = {}) => rowsOf(reads, tab, { ...NO_FILTERS, choices }, PAGE).rows;
/** Day 7's walk, which the phone's motion alone tells of, and day 9's evening walk. */
const ASKED_OF = "walk-from-00000000-0000-4000-8000-000000002001";
const EVENING = "walk-from-00000000-0000-4000-8000-000000002007";
const APP = { surface: "app" as const, who: null, why: "made-up: it was a walk" };

describe("the Walks and rides table", () => {
  it("lists each walk with how it stands, its length, its stops and its ends by name, and tells each stop's times in the drawer", () => {
    expect(rows(withExercise()).map(({ cells }) => [cells.when, cells.what, cells.standing, cells.length, cells.stops, cells.from, cells.to])).toEqual([
      [at(7, "16:20"), "Walk", "Was it a walk?", 38 * 60, null, null, null],
      [at(9, "08:58"), "Walk", "On your calendar", 25 * 60, null, "Home", null],
      [at(9, "19:12"), "Walk", "On your calendar", 84 * 60, 2, "Home", "Home"],
    ]);
    const { more, places } = tab.detail(withExercise(), String(recordNumber(EVENING)));
    expect(more.map((field) => [field.label, field.value])).toEqual([
      ["Ended", at(9, "20:36")], ["Stop 1", "7:38 pm to 7:43 pm, 5 min"], ["Stop 2", "8:02 pm to 8:16 pm, 14 min"], ["Known from", "Your phone's motion and its location"], ["Points", 11], ["Record", EVENING],
    ]);
    expect(places).toEqual([{ label: "The day on the Location page", place: LOCATION_ASPECT, query: { day: day(9) } }]);
  });

  it("filters by how each stands, and counts them for the filters and the chart", () => {
    expect(rows(withExercise(), { standing: ["asked"] }).map((row) => row.cells.when)).toEqual([at(7, "16:20")]);
    expect(facetsOf(withExercise(), tab, NO_FILTERS)).toEqual({
      standing: [{ value: "written", label: "On your calendar", count: 2 }, { value: "asked", label: "Was it a walk?", count: 1 }],
      what: [{ value: "walk", label: "Walk", count: 3 }],
    });
    const chart = volumeOf(withExercise(), tab, { ...NO_FILTERS, from: at(8, "06:00"), to: at(10, "06:00") }, { measure: "minutes", grain: "day", split: "standing" });
    expect(chart).toMatchObject({ grain: "day", split: "standing", total: 109 });
  });

  it("has no rows with the exercise module off: nothing would keep one", () => {
    expect(rows(life.reads())).toEqual([]);
  });
});

describe("the calendar's Walked? cards", () => {
  it("are the walks he is asked of alone", () => {
    const cards = ASKED.cards!.of(rows(withExercise(), ASKED.cards!.choices!(new Set())), {});
    expect(cards.map((card) => [card.kind, card.title, card.at])).toEqual([[WALKS_AND_RIDES, "Walk?", at(7, "16:20")]]);
  });
});

describe("what a walk counts as, changed in the drawer", () => {
  it("is written as it is said, its card gone, kept in the record of edits, and undone", async () => {
    const standIn = exerciseStandIn([], life);
    const id = String(recordNumber(ASKED_OF));
    const edits = life.edits();
    expect(edits.state(WALKS_AND_RIDES, id).fields.counts).toMatchObject({ value: null });

    const done = await standIn.offered(edits.edit(WALKS_AND_RIDES, id, "counts", "walk", APP));
    expect(done).toMatchObject({ id, gone: false, state: { fields: { counts: { value: "walk" } } } });
    expect(standIn.kept.get(ASKED_OF)).toMatchObject({ family: "walk", start: at(7, "16:20"), end: at(7, "16:58"), saidAt: expect.any(Number) });
    expect(rows(withExercise(), { standing: ["asked"] })).toEqual([]);

    await standIn.offered(edits.undo(done.edit!, APP));
    expect(standIn.kept.has(ASKED_OF)).toBe(false);
    expect(rows(withExercise())[0].cells.standing).toBe("Was it a walk?");
  });

  it("takes a written walk off as neither; an undo is refused once he has said otherwise since", async () => {
    const standIn = exerciseStandIn([], life);
    const id = String(recordNumber(EVENING));
    const edits = life.edits();
    const gone = await standIn.offered(edits.edit(WALKS_AND_RIDES, id, "counts", "neither", APP));
    expect([standIn.kept.has(EVENING), rows(withExercise())[2].cells.standing]).toEqual([false, "Neither, by your word"]);
    await standIn.offered(edits.edit(WALKS_AND_RIDES, id, "counts", "ride", APP));
    await expect(standIn.offered(edits.undo(gone.edit!, APP))).rejects.toThrow(/has changed since: it is A ride now/);
  });

  it("is refused with the exercise module off, saying why", async () => {
    await expect(Effect.runPromise(life.edits().edit(WALKS_AND_RIDES, String(recordNumber(EVENING)), "counts", "neither", APP))).rejects.toThrow(EXERCISE_OFF);
  });
});
