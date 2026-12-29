// The phone's motion as the agents' location_history_range answers it when asked (motionIntervals.ts, motion.ts's rules),
// on made-up evenings, never anyone's: a walk to a stop and back with no place recorded at all, the stop kept as the phone
// keeps one (flipping between stationary and unknown, most of it unknown); what a ride the phone never named looks like;
// and what it recorded nothing of, said to be a gap and never a rest.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, Clock, Effect, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { HOME, localStamp } from "../fixtures/timeline.ts";
import { NO_SIGNALS } from "../fixtures/recorder.ts";
import { keepRecorderBatches } from "../fixtures/write.ts";
import locationModule from "../module.ts";
import { LOCATION_HISTORY } from "../wire.ts";
import { locationAgents, MOST_INTERVALS } from "./agents.ts";
import { NO_MOVEMENT } from "./motion.ts";
import { listDevices, revokeDevice } from "./recorder.ts";

const DAY = "2026-03-09";
/** HH:MM or HH:MM:SS on `day`, by the archive's clock. */
const at = (time: string, day = DAY) => wallClock(day, time.slice(0, 5)) + Number(time.slice(6) || 0) * 1000;

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-motion-`));
  life = await testingLifeArchive(root, locationModule);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

type Event = Record<string, unknown>;
let made = 0;
const id = () => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`;
const change = (when: number, activity: string | string[], confidence = "high"): Event => ({ id: id(), kind: "activity", capturedAt: localStamp(when), activities: [activity].flat(), confidence });
const point = (when: number, metresNorth: number, accuracyM = 20): Event => ({ id: id(), kind: "point", capturedAt: localStamp(when), lat: HOME[0] + metresNorth / 111_320, lng: HOME[1], accuracyM, ...NO_SIGNALS });
/** Resting as the phone keeps it: each minute from `from` to `to`, 10 seconds of stationary and 50 of unknown. */
const rest = (from: number, to: number): Event[] =>
  Array.from({ length: Math.round((to - from) / 60_000) }, (_, n) => [change(from + n * 60_000, "stationary"), change(from + n * 60_000 + 10_000, "unknown", "low")]).flat();

const NOW = at("23:30");
interface Interval { activity: string; start: string | null; end: string | null; seconds?: number; said?: Record<string, number>; confidence?: string | null; meters?: number; apartMeters?: number | null; points?: number; open?: boolean; startsBefore?: boolean; endsAfter?: boolean; lastSaid?: string | null }
interface Answer { reach: { motion: string | null }; recorder: { visits: unknown[]; trips: unknown[]; motion: { changes: number; count?: number; cut?: string; intervals?: Interval[] } } }

/** Keeps `events` as the recorder's door would (a second time, from the phone registered again under its name), and reads the span from `from` to `to` as an agent does. */
async function read(events: Event[], from: string, to: string, motion = true, now = NOW): Promise<Answer> {
  const db = life.module.db!;
  if (events.length > 0) {
    for (const { name, revokedAt } of listDevices(db)) if (revokedAt === null) revokeDevice(db, name, now);
    keepRecorderBatches(db, [{ version: 4, installation: "5a3e0c1e-8f0b-4c56-9a51-7d3f1c2b9e40", events }], now);
  }
  const clock = { ...(await Effect.runPromise(Clock.Clock)), currentTimeMillisUnsafe: () => now, currentTimeMillis: Effect.succeed(now) } as Clock.Clock;
  const tool = locationAgents(db).tools[0];
  return (await Effect.runPromise((tool.run({ from, to, motion } as never, { agent: "albert", grants: [] }) as Effect.Effect<unknown>).pipe(Effect.provideService(Clock.Clock, clock)))) as Answer;
}

/** An interval's activity and its ends by the clock. */
const shown = (answer: Answer) => answer.recorder.motion.intervals!.map((one) => [one.activity, one.start?.slice(11, 19) ?? null, one.end?.slice(11, 19) ?? null]);

