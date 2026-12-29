// His walks and rides written (writer.ts, beside the recorder's check in the module's work), his word on them kept (walksAndRides.ts's `say`), the WalksAndRides service
// (walksService.ts) and the agents' three tools (walksTools.ts, rides.ts), on the made-up town's recorder batches alone (fixtures/recorder.ts says what each is),
// never anyone's location, with a stand-in for the exercise module (testing/exercise.ts) and one for the places module's open list.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, Effect, isoAt, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_INSTALLATION, NO_SIGNALS, recorderBatches, RIDE_HOME } from "../fixtures/recorder.ts";
import { exportText, HOME, localStamp, MARKET, newerExport, PARK } from "../fixtures/timeline.ts";
import { keepExport, keepRecorderBatches } from "../fixtures/write.ts";
import locationModule from "../module.ts";
import { PlacesAround, type ExerciseSession } from "../services.ts";
import { exerciseStandIn, type ExerciseStandIn } from "../testing/exercise.ts";
import { LOCATION_HISTORY, RECORDER_VERSION } from "../wire.ts";
import { LOCATION_DATABASE } from "./db.ts";
import { storeBatch } from "./recorder.ts";
import { readBatch } from "./recorderBatch.ts";
import { LOOK_EVERY_MS as RECORDER_LOOK_EVERY_MS } from "./recorderWatch.ts";
import { EXERCISE_OFF, firstWalking, say, type Word } from "./walksAndRides.ts";
import { walksService } from "./walksService.ts";
import { walksTools } from "./walksTools.ts";
import { LOOK_EVERY_MS, nameStop, sayAndWrite, walksWriter, writeAll } from "./writer.ts";

const FIRST = "2026-03-02";
const day = (n: number) => addDays(FIRST, n);
const at = (n: number, time: string) => wallClock(day(n), time);
/** When the batches arrived: noon of day 10. */
const NOW = at(10, "12:00");

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** The records of the fixtures' walks: day 7's, which the phone's motion alone tells, day 9's to the market, and day 9's evening's. */
const [FIRST_WALK, TO_MARKET, EVENING] = [2001, 2005, 2007].map((n) => `walk-from-${id(n)}`) as [string, string, string];
const FROM_MARKET = `trip-from-${id(1005)}`;

/** Back on day 9, a walk of half an hour out from the market, which the phone sends on day 22: its points and motion. */
const lateWalk = () =>
  [["14:00", 0], ["14:10", 700], ["14:20", 1_400], ["14:30", 2_100]].map(([time, north], n) => ({ id: id(9100 + n), kind: "point", capturedAt: localStamp(at(9, time as string)), lat: HOME[0] + (north as number) / 111_320, lng: HOME[1], accuracyM: 10, ...NO_SIGNALS })).concat(
    [["14:00", "walking"], ["14:30", "stationary"]].map(([time, what], n) => ({ id: id(9200 + n), kind: "activity", capturedAt: localStamp(at(9, time!)), activities: [what], confidence: "high" })) as never[],
  );
const LATE_WALK = `walk-from-${id(9200)}`;

let root: string;
let life: TestingLifeArchive;
let standIn: ExerciseStandIn;

