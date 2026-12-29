// Made-up Google Timeline exports, written as the iPhone writes them (a JSON list; numbers as strings, places as
// "geo:<lat>,<lng>", visits and trips at the archive's offset, path stretches in UTC), around a made-up town (the
// testing data's Sampletown, 50.5° N 10.5° E, nobody's): for the tests and the testing data. Ten archive days from
// `first`, and two exports of them that overlap as Google's do:
//
//   older  days 0 to 7, the whole of them: imported first
//   newer  days 3 to 9, truncated (Google's auto-delete has taken days 0 to 2) and revised (day 7's afternoon visit,
//          Work in the older, is an unknown place in the newer)
//
// Within them, each case the Location page must get right: a home visit across 06:00 (day 0's evening to day 1's
// morning), a trip across 06:00 (day 2's small hours, which belong to day 1), a trip with a mode Google is unsure of
// (day 1's ride), a trip with no path point (day 1's tram), a trip too long to be one (day 2's night drive), and a gap
// with no path point of over four days (day 3 to day 7).

import { addDays, TIME_ZONE, wallClock } from "life-archive/sdk/server.ts";

/** Where the made-up town's places are: [latitude, longitude]. The recorder's made-up events (recorder.ts) are about them too. */
export const HOME: [number, number] = [50.5012, 10.4987];
export const WORK: [number, number] = [50.5203, 10.5471];
export const MARKET: [number, number] = [50.4876, 10.5193];
export const PARK: [number, number] = [50.5321, 10.4712];
const COAST: [number, number] = [50.6802, 10.2305];

type Entry = Record<string, unknown>;

