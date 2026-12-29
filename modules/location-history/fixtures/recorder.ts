// The iPhone recorder's made-up events (docs/recorder-contract.md), about the made-up town of the made-up exports
// (timeline.ts): batches as the phone sends them, over days 8 and 9 of the ten (which Google's newer export holds too,
// so the two layers lie side by side) and day 10, which the recorder alone holds, with day 7's afternoon, when the phone
// told its motion and not yet where it was. Its fixes lie a few tens of metres off Google's places, as two sources' do.
// Within them: a visit sent first with its departure not yet known and again with it (day 9's afternoon at home), one
// still open (day 10's at work), a rough fix (day 8's evening, a phone tower's 1,414 m a couple of kilometres off the
// walk to the park), which the page draws only as a faded circle, and the phone's motion activity, with the steps of day
// 9's walk to the market, day 10's tram's halt raised as a vehicle and still together, and a morning of the phone's diary.
//
// Of his walks and rides (the Walks and rides table, the calendar's Walked? cards) they hold each way one may stand:
//
//   day 7, 16:20   a walk the phone's motion alone tells of, no location kept: the card asks of it
//   day 8, 17:44   the way from work to the park, over which the exercise module's made-up workouts hold a device's ride
//                  (its fixtures/polar.ts's recentRuns: two days ago from 17:52): that workout alone
//   day 8, 19:28   the ride home from the park, the phone saying cycling: in a vehicle until he says he rode
//   day 9, 08:58   the walk to the market, written
//   day 9, 19:12   an evening walk round from home and back, written: a rest of 5 minutes and one of 14, at the second of
//                  which the phone made a visit
//   day 10, 08:10  the tram to work, its motion saying so: in a vehicle

import { addDays, wallClock } from "life-archive/sdk/server.ts";
import { HOME, localStamp, MARKET, PARK, WORK } from "./timeline.ts";
import { RECORDER_VERSION } from "../wire.ts";

/** The made-up installation's pseudonymous id. */
export const MADE_UP_INSTALLATION = "5a3e0c1e-8f0b-4c56-9a51-7d3f1c2b9e40";

type Place = [number, number];
type Event = Record<string, unknown>;

/** A place a few tens of metres off `place`, as the recorder's fix of it. */
const off = ([lat, lng]: Place, n: number): Place => [lat + 0.0003 * Math.sin(n), lng + 0.0004 * Math.cos(n)];

/** A made-up id, stable for its number: the same event is the same id in every batch. */
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A point's speed, course and altitude, none known. */
export const NO_SIGNALS = { speedMps: null, speedAccuracyMps: null, courseDeg: null, courseAccuracyDeg: null, altitudeM: null, altitudeAccuracyM: null };

/** Day 8's trip home from the park, which he rode. */
export const RIDE_HOME = `trip-from-${id(1003)}`;