/** The made-up Polar ride the exercise module's testing data holds: day 8 from 17:52, over the way from work to the park. */
const POLAR_RIDE: ExerciseSession = (() => {
  const key = { module: "exercise", origin: "polar", nativeId: "made-up-polar-ride" };
  return { key, copies: [key], family: "ride", start: at(8, "17:52"), end: at(8, "18:40") };
})();

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-walks-`));
  life = await testingLifeArchive(root, locationModule);
  keepExport(db(), exportText(newerExport(FIRST)), "made-up/Timeline.json", at(10, "09:00"));
  keepRecorderBatches(db(), recorderBatches(FIRST), NOW);
  standIn = exerciseStandIn([POLAR_RIDE]);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;
/** The clock's `effect` at `now`, with the stand-in's services. */
const clocked = <A, E>(effect: Effect.Effect<A, E, any>, now = NOW): Promise<A> =>
  standIn.offered(TestClock.setTime(now).pipe(Effect.andThen(effect), Effect.provide(TestClock.layer()), Effect.scoped) as Effect.Effect<A, E>);
/** Runs the writer from `now` for `ms`, as the server does from its start: the whole record, then a look every LOOK_EVERY_MS. */
const started = (now = NOW, ms = 0, meanwhile: () => void = () => {}) =>
  clocked(
    Effect.gen(function* () {
      yield* Effect.forkScoped(walksWriter(db(), (line) => expect.unreachable(line)));
      yield* TestClock.adjust(0);
      meanwhile();
      yield* TestClock.adjust(ms);
    }),
    now,
  );
/** What is kept now: each record's family, and whether his word made it. */
const kept = () => [...standIn.kept.values()].sort((a, b) => a.start - b.start).map((one) => [one.trip, one.family, one.saidAt !== null]);
const says = (word: Word | null, ...records: string[]) => clocked(sayAndWrite(db(), records, word));
/** Stores `events` as the phone sends them at `now`. */
function sent(events: unknown[], now = NOW): void {
  const { id: device } = db().prepare("SELECT id FROM recorder_device WHERE name = 'sample-phone'").get() as { id: number };
  storeBatch(db(), device, readBatch({ version: RECORDER_VERSION, installation: MADE_UP_INSTALLATION, events }, now, RECORDER_VERSION), now);
}

describe("his walks and rides, written as the server starts", () => {
  it("are the walks his phone's two signals agree on, with no word of his: no vehicle, no walk still asked of, nothing a device logged", async () => {
    await started();
    expect(firstWalking(db())).toBe(at(7, "16:20"));
    expect(kept()).toEqual([[TO_MARKET, "walk", false], [EVENING, "walk", false]]);
    expect(standIn.kept.get(EVENING)).toMatchObject({
      start: at(9, "19:12"), end: at(9, "20:36"), timeSource: `location history: the phone's walking motion ${EVENING}, 19:12 to 20:36`,
      stops: [{ from: at(9, "19:38"), to: at(9, "19:43"), named: null }, { from: at(9, "20:02"), to: at(9, "20:16"), named: null }],
    });
  });

  it("follow what comes late: his watch's own walk takes the phone's away, and a walk the phone sends a fortnight on is written, at the next look", async () => {
    const key = { module: "exercise", origin: "garmin", nativeId: "made-up-walk" };
    await started(at(22, "12:00"), LOOK_EVERY_MS, () => {
      standIn.logged.push({ key, copies: [key], family: "walk", start: at(9, "19:10"), end: at(9, "20:38") });
      sent(lateWalk(), at(22, "12:01"));
    });
    expect(kept()).toEqual([[TO_MARKET, "walk", false], [LATE_WALK, "walk", false]]);
  });

  it("are written on beside the recorder's hourly check when its setting cannot be read, which checks on", async () => {
    // The setting's read throws, as it does where .env.local cannot be read.
    const env = process.env;
    const unreadable = Object.assign(new Error("EACCES: permission denied, open '.env.local'"), { code: "EACCES" });
    process.env = new Proxy(env, {
      get(target, key) {
        if (key === "INFINITARY_AXI") throw unreadable;
        return Reflect.get(target, key);
      },
    });
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    try {
      await clocked(
        Effect.gen(function* () {
          yield* Effect.forkScoped(locationModule.work!({ db: db() } as never));
          // Past the third failed check, whose note is sent through the notifier, which reads the setting too.
          yield* TestClock.adjust(3 * RECORDER_LOOK_EVERY_MS);
          sent(lateWalk(), at(22, "15:01"));
          yield* TestClock.adjust(LOOK_EVERY_MS);
        }),
        at(22, "12:00"),
      );
    } finally {
      process.env = env;
      vi.restoreAllMocks();
    }
    expect(kept()).toContainEqual([LATE_WALK, "walk", false]);
    expect(lines.filter((line) => line.includes("the recorder could not be checked"))).toHaveLength(4);
  });
});

