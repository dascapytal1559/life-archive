// The recorder's trips (recorderTrips.ts), on made-up recorder batches alone about the made-up town (fixtures/), never
// anyone's location: the movement between two visits, its id naming the visit it leaves; its mode, from a workout over
// it, else a vehicle whenever it went too fast for a walk, whatever the phone called it, whose word is kept beside; a
// trip still open with no next visit yet; a visit with no departure, left by its next event, and lasting while the
// phone's points stay within its place (no trip begins while he is still there); a visit learned late, which ends the
// trip at it and starts one of its own; another device's visits apart; and both readers, the Location page's day through
// the route and the agents' span (each trip and visit it overlaps whole), with the exercise module's sessions offered
// and not.

import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, Context, Effect, isoAt, wallClock } from "life-archive/sdk/server.ts";
import { serve, setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_INSTALLATION, NO_SIGNALS, recorderBatches } from "../fixtures/recorder.ts";
import { HOME, localStamp, MARKET, PARK, WORK } from "../fixtures/timeline.ts";
import { keepRecorderBatches } from "../fixtures/write.ts";
import locationModule from "../module.ts";
import { ExerciseSessions, type ExerciseSession } from "../services.ts";
import { dayUrl, EARTH_M, LOCATION_HISTORY, metresBetween, RECORDER_VERSION, STAY_RADIUS_M, staysWithin, type DayAnswer, type LatLng, type MovingActivity, type PhoneSaid } from "../wire.ts";
import { locationAgents } from "./agents.ts";
import { locationRoute } from "./http.ts";
import { issueDevice, storeBatch } from "./recorder.ts";
import { readBatch } from "./recorderBatch.ts";
import { modeOf, recorderTrips, tripId } from "./recorderTrips.ts";
import { dayOf } from "./timeline.ts";