/** The recorder's batches over days 8 to 10 from `first`, in the order the phone sends them. */
export function recorderBatches(first: string): Event[] {
  const at = (day: number, time: string) => wallClock(addDays(first, day), time);
  let n = 0;
  const point = (day: number, time: string, place: Place, accuracyM = 65, signals: Event = NO_SIGNALS): Event => {
    n++;
    return { id: id(n), kind: "point", capturedAt: localStamp(at(day, time)), lat: off(place, n)[0], lng: off(place, n)[1], accuracyM, ...signals };
  };
  const visit = (number: number, arrived: number, departed: number | null, place: Place): Event => ({
    id: id(1000 + number),
    kind: "visit",
    capturedAt: localStamp(departed ?? arrived),
    lat: off(place, number)[0],
    lng: off(place, number)[1],
    accuracyM: 35,
    arrivedAt: localStamp(arrived),
    departedAt: departed === null ? null : localStamp(departed),
  });
  // Where a phone tower's coarse fix puts the phone: well off its way.
  const TOWER: Place = [MARKET[0] - 0.006, MARKET[1] + 0.02];
  const between = (from: Place, to: Place, share: number): Place => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
  let a = 0;
  const activity = (day: number, time: string, what: string | string[], confidence = "high"): Event => {
    a++;
    return { id: id(2000 + a), kind: "activity", capturedAt: localStamp(at(day, time)), activities: [what].flat(), confidence };
  };
  let s = 0;
  /** The steps of the minutes from `time`: a minute with steps each, or a run of them with none. */
  const steps = (day: number, time: string, minutes: number, count: number, distanceM: number | null): Event => {
    s++;
    const from = at(day, time);
    return { id: id(3000 + s), kind: "steps", capturedAt: localStamp(from), endedAt: localStamp(from + minutes * 60_000), steps: count, distanceM, paceSPerM: count === 0 ? null : 0.8, floorsUp: 0, floorsDown: 0 };
  };
  let y = 0;
  /** An entry of the phone's diary. */
  const diary = (day: number, time: string, kind: string, said: Event): Event => {
    y++;
    return { id: id(4000 + y), kind, capturedAt: localStamp(at(day, time)), ...said };
  };
  const batch = (events: Event[]): Event => ({ version: RECORDER_VERSION, installation: MADE_UP_INSTALLATION, events });
  /** A place `north` and `east` metres from home. */
  const fromHome = (north: number, east: number): Place => [HOME[0] + north / 111_320, HOME[1] + east / (111_320 * Math.cos((HOME[0] * Math.PI) / 180))];
  // Where he rests on day 9's evening walk: on a bench, and for longer at a place the phone makes a visit of.
  const BENCH = fromHome(1_300, -1_250);
  const REST = fromHome(1_400, 60);
  return [
    batch([
      // His first walk with the recorder, before it was let read where he is.
      activity(7, "16:20", "walking"),
      activity(7, "16:58", "stationary"),
      diary(8, "08:00", "launch", { cause: "opened", onScreen: true }),
      diary(8, "08:00", "tracking", { accuracy: "low", cause: "launch" }),
      visit(1, at(7, "18:35"), at(8, "08:14"), HOME),
      point(8, "08:20", between(HOME, WORK, 0.2)),
      point(8, "08:31", between(HOME, WORK, 0.55)),
      point(8, "08:44", between(HOME, WORK, 0.95), 30),
      visit(2, at(8, "08:47"), at(8, "17:44"), WORK),
      point(8, "17:50", TOWER, 1414),
      point(8, "18:05", between(WORK, PARK, 0.6)),
      point(8, "18:17", between(WORK, PARK, 0.95)),
      visit(3, at(8, "18:22"), at(8, "19:28"), PARK),
      // Ridden home from the park, the phone saying so: a ride no device logged, and the phone's word for it is never taken.
      activity(8, "19:28", "cycling"),
      point(8, "19:35", between(PARK, HOME, 0.3)),
      point(8, "19:50", between(PARK, HOME, 0.85)),
      visit(4, at(8, "19:58"), at(9, "08:58"), HOME),
      activity(8, "19:59", "stationary"),
    ]),
    batch([
      activity(9, "08:58", "walking"),
      point(9, "09:05", between(HOME, MARKET, 0.4), 8, { speedMps: 1.3, speedAccuracyMps: 0.4, courseDeg: 84, courseAccuracyDeg: 12, altitudeM: 212.5, altitudeAccuracyM: 4 }),
      point(9, "09:15", between(HOME, MARKET, 0.9)),
      visit(5, at(9, "09:22"), at(9, "10:38"), MARKET),
      activity(9, "09:23", "stationary"),
      steps(9, "08:30", 28, 0, 0),
      ...Array.from({ length: 24 }, (_, n) => steps(9, `${n < 2 ? "08" : "09"}:${String((58 + n) % 60).padStart(2, "0")}`, 1, 104 + (n % 5), 78)),
      steps(9, "09:22", 38, 0, 0),
      diary(9, "08:58", "tracking", { accuracy: "high", cause: "motion" }),
      diary(9, "09:06", "asleep", { endedAt: localStamp(at(9, "09:12")) }),
      diary(9, "09:22", "tracking", { accuracy: "low", cause: "visit" }),
      diary(9, "09:23", "send", { endedAt: localStamp(at(9, "09:24")), route: "direct", events: 12, status: null, failure: "timed-out" }),
      diary(9, "09:30", "send", { endedAt: localStamp(at(9, "09:30")), route: "ios", events: 12, status: 200, failure: null }),
      point(9, "10:45", between(MARKET, HOME, 0.4)),
      point(9, "11:00", between(MARKET, HOME, 0.9)),
      // Home for the afternoon, its departure not known yet as it is first sent...
      visit(6, at(9, "11:05"), null, HOME),
    ]),
    batch([
      // ...and sent again by the same id once the phone left: the evening walk, its two rests, and home again.
      visit(6, at(9, "11:05"), at(9, "19:12"), HOME),
      activity(9, "19:12", "walking"),
      ...[0.2, 0.4, 0.6, 0.8].map((share, n) => point(9, `19:${17 + 5 * n}`, between(HOME, BENCH, share), 12)),
      point(9, "19:38", BENCH, 8),
      activity(9, "19:38", "stationary"),
      activity(9, "19:43", "walking"),
      ...[0.25, 0.5, 0.75].map((share, n) => point(9, `19:${48 + 5 * n}`, between(BENCH, REST, share), 12)),
      visit(8, at(9, "20:02"), at(9, "20:16"), REST),
      activity(9, "20:02", "stationary"),
      activity(9, "20:16", "walking"),
      ...[0.25, 0.5, 0.75].map((share, n) => point(9, `20:${21 + 5 * n}`, between(REST, HOME, share), 12)),
      visit(9, at(9, "20:36"), at(10, "08:10"), HOME),
      activity(9, "20:36", "stationary"),
      // The tram to work, the phone saying so.
      activity(10, "08:10", "automotive"),
      activity(10, "08:20", ["automotive", "stationary"]),
      activity(10, "08:22", "automotive"),
      point(10, "08:15", between(HOME, WORK, 0.25)),
      point(10, "08:28", between(HOME, WORK, 0.6)),
      point(10, "08:40", between(HOME, WORK, 0.92)),
      // At work, still there: its departure not yet known.
      visit(7, at(10, "08:44"), null, WORK),
      activity(10, "08:45", "stationary"),
    ]),
  ];
}
