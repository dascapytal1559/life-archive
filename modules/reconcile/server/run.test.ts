// The day reconcile end to end (run.ts) on made-up days, with stand-ins for the AI and for every module it reads and
// writes (../testing/standIns.ts): no AI is asked and no picture is anyone's. It holds the captain's rules for meals:
// photos that match a meal he described join it, made from his journal's words when he logged none, titled by its dish;
// a photo of the same sitting joins that meal; photos at a meal he described that do not match it wait for him to say
// one meal or two; the rest are meals from his photos alone, asked ("Lunch: noodle soup?"); a meal of photos alone is
// given his journal's words when he writes of it later; every meal that holds photos is at its first photo's time, both
// ways, and his later words retitle what he logged; photos taken during a workout join it; only his own photographs are
// looked at; and the dry run says what a run would do, writing nothing. His answer behind a run under way waits on a
// clock of the test's own, so the test waits out none of it.

import { it as effectIt } from "@effect/vitest";
import { Deferred, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";
import { addDays, Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { madeUpDayAi, MADE_UP_LUNCH } from "../fixtures/madeUpDay.ts";
import { LogbookEntries, PhotoPictures, type ExerciseSession, type LoggedEntry } from "../services.ts";
import { AiFailed, counted, type DayAi } from "./ai.ts";
import { settleMade } from "./gone.ts";
import { LookFailed, ModelsMissing } from "./look.ts";
import { planDay, WOULD } from "./dryRun.ts";
import type { ReadMeal } from "./read.ts";
import { PHOTO_TIME, READER } from "./logged.ts";
import { runDay, runLine } from "./run.ts";
import { ANSWER_WAIT_MS, dayDone, photosLoaded, Runs, waitForPhotos } from "./schedule.ts";
import { settle } from "./settle.ts";
import type { ReconcileStore } from "./store.ts";
import { mealLook, planOf, standInAi, standInCalendar, standInJournal, standInLogbook, standInPhotos, standInPlans, standInWorkouts, storeOf, type MadeUpPhoto } from "../testing/standIns.ts";

/** The made-up day of the testing data: its photos by their ids, as the photos module paints them. */
const MADE_UP_DAY = "2026-12-14";
const TIMES = ["10:05", "12:40", "16:20", "19:05", "19:08", "19:12", "19:45", "06:55", "15:40"];
const MADE_UP: MadeUpPhoto[] = TIMES.map((time, at) => ({ id: `MADE-UP-DAY-${String(at).padStart(2, "0")}`, taken: wallClock(MADE_UP_DAY, time) }));
const DINNER: LoggedEntry = { key: { module: "logbook", origin: "logbook", nativeId: "entry/7" }, kind: "meal", what: "Dinner", day: MADE_UP_DAY, time: "19:00", at: wallClock(MADE_UP_DAY, "19:00"), timeBasis: "user_stated", toldAt: 1, note: "A made-up note: miso salmon with a green salad." };
const RUN: ExerciseSession = {
  key: { module: "exercise", origin: "polar", nativeId: "MadeUpRecent0" },
  copies: [{ module: "exercise", origin: "polar", nativeId: "MadeUpRecent0" }, { module: "exercise", origin: "garmin", nativeId: "made-up-copy" }],
  family: "run", start: wallClock(MADE_UP_DAY, "06:41"), end: wallClock(MADE_UP_DAY, "07:13"),
};
const key = (nativeId: string): EntryKey => ({ module: "logbook", origin: "logbook", nativeId });

/** A run over `day` with `ai`, the services `layer`, and the calendar `calendar`; its store `store`. */
function runner(store: ReconcileStore, ai: DayAi, layer: Layer.Layer<never>, calendar = standInCalendar()) {
  const parts = (pictures = true) => {
    const asked = { calls: 0 };
    return { store, ai: counted(ai, asked), calendar, pictures, asked };
  };
  return {
    layer,
    run: (day: string, pictures = true) => Effect.runPromise(runDay(parts(pictures), day).pipe(Effect.provide(layer))),
    plan: (day: string) => Effect.runPromise(planDay(parts(), day).pipe(Effect.provide(layer))),
    settle: (id: number, answer: "one" | "two", there: (entry: EntryKey) => boolean = () => true) =>
      Effect.runPromise(settle(store, id, answer, null, there).pipe(Effect.provide(layer))),
  };
}

const linked = (store: ReconcileStore, day = MADE_UP_DAY) => store.linksOn(day).map((link) => [link.uuid, link.kind, link.entry.nativeId, link.how]);

describe("the reconcile over the made-up day", () => {
  const setUp = ({ entries = [{ ...DINNER }], journal = {} as Record<string, string>, photos = MADE_UP } = {}) => {
    const store = storeOf();
    const logbook = standInLogbook(entries);
    const pictures = standInPhotos(photos);
    const layer = Layer.mergeAll(logbook.layer, standInJournal(journal), standInWorkouts([RUN]).layer, pictures.layer) as Layer.Layer<never>;
    const calendar = standInCalendar({ times: { MadeUpRecent0: RUN.start, "entry/7": wallClock(MADE_UP_DAY, "19:00"), "entry/20": wallClock(MADE_UP_DAY, "15:40") } });
    return { store, logbook, pictures, ...runner(store, madeUpDayAi, layer, calendar) };
  };

  it("joins the dinner and its dessert to the dinner he logged and times it by its first photo, makes a lunch of photos alone but no snack, and attaches the run's photo to the run", async () => {
    const { store, logbook, pictures, run } = setUp();
    const ran = await run(MADE_UP_DAY);
    expect(ran).toMatchObject({ day: MADE_UP_DAY, photos: 9, meals: 6, described: 1, joined: 5, made: 0, alone: 1, attached: 1, retimed: 1, conflicts: 0, worded: 0, journals: "none", pictures: true, calls: 0, error: null });
    // The lunch nobody described, titled by its time of day and the dish seen, asked, at its first photo's time; the
    // afternoon's fruit plate is a snack, which the reconcile logs none of, so it is in no meal and nothing is asked of it.
    expect(logbook.added.map(({ entry, by }) => [entry.what, entry.time, entry.timeSource, entry.note, by])).toEqual([
      ["Lunch: made-up noodle soup?", "12:40", PHOTO_TIME(wallClock(MADE_UP_DAY, "12:40"), 1), "", READER],
    ]);
    expect(store.conflictsOn(MADE_UP_DAY)).toEqual([]);
    expect(linked(store)).toEqual([
      ["MADE-UP-DAY-07", "exercise", "MadeUpRecent0", "during"],
      ["MADE-UP-DAY-01", "meal", "entry/100", "alone"],
      ["MADE-UP-DAY-03", "meal", "entry/7", "matched"], ["MADE-UP-DAY-04", "meal", "entry/7", "matched"], ["MADE-UP-DAY-05", "meal", "entry/7", "matched"],
      ["MADE-UP-DAY-06", "meal", "entry/7", "matched"],
    ]);
    // The dinner he logged at 19:00 is at its first photo's time now, read from his photos; when he told it stays.
    expect(logbook.entries.find((one) => one.key.nativeId === "entry/7")).toMatchObject({ time: "19:05", timeBasis: "data_recorded", toldAt: 1 });
    expect(logbook.corrected).toEqual([{ nativeId: "entry/7", change: { at: { day: MADE_UP_DAY, time: "19:05", timeSource: PHOTO_TIME(wallClock(MADE_UP_DAY, "19:05"), 4) } } }]);
    expect(store.sourcesOf([DINNER.key]).filter((row) => row.role === "time")).toEqual([expect.objectContaining({ source: "photo", ref: "MADE-UP-DAY-03", how: "photos" })]);
    // Its reads of his pictures are its own, every one of his photos of the day once.
    expect(pictures.reads).toEqual([{ reader: READER, ids: MADE_UP.map((photo) => photo.id).sort((a, b) => MADE_UP.find((p) => p.id === a)!.taken - MADE_UP.find((p) => p.id === b)!.taken) }]);
    expect(store.runOf(MADE_UP_DAY)).toMatchObject({ joined: 5, alone: 1, attached: 1, error: null, failures: 0 });
  });

  it("as a dry run writes nothing anywhere, and says each event it would file or change with its time and sources; the run then does just that", async () => {
    const { store, logbook, plan, run } = setUp();
    const would = await plan(MADE_UP_DAY);
    expect(logbook.added).toEqual([]);
    expect(logbook.corrected).toEqual([]);
    expect(logbook.entries).toEqual([DINNER]);
    expect(store.linksOn(MADE_UP_DAY)).toEqual([]);
    expect(store.runOf(MADE_UP_DAY)).toBeNull();
    expect(would.counts).toMatchObject({ photos: 9, joined: 5, alone: 1, attached: 1, retimed: 1, error: null });
    const shown = would.events.map(({ kind, entry, does, title, time, basis, confidence, sources }) => ({ kind, entry: entry?.nativeId ?? null, does, title, time, basis, confidence, photos: sources.filter((one) => one.role === "attached").length }));
    expect(shown).toEqual([
      { kind: "exercise", entry: "MadeUpRecent0", does: ["attach"], title: "A made-up event", time: "06:41", basis: null, confidence: null, photos: 1 },
      { kind: "meal", entry: null, does: ["make", "attach"], title: "Lunch: made-up noodle soup?", time: "12:40", basis: "data_recorded", confidence: "photos-only", photos: 1 },
      { kind: "meal", entry: "entry/7", does: ["retime", "attach"], title: "A made-up event", time: "19:05", basis: "data_recorded", confidence: "agree", photos: 4 },
    ]);
    expect(would.events[2]!.timeSource).toBe(PHOTO_TIME(wallClock(MADE_UP_DAY, "19:05"), 4));
    expect(would.conflicts).toEqual([]);
    expect(JSON.stringify(would)).not.toContain("dry-run");
    const ran = await run(MADE_UP_DAY);
    expect(ran).toMatchObject({ joined: 5, alone: 1, attached: 1, retimed: 1 });
    // A dry run after it would do nothing more.
    const after = await plan(MADE_UP_DAY);
    expect(after.counts).toMatchObject({ joined: 0, made: 0, alone: 0, retimed: 0 });
    expect(after.events.filter((event) => event.does.length > 0)).toEqual([]);
  });

  it("erases a meal it made of a kind it may no longer log, with its photos, as its run begins, but one he has edited since, and says so in its dry run", async () => {
    // A snack it made of the afternoon's photo before the captain's word of 10 Dec, and a breakfast he has edited since.
    const snack: LoggedEntry = { key: key("entry/20"), kind: "meal", what: "Snack: made-up fruit plate?", day: MADE_UP_DAY, time: "15:40", at: wallClock(MADE_UP_DAY, "15:40"), timeBasis: "data_recorded", toldAt: 1, note: "" };
    const breakfast: LoggedEntry = { ...snack, key: key("entry/21"), what: "Breakfast: made-up toast", time: "09:30", at: wallClock(MADE_UP_DAY, "09:30") };
    const { store, logbook, plan, run } = setUp({ entries: [{ ...DINNER }, snack, breakfast] });
    for (const entry of [snack, breakfast]) {
      logbook.logged(entry.key.nativeId, READER);
      store.made({ entry: entry.key, kind: "meal", day: MADE_UP_DAY, from: "photos" }, 1);
    }
    logbook.edit("entry/21", "owner", "words");
    store.link({ uuid: "MADE-UP-DAY-08", kind: "meal", entry: snack.key, day: MADE_UP_DAY, taken: wallClock(MADE_UP_DAY, "15:40"), how: "alone" }, 1);

    const would = await plan(MADE_UP_DAY);
    expect(would.erased).toEqual(['"A made-up event" at 15:40, a meal it made']);
    expect(logbook.erased).toEqual([]);
    expect(store.isMade(snack.key)).toBe(true);

    const ran = await run(MADE_UP_DAY);
    expect(ran).toMatchObject({ erased: 1, alone: 1, error: null });
    expect(logbook.erased).toEqual(["entry/20"]);
    expect(logbook.added.map(({ entry }) => entry.what)).toEqual(["Lunch: made-up noodle soup?"]);
    expect(store.linksOf([snack.key])).toEqual([]);
    // His now: still there, and never the reconcile's to erase again.
    expect(logbook.entries.map((one) => one.key.nativeId)).toContain("entry/21");
    expect(store.isMade(breakfast.key)).toBe(false);
    expect((await run(MADE_UP_DAY)).erased).toBe(0);
  });

  it("as a dry run lists an event of the small hours after the day's evening after that evening, as the Events page does", async () => {
    const late = (time: string) => wallClock(addDays(MADE_UP_DAY, 1), time);
    const lateRun: ExerciseSession = { ...RUN, start: late("00:41"), end: late("01:13") };
    const photos = MADE_UP.map((photo) => (photo.id === "MADE-UP-DAY-07" ? { ...photo, taken: late("00:55") } : photo));
    const layer = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInJournal({}), standInWorkouts([lateRun]).layer, standInPhotos(photos).layer) as Layer.Layer<never>;
    const calendar = standInCalendar({ times: { MadeUpRecent0: lateRun.start, "entry/7": wallClock(MADE_UP_DAY, "19:00") } });
    const would = await runner(storeOf(), madeUpDayAi, layer, calendar).plan(MADE_UP_DAY);
    expect(would.events.map((event) => [event.kind, event.time])).toEqual([["meal", "12:40"], ["meal", "19:05"], ["exercise", "00:41"]]);
  });

  it("makes nothing twice when the day is run again, and a photo he took out stays out of every event of its kind", async () => {
    const { store, logbook, run } = setUp();
    await run(MADE_UP_DAY);
    const tart = store.linksOn(MADE_UP_DAY).find((link) => link.uuid === "MADE-UP-DAY-06")!;
    const ran = store.linksOn(MADE_UP_DAY).find((link) => link.uuid === "MADE-UP-DAY-07")!;
    store.removeLink(tart.id, 1);
    store.removeLink(ran.id, 1);
    expect(await run(MADE_UP_DAY)).toMatchObject({ joined: 0, made: 0, alone: 0, attached: 0, retimed: 0, error: null });
    expect(logbook.added).toHaveLength(1);
    expect(linked(store).map(([uuid]) => uuid)).toEqual(["MADE-UP-DAY-01", "MADE-UP-DAY-03", "MADE-UP-DAY-04", "MADE-UP-DAY-05"]);
  });

  it("keeps a meal it made of photos alone with its photos though the run then fails: the next look erases nothing, and the next run makes it no second time", async () => {
    // With no dinner logged, the dinner's photos are a meal of photos alone too: the second it makes.
    const store = storeOf();
    const logbook = standInLogbook([]);
    let adds = 0;
    const failingSecond: typeof logbook.service = { ...logbook.service, add: (entry, asked) => (++adds === 2 ? Effect.fail(new Error("the logbook kept no entry: made-up failure")) : logbook.service.add(entry, asked)) };
    const layerOf = (service: typeof logbook.service) =>
      Layer.mergeAll(Layer.succeed(LogbookEntries, service), standInJournal({}), standInWorkouts([RUN]).layer, standInPhotos(MADE_UP).layer) as Layer.Layer<never>;
    const calendar = standInCalendar({ times: { MadeUpRecent0: RUN.start, "entry/7": wallClock(MADE_UP_DAY, "19:00") } });
    expect(await runner(store, madeUpDayAi, layerOf(failingSecond), calendar).run(MADE_UP_DAY)).toMatchObject({ error: "the logbook kept no entry: made-up failure" });
    expect(linked(store)).toEqual([["MADE-UP-DAY-01", "meal", "entry/100", "alone"]]);
    expect(await Effect.runPromise(settleMade(store).pipe(Effect.provide(layerOf(logbook.service))))).toEqual({ erased: 0, kept: 0 });
    expect(logbook.erased).toEqual([]);
    expect(await runner(store, madeUpDayAi, layerOf(logbook.service), calendar).run(MADE_UP_DAY)).toMatchObject({ alone: 1, error: null });
    expect(logbook.added.map(({ entry }) => entry.what)).toEqual(["Lunch: made-up noodle soup?", "Dinner: made-up miso salmon?"]);
  });

  it("takes a photo he moved to another day out of the events of the day it was on, whichever day runs first, and looks at it on its new day", async () => {
    const LATER = addDays(MADE_UP_DAY, 3);
    for (const first of ["old", "new"] as const) {
      // The dessert beside the dinner, then moved three days on in Photos.
      const photos = [...MADE_UP];
      const { store, run } = setUp({ photos });
      await run(MADE_UP_DAY);
      expect(store.linksOfPhotos(["MADE-UP-DAY-06"]).map((link) => [link.day, link.entry.nativeId])).toEqual([[MADE_UP_DAY, "entry/7"]]);
      photos[6] = { ...photos[6]!, taken: wallClock(LATER, "19:45") };
      if (first === "old") {
        await run(MADE_UP_DAY);
        expect(store.linksOfPhotos(["MADE-UP-DAY-06"]), first).toEqual([]);
      }
      expect(await run(LATER), first).toMatchObject({ photos: 1, joined: 1, error: null });
      if (first === "new") await run(MADE_UP_DAY);
      // In events of its new day alone; the dinner keeps the rest.
      expect(store.linksOfPhotos(["MADE-UP-DAY-06"]).map((link) => link.day), first).toEqual([LATER]);
      expect(linked(store).map(([uuid]) => uuid), first).toEqual(["MADE-UP-DAY-07", "MADE-UP-DAY-01", "MADE-UP-DAY-03", "MADE-UP-DAY-04", "MADE-UP-DAY-05"]);
    }
  });

  it("erases a meal it made of one photo alone when he moves that photo to another day, as gone.ts erases one whose photo he deleted; a dry run says so, erasing nothing", async () => {
    const LATER = addDays(MADE_UP_DAY, 3);
    const photos = [...MADE_UP];
    const { store, logbook, run, plan } = setUp({ photos });
    await run(MADE_UP_DAY);
    const lunch = () => logbook.entries.filter((entry) => entry.what === "Lunch: made-up noodle soup?").map((entry) => entry.key);
    const [made] = lunch();
    expect(store.linksOfPhotos(["MADE-UP-DAY-01"]).map((link) => link.entry)).toEqual([made]);
    // The noodle soup moved three days on in Photos.
    photos[1] = { ...photos[1]!, taken: wallClock(LATER, "12:40") };
    const would = await plan(MADE_UP_DAY);
    expect(would.events.filter((event) => event.entry?.nativeId === made!.nativeId)).toEqual([]);
    expect(logbook.erased).toEqual([]);
    expect(lunch()).toEqual([made]);
    expect(store.isMade(made!)).toBe(true);
    await run(MADE_UP_DAY);
    expect(logbook.erased).toEqual([made!.nativeId]);
    expect(lunch()).toEqual([]);
    expect(store.isMade(made!)).toBe(false);
    // The dinner keeps its photos.
    expect(linked(store).map(([uuid]) => uuid)).toEqual(["MADE-UP-DAY-07", "MADE-UP-DAY-03", "MADE-UP-DAY-04", "MADE-UP-DAY-05", "MADE-UP-DAY-06"]);
  });

  it("with no logbook, joins no meal photo to anything, and still attaches the run's photo to the run", async () => {
    const store = storeOf();
    const { run } = runner(store, madeUpDayAi, Layer.mergeAll(standInWorkouts([RUN]).layer, standInPhotos(MADE_UP).layer) as Layer.Layer<never>);
    expect(await run(MADE_UP_DAY)).toMatchObject({ described: 0, joined: 0, alone: 0, attached: 1 });
    expect(linked(store)).toEqual([["MADE-UP-DAY-07", "exercise", "MadeUpRecent0", "during"]]);
  });

  it("with the logbook off, keeps a meal photo taken during the run out of the run, and joins it to a meal he logged once the logbook is on", async () => {
    // The noodle soup photographed during the morning run: a meal photo taken during a workout is the meal's.
    const photos = MADE_UP.map((photo) => (photo.id === "MADE-UP-DAY-01" ? { ...photo, taken: wallClock(MADE_UP_DAY, "07:00") } : photo));
    const store = storeOf();
    const calendar = standInCalendar({ times: { MadeUpRecent0: RUN.start } });
    const off = Layer.mergeAll(standInWorkouts([RUN]).layer, standInPhotos(photos).layer) as Layer.Layer<never>;
    expect(await runner(store, madeUpDayAi, off, calendar).run(MADE_UP_DAY)).toMatchObject({ joined: 0, attached: 1, error: null });
    expect(linked(store)).toEqual([["MADE-UP-DAY-07", "exercise", "MadeUpRecent0", "during"]]);
    // A breakfast is no meal the reconcile logs itself, so it is kept out of the run and in no meal; the breakfast he
    // logged takes it, whatever its kind.
    const on = (entries: LoggedEntry[]) => Layer.mergeAll(standInLogbook(entries).layer, standInWorkouts([RUN]).layer, standInPhotos(photos).layer) as Layer.Layer<never>;
    expect(await runner(store, madeUpDayAi, on([]), calendar).run(MADE_UP_DAY)).toMatchObject({ alone: 1, error: null });
    expect(linked(store).filter(([uuid]) => uuid === "MADE-UP-DAY-01")).toEqual([]);
    const breakfast: LoggedEntry = { key: key("entry/9"), kind: "meal", what: "Breakfast", day: MADE_UP_DAY, time: "07:05", at: wallClock(MADE_UP_DAY, "07:05"), timeBasis: "user_stated", toldAt: 1, note: "" };
    await runner(store, madeUpDayAi, on([breakfast]), calendar).run(MADE_UP_DAY);
    expect(linked(store).filter(([uuid]) => uuid === "MADE-UP-DAY-01").map(([, kind, id]) => [kind, id])).toEqual([["meal", "entry/9"]]);
  });

  it("when fewer pictures come back than were asked for, attaches and joins none, and keeps the run as not done", async () => {
    const store = storeOf();
    const photos = standInPhotos(MADE_UP);
    // His library loaded again mid-read: the photos module hands over all but the lunch.
    const short = Layer.succeed(PhotoPictures, { ...photos.service, pictures: (ids, reader) => photos.service.pictures(ids, reader).pipe(Effect.map((got) => new Map([...got].filter(([id]) => id !== "MADE-UP-DAY-01")))) });
    const layer = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInWorkouts([RUN]).layer, short) as Layer.Layer<never>;
    expect(await runner(store, madeUpDayAi, layer).run(MADE_UP_DAY)).toMatchObject({ joined: 0, attached: 0, error: "his photos were not looked at: 1 of the 9 pictures asked for were not handed over", failures: 1 });
    expect(store.linksOn(MADE_UP_DAY)).toEqual([]);
  });

  it("with no models to look at his photos, joins and attaches none of them, still reads his words, and keeps the run as finished, saying his photos were not looked at and why", async () => {
    const missing = "SigLIP2 is not in its folder (/made-up/siglip2)";
    const unlooked: DayAi = { ...madeUpDayAi, look: () => Effect.fail(new ModelsMissing({ message: missing })) };
    const store = storeOf();
    const journal = { [MADE_UP_DAY]: `# A made-up day\n\n${MADE_UP_LUNCH}\n` };
    const layer = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInJournal(journal), standInWorkouts([RUN]).layer, standInPhotos(MADE_UP).layer) as Layer.Layer<never>;
    const kept = await runner(store, unlooked, layer).run(MADE_UP_DAY);
    expect(kept).toMatchObject({ photos: 9, journals: "day", described: 2, joined: 0, alone: 0, attached: 0, conflicts: 0, calls: 1, error: null, unlooked: missing, failures: 0 });
    expect(store.linksOn(MADE_UP_DAY)).toEqual([]);
    expect(runLine(kept)).toContain(`9 photos (not looked at: models missing, ${missing})`);
  });

  it("where the models failed, or his photos were not loaded, keeps the meals' conflicts and sources it kept before as they were", async () => {
    const journal = { [MADE_UP_DAY]: `# A made-up day\n\n${MADE_UP_LUNCH}\n` };
    const store = storeOf();
    const layer = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInJournal(journal), standInWorkouts([RUN]).layer, standInPhotos(MADE_UP).layer) as Layer.Layer<never>;
    const calendar = standInCalendar({ times: { MadeUpRecent0: RUN.start, "entry/7": wallClock(MADE_UP_DAY, "19:00") } });
    await runner(store, madeUpDayAi, layer, calendar).run(MADE_UP_DAY);
    const conflicts = store.conflictsOn(MADE_UP_DAY);
    const sources = store.sourcesOn(MADE_UP_DAY);
    expect(conflicts).toEqual([expect.objectContaining({ kind: "meal", meal: "lunch", answer: null })]);
    expect(sources.filter((row) => row.role === "time")).toHaveLength(1);
    const unlooked: DayAi = { ...madeUpDayAi, look: () => Effect.fail(new LookFailed({ message: "made-up: an answer could not be read" })) };
    expect(await runner(store, unlooked, layer, calendar).run(MADE_UP_DAY)).toMatchObject({ error: "his photos were not looked at: made-up: an answer could not be read" });
    expect([store.conflictsOn(MADE_UP_DAY), store.sourcesOn(MADE_UP_DAY)]).toEqual([conflicts, sources]);
    expect(await runner(store, madeUpDayAi, layer, calendar).run(MADE_UP_DAY, false)).toMatchObject({ pictures: false, error: null });
    expect([store.conflictsOn(MADE_UP_DAY), store.sourcesOn(MADE_UP_DAY)]).toEqual([conflicts, sources]);
  });

  it("keeps a run that failed, saying why, and one that broke, joining nothing", async () => {
    const failing: DayAi = { read: () => Effect.fail(new AiFailed({ message: "the AI did not answer in time" })), held: () => Effect.die("never asked"), places: () => Effect.die("never asked"), look: () => Effect.die("never asked") };
    const store = storeOf();
    const journal = { [MADE_UP_DAY]: `# A made-up day\n\n${MADE_UP_LUNCH}\n` };
    const layer = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInJournal(journal), standInWorkouts([RUN]).layer, standInPhotos(MADE_UP).layer) as Layer.Layer<never>;
    expect(await runner(store, failing, layer).run(MADE_UP_DAY)).toMatchObject({ photos: 9, joined: 0, error: "the AI did not answer in time", failures: 1 });
    expect(store.linksOn(MADE_UP_DAY)).toEqual([]);
    const broken: DayAi = { ...failing, read: () => Effect.die(new Error("database is locked")) };
    expect(await runner(store, broken, layer).run(MADE_UP_DAY)).toMatchObject({ error: "the run broke: database is locked", failures: 2 });
  });

  it("without his photos loaded, asks the AI nothing of them and says it ran without pictures", async () => {
    const store = storeOf();
    const { ai, asked } = standInAi();
    const layer = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInPhotos(MADE_UP).layer) as Layer.Layer<never>;
    expect(await runner(store, ai, layer).run(MADE_UP_DAY, false)).toMatchObject({ photos: 0, pictures: false, calls: 0, error: null });
    expect(asked).toEqual([]);
    const unloaded = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInPhotos(MADE_UP, { loaded: false }).layer) as Layer.Layer<never>;
    expect(await runner(store, ai, unloaded).run(MADE_UP_DAY)).toMatchObject({ photos: 0, pictures: false });
  });

  it("off a Mac, where no library can ever be loaded, waits for none and keeps the day done without pictures, as with the photos module off", async () => {
    const store = storeOf();
    const layer = Layer.mergeAll(standInLogbook([{ ...DINNER }]).layer, standInPhotos(MADE_UP, { loaded: false, canLoad: false }).layer) as Layer.Layer<never>;
    expect(await Effect.runPromise(waitForPhotos(photosLoaded).pipe(Effect.provide(layer)))).toBe(true);
    const ran = await runner(store, madeUpDayAi, layer).run(MADE_UP_DAY);
    expect(ran).toMatchObject({ photos: 0, pictures: true, error: null });
    expect(dayDone({ ...ran, at: wallClock(addDays(MADE_UP_DAY, 1), "06:00") })).toBe(true);
  });

  it("looks at none but his own photographs, and attaches none other", async () => {
    const photos = MADE_UP.map((photo) => (photo.id === "MADE-UP-DAY-04" || photo.id === "MADE-UP-DAY-07" ? { ...photo, own: false } : photo));
    const { store, pictures, run } = setUp({ photos });
    expect(await run(MADE_UP_DAY)).toMatchObject({ photos: 7, attached: 0 });
    expect(pictures.reads[0]!.ids).not.toContain("MADE-UP-DAY-04");
    expect(linked(store).map(([uuid]) => uuid)).not.toContain("MADE-UP-DAY-04");
    expect(linked(store).map(([uuid]) => uuid)).not.toContain("MADE-UP-DAY-07");
  });

  it("holds the lunch photo at the lunch his journal tells of without naming its dish, and makes the lunch from his words when he says they are one", async () => {
    const journal = { [MADE_UP_DAY]: `# A made-up day\n\n${MADE_UP_LUNCH}\n` };
    const { store, logbook, run, settle: answer } = setUp({ journal });
    expect(await run(MADE_UP_DAY)).toMatchObject({ journals: "day", described: 2, alone: 0, conflicts: 1, calls: 1 });
    const [conflict] = store.conflictsOn(MADE_UP_DAY);
    expect(conflict).toMatchObject({ kind: "meal", event: null, meal: "lunch", title: "Lunch: made-up noodle soup?", told: { meal: "lunch", words: MADE_UP_LUNCH, entry: null } });
    await answer(conflict!.id, "one");
    expect(logbook.added.at(-1)).toMatchObject({ entry: { what: "Lunch", time: "12:40", note: MADE_UP_LUNCH } });
    expect(store.linksOf([logbook.entries.at(-1)!.key]).map((link) => [link.uuid, link.how])).toEqual([["MADE-UP-DAY-01", "matched"]]);
    expect(await run(MADE_UP_DAY)).toMatchObject({ conflicts: 0, made: 0, alone: 0 });
  });
});