/** The evening: at rest from 18:00, walking from 19:04:10, stopped from 19:20 to 19:50, walking back to 20:05:30, at rest since. */
const evening = (): Event[] => [
  ...rest(at("18:00"), at("19:04")),
  change(at("19:04:10"), "walking", "medium"),
  // A few seconds at a light, and none named for half a minute: part of the walk.
  change(at("19:10:00"), "stationary"),
  change(at("19:10:20"), "walking"),
  change(at("19:15:00"), "unknown", "low"),
  change(at("19:15:30"), "walking"),
  ...rest(at("19:20"), at("19:35")),
  // Twenty seconds on foot within the stop: part of it.
  change(at("19:35:00"), "walking"),
  change(at("19:35:20"), "unknown", "low"),
  ...rest(at("19:36"), at("19:50")),
  change(at("19:50:00"), "walking"),
  change(at("20:05:30"), "stationary", "medium"),
];

describe("the phone's motion over a span", () => {
  it("times a walk, the stop on it and the walk back where no place was recorded, the stop whole though the phone named little of it still", async () => {
    const answer = await read(evening(), `${DAY}T19:00`, `${DAY}T21:00`);
    expect(answer.recorder).toMatchObject({ visits: [], trips: [] });
    expect(shown(answer)).toEqual([
      [NO_MOVEMENT, "18:00:00", "19:04:10"],
      ["walking", "19:04:10", "19:20:00"],
      [NO_MOVEMENT, "19:20:00", "19:50:00"],
      ["walking", "19:50:00", "20:05:30"],
      [NO_MOVEMENT, "20:05:30", null],
      ["gap", "20:05:30", null],
    ]);
    const [before, out, stop, , last, gap] = answer.recorder.motion.intervals!;
    expect(before).toMatchObject({ startsBefore: true });
    expect(out).toMatchObject({ seconds: 950, said: { walking: 900, stationary: 20, unknown: 30 }, confidence: "high" });
    expect(stop).toMatchObject({ seconds: 1800, said: { stationary: 290, walking: 20, unknown: 1490 }, confidence: "high" });
    // The last change holds until the next, which is not known yet: never a rest to now.
    expect(last).toMatchObject({ open: true, seconds: 0, confidence: "medium" });
    expect(gap).toMatchObject({ lastSaid: "stationary", endsAfter: true });
    expect(answer.reach.motion).toContain("T20:05:30");
    // Unasked, its changes are counted and none listed.
    expect((await read([], `${DAY}T20:00`, `${DAY}T21:00`, false)).recorder.motion).toEqual({ changes: 1 });
  });

  it("says how long a vehicle stood still, the phone raising both together", async () => {
    const answer = await read([change(at("08:00"), "automotive"), change(at("08:05"), ["automotive", "stationary"]), change(at("08:07"), "automotive"), change(at("08:20"), "stationary")], `${DAY}T08:00`, `${DAY}T08:10`);
    expect(answer.recorder.motion.intervals).toMatchObject([{ activity: "automotive", seconds: 1200, said: { automotive: 1200 }, together: { "automotive+stationary": 120 } }]);
  });

  it("keeps a short walk between two rests apart, and says a ride the phone never named left him somewhere else", async () => {
    const answer = await read(
      [
        ...rest(at("19:00"), at("19:20")),
        change(at("19:20:00"), "walking"),
        ...rest(at("19:21:40"), at("19:40:40")),
        change(at("19:40:40"), "walking"),
        change(at("19:45:00"), "unknown", "low"),
        ...[46, 50, 54, 58].map((minute, n) => point(at(`19:${minute}`), 1_500 * n)),
        change(at("20:00:00"), "walking"),
        change(at("20:10:00"), "stationary"),
      ],
      `${DAY}T19:00`,
      `${DAY}T20:05`,
    );
    expect(shown(answer).map(([activity]) => activity)).toEqual([NO_MOVEMENT, "walking", NO_MOVEMENT, "walking", NO_MOVEMENT, "walking"]);
    const [first, steps, second, , ride] = answer.recorder.motion.intervals!;
    expect([first.seconds, steps.seconds, second.seconds]).toEqual([1200, 100, 1140]);
    expect(second).toMatchObject({ apartMeters: null, points: 0 });
    expect(ride).toMatchObject({ seconds: 900, said: { unknown: 900 }, confidence: null, points: 4 });
    expect(ride.apartMeters).toBeGreaterThan(4_400);
  });

  it("takes no distance from a fix that jumps away and back within seconds, in an interval or at its edge, though it says it is a good one", async () => {
    // 900 m north to one spot, forty minutes there, and back; the true fixes 20 m good, each wrong one saying 85 m.
    const answer = await read(
      [
        change(at("19:00:00"), "walking"),
        ...[0, 300, 600, 900].map((metres, n) => point(at(`19:${String(n * 4).padStart(2, "0")}`), metres)),
        // A jump as the walk ends, put right in the rest; two together in the rest; one as it ends, put right on the walk back.
        point(at("19:12:58"), 1_700, 85),
        ...rest(at("19:13"), at("19:53")),
        point(at("19:13:03"), 905),
        point(at("19:30:00"), 1_850, 85),
        point(at("19:30:02"), 1_855, 85),
        point(at("19:30:06"), 890),
        point(at("19:52:58"), -60, 85),
        change(at("19:53:00"), "walking"),
        point(at("19:53:03"), 900),
        ...[600, 300, 0].map((metres, n) => point(at(`19:${57 + n}`), metres)),
        change(at("20:06:00"), "stationary"),
      ],
      `${DAY}T19:00`,
      `${DAY}T20:05`,
    );
    const [out, stop, back] = answer.recorder.motion.intervals!;
    expect([out.activity, stop.activity, back.activity]).toEqual(["walking", NO_MOVEMENT, "walking"]);
    expect([out.meters! > 880 && out.meters! < 920, back.meters! > 880 && back.meters! < 920], `${out.meters} and ${back.meters} m`).toEqual([true, true]);
    expect(stop.apartMeters).toBeLessThan(20);
  });

  it("says a gap, never a rest, of what the phone recorded nothing of", async () => {
    // Nothing yet at all.
    expect(shown(await read([], `${DAY}T18:30`, `${DAY}T19:00`))).toEqual([["gap", null, null]]);
    // Before its first change; and, hours after its last, that alone.
    const events = evening();
    expect(shown(await read(events, `${DAY}T17:00`, `${DAY}T18:01`))).toEqual([["gap", null, "18:00:00"], [NO_MOVEMENT, "18:00:00", "19:04:10"]]);
    const after = await read([], `${DAY}T22:00`, `${DAY}T23:00`);
    expect(after.recorder.motion.intervals).toEqual([{ activity: "gap", start: expect.stringContaining("T20:05:30"), end: null, startsBefore: true, endsAfter: true, lastSaid: "stationary" }]);
    // A next change over a week on: iOS had forgotten what came between.
    const later = addDays(DAY, 9);
    const between = await read([change(at("09:00", later), "walking"), change(at("09:10", later), "stationary")], `${addDays(DAY, 4)}T12:00`, `${addDays(DAY, 4)}T13:00`, true, at("12:00", later));
    expect(shown(between)).toEqual([["gap", "20:05:30", "09:00:00"]]);
  });

  it("answers the first of a long list, saying it was cut and where to go on from", async () => {
    // A three-minute walk and three minutes' rest, over and over: two intervals each six minutes.
    const events = Array.from({ length: 150 }, (_, n) => [change(at("06:00") + n * 360_000, "walking"), change(at("06:00") + n * 360_000 + 180_000, "stationary")]).flat();
    const answer = await read(events, DAY, DAY);
    const { count, cut, intervals } = answer.recorder.motion;
    expect(count).toBe(301);
    expect(intervals).toHaveLength(MOST_INTERVALS);
    const from = /ask again from (\S+) for/.exec(cut!)![1];
    expect(from).toBe(intervals!.at(-1)!.end);
    const rest = await read([], from, DAY);
    expect(rest.recorder.motion.cut).toBeUndefined();
    expect(rest.recorder.motion.intervals![0].start).toBe(from);
  });
});