describe("his word", () => {
  it("takes a walk away for good, confirms one asked of, makes a trip a ride, and is taken back", async () => {
    await started();
    await says("neither", EVENING);
    await says("walk", FIRST_WALK);
    await says("ride", RIDE_HOME);
    await started();
    expect(kept()).toEqual([[FIRST_WALK, "walk", true], [RIDE_HOME, "ride", true], [TO_MARKET, "walk", false]]);
    await says(null, EVENING, FIRST_WALK, RIDE_HOME);
    expect(kept()).toEqual([[TO_MARKET, "walk", false], [EVENING, "walk", false]]);
  });

  // The second half is the bug fixed 22 December 2026: neither or unsaid on a record his word had followed to did nothing.
  it("follows a ride whose trip a late visit splits, and a walk a late change of motion begins anew, and is changed, taken back and put back there alone", async () => {
    await says("ride", RIDE_HOME);
    await says("neither", EVENING);
    sent([
      { id: id(9001), kind: "visit", capturedAt: localStamp(at(8, "19:34")), lat: (PARK[0] + HOME[0]) / 2, lng: (PARK[1] + HOME[1]) / 2, accuracyM: 35, arrivedAt: localStamp(at(8, "19:32")), departedAt: localStamp(at(8, "19:34")) },
      { id: id(9002), kind: "activity", capturedAt: localStamp(at(9, "19:08")), activities: ["walking"], confidence: "high" },
    ]);
    await started();
    // The ride's first minutes keep its id; the rest of it, most of the way, is a ride still.
    const [REST, ANEW] = [`trip-from-${id(9001)}`, `walk-from-${id(9002)}`];
    const followed = [[RIDE_HOME, "ride", true], [REST, "ride", true], [TO_MARKET, "walk", false]];
    expect(kept()).toEqual(followed);
    const without = [[RIDE_HOME, "ride", true], [TO_MARKET, "walk", false]];
    const answers: Array<[string, Word | null, unknown[]]> = [[REST, "neither", without], [REST, null, without], [ANEW, null, [...followed, [ANEW, "walk", false]]]];
    for (const [record, word, then] of answers) {
      const [change] = await says(word, record);
      expect([record, word, kept()]).toEqual([record, word, then]);
      await clocked(sayAndWrite(db(), [record], change!.before, { saidSince: change!.after }));
      expect([record, word, kept()]).toEqual([record, word, followed]);
    }
  });

  it("is refused where there is nothing to speak of, or the exercise module is off, and none of the records is kept", async () => {
    const refused = (records: string[]) => clocked(say(db(), NOW, records, "ride").pipe(Effect.flip, Effect.map((error) => error.message)));
    expect(await refused([RIDE_HOME, "trip-from-nothing"])).toBe("no recorder trip trip-from-nothing");
    expect(await refused([`trip-from-${id(1002)}`])).toMatch(/already a workout of his: a ride from polar, 17:52 to 18:40/);
    expect(await refused([`walk-from-${id(1)}`])).toMatch(/there is no walk walk-from-/);
    expect(db().prepare("SELECT count(*) AS n FROM said").get()).toEqual({ n: 0 });
    expect(await Effect.runPromise(say(db(), NOW, [EVENING], "neither").pipe(Effect.flip, Effect.map((error) => error.message)))).toBe(EXERCISE_OFF);
  });

  it("is given by the service's confirm only for a walk he is still asked of, and the service lists the phone's walks alone", async () => {
    const service = walksService(db());
    const listed = async () => (await clocked(service.walks(at(7, "00:00"), at(10, "00:00")))).map((one) => [one.id, one.standing]);
    await started();
    await says("neither", EVENING);
    expect(await listed()).toEqual([[FIRST_WALK, "asked"], [TO_MARKET, "written"], [EVENING, "neither"]]);
    for (const [walk, confirmed] of [[FIRST_WALK, true], [TO_MARKET, false], [EVENING, false]] as const) {
      expect([walk, await clocked(service.confirm(walk))]).toEqual([walk, confirmed]);
    }
    expect(kept()).toEqual([[FIRST_WALK, "walk", true], [TO_MARKET, "walk", false]]);
    await says("ride", FIRST_WALK);
    await says("walk", RIDE_HOME);
    expect(await listed()).toEqual([[TO_MARKET, "written"], [EVENING, "neither"]]);
  });

  it("is what a walk he had dismissed before his word was kept is told by", () => {
    const steps = LOCATION_DATABASE.migrations;
    const keeps = steps.findIndex((step) => step.includes("CREATE TABLE said"));
    const old = new DatabaseSync(":memory:");
    for (const step of steps.slice(0, keeps)) old.exec(step);
    old.prepare("INSERT INTO trip_dismissal (trip, dismissed_at) VALUES (?, ?)").run(EVENING, NOW);
    old.exec(steps[keeps]!);
    expect(old.prepare("SELECT record, word FROM said").all()).toEqual([{ record: EVENING, word: "neither" }]);
    old.close();
  });
});