describe("a dinner his journal tells of", () => {
  // A made-up day of its own: four photos of one dinner minutes apart, and a walk.
  const DAY = "2026-03-10";
  const JOURNAL = "# A made-up day\n\nA long walk by the river.\n\nFor dinner we made a lemon chicken with roast vegetables, and it was very good.\n";
  const QUOTE = "For dinner we made a lemon chicken with roast vegetables, and it was very good.";
  const SHOTS: MadeUpPhoto[] = ["19:01", "19:03", "19:04", "19:07"].map((time, i) => ({ id: `DINNER-${i}`, taken: wallClock(DAY, time) }));
  const PHOTOS = [...SHOTS, { id: "WALK", taken: wallClock(DAY, "16:00") }];
  /** The AI: the dinner photos are dinner ("made-up fish"), scored `score` against a meal of chicken; his journal tells of a lemon chicken dinner. */
  const aiOf = ({ score = (_id: string): number => 8, meals = (): ReadMeal[] => [{ meal: "dinner", dish: "lemon chicken", food: "lemon chicken with roast vegetables", quote: QUOTE, time: null, number: null, saidAt: 50 }] } = {}) =>
    standInAi({
      read: (input) => (input.journals.length > 0 ? meals() : []),
      look: (id, told) => (id.startsWith("DINNER") ? mealLook("made-up fish", ["chicken"], told, score(id)) : null),
    }).ai;
  const setUp = (entries: LoggedEntry[] = [], journal: Record<string, string> = { [DAY]: JOURNAL }, ai = aiOf(), photos = PHOTOS) => {
    const store = storeOf();
    const logbook = standInLogbook(entries);
    const layer = Layer.mergeAll(logbook.layer, standInJournal(journal, { [DAY]: 50 }), standInPhotos(photos).layer) as Layer.Layer<never>;
    return { store, logbook, ...runner(store, ai, layer) };
  };

  it("makes a dinner from his journal's words, at its first photo's time, his sentence its note, with all four photos; and nothing again on a second run", async () => {
    const { store, logbook, run } = setUp();
    expect(await run(DAY)).toMatchObject({ photos: 5, meals: 4, described: 1, joined: 4, made: 1, alone: 0, error: null });
    expect(logbook.added).toEqual([{ entry: { kind: "meal", what: "Dinner: lemon chicken", day: DAY, time: "19:01", timeSource: PHOTO_TIME(wallClock(DAY, "19:01"), 4), note: QUOTE }, by: READER, why: expect.stringMatching(/His journal for 2026-03-10 tells of this dinner/) }]);
    expect(store.linksOf([key("entry/100")]).map((link) => link.uuid)).toEqual(["DINNER-0", "DINNER-1", "DINNER-2", "DINNER-3"]);
    expect(store.sourcesOf([key("entry/100")]).filter((row) => row.role !== "attached").map((row) => [row.source, row.role, row.how])).toEqual([["journal", "identity", "said"], ["photo", "time", "photos"]]);
    await run(DAY);
    expect(logbook.added).toHaveLength(1);
  });

  it("makes the dinner at the first photo it holds, a photo of the same sitting that scored low among them, whatever time he said", async () => {
    const ai = aiOf({ score: (id) => (id === "DINNER-0" ? 1 : 8), meals: () => [{ meal: "dinner", dish: "lemon chicken", food: "lemon chicken with roast vegetables", quote: QUOTE, time: "20:00", number: null, saidAt: 50 }] });
    const { store, logbook, run } = setUp([], { [DAY]: JOURNAL }, ai);
    expect(await run(DAY)).toMatchObject({ joined: 4, made: 1, conflicts: 0 });
    expect(logbook.added.map(({ entry }) => [entry.what, entry.time])).toEqual([["Dinner: lemon chicken", "19:01"]]);
    expect(store.linksOf([key("entry/100")]).map((link) => link.how)).toEqual(["matched", "matched", "matched", "matched"]);
  });

  it("with no journal, makes the dinner of the photos alone, titled by their time of day and asked", async () => {
    const { logbook, run } = setUp([], {});
    expect(await run(DAY)).toMatchObject({ journals: "none", described: 0, joined: 4, made: 0, alone: 1 });
    expect(logbook.added.map(({ entry }) => [entry.what, entry.time, entry.note])).toEqual([["Dinner: made-up fish?", "19:01", ""]]);
  });

  it("holds photos that do not match the dinner he logged, taken at it, for him to settle: two meals makes them one of their own, and a run again asks nothing", async () => {
    const salmon: LoggedEntry = { key: key("entry/5"), kind: "meal", what: "Dinner: miso salmon", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 1, note: "" };
    const { store, logbook, run, settle: answer } = setUp([salmon], {});
    expect(await run(DAY)).toMatchObject({ described: 1, joined: 0, made: 0, alone: 0, conflicts: 1, error: null });
    const [conflict] = store.conflictsOn(DAY);
    expect(conflict).toMatchObject({ kind: "meal", event: null, title: "Dinner: made-up fish?", told: { entry: salmon.key } });
    await run(DAY);
    expect(store.conflictsOn(DAY).map((one) => one.id)).toEqual([conflict!.id]);
    await answer(conflict!.id, "two");
    expect(logbook.added.map(({ entry }) => [entry.what, entry.time])).toEqual([["Dinner: made-up fish?", "19:01"]]);
    expect(store.linksOf([key("entry/100")]).map((link) => link.how)).toEqual(["alone", "alone", "alone", "alone"]);
    await expect(answer(conflict!.id, "one")).rejects.toThrow(/answered already: two/);
    expect(await run(DAY)).toMatchObject({ joined: 0, alone: 0, conflicts: 0 });
    // His own dinner keeps its time: no photo is his.
    expect(logbook.entries.find((one) => one.key.nativeId === "entry/5")).toMatchObject({ time: "19:00" });
  });

  effectIt.effect("answers a conflict as the store holds it once the run under way has ended: one that run settled away is refused, and two answers to one conflict make one meal", () =>
    Effect.gen(function* () {
      const salmon: LoggedEntry = { key: key("entry/5"), kind: "meal", what: "Dinner: miso salmon", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 1, note: "" };
      /** What each of his `answers` to the day's conflict came to, asked while a run is under way that does `during` as it ends. */
      const behindARun = (store: ReconcileStore, layer: Layer.Layer<never>, during: () => void, answers: ReadonlyArray<"one" | "two">) =>
        Effect.gen(function* () {
          const runs = new Runs(() => Effect.die("no run in this test"));
          const ends = yield* Deferred.make<void>();
          const run = yield* runs.alone(Deferred.await(ends).pipe(Effect.andThen(Effect.sync(during)))).pipe(Effect.forkChild({ startImmediately: true }));
          const id = store.conflictsOn(DAY)[0]!.id;
          const asked = yield* Effect.forEach(answers, (answer) =>
            runs.soon(settle(store, id, answer, null, () => true)).pipe(
              Effect.provide(layer),
              Effect.match({ onSuccess: () => "made", onFailure: (error) => error.message }),
              Effect.forkChild({ startImmediately: true }),
            ));
          // Half the time an answer waits, the run still under way: none is made. The run ends, and each is by the end of its wait.
          yield* TestClock.adjust(ANSWER_WAIT_MS / 2);
          expect(asked.filter((one) => one.pollUnsafe() !== undefined)).toEqual([]);
          yield* Deferred.succeed(ends, undefined);
          yield* Fiber.join(run);
          yield* TestClock.adjust(ANSWER_WAIT_MS / 2);
          return yield* Effect.forEach(asked, (one) => Fiber.join(one));
        });

      const settledAway = setUp([salmon], {});
      yield* Effect.promise(() => settledAway.run(DAY));
      const answered = yield* behindARun(settledAway.store, settledAway.layer, () => settledAway.store.keepConflicts(DAY, ["meal"], [], 2), ["two"]);
      expect(answered).toEqual([expect.stringMatching(/is gone/)]);
      expect(settledAway.logbook.added).toEqual([]);

      const twice = setUp([salmon], {});
      yield* Effect.promise(() => twice.run(DAY));
      const both = yield* behindARun(twice.store, twice.layer, () => {}, ["two", "two"]);
      expect(both.filter((one) => one === "made")).toHaveLength(1);
      expect(both.filter((one) => one !== "made")).toEqual([expect.stringMatching(/answered already: two/)]);
      expect(twice.logbook.added.map(({ entry }) => entry.what)).toEqual(["Dinner: made-up fish?"]);
    }));

  it("answers a conflict whose photos were joined to a meal he has since deleted, as the run does not count such a join", async () => {
    const salmon: LoggedEntry = { key: key("entry/5"), kind: "meal", what: "Dinner: miso salmon", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 1, note: "" };
    const { store, logbook, run, settle: answer } = setUp([salmon], {});
    await run(DAY);
    const [conflict] = store.conflictsOn(DAY);
    for (const photo of conflict!.photos) store.link({ uuid: photo.uuid, kind: "meal", entry: key("entry/3"), day: DAY, taken: photo.taken, how: "matched" }, 1);
    await answer(conflict!.id, "two", (entry) => entry.nativeId !== "entry/3");
    expect(logbook.added.map(({ entry }) => entry.what)).toEqual(["Dinner: made-up fish?"]);
    expect(store.linksOf([key("entry/100")])).toHaveLength(SHOTS.length);
  });

  it("gives a dinner of photos alone the words of his journal written after it, when a photo of it matches them", async () => {
    const store = storeOf();
    const logbook = standInLogbook([]);
    const photos = standInPhotos(PHOTOS);
    const before = runner(store, aiOf(), Layer.mergeAll(logbook.layer, standInJournal({}), photos.layer) as Layer.Layer<never>);
    expect(await before.run(DAY)).toMatchObject({ alone: 1 });
    const after = runner(store, aiOf(), Layer.mergeAll(logbook.layer, standInJournal({ [DAY]: JOURNAL }), photos.layer) as Layer.Layer<never>);
    const would = await after.plan(DAY);
    expect(would.counts).toMatchObject({ worded: 1, made: 0, conflicts: 0 });
    expect(would.events.map(({ entry, does, title, note }) => ({ entry: entry?.nativeId, does, title, note }))).toEqual([{ entry: "entry/100", does: ["correct"], title: "Dinner: lemon chicken", note: QUOTE }]);
    expect(await after.run(DAY)).toMatchObject({ worded: 1, made: 0, alone: 0, conflicts: 0 });
    expect(logbook.entries[0]).toMatchObject({ what: "Dinner: lemon chicken", note: QUOTE });
    expect(store.linksOf([key("entry/100")]).map((link) => link.how)).toEqual(["matched", "matched", "matched", "matched"]);
    expect(store.madeOf(key("entry/100"))).toMatchObject({ from: "journal" });
  });

  it("joins a photo that came in late to no meal of photos alone it has handed over to the dinner he logged since", async () => {
    const store = storeOf();
    const logbook = standInLogbook([]);
    const ai = standInAi({
      read: (input) => (input.journals.length > 0 ? [{ meal: "dinner", dish: "lemon chicken", food: "lemon chicken with roast vegetables", quote: QUOTE, time: null, number: null, saidAt: 50 }] : []),
      look: (id, told) => (id.startsWith("DINNER") ? mealLook("", ["chicken"], told, 8) : id === "DESSERT" ? mealLook("made-up tart", ["tart"], told, 8) : null),
    }).ai;
    expect(await runner(store, ai, Layer.mergeAll(logbook.layer, standInJournal({}), standInPhotos(PHOTOS).layer) as Layer.Layer<never>).run(DAY)).toMatchObject({ alone: 1 });
    expect(logbook.added.map(({ entry }) => entry.what)).toEqual(["Dinner"]);
    logbook.entries.push({ key: key("entry/3"), kind: "meal", what: "Dinner: lemon chicken", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 40, note: "" });
    const late = [...PHOTOS, { id: "DESSERT", taken: wallClock(DAY, "20:15") }];
    const after = runner(store, ai, Layer.mergeAll(logbook.layer, standInJournal({ [DAY]: JOURNAL }, { [DAY]: 50 }), standInPhotos(late).layer) as Layer.Layer<never>);
    expect(await after.run(DAY)).toMatchObject({ worded: 1 });
    expect(logbook.erased).toEqual(["entry/100"]);
    expect(store.linksOf([key("entry/3")]).map((link) => link.uuid)).toEqual(["DINNER-0", "DINNER-1", "DINNER-2", "DINNER-3"]);
    expect(store.linksOf([key("entry/100")])).toEqual([]);
    expect(store.linksOn(DAY).find((link) => link.uuid === "DESSERT")?.entry).not.toEqual(key("entry/100"));
  });

  it("joins a photo that came in late to the meal of photos alone his journal's words were given to, when he logged no meal of it", async () => {
    const store = storeOf();
    const logbook = standInLogbook([]);
    const ai = standInAi({
      read: (input) => (input.journals.length > 0 ? [{ meal: "dinner", dish: "lemon chicken", food: "lemon chicken with roast vegetables", quote: QUOTE, time: null, number: null, saidAt: 50 }] : []),
      look: (id, told) => (id.startsWith("DINNER") ? mealLook("", ["chicken"], told, 8) : id === "DESSERT" ? mealLook("made-up tart", ["tart"], told, 8) : null),
    }).ai;
    expect(await runner(store, ai, Layer.mergeAll(logbook.layer, standInJournal({}), standInPhotos(PHOTOS).layer) as Layer.Layer<never>).run(DAY)).toMatchObject({ alone: 1 });
    expect(logbook.added.map(({ entry }) => entry.what)).toEqual(["Dinner"]);
    const late = [...PHOTOS, { id: "DESSERT", taken: wallClock(DAY, "20:15") }];
    const after = runner(store, ai, Layer.mergeAll(logbook.layer, standInJournal({ [DAY]: JOURNAL }, { [DAY]: 50 }), standInPhotos(late).layer) as Layer.Layer<never>);
    expect(await after.run(DAY)).toMatchObject({ worded: 1 });
    expect(logbook.erased).toEqual([]);
    expect(logbook.added.map(({ entry }) => entry.what)).toEqual(["Dinner"]);
    expect(store.linksOf([key("entry/100")]).map((link) => link.uuid)).toEqual(["DINNER-0", "DINNER-1", "DINNER-2", "DINNER-3", "DESSERT"]);
  });

  it("times a dinner he told with no time by its photos, keeping when he told it", async () => {
    const told: LoggedEntry = { key: key("entry/3"), kind: "meal", what: "Dinner: lemon chicken", day: DAY, time: null, at: null, timeBasis: "message_received", toldAt: wallClock(DAY, "21:30"), note: "" };
    const { logbook, run } = setUp([told], {});
    expect(await run(DAY)).toMatchObject({ joined: 4, retimed: 1, made: 0, alone: 0 });
    expect(logbook.entries[0]).toMatchObject({ time: "19:01", timeBasis: "data_recorded", toldAt: wallClock(DAY, "21:30") });
  });

  it("times a dinner an agent logged at the time he told it by its first photo, though he told it after the dinner's hour and a half", async () => {
    const told: LoggedEntry = { key: key("entry/3"), kind: "meal", what: "Dinner: lemon chicken", day: DAY, time: "21:30", at: wallClock(DAY, "21:30"), timeBasis: "message_received", toldAt: wallClock(DAY, "21:30"), note: "" };
    const { logbook, store, run } = setUp([told], {});
    expect(await run(DAY)).toMatchObject({ described: 1, joined: 4, retimed: 1, made: 0, alone: 0, conflicts: 0 });
    expect(logbook.entries[0]).toMatchObject({ time: "19:01", timeBasis: "data_recorded", toldAt: wallClock(DAY, "21:30") });
    expect(store.linksOf([key("entry/3")]).map((link) => link.how)).toEqual(["matched", "matched", "matched", "matched"]);
  });

  it("titles a meal he logged by his journal's words said after he logged it, and not by words said before", async () => {
    const pho: LoggedEntry = { key: key("entry/3"), kind: "meal", what: "Dinner: pho", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 40, note: "" };
    const meals = (saidAt: number) => (): ReadMeal[] => [{ meal: "dinner", dish: "lemon chicken", food: "lemon chicken with roast vegetables", quote: QUOTE, time: null, number: 1, saidAt }];
    const later = setUp([{ ...pho }], { [DAY]: JOURNAL }, aiOf({ meals: meals(50) }));
    expect(await later.run(DAY)).toMatchObject({ corrected: 1 });
    expect(later.logbook.entries[0]).toMatchObject({ what: "Dinner: lemon chicken" });
    const earlier = setUp([{ ...pho }], { [DAY]: JOURNAL }, aiOf({ meals: meals(30) }));
    expect(await earlier.run(DAY)).toMatchObject({ corrected: 0 });
    expect(earlier.logbook.entries[0]).toMatchObject({ what: "Dinner: pho" });
    // A dinner the AI said is none of those he logged (0) is not his pho by its name: the pho keeps its title.
    const another = setUp([{ ...pho }], { [DAY]: JOURNAL }, aiOf({ meals: () => [{ ...meals(50)()[0]!, number: 0 }] }));
    expect(await another.run(DAY)).toMatchObject({ corrected: 0 });
    expect(another.logbook.entries[0]).toMatchObject({ what: "Dinner: pho" });
    // His later words need no photo: a run whose models could not look still titles it by them, and joins nothing.
    const unlooked = setUp([{ ...pho }], { [DAY]: JOURNAL }, { ...aiOf({ meals: meals(50) }), look: () => Effect.fail(new LookFailed({ message: "made-up: an answer could not be read" })) });
    expect(await unlooked.run(DAY)).toMatchObject({ corrected: 1, joined: 0, retimed: 0 });
    expect(unlooked.logbook.entries[0]).toMatchObject({ what: "Dinner: lemon chicken", time: "19:00" });
  });

  it("moves a meal an agent timed on his word to its first photo, keeping the words the agent gave it, and leaves one he edited by hand; the dry run says just what the run does", async () => {
    const pho: LoggedEntry = { key: key("entry/3"), kind: "meal", what: "Dinner: pho", day: DAY, time: "19:30", at: wallClock(DAY, "19:30"), timeBasis: "user_stated", toldAt: 40, note: "" };
    const ai = () => aiOf({ meals: () => [{ meal: "dinner", dish: "lemon chicken", food: "lemon chicken with roast vegetables", quote: QUOTE, time: null, number: 1, saidAt: 50 }] });
    const shown = (plan: Awaited<ReturnType<ReturnType<typeof setUp>["plan"]>>) => plan.events.filter((event) => event.entry?.nativeId === "entry/3").map(({ does, time }) => ({ does, time }));
    // An agent logged it, and on his word gave it its title, its note and its time ("use this photo's time").
    const agents = setUp([{ ...pho }], { [DAY]: JOURNAL }, ai());
    agents.logbook.edit("entry/3", "a-made-up-agent", "words", "time");
    const would = await agents.plan(DAY);
    expect(would.counts).toMatchObject({ retimed: 1, corrected: 0 });
    expect(shown(would)).toEqual([{ does: ["retime", "attach"], time: "19:01" }]);
    expect(await agents.run(DAY)).toMatchObject({ retimed: 1, corrected: 0 });
    expect(agents.logbook.entries[0]).toMatchObject({ what: "Dinner: pho", time: "19:01", timeBasis: "data_recorded" });
    // He moved it by hand on the Events page: his time stands, and so does its title.
    const his = setUp([{ ...pho }], { [DAY]: JOURNAL }, ai());
    his.logbook.edit("entry/3", "owner", "time");
    const kept = await his.plan(DAY);
    expect(kept.counts).toMatchObject({ retimed: 0, corrected: 0 });
    expect(shown(kept).map((event) => event.does)).toEqual([["attach"]]);
    expect(await his.run(DAY)).toMatchObject({ retimed: 0, corrected: 0 });
    expect(his.logbook.entries[0]).toMatchObject({ what: "Dinner: pho", time: "19:30", timeBasis: "user_stated" });
    expect(his.logbook.corrected).toEqual([]);
    // He logged it himself by hand on the Events page: it is his own write, neither moved nor retitled.
    const own = setUp([{ ...pho }], { [DAY]: JOURNAL }, ai());
    own.logbook.logged("entry/3", "owner");
    expect((await own.plan(DAY)).counts).toMatchObject({ retimed: 0, corrected: 0 });
    expect(await own.run(DAY)).toMatchObject({ retimed: 0, corrected: 0 });
    expect(own.logbook.entries[0]).toMatchObject({ what: "Dinner: pho", time: "19:30", timeBasis: "user_stated" });
    expect(own.logbook.corrected).toEqual([]);
  });

  it("as a dry run keeps nothing of his plans' words and checks, its conflicts, its sources or the meals it would make, and says what the run then does", async () => {
    const talk = planOf(1, DAY, "17:00", "18:00", "elsewhere");
    const walk = planOf(2, DAY, "09:00", "09:30", "plan", { word: { went: "no", start: null, end: null, words: "A made-up word of his journal's.", source: "journal", journalDay: DAY, keptBy: READER, saidAt: 1 } });
    const store = storeOf();
    const logbook = standInLogbook([]);
    const planned = standInPlans([talk, walk]);
    const said = { planId: 1, went: "yes" as const, start: null, end: null, words: "Went to the made-up talk.", journalDay: DAY, saidAt: 50 };
    const ai: DayAi = { ...aiOf(), read: (input) => aiOf().read(input).pipe(Effect.map((read) => ({ ...read, plans: [said] }))) };
    const layer = Layer.mergeAll(logbook.layer, standInJournal({ [DAY]: JOURNAL }, { [DAY]: 50 }), standInPhotos(PHOTOS).layer, planned.layer) as Layer.Layer<never>;
    const { plan, run } = runner(store, ai, layer);
    const would = await plan(DAY);
    expect(would.counts).toMatchObject({ made: 1, joined: 4, planWords: 1, conflicts: 1 });
    expect(would.conflicts.map((one) => one.kind)).toEqual(["plan"]);
    // The walk's earlier journal word is taken back, as the run takes it back: his journal says nothing of it now.
    expect(would.leftAlone).toContainEqual(expect.stringMatching(/^Made-up plan 2 at .*: no word of his and no data, so it stays a plan$/));
    expect([planned.journalWords, planned.agentWords, planned.kept, planned.named]).toEqual([[], [], [], []]);
    expect(planned.plans.map((one) => one.word?.went ?? null)).toEqual([null, "no"]);
    expect([logbook.added, logbook.corrected]).toEqual([[], []]);
    expect([store.conflictsOn(DAY), store.sourcesOn(DAY), store.linksOn(DAY), store.madeEmpty()]).toEqual([[], [], [], []]);
    expect(store.madeOf({ module: "logbook", origin: WOULD, nativeId: "would/1" })).toBeNull();
    expect(store.runOf(DAY)).toBeNull();
    expect(await run(DAY)).toMatchObject({ made: 1, joined: 4, planWords: 1, conflicts: 1 });
    expect(planned.plans.map((one) => one.word?.went ?? null)).toEqual(["yes", null]);
    expect(store.conflictsOn(DAY).map((one) => one.kind)).toEqual(["plan"]);
  });

  // The small hours after the day's evening are its own (the archive's day runs 06:00 to 06:00): a meal timed by a photo
  // taken then is on the evening's day, at that photo's moment on the next date, never a day later.
  const night = (...times: string[]): MadeUpPhoto[] => times.map((time, i) => ({ id: `DINNER-NIGHT-${i}`, taken: wallClock(addDays(DAY, 1), time) }));

  it("logs no snack of photos alone, as he took one after midnight: a snack is no meal it logs itself", async () => {
    const { store, logbook, plan, run } = setUp([], {}, aiOf(), night("00:20"));
    expect((await plan(DAY)).counts).toMatchObject({ meals: 1, joined: 0, alone: 0, conflicts: 0 });
    expect(await run(DAY)).toMatchObject({ meals: 1, joined: 0, alone: 0, conflicts: 0, error: null });
    expect([logbook.added, store.linksOn(DAY), store.conflictsOn(DAY)]).toEqual([[], [], []]);
  });

  it("makes a dinner his journal times after midnight on the evening's day, at its first photo's moment on the next date", async () => {
    const ai = aiOf({ meals: () => [{ meal: "dinner", dish: "lemon chicken", food: "lemon chicken with roast vegetables", quote: QUOTE, time: "00:30", number: null, saidAt: 50 }] });
    const { logbook, plan, run } = setUp([], { [DAY]: JOURNAL }, ai, night("00:45", "00:50"));
    const would = await plan(DAY);
    expect(would.counts).toMatchObject({ joined: 2, made: 1, alone: 0 });
    expect(would.events.map((event) => [event.title, event.time])).toEqual([["Dinner: lemon chicken", "00:45"]]);
    expect(await run(DAY)).toMatchObject({ joined: 2, made: 1, alone: 0, retimed: 0, error: null });
    // Asked for on the evening's day, and told of so: at 00:45 on the next date.
    expect(logbook.added.map(({ entry }) => [entry.what, entry.day, entry.time])).toEqual([["Dinner: lemon chicken", DAY, "00:45"]]);
    expect(logbook.entries.map((entry) => [entry.day, entry.time, entry.at])).toEqual([[DAY, "00:45", wallClock(addDays(DAY, 1), "00:45")]]);
    // A run again moves it nowhere.
    expect(await run(DAY)).toMatchObject({ made: 0, retimed: 0 });
  });

  it("moves a dinner he logged before midnight to its first photo after midnight on the same evening's day, and a run again leaves it there", async () => {
    const late: LoggedEntry = { key: key("entry/5"), kind: "meal", what: "Dinner: lemon chicken", day: DAY, time: "23:40", at: wallClock(DAY, "23:40"), timeBasis: "user_stated", toldAt: 1, note: "" };
    const { logbook, run } = setUp([late], {}, aiOf(), night("00:15", "00:20"));
    expect(await run(DAY)).toMatchObject({ joined: 2, retimed: 1, error: null });
    expect(logbook.corrected).toEqual([{ nativeId: "entry/5", change: { at: { day: DAY, time: "00:15", timeSource: PHOTO_TIME(wallClock(addDays(DAY, 1), "00:15"), 2) } } }]);
    expect(logbook.entries.map((entry) => [entry.day, entry.time, entry.at])).toEqual([[DAY, "00:15", wallClock(addDays(DAY, 1), "00:15")]]);
    expect(await run(DAY)).toMatchObject({ retimed: 0 });
    expect(logbook.corrected).toHaveLength(1);
  });

  it("links nothing to a dinner gone from the calendar, and joins its photos to the dinner he logged again", async () => {
    const store = storeOf();
    const logbook = standInLogbook([{ key: key("entry/3"), kind: "meal", what: "Dinner", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 1, note: "" }]);
    const calendar = standInCalendar();
    const layer = Layer.mergeAll(logbook.layer, standInJournal({}), standInPhotos(PHOTOS).layer) as Layer.Layer<never>;
    const { run, plan } = runner(store, aiOf(), layer, calendar);
    expect(await run(DAY)).toMatchObject({ joined: 4 });
    logbook.entries.splice(0, 1);
    calendar.gone.add("entry/3");
    logbook.entries.push({ key: key("entry/8"), kind: "meal", what: "Dinner", day: DAY, time: "19:00", at: wallClock(DAY, "19:00"), timeBasis: "user_stated", toldAt: 2, note: "" });
    expect((await plan(DAY)).counts).toMatchObject({ joined: 4, made: 0, alone: 0 });
    expect(await run(DAY)).toMatchObject({ joined: 4, made: 0, alone: 0 });
    expect(store.linksOf([key("entry/8")])).toHaveLength(4);
  });
});