const FIRST = "2026-03-02";
const day = (n: number) => addDays(FIRST, n);
const at = (n: number, time: string) => wallClock(day(n), time);
/** The archive's clock in the tests: noon of day 10. */
const NOW = at(10, "12:00");

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-trips-`));
  life = await testingLifeArchive(root, locationModule);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;

/** A made-up id, stable for its number. */
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const visit = (n: number, place: LatLng, arrived: number | null, departed: number | null, captured = departed ?? arrived ?? NOW) => ({
  id: id(n), kind: "visit", capturedAt: localStamp(captured), lat: place[0], lng: place[1], accuracyM: 35,
  arrivedAt: arrived === null ? null : localStamp(arrived), departedAt: departed === null ? null : localStamp(departed),
});
const point = (n: number, place: LatLng, when: number, accuracyM = 30) => ({ id: id(n), kind: "point", capturedAt: localStamp(when), lat: place[0], lng: place[1], accuracyM, ...NO_SIGNALS });
const between = (from: LatLng, to: LatLng, share: number): LatLng => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
/** The place `metres` due north of `place`. */
const north = (place: LatLng, metres: number): LatLng => [place[0] + metres / ((EARTH_M * Math.PI) / 180), place[1]];
const activity = (n: number, when: number, what: string, confidence = "high") => ({ id: id(n), kind: "activity", capturedAt: localStamp(when), activities: [what], confidence });
const batch = (events: unknown[], installation = MADE_UP_INSTALLATION) => ({ version: RECORDER_VERSION, installation, events });

/** Stores `batches` as the door would, delivered by the device `name` (issued once). */
function deliver(batches: readonly unknown[], name = "sample-phone"): void {
  const live = () => db().prepare("SELECT id FROM recorder_device WHERE name = ? AND revoked_at IS NULL").get(name) as { id: number } | undefined;
  if (!live()) issueDevice(db(), name, NOW);
  for (const one of batches) storeBatch(db(), live()!.id, readBatch(one, NOW, RECORDER_VERSION), NOW);
}

/** A made-up ride the exercise module would tell of, from Rituals, over [start, end]. */
const ride = (start: number, end: number, family: ExerciseSession["family"] = "ride"): ExerciseSession => {
  const key = { module: "exercise", origin: "rituals", nativeId: `rituals-${day(10)}-1` };
  return { key, copies: [key], family, start, end };
};
const offering = (sessions: readonly ExerciseSession[]): ExerciseSessions["Service"] => ({
  between: (from, to) => Effect.succeed(sessions.filter((one) => one.start < to && one.end > from)),
  copiesOf: () => Effect.succeed([]),
});

describe("a trip between two of the recorder's visits", () => {
  it("runs from one visit's departure to the next visit's arrival, its id the visit it leaves, its points and length along them", () => {
    // Home to work by bike: three fixes on the way, 12 minutes.
    deliver([batch([visit(1, HOME, at(9, "20:00"), at(10, "08:00")), point(2, between(HOME, WORK, 0.3), at(10, "08:03")), point(3, between(HOME, WORK, 0.6), at(10, "08:06")), point(4, between(HOME, WORK, 0.9), at(10, "08:10")), visit(5, WORK, at(10, "08:12"), null)])]);
    const [trip, ...more] = recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"));
    expect(more).toEqual([]);
    expect(trip).toMatchObject({
      id: `trip-from-${id(1)}`, fromVisit: id(1), toVisit: id(5), start: at(10, "08:00"), end: at(10, "08:12"), begins: "departure", ends: "arrival", points: 3, lastPointAt: at(10, "08:10"),
    });
    expect(trip.id).toBe(tripId(id(1)));
    // Along its fixes: the visits' places and the points between, no shorter than the straight line.
    const straight = metresBetween(trip.from, trip.to!);
    expect(trip.meters).toBeGreaterThanOrEqual(Math.round(straight));
    expect(trip.meters).toBeLessThan(straight * 1.05);
    // No workout offered: about 20 km/h is too fast for a walk, so it is a vehicle, whatever it was.
    expect(trip).toMatchObject({ mode: "in a vehicle", modeFrom: { by: "speed", kmh: expect.closeTo(20, 0) }, phone: null });
  });

  it("takes no length from a fix that jumps away and back within seconds, put right on the trip or at the visit it ends in", () => {
    const way = [visit(1, HOME, at(9, "20:00"), at(10, "08:00")), point(2, between(HOME, WORK, 0.5), at(10, "08:06")), visit(5, WORK, at(10, "08:12"), null)];
    deliver([batch(way)]);
    const read = () => recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"))[0];
    const { meters } = read();
    deliver([batch([point(6, north(between(HOME, WORK, 0.5), 4_000), at(10, "08:06") + 4_000, 85), point(7, between(HOME, WORK, 0.5), at(10, "08:06") + 9_000), point(8, north(WORK, 2_000), at(10, "08:12") - 3_000, 85), point(9, WORK, at(10, "08:12") + 2_000)])]);
    expect(read()).toMatchObject({ meters, points: 4 });
  });

  it("is a ride when a bike workout covers it: cycling, inferred from that workout, which it names", () => {
    deliver([batch([visit(1, HOME, at(9, "20:00"), at(10, "08:00")), point(2, between(HOME, WORK, 0.5), at(10, "08:06")), visit(5, WORK, at(10, "08:12"), null)])]);
    const workout = ride(at(10, "07:59"), at(10, "08:13"));
    const [trip] = recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"), [workout]);
    expect([trip.mode, trip.modeFrom, trip.workout]).toEqual(["cycling", { by: "workout" }, { ...workout.key, family: "ride", start: workout.start, end: workout.end }]);
    // Half the trip is enough; under half is not; a family with no mode (a gym session) gives none, but is named over it.
    const half = (from: string, to: string, family: ExerciseSession["family"] = "ride") => recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"), [ride(at(10, from), at(10, to), family)])[0];
    expect(half("08:06", "08:30").modeFrom.by).toBe("workout");
    expect([half("08:07", "08:30").modeFrom.by, half("08:07", "08:30").workout]).toEqual(["speed", null]);
    expect([half("07:00", "09:00", "other").modeFrom.by, half("07:00", "09:00", "other").workout?.family]).toEqual(["speed", "other"]);
    expect(recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"), [ride(at(10, "07:00"), at(10, "09:00"), "run")])[0].mode).toBe("running");
  });

  it("is a vehicle whenever it went too fast for a walk, whatever the phone called it, the phone's own word kept beside", () => {
    const tenMinutes = { over: null, phone: null, meters: 900, offM: 0, ms: 10 * 60_000, fastMs: 0, fastKmh: 0 };
    const said = (activity: MovingActivity | null, seconds: PhoneSaid["seconds"] = {}): PhoneSaid => ({ activity, seconds });
    const read = (over: Partial<Parameters<typeof modeOf>[0]>) => modeOf({ ...tenMinutes, ...over });
    expect(read({})).toEqual({ mode: "walking", modeFrom: { by: "speed", kmh: 5.4 } });
    // Too fast over the whole of it, what its ends may be off by taken off; or over half of it, slow as the rest was.
    expect(read({ meters: 1_500, phone: said("walking") })).toEqual({ mode: "in a vehicle", modeFrom: { by: "speed", kmh: 9 } });
    expect(read({ meters: 1_500, offM: 400, phone: said("walking") })).toEqual({ mode: "walking", modeFrom: { by: "activity" } });
    // Each says the speed it was told by: its ends' error taken off, or its fast stretches'.
    expect(read({ meters: 1_500, offM: 400 })).toEqual({ mode: "walking", modeFrom: { by: "speed", kmh: 6.6 } });
    expect(read({ phone: said("walking"), fastMs: 5 * 60_000, fastKmh: 24 })).toEqual({ mode: "in a vehicle", modeFrom: { by: "speed", kmh: 24 } });
    // Slow, the phone's word is taken, but for cycling: a bike is his word or a device's alone.
    expect(read({ phone: said("cycling") })).toEqual({ mode: "in a vehicle", modeFrom: { by: "activity" } });
    expect(read({ phone: said("running") }).mode).toBe("running");
    expect(read({ phone: said(null, { stationary: 600 }) }).modeFrom.by).toBe("speed");
    expect(read({ meters: 120 }).modeFrom).toMatchObject({ by: "none", why: expect.stringMatching(/too short/) });
  });

  it("reads a ride the phone called walking as a vehicle, by the fixes on its way (made up, shaped like an errand to a market)", () => {
    // Home to a place 1.5 km north in seven minutes, the phone saying walking all the way, its visits 100 m off.
    const far = north(HOME, 1_500);
    deliver([batch([
      { ...visit(1, HOME, at(9, "07:00"), at(9, "08:00")), accuracyM: 100 }, activity(10, at(9, "08:00"), "walking"),
      point(2, north(HOME, 200), at(9, "08:01"), 15), point(3, north(HOME, 800), at(9, "08:03"), 15), point(4, north(HOME, 1_300), at(9, "08:06"), 15),
      { ...visit(5, far, at(9, "08:07"), null), accuracyM: 100 }, activity(11, at(9, "08:08"), "stationary"),
    ])]);
    const [trip] = recorderTrips(db(), NOW, at(9, "06:00"), at(9, "12:00"));
    expect(trip).toMatchObject({ mode: "in a vehicle", modeFrom: { by: "speed" }, phone: { activity: "walking", seconds: { walking: 420 } } });
  });

  it("keeps what the phone called it: what moved the longest, named with medium or high confidence for a quarter of it or more, the last change known until the next", () => {
    const way = [visit(1, HOME, at(9, "20:00"), at(10, "08:00")), point(2, between(HOME, WORK, 0.5), at(10, "08:06")), visit(5, WORK, at(10, "08:12"), null)];
    deliver([batch([...way, activity(10, at(9, "20:05"), "stationary"), activity(11, at(10, "08:01"), "cycling"), activity(12, at(10, "08:04"), "walking", "medium"), activity(13, at(10, "08:05"), "cycling")])]);
    const read = () => recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"))[0].phone;
    // A change with none after it yet holds for no time.
    expect(read()).toEqual({ activity: "cycling", seconds: { stationary: 60, cycling: 180, walking: 60 } });
    deliver([batch([activity(14, at(10, "08:13"), "stationary")])]);
    expect(read()).toEqual({ activity: "cycling", seconds: { stationary: 60, cycling: 600, walking: 60 } });
    // Another device's activity is none of this one's trips.
    deliver([batch([activity(20, at(10, "07:00"), "automotive"), activity(21, at(10, "09:00"), "stationary")], "5a3e0c1e-8f0b-4c56-9a51-7d3f1c2b9e41")], "sample-tablet");
    expect(read()!.activity).toBe("cycling");
  });

  it("takes no word of the phone's from what it named for under a quarter of the way, with low confidence, or still", () => {
    const heard = (changes: Array<[string, string, string?]>) => {
      db().exec("DELETE FROM recorder_activity; DELETE FROM recorder_event");
      deliver([batch([visit(1, HOME, at(9, "07:00"), at(9, "08:00")), point(2, north(HOME, 450), at(9, "08:20")), visit(3, north(HOME, 900), at(9, "08:40"), null), ...changes.map(([time, what, confidence], n) => activity(10 + n, at(9, time), what, confidence))])]);
      const [trip] = recorderTrips(db(), NOW, at(9, "06:00"), at(9, "12:00"));
      return [trip.phone!.activity, trip.mode, trip.modeFrom.by];
    };
    expect(heard([["08:00", "automotive"], ["08:10", "unknown"], ["09:00", "stationary"]])).toEqual(["automotive", "in a vehicle", "activity"]);
    expect(heard([["08:00", "automotive"], ["08:09", "unknown"], ["09:00", "stationary"]])).toEqual([null, "walking", "speed"]);
    expect(heard([["08:00", "stationary"], ["08:10", "automotive", "low"], ["09:00", "stationary"]])).toEqual([null, "walking", "speed"]);
  });

  it("is still open while no visit follows the one it left: to now, its end and place not known, its speed read to its last point", () => {
    deliver([batch([visit(1, HOME, at(9, "20:00"), at(10, "09:00")), point(2, between(HOME, PARK, 0.4), at(10, "09:10")), point(3, between(HOME, PARK, 0.8), at(10, "09:20"))])]);
    const [open] = recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"));
    expect(open).toMatchObject({ id: tripId(id(1)), toVisit: null, to: null, start: at(10, "09:00"), end: NOW, ends: "now", points: 2, lastPointAt: at(10, "09:20") });
    expect([open.mode, open.modeFrom]).toEqual(["in a vehicle", { by: "speed", kmh: expect.any(Number) }]);
    // A workout covering what is known of it (its start to its last point) gives its mode all the same.
    expect(recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"), [ride(at(10, "09:00"), at(10, "09:15"))])[0].mode).toBe("cycling");
    // The park reached: the same trip, by the same id, now ended there.
    deliver([batch([visit(4, PARK, at(10, "09:25"), null)])]);
    expect(recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"))).toMatchObject([{ id: tripId(id(1)), toVisit: id(4), end: at(10, "09:25"), ends: "arrival" }]);
  });

  it("leaves no trip from a visit still open, and none between visits that overlap", () => {
    deliver([batch([visit(1, HOME, at(10, "07:00"), null)])]);
    expect(recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"))).toEqual([]);
    deliver([batch([visit(2, WORK, at(9, "07:00"), at(9, "10:00")), visit(3, MARKET, at(9, "09:00"), at(9, "09:30")), visit(4, PARK, at(9, "11:00"), at(9, "12:00"))])]);
    // Work's visit holds the market's: the one trip leaves work, the visit that ended last, for the park.
    expect(recorderTrips(db(), NOW, at(9, "06:00"), at(9, "11:30")).map((t) => [t.id, t.start, t.end])).toEqual([[tripId(id(2)), at(9, "10:00"), at(9, "11:00")]]);
  });

  it("begins at the phone's next event when it sent no departure, and ends when it first saw a visit with no arrival", () => {
    deliver([batch([visit(1, HOME, at(10, "07:00"), null, at(10, "07:00")), point(2, between(HOME, MARKET, 0.5), at(10, "08:05")), visit(3, MARKET, null, at(10, "09:00"))])]);
    const [trip] = recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00"));
    expect(trip).toMatchObject({ id: tripId(id(1)), start: at(10, "08:05"), begins: "next-event", end: at(10, "09:00"), ends: "visit-first-seen" });
  });

  it("begins no trip from a visit with no departure while the phone's points stay within its place: only at the first that leaves it", () => {
    // The ride home: the market left at 07:50, a point every five minutes on the way, home reached at 08:04, the phone
    // making that visit at 08:05 with no departure yet; then, at home, one more point 28 m off (20 m accuracy) at 08:07
    // and three 32 m off (5, 5 and 13 m) at 08:55: what the recorder sends while he stays, which once began a trip.
    const home = (departed: number | null) => visit(5, HOME, at(10, "08:04"), departed, departed === null ? at(10, "08:05") : at(10, "09:40"));
    deliver([
      batch([
        visit(1, MARKET, at(10, "07:00"), at(10, "07:50"), at(10, "07:52")),
        point(2, between(MARKET, HOME, 0.3), at(10, "07:52")),
        point(3, between(MARKET, HOME, 0.6), at(10, "07:57")),
        point(4, between(MARKET, HOME, 0.9), at(10, "08:02")),
        home(null),
        point(6, north(HOME, 28), at(10, "08:07"), 20),
        point(7, north(HOME, 32), at(10, "08:55"), 5),
        point(8, north(HOME, 32), at(10, "08:56"), 5),
        point(9, north(HOME, 32), at(10, "08:57"), 13),
      ]),
    ]);
    const trips = () => recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00")).map((t) => [t.id, t.start, t.begins, t.end, t.ends]);
    const homeVisit = () => dayOf(db(), day(10), NOW).recorder.visits.find((v) => v.id === id(5))!;
    // Still home: the visit lasts to now, and the ride is the one trip, its id and times its own.
    expect([homeVisit().to, homeVisit().ends]).toEqual([NOW, "now"]);
    expect(trips()).toEqual([[tripId(id(1)), at(10, "07:50"), "departure", at(10, "08:04"), "arrival"]]);
    // He leaves: the first point outside home's place, 700 m off, begins the trip, still open.
    deliver([batch([point(10, north(HOME, 700), at(10, "09:30")), point(11, north(HOME, 1500), at(10, "09:35"))])]);
    expect(trips().at(-1)).toEqual([tripId(id(5)), at(10, "09:30"), "next-event", NOW, "now"]);
    expect(homeVisit().ends).toBe("next-event");
    // The phone sends home's departure after: the same trip, by the same id, begins there.
    deliver([batch([home(at(10, "09:28"))])]);
    expect(trips().at(-1)).toEqual([tripId(id(5)), at(10, "09:28"), "departure", NOW, "now"]);
  });

  it("holds a point within a visit's place by the larger of STAY_RADIUS_M and the visit's accuracy, plus the point's", () => {
    const sharp = { place: HOME, accuracyM: 14 };
    expect(STAY_RADIUS_M).toBe(100);
    // 100 m for a sharp visit: 110 m off is within it for a point of 20 m accuracy, outside for one of 5 m.
    expect([staysWithin(sharp, { place: north(HOME, 110), accuracyM: 20 }), staysWithin(sharp, { place: north(HOME, 110), accuracyM: 5 })]).toEqual([true, false]);
    // A vaguer visit's own accuracy, where it is larger.
    const vague = { place: HOME, accuracyM: 150 };
    expect([staysWithin(vague, { place: north(HOME, 150), accuracyM: 5 }), staysWithin(vague, { place: north(HOME, 160), accuracyM: 5 })]).toEqual([true, false]);
  });

  it("ends at a visit learned late, which then begins a trip of its own: the first keeps its id", () => {
    deliver([batch([visit(1, HOME, at(9, "20:00"), at(10, "08:00")), visit(5, WORK, at(10, "09:00"), null)])]);
    expect(recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00")).map((t) => [t.id, t.end])).toEqual([[tripId(id(1)), at(10, "09:00")]]);
    deliver([batch([visit(3, MARKET, at(10, "08:20"), at(10, "08:40"))])]);
    expect(recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00")).map((t) => [t.id, t.start, t.end])).toEqual([
      [tripId(id(1)), at(10, "08:00"), at(10, "08:20")],
      [tripId(id(3)), at(10, "08:40"), at(10, "09:00")],
    ]);
  });

  it("joins a device's visits alone: another device's are no stop on its way", () => {
    deliver([batch([visit(1, HOME, at(9, "20:00"), at(10, "08:00")), visit(5, WORK, at(10, "09:00"), null)])]);
    deliver([batch([visit(3, MARKET, at(10, "08:20"), at(10, "08:40"))], "5a3e0c1e-8f0b-4c56-9a51-7d3f1c2b9e41")], "sample-tablet");
    expect(recorderTrips(db(), NOW, at(10, "06:00"), at(10, "12:00")).map((t) => [t.id, t.end])).toEqual([
      [tripId(id(1)), at(10, "09:00")],
      // The tablet's visit, left with nothing after it on its own device: still open.
      [tripId(id(3)), NOW],
    ]);
  });

  it("is on every day it overlaps, and in the made-up recorder data between each visit and the next", () => {
    keepRecorderBatches(db(), recorderBatches(FIRST), NOW);
    const eighth = dayOf(db(), day(8), NOW).recorder.trips;
    // Home to work, work to the park, the park to home; home's next departure is day 9's.
    expect(eighth.map((t) => [t.fromVisit, t.toVisit, t.begins, t.ends])).toEqual([
      [id(1001), id(1002), "departure", "arrival"],
      [id(1002), id(1003), "departure", "arrival"],
      [id(1003), id(1004), "departure", "arrival"],
    ]);
    // Work to the park leaves the rough fix out of its points.
    expect(eighth.map((t) => t.points)).toEqual([3, 2, 2]);
    // Day 9's walk to the market has the phone's motion activity over it; the way home has none.
    expect(dayOf(db(), day(9), NOW).recorder.trips.map((t) => [t.fromVisit, t.mode, t.modeFrom.by])).toEqual([
      [id(1004), "walking", "activity"],
      [id(1005), "walking", "speed"],
      // The evening walk's two halves, either side of the place it stopped at.
      [id(1006), "walking", "activity"],
      [id(1008), "walking", "activity"],
    ]);
    // Day 10's morning, home to work; work's visit is still open, so it leaves no trip.
    expect(dayOf(db(), day(10), NOW).recorder.trips.map((t) => [t.fromVisit, t.toVisit])).toEqual([[id(1009), id(1007)]]);
  });
});

describe("its readers", () => {
  const morning = () =>
    deliver([batch([visit(1, HOME, at(9, "20:00"), at(10, "08:00")), point(2, between(HOME, WORK, 0.5), at(10, "08:06")), visit(5, WORK, at(10, "08:12"), null)])]);

  it("lays it in the Location page's day, its mode from the exercise module's workouts when that module is on", async () => {
    morning();
    const workout = ride(at(10, "07:58"), at(10, "08:14"));
    const get = async (sessions: ExerciseSessions["Service"] | null): Promise<DayAnswer> => {
      const context = (sessions ? Context.make(ExerciseSessions, sessions) : Context.empty()) as Context.Context<never>;
      const server = createServer(serve(context, locationRoute(db())));
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      try {
        const { port } = server.address() as { port: number };
        return (await (await fetch(`http://127.0.0.1:${port}${dayUrl(day(10))}`)).json()) as DayAnswer;
      } finally {
        server.close();
      }
    };
    const offered = (await get(offering([workout]))).recorder.trips;
    expect(offered.map((t) => [t.id, t.mode, t.modeFrom.by])).toEqual([[tripId(id(1)), "cycling", "workout"]]);
    expect((await get(null)).recorder.trips.map((t) => [t.id, t.mode, t.modeFrom.by])).toEqual([[tripId(id(1)), "in a vehicle", "speed"]]);
  });

  it("answers the agents each visit and trip the span overlaps whole: a visit from 11:30 and a trip to 13:30 with their true times, saying they reach past 12:00 to 13:00", async () => {
    const stop = north(HOME, 3_000);
    deliver([batch([
      visit(1, HOME, at(10, "11:30"), at(10, "12:20")),
      point(2, between(HOME, stop, 0.25), at(10, "12:30")),
      point(3, between(HOME, stop, 0.5), at(10, "12:50")),
      point(4, between(HOME, stop, 0.75), at(10, "13:10")),
      visit(5, stop, at(10, "13:30"), at(10, "14:00")),
    ])]);
    const tool = locationAgents(db()).tools[0];
    const answer = (await Effect.runPromise(tool.run({ from: `${day(10)}T12:00`, to: `${day(10)}T13:00`, near: [{ label: "Stop", lat: stop[0], lng: stop[1], radiusM: 200 }] } as never, { agent: "albert", grants: [] }) as Effect.Effect<unknown>)) as {
      recorder: { visits: Array<Record<string, unknown>>; trips: Array<Record<string, unknown>>; points: { count: number; list: Array<{ at: string }> } };
      near: Array<{ recorder: { moments: number; stretches: Array<{ first: { at: string; what: string } }>; closest: { at: string } } }>;
    };
    expect(answer.recorder.visits).toEqual([
      expect.objectContaining({ record: id(1), arrived: localStamp(at(10, "11:30")), departed: localStamp(at(10, "12:20")), from: isoAt(at(10, "11:30")), to: isoAt(at(10, "12:20")), startsBefore: true, endsAfter: false, ends: "departure" }),
    ]);
    // The whole 3 km from home to the stop, its three points (13:10's past the span among them), its end the stop's arrival at 13:30.
    expect(answer.recorder.trips).toEqual([
      expect.objectContaining({
        record: tripId(id(1)), start: localStamp(at(10, "12:20")), begins: "departure", end: localStamp(at(10, "13:30")), ends: "arrival", startsBefore: false, endsAfter: true,
        points: 3, meters: 3_000, from: { lat: Number(HOME[0].toFixed(6)), lng: Number(HOME[1].toFixed(6)), named: null }, to: { lat: Number(stop[0].toFixed(6)), lng: Number(stop[1].toFixed(6)), named: null },
      }),
    ]);
    // The points listed are the span's.
    expect(answer.recorder.points.list.map((p) => p.at)).toEqual([localStamp(at(10, "12:30")), localStamp(at(10, "12:50"))]);
    // The stop is reached as the trip ends, at 13:30, past the span: said all the same.
    expect(answer.near[0].recorder.stretches).toEqual([expect.objectContaining({ first: expect.objectContaining({ at: localStamp(at(10, "13:30")), what: "trip ends" }) })]);
  });

  it("answers a trip reaching past the span with the workout over the whole of it, and the mode that workout gives", async () => {
    const stop = north(HOME, 3_000);
    deliver([batch([
      visit(1, HOME, at(10, "08:00"), at(10, "09:00")),
      point(2, between(HOME, stop, 0.25), at(10, "09:30")),
      point(3, between(HOME, stop, 0.75), at(10, "10:30")),
      visit(4, stop, at(10, "11:00"), at(10, "11:30")),
    ])]);
    const tool = locationAgents(db()).tools[0];
    const answer = (await Effect.runPromise((tool.run({ from: `${day(10)}T10:00`, to: `${day(10)}T12:00`, points: false } as never, { agent: "albert", grants: [] }) as Effect.Effect<unknown, unknown, ExerciseSessions>).pipe(Effect.provideService(ExerciseSessions, offering([ride(at(10, "08:55"), at(10, "10:00"))]))))) as {
      recorder: { trips: Array<Record<string, unknown>> };
    };
    // The trip runs 09:00 to 11:00; a ride logged 08:55 to 10:00, all before the span, covers half of it.
    expect(answer.recorder.trips[0]).toMatchObject({ start: localStamp(at(10, "09:00")), startsBefore: true, mode: "cycling", modeFrom: { by: "workout" }, workout: { start: isoAt(at(10, "08:55")), end: isoAt(at(10, "10:00")) } });
  });

  it("answers it to the agents, by the record a time's source can name, its times as the phone wrote them, and as moments", async () => {
    morning();
    const workout = ride(at(10, "07:58"), at(10, "08:14"));
    const tool = locationAgents(db()).tools[0];
    const ask = (input: Record<string, unknown>) =>
      Effect.runPromise((tool.run(input as never, { agent: "albert", grants: [] }) as Effect.Effect<unknown, unknown, ExerciseSessions>).pipe(Effect.provideService(ExerciseSessions, offering([workout])))) as Promise<{
        recorder: { trips: Array<Record<string, unknown>> };
        near: Array<{ recorder: { stretches: Array<{ last: { what: string; record?: string }; after: { what: string; record?: string } | null }> } }>;
      }>;
    const answer = await ask({ from: `${day(10)}T07:00`, to: `${day(10)}T09:00`, near: [{ label: "Home", lat: HOME[0], lng: HOME[1], radiusM: 200 }] });
    expect(answer.recorder.trips).toEqual([
      {
        record: tripId(id(1)), fromVisit: id(1), toVisit: id(5),
        start: localStamp(at(10, "08:00")), begins: "departure", end: localStamp(at(10, "08:12")), ends: "arrival", startsBefore: false, endsAfter: false,
        mode: "cycling", modeFrom: { by: "workout" }, phone: null, workout: { ...workout.key, family: "ride", start: isoAt(workout.start), end: isoAt(workout.end) },
        meters: expect.any(Number), points: 1,
        from: { lat: Number(HOME[0].toFixed(6)), lng: Number(HOME[1].toFixed(6)), named: null },
        to: { lat: Number(WORK[0].toFixed(6)), lng: Number(WORK[1].toFixed(6)), named: null },
      },
    ]);
    // He left home as the trip began: its record, which a ride's time_source names.
    expect(answer.near[0].recorder.stretches.at(-1)!.last).toMatchObject({ what: "trip begins", record: tripId(id(1)) });
  });
});