describe("the agents' tools", () => {
  const run = (name: string, input: Record<string, unknown> = {}) =>
    clocked(walksTools(db()).find((one) => one.name === name)!.run(input as never, { agent: "albert", grants: [] }) as Effect.Effect<Record<string, any>, Error>);

  it("list his walks and rides with how each stands and its stops", async () => {
    const { walksAndRides } = await run("location_history_walks", { from: day(7), to: day(10) });
    expect(walksAndRides.map((one: Record<string, unknown>) => [one.record, one.what, one.standing, one.minutes, (one.stops as unknown[]).length])).toEqual([
      [FIRST_WALK, "walk", "asked", 38, 0],
      [TO_MARKET, "walk", "written", 25, 0],
      [EVENING, "walk", "written", 84, 2],
    ]);
    await expect(run("location_history_walks", { from: day(1), to: day(40) })).rejects.toThrow(/at most 31 days/);
  });

  it("write both legs of a ride from one sentence about the place, and take both back by the undo answered", async () => {
    const rode = await run("location_history_rode", { day: day(9), lat: MARKET[0], lng: MARKET[1] });
    expect(rode.legs.map((leg: Record<string, unknown>) => [leg.leg, leg.record, leg.before, leg.after])).toEqual([["there", `trip-from-${id(1004)}`, null, "ride"], ["back", FROM_MARKET, null, "ride"]]);
    expect(rode.legs[1].workout).toMatchObject({ family: "ride", start: isoAt(at(9, "10:38")), end: isoAt(at(9, "11:05")) });
    // A ride there, so no walk there too.
    expect(kept()).toEqual([[`trip-from-${id(1004)}`, "ride", true], [FROM_MARKET, "ride", true], [EVENING, "walk", false]]);
    expect(rode.undo).toBe(`location_history_counts with records ${JSON.stringify([`trip-from-${id(1004)}`, FROM_MARKET])} and as "unsaid"`);
    await run("location_history_counts", { records: [`trip-from-${id(1004)}`, FROM_MARKET], as: "unsaid" });
    expect(kept()).toEqual([[TO_MARKET, "walk", false], [EVENING, "walk", false]]);
  });

  it("leave the leg a device logged to it, and write the way back only once he has arrived", async () => {
    const park = await run("location_history_rode", { day: day(8), lat: PARK[0], lng: PARK[1] });
    expect([park.legs.map((leg: Record<string, unknown>) => leg.record), park.alreadyLogged.map((leg: Record<string, unknown>) => leg.leg)]).toEqual([[RIDE_HOME], ["there"]]);
    // He is still at work on day 10: the way there is written, the way home waits.
    const work = await run("location_history_rode", { day: day(10), place: "work" });
    expect(work.legs.map((leg: Record<string, unknown>) => [leg.leg, leg.workout !== undefined, leg.pending !== undefined])).toEqual([["there", true, false], ["back", false, true]]);
    const back = work.legs[1].record as string;
    const home = { id: id(9003), kind: "visit", capturedAt: localStamp(at(10, "17:31")), lat: HOME[0], lng: HOME[1], accuracyM: 35, arrivedAt: localStamp(at(10, "17:30")), departedAt: null };
    const left = { ...recorderBatches(FIRST).flatMap((batch) => batch.events as Array<Record<string, unknown>>).find((event) => event.id === id(1007))!, departedAt: localStamp(at(10, "17:02")), capturedAt: localStamp(at(10, "17:02")) };
    sent([left, home], at(10, "18:00"));
    await started(at(10, "18:05"));
    expect(standIn.kept.get(back)).toMatchObject({ family: "ride", start: at(10, "17:02"), end: at(10, "17:30"), saidAt: NOW });
  });

  it("refuse a place he was not at that day, listing the day's trips and no place", async () => {
    await expect(run("location_history_rode", { day: day(10), lat: MARKET[0], lng: MARKET[1] })).rejects.toThrow(new RegExp(`no stay there on ${day(10)}\\. Its trips that day: trip-from-${id(1009)}, 08:10 to 08:44`));
  });
});