/** An instant as the export writes a visit's or trip's: its local time in the archive's zone, with that zone's offset. */
export function localStamp(ms: number, zone = TIME_ZONE): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" })
      .formatToParts(ms)
      .map((part) => [part.type, part.value]),
  );
  const offset = parts.timeZoneName === "GMT" ? "+00:00" : parts.timeZoneName.slice(3);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.000${offset}`;
}

const geo = ([lat, lng]: [number, number]): string => `geo:${lat.toFixed(6)},${lng.toFixed(6)}`;
const utc = (ms: number): string => new Date(ms).toISOString();

/** A made-up export's builder over ten archive days from `first`. */
function builder(first: string) {
  const at = (day: number, time: string) => wallClock(addDays(first, day), time);
  const visit = (from: number, to: number, place: [number, number], semantic: string, extra: Entry = {}): Entry => ({
    startTime: localStamp(from),
    endTime: localStamp(to),
    visit: { hierarchyLevel: "0", probability: "0.912345", topCandidate: { placeID: `made-up-place-${place.join("-")}`, placeLocation: geo(place), semanticType: semantic, probability: "0.612345", ...extra } },
  });
  const trip = (from: number, to: number, a: [number, number], b: [number, number], mode: string, modeProbability: string, meters: number): Entry => ({
    startTime: localStamp(from),
    endTime: localStamp(to),
    activity: { start: geo(a), end: geo(b), distanceMeters: meters.toFixed(6), probability: "0.951234", topCandidate: { type: mode, probability: modeProbability } },
  });
  /** Path points every `every` minutes from `from` to `to`, along the line from `a` to `b`, in stretches of at most two hours. */
  const path = (from: number, to: number, a: [number, number], b: [number, number], every: number): Entry[] => {
    const stretches: Entry[] = [];
    for (let start = from; start < to; start += 2 * 60 * 60 * 1000) {
      const end = Math.min(start + 2 * 60 * 60 * 1000, to);
      const points: Entry[] = [];
      for (let minutes = 0; start + minutes * 60_000 <= end; minutes += every) {
        const share = (start + minutes * 60_000 - from) / (to - from);
        points.push({ point: geo([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]), durationMinutesOffsetFromStartTime: String(minutes) });
      }
      stretches.push({ startTime: utc(start), endTime: utc(end), timelinePath: points });
    }
    return stretches;
  };
  return { at, visit, trip, path };
}

/** The older export: days 0 to 7, whole. */
export function olderExport(first: string): Entry[] {
  const { at, visit, trip, path } = builder(first);
  return [
    visit(at(0, "06:30"), at(0, "08:10"), HOME, "Home"),
    trip(at(0, "08:10"), at(0, "08:40"), HOME, WORK, "walking", "0.854321", 2400),
    ...path(at(0, "08:10"), at(0, "08:40"), HOME, WORK, 3),
    visit(at(0, "08:40"), at(0, "17:30"), WORK, "Work"),
    trip(at(0, "17:30"), at(0, "18:05"), WORK, MARKET, "in passenger vehicle", "0.901234", 5100),
    ...path(at(0, "17:30"), at(0, "18:05"), WORK, MARKET, 2),
    visit(at(0, "18:05"), at(0, "18:50"), MARKET, "Unknown", { name: "Market hall" }),
    trip(at(0, "18:50"), at(0, "19:10"), MARKET, HOME, "walking", "0.802345", 1700),
    ...path(at(0, "18:50"), at(0, "19:10"), MARKET, HOME, 4),
    // Home from day 0's evening across 06:00 to day 1's morning.
    visit(at(0, "19:10"), at(1, "08:00"), HOME, "Home"),
    // A ride Google is unsure of.
    trip(at(1, "08:00"), at(1, "08:25"), HOME, PARK, "cycling", "0.341234", 4200),
    ...path(at(1, "08:00"), at(1, "08:25"), HOME, PARK, 1),
    visit(at(1, "08:25"), at(1, "12:00"), PARK, "Searched Address"),
    // A tram with no path point at all.
    trip(at(1, "12:00"), at(1, "12:20"), PARK, MARKET, "in tram", "0.703456", 3900),
    visit(at(1, "12:20"), at(1, "13:30"), MARKET, "Unknown"),
    trip(at(1, "13:30"), at(1, "13:50"), MARKET, HOME, "walking", "0.812345", 1700),
    ...path(at(1, "13:30"), at(1, "13:50"), MARKET, HOME, 2),
    visit(at(1, "13:50"), at(2, "05:40"), HOME, "Home"),
    // A drive across 06:00: its first part is day 1's small hours.
    trip(at(2, "05:40"), at(2, "06:20"), HOME, WORK, "in passenger vehicle", "0.921234", 6100),
    ...path(at(2, "05:40"), at(2, "06:20"), HOME, WORK, 5),
    visit(at(2, "06:20"), at(2, "22:00"), WORK, "Work"),
    // A night drive too long to be one trip, its mode under even odds.
    trip(at(2, "22:00"), at(3, "04:30"), WORK, COAST, "in passenger vehicle", "0.451234", 41000),
    ...path(at(2, "22:00"), at(2, "22:40"), WORK, COAST, 10),
    // Then home for over four days with no path point.
    visit(at(3, "04:30"), at(7, "11:30"), HOME, "Home"),
    trip(at(7, "11:30"), at(7, "12:10"), HOME, WORK, "walking", "0.884321", 2400),
    ...path(at(7, "11:30"), at(7, "12:10"), HOME, WORK, 3),
    visit(at(7, "12:10"), at(7, "18:00"), WORK, "Work"),
    trip(at(7, "18:00"), at(7, "18:30"), WORK, HOME, "walking", "0.874321", 2400),
    ...path(at(7, "18:00"), at(7, "18:30"), WORK, HOME, 3),
    visit(at(7, "18:30"), at(8, "06:00"), HOME, "Home"),
  ];
}

/** The newer export: days 3 to 9, the days before truncated, day 7's afternoon visit revised. */
export function newerExport(first: string): Entry[] {
  const { at, visit, trip, path } = builder(first);
  return [
    visit(at(3, "04:30"), at(7, "11:30"), HOME, "Home"),
    trip(at(7, "11:30"), at(7, "12:10"), HOME, WORK, "walking", "0.884321", 2400),
    ...path(at(7, "11:30"), at(7, "12:10"), HOME, WORK, 3),
    visit(at(7, "12:10"), at(7, "18:00"), WORK, "Unknown"),
    trip(at(7, "18:00"), at(7, "18:30"), WORK, HOME, "walking", "0.874321", 2400),
    ...path(at(7, "18:00"), at(7, "18:30"), WORK, HOME, 3),
    visit(at(7, "18:30"), at(8, "08:15"), HOME, "Home"),
    trip(at(8, "08:15"), at(8, "08:45"), HOME, WORK, "walking", "0.864321", 2400),
    ...path(at(8, "08:15"), at(8, "08:45"), HOME, WORK, 3),
    visit(at(8, "08:45"), at(8, "17:45"), WORK, "Work"),
    trip(at(8, "17:45"), at(8, "18:20"), WORK, PARK, "cycling", "0.781234", 5600),
    ...path(at(8, "17:45"), at(8, "18:20"), WORK, PARK, 2),
    visit(at(8, "18:20"), at(8, "19:30"), PARK, "Unknown"),
    trip(at(8, "19:30"), at(8, "19:55"), PARK, HOME, "cycling", "0.771234", 4200),
    ...path(at(8, "19:30"), at(8, "19:55"), PARK, HOME, 2),
    visit(at(8, "19:55"), at(9, "09:00"), HOME, "Home"),
    trip(at(9, "09:00"), at(9, "09:20"), HOME, MARKET, "walking", "0.851234", 1500),
    ...path(at(9, "09:00"), at(9, "09:20"), HOME, MARKET, 2),
    visit(at(9, "09:20"), at(9, "10:40"), MARKET, "Unknown"),
  ];
}

/** An export's file as the iPhone writes it. */
export const exportText = (entries: readonly Entry[]): string => JSON.stringify(entries, null, 2);

/** The first of the testing data's ten made-up days: ten days before `now`'s. */
export const firstMadeUpDay = (today: string): string => addDays(today, -10);