// The captain's location plan, step 3 (approved 13 December 2026): a stop is named from the places list kept on his Mac
// only where a precise fix tells, else by him, once for each place.
describe("a stop's name", () => {
  /** The stops of the evening walk: the first with a fix good to 8 m, the second with the phone's visit alone. */
  const [BENCH, REST] = [at(9, "19:38"), at(9, "20:02")];
  /** A walk on the morning of day `n`, which stops where the evening's first stop was, with a fix good to 8 m too, its events numbered from `first`: its record. */
  const again = (n: number, first: number): string => {
    const bench = db().prepare("SELECT lat, lng FROM recorder_event WHERE captured_at = ? AND kind = 'point'").get(BENCH) as { lat: number; lng: number };
    const fixes: Array<[time: string, north: number]> = [["10:05", -500], ["10:10", -250], ["10:22", 0], ["10:35", 250], ["10:40", 500]];
    sent([
      ...fixes.map(([time, north], i) => ({ id: id(first + 10 + i), kind: "point", capturedAt: localStamp(at(n, time)), lat: bench.lat + north / 111_320, lng: bench.lng, accuracyM: 8, ...NO_SIGNALS })),
      ...[["10:00", "walking"], ["10:15", "stationary"], ["10:30", "walking"], ["10:45", "stationary"]].map(([time, what], i) => ({ id: id(first + i), kind: "activity", capturedAt: localStamp(at(n, time!)), activities: [what], confidence: "high" })),
    ], LATER);
    return `walk-from-${id(first)}`;
  };
  const LATER = at(21, "12:00");
  /** Runs `effect` with an open places list that has one place wherever it is asked of. */
  const listed = <A, E>(effect: Effect.Effect<A, E, any>) =>
    clocked(effect.pipe(Effect.provideService(PlacesAround, { named: () => Effect.succeed("Hilltop Kiosk"), around: () => Effect.succeed([]) })), LATER);
  const names = (walk: string) => standIn.kept.get(walk)?.stops.map((stop) => stop.named);

  it("is the open list's where the phone kept a precise fix, and goes with the list", async () => {
    await listed(writeAll(db()));
    expect(names(EVENING)).toEqual(["Hilltop Kiosk", null]);
    await clocked(writeAll(db()), LATER);
    expect(names(EVENING)).toEqual([null, null]);
  });

  it("is his word over the list's, there and at every stop at that spot, until he takes it back", async () => {
    const [one, other] = [again(20, 9400), again(21, 9500)];
    await listed(nameStop(db(), EVENING, BENCH, { name: "Old Mill Bar" }));
    expect([names(EVENING), names(one)]).toEqual([["Old Mill Bar", null], ["Old Mill Bar"]]);
    // No place with a name is his word too: the list names that spot no more.
    await listed(nameStop(db(), EVENING, BENCH, { name: null }));
    expect([names(EVENING), names(one)]).toEqual([[null, null], [null]]);
    // Two names for one spot: each stop keeps its own, and a third there has none until he says.
    await listed(nameStop(db(), EVENING, BENCH, { name: "Old Mill Bar" }));
    await listed(nameStop(db(), one, at(20, "10:15"), { name: "Corner Cafe" }));
    expect([names(EVENING), names(one), names(other)]).toEqual([["Old Mill Bar", null], ["Corner Cafe"], [null]]);
    await listed(nameStop(db(), EVENING, BENCH, null));
    await listed(nameStop(db(), one, at(20, "10:15"), null));
    expect([names(EVENING), names(one), names(other)]).toEqual([["Hilltop Kiosk", null], ["Hilltop Kiosk"], ["Hilltop Kiosk"]]);
  });

  it("stays his where the phone kept no precise fix, and names no other stop", async () => {
    await listed(nameStop(db(), EVENING, REST, { name: "Corner Cafe" }));
    expect(names(EVENING)).toEqual(["Hilltop Kiosk", "Corner Cafe"]);
    expect(db().prepare("SELECT lat FROM stop_word").all()).toEqual([{ lat: null }]);
  });
});
