// The Fitness page's activities: every workout the archive has, from every source of workouts, one an activity
// (workouts.ts matches the copies and ranks them by detail), each with what the page shows of it.
//
// The sources:
//   - the module's index of workouts (workoutIndex.ts: the polar connector's, from AccessLink, polar-export's, from
//     Polar's account export, and garmin's, from Garmin Connect; Strava's would be more), each read from its copy in the
//     archive's folder (copies.ts; content: the route and the heart rate are in it);
//   - health/by-hand.json's runs, transcribed by hand from Polar's sharing pages: a copy like any other, with a summary
//     of its heart rate and no route;
//   - the walks and rides of his location history (tripWorkouts.ts): a copy like any other,
//     with its distance and time and nothing more, matched to any other copy of the same activity;
//   - the workouts the captain logged in Rituals (the rituals module's RitualWorkouts, rituals.ts): each laid beside
//     the activity it is (the same day, sport and duration), else an activity of its own, known by its day alone, with
//     no heart rate. Its log (Rituals' title and his words) is shown on the activity's page; one of its own shows the
//     zones its log states (loggedZones), his estimate, marked "logged" and never counted as heart rate.
// Of each activity:
//   - the card's facts (when, the sport, how far, how long) are the copy shown's, the one with the most detail (Polar's
//     over Garmin's when it has both, workouts.ts);
//   - its route, moving time and splits are the first copy, by that order, with distance over time or a route;
//   - its heart rate is the first copy, by that order, whose heart rate the captain trusts and that holds one (his rule
//     in each source's settings, data/connectors/<origin>.json's trustedHeartRate, naming the recorder: of Polar's, the
//     Flow app with only a strap paired, never a watch; of Garmin's, the watch, all its readings whatever their sensor,
//     a strap's, the wrist's or not known, labelled by them, sensorName). So an activity shows its Polar copy's heart
//     rate when that is trusted, and Garmin's only when no Polar copy's is. None trusted, the activity is shown without heart rate,
//     saying why. This is the rule the Medical record page's runs had, and the Medical record page's highest heart rate is still taken
//     from it (peakOf);
//   - its time in each zone is counted from that heart rate's samples by the zones exercise.json sets (zones.ts), and
//     is Polar's own only for a copy with no samples, or while exercise.json sets no zones;
//   - its minutes in zone 2 are its trusted heart rate's, else its Rituals log's minutes times the share it puts in zone 2 (rituals.ts's
//     zone2Of), once an activity, so nothing is counted twice;
//   - a walk with cannabis logged on it is marked, its minutes counted all the same (cannabis.ts).

import { calendarDayOf, dayKey, dayStart, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import { clock, sportFamily, type HeartRate } from "../connectors/polar/exercise.ts";
import { RITUALS_SOURCE, type ActivityDetail, type Family, type Shape, type Split, type Zone, type ZoneSettings } from "../wire.ts";
import { HEALTH_ORIGIN, TRIP_ORIGIN, type LoggedWorkout, type Peak, type Run } from "../services.ts";
import { readable, readCopy, type CopyFiles, type ReadCopy } from "./copies.ts";
import { cannabisOn } from "./cannabis.ts";
import { regionHolding, type Bounds, type MapRegion } from "./maps/tiles.ts";
import { matchLogs, zone2Of } from "./rituals.ts";
import { TRIP_RECORDER, type TripWorkout } from "./tripWorkouts.ts";
import { boundsOf, distanceOverTime, heartRateSeries, movingSeconds, shapeOf, splitsOf, type Timed } from "./track.ts";
import type { WorkoutRow } from "./workoutIndex.ts";
import { activities, indexCopy, trustRule, type TrustRule, type WorkoutCopy } from "./workouts.ts";
import { heartRateTime, zonesOf, type HeartRateTime } from "./zones.ts";

/** What the page shows of one copy, worked out from its file once (copies are never changed). */
export interface CopyReading {
  heartRate: HeartRate | null;
  heartRateSeries: Array<[number, number]>;
  /** The seconds at each heart rate of its samples, to count its zones by (zones.ts); none without samples. */
  heartRateTime: HeartRateTime;
  movingS: number | null;
  /** Each split's heart rate is the copy's own, trusted or not: the caller drops it when not. */
  splits: Split[];
  thumb: Shape | null;
  route: Shape | null;
  /** The route's box in degrees: where it is, told the page only to lay it on a map kept here. */
  bounds: Bounds | null;
}

/** A copy to read: its source and id, its files (copies.ts's CopyFiles), how big, its family. */
export interface CopyToRead extends CopyFiles {
  bytes: number | null;
  family: Family;
}

/** A copy the playback reads, with when it started (ms), to line one copy's heart rate up with another's route. */
export type TimedCopy = CopyToRead & { at: number };

/** The copies an activity's playback is read from. */
export interface PlaybackCopies {
  track: TimedCopy;
  heartRate: TimedCopy | null;
}

/** What the activities come from: by-hand.json's runs, and the index's workouts with each origin's trust rules. */
export interface ExerciseSources {
  byHand: readonly Run[];
  workouts?: readonly WorkoutRow[];
  rules?: Readonly<Record<string, readonly TrustRule[]>>;
  /** Reads a copy; null when it cannot. */
  read?: (copy: CopyToRead) => Promise<CopyReading | null>;
  /** The maps kept on this Mac (server/maps/): a route inside one is laid on it. */
  maps?: readonly MapRegion[];
  /** The workouts logged in Rituals (the rituals module's RitualWorkouts; rituals.ts lays each on its activity). */
  logged?: readonly LoggedWorkout[];
  /** The walks and rides of the location history's (tripWorkouts.ts). */
  trips?: readonly TripWorkout[];
  /** The zones exercise.json sets, to count each activity's time in zones by (zones.ts); none: Polar's own are kept. */
  zones?: ZoneSettings;
  /** When cannabis was logged (ms, oldest first; cannabis.ts), to mark the walks it was logged on. */
  cannabis?: readonly number[];
}

const NO_ZONES: ZoneSettings = { starts: null, why: "no zones are set" };

/** One activity worked out: what the page shows, and, for the Medical record page's peak, whose its heart rate is. */
export interface Built {
  detail: ActivityDetail;
  /** Its copies, most detail first: each index copy with its row, a by-hand run's and a location history walk's or ride's with none (for its delete, delete.ts). */
  copies: Array<{ copy: WorkoutCopy; event: WorkoutRow | null }>;
  /** The copy its heart rate is from, when trusted: its source's name and recorder. */
  heartRateFrom: { source: string; recorder: string | null } | null;
  /** The copies its playback reads (playback.ts): the track's, and the trusted heart rate's when a copy of the index holds it; null with no track. */
  playback: PlaybackCopies | null;
  /** Its workout logged in Rituals, when there is one. */
  logged: LoggedWorkout | null;
}

/** Why a walk or ride of the location history's is not deleted here. */
export const TRIP_KEEPS_IT =
  "It cannot be deleted here: it is from your phone's location history. Open it on the Events page and set Counts as to Neither (or ask an agent to), and it goes from here too.";

/** Why an activity logged in Rituals is not deleted here. */
export const RITUALS_KEEPS_IT =
  "It cannot be deleted here: it is logged in Rituals, which keeps its own workouts. Take it out there, and the archive follows within five minutes; then whatever else of it is here can be deleted.";

/** Thumbnails are thinned to within this share of the route's larger side; the page's route, to within this. */
const THUMB_TOLERANCE = 0.006;
const ROUTE_TOLERANCE = 0.0015;

/** Every activity, newest first. */
export async function exerciseActivities({ byHand, workouts = [], rules = {}, read, maps = [], logged = [], trips = [], zones = NO_ZONES, cannabis = [] }: ExerciseSources): Promise<Built[]> {
  const hand = new Map<WorkoutCopy, Run>();
  const indexed = new Map<WorkoutCopy, WorkoutRow>();
  const confirmed = new Map<WorkoutCopy, TripWorkout>();
  for (const [i, run] of byHand.entries()) hand.set(byHandCopy(run, i), run);
  for (const trip of trips) confirmed.set(tripCopy(trip), trip);
  for (const event of workouts) indexed.set(indexCopy(event, (copy) => trustRule(rules[copy.origin] ?? [], copy) !== null), event);
  const readings = new Map<WorkoutCopy, Promise<CopyReading | null>>();
  const toRead = (copy: WorkoutCopy): TimedCopy | null => {
    const event = indexed.get(copy);
    return event ? { origin: copy.origin, nativeId: copy.nativeId, file: event.workout.file, rawFile: event.workout.rawFile, bytes: event.size, family: copy.family, at: copy.at } : null;
  };
  const reading = (copy: WorkoutCopy) => {
    const file = toRead(copy);
    if (!file || !read) return Promise.resolve(null);
    if (!readings.has(copy)) readings.set(copy, read(file).catch(() => null));
    return readings.get(copy)!;
  };

  const built: Array<Built & { at: number }> = [];
  for (const activity of activities([...hand.keys(), ...indexed.keys(), ...confirmed.keys()])) {
    const ranked = [activity.chosen, ...activity.others];
    const shown = activity.chosen;
    const run = hand.get(shown);
    const event = indexed.get(shown);
    const trip = confirmed.get(shown);

    // The heart rate: the first trusted copy that holds one.
    let heart: { summary: HeartRate; sensor: string | null; series: Array<[number, number]>; time: HeartRateTime; copy: WorkoutCopy; link: string | null } | null = null;
    for (const copy of ranked.filter((c) => c.trustedHeartRate)) {
      const own = hand.get(copy);
      if (own) {
        heart = { summary: handHeartRate(own), sensor: own.device, series: [], time: [], copy, link: own.source };
        break;
      }
      const got = await reading(copy);
      if (!got?.heartRate) continue;
      heart = { summary: got.heartRate, sensor: sensorName(trustRule(rules[copy.origin] ?? [], copy), copy), series: got.heartRateSeries, time: got.heartRateTime, copy, link: null };
      break;
    }
    // Its zones: counted from the trusted samples by exercise.json's zones, else Polar's own.
    const counted = heart && zones.starts ? zonesOf(heart.time, zones.starts) : [];
    const shownZones = counted.length > 0 ? counted : (heart?.summary.zones ?? []);

    // The track: the first copy with distance over time or a route.
    let track: CopyReading | null = null;
    let trackCopy: WorkoutCopy | null = null;
    for (const copy of ranked.filter((c) => indexed.has(c) && (c.streams.distance || c.streams.gps))) {
      track = await reading(copy);
      if (track) {
        trackCopy = copy;
        break;
      }
    }

    const elapsedS = Math.round((shown.endAt - shown.at) / 1000);
    const start = `${dayKey(shown.at)}T${timeOfDay(shown.at)}`;
    const sport = run ? run.sport : trip ? LOGGED_SPORTS[trip.family]! : sportWord(event!.workout.sport);
    const family = shown.family as Family;
    const anyHeartRate = ranked.some((c) => c.streams.heartRate || c.summaryHeartRate);
    // A split's heart rate is shown only when the copy it was read from is the trusted one.
    const splits = (track?.splits ?? []).map((split) => (heart && heart.copy === trackCopy ? split : { ...split, heartRate: null }));
    built.push({
      detail: {
        id: run ? `hand-${run.start.replace(/[-:T]/g, "")}` : trip ? trip.trip : String(shown.event),
        start,
        sport,
        family,
        title: titleOf(start, family, sport),
        distanceM: shown.distanceMeters ?? trackCopy?.distanceMeters ?? null,
        elapsedS,
        movingS: Math.min(elapsedS, track?.movingS ?? elapsedS),
        heartRate: heart ? { average: heart.summary.average, maximum: heart.summary.maximum, sensor: heart.sensor } : null,
        heartRateNote: heart ? null : anyHeartRate ? "Heart rate not shown: not from a recorder you trust" : "No heart rate recorded",
        thumb: track?.thumb ?? null,
        map: placeOf(track?.bounds ?? null, maps),
        recorder: shown.recorder,
        source: sourceName(shown),
        alsoIn: activity.others.map(sourceName),
        route: track?.route ?? null,
        heartRateSeries: heart?.series ?? [],
        minHeartRate: heart?.summary.minimum ?? null,
        zones: shownZones satisfies Zone[],
        zonesBy: counted.length > 0 ? "archive" : shownZones.length > 0 ? "polar" : null,
        splits,
        link: heart?.link ?? run?.source ?? null,
        cannotDelete: ranked.some((c) => hand.has(c))
          ? "It cannot be deleted here: it was transcribed by hand into the health module's by-hand.json, which only you edit. Take it out there."
          : ranked.some((c) => confirmed.has(c))
            ? TRIP_KEEPS_IT
            : null,
        logged: null,
        zone2: null,
        cannabisAt: null,
      },
      copies: ranked.map((copy) => ({ copy, event: indexed.get(copy) ?? null })),
      heartRateFrom: heart ? { source: sourceName(heart.copy), recorder: heart.copy.recorder } : null,
      playback: trackCopy && toRead(trackCopy) ? { track: toRead(trackCopy)!, heartRate: heart ? toRead(heart.copy) : null } : null,
      logged: null,
      at: shown.at,
    });
  }

  // Each Rituals log beside the activity it is, else an activity of its own.
  // A log and an activity are matched on the events day each was done (before 06:00 is the evening before's, as the
  // Rituals day runs): a log's start's, when he gave its time, else the ritual day it was logged for.
  const matched = matchLogs(logged.map((log) => ({ ...log, day: matchDay(log) })), built.map((b) => ({ day: calendarDayOf(b.at), family: b.detail.family, elapsedS: b.detail.elapsedS, movingS: b.detail.movingS })));
  logged.forEach((log, l) => {
    const into = matched.get(l);
    if (into !== undefined) {
      const b = built[into];
      b.logged = log;
      b.detail.logged = log.log;
      b.detail.alsoIn.push(RITUALS_SOURCE);
      b.detail.cannotDelete ??= RITUALS_KEEPS_IT;
      return;
    }
    built.push({ detail: loggedDetail(log, zones), copies: [], heartRateFrom: null, playback: null, logged: log, at: loggedSpan(log).at ?? dayStart(log.day) });
  });
  // An activity's zone 2 is counted from its trusted heart rate's zones; a log's own zones are its estimate, counted from the log.
  for (const b of built) b.detail.zone2 = zone2Of(b.detail.zonesBy === "logged" ? [] : b.detail.zones, b.detail.logged);
  for (const b of built) {
    // A walk known by its day alone (YYYY-MM-DD) has no start to be near an entry.
    if (b.detail.family !== "walk" || b.detail.start.length <= 10) continue;
    const logged = cannabisOn(cannabis, b.at, b.at + (b.detail.elapsedS ?? 0) * 1000);
    if (logged !== null) b.detail.cannabisAt = `${dayKey(logged)}T${timeOfDay(logged)}`;
  }
  return built.sort((a, b) => b.at - a.at || a.detail.id.localeCompare(b.detail.id)).map(({ at: _at, ...rest }) => rest);
}

/** A logged workout's sport in the word Polar's copies give it (so the page counts a logged ride with Polar's), else Rituals' category. */
const LOGGED_SPORTS: Partial<Record<string, string>> = { run: "Running", ride: "Cycling", walk: "Walking", swim: "Swimming" };

/**
 * A log's zones as he stated them, never counted from a heart rate: each zone exercise.json sets (five without any) at
 * its stated share, its time that share of the stated minutes to a tenth of a minute, as zone2Of counts zone 2 (15
 * minutes at "50% zone 2, 50% zone 3" is 7:30 and 7:30), its lower limit exercise.json's; none unless the log states its minutes and
 * a whole split.
 */
export function loggedZones(log: LoggedWorkout["log"], settings: ZoneSettings): Zone[] {
  const { minutes, zoneSplit } = log;
  if (minutes === null || !zoneSplit || zoneSplit.length === 0) return [];
  const count = Math.max(settings.starts ? settings.starts.length + 1 : 5, ...zoneSplit.map((z) => z.zone));
  return Array.from({ length: count }, (_, i) => {
    const percent = zoneSplit.find((z) => z.zone === i + 1)?.percent ?? 0;
    return { zone: i + 1, share: Math.round(percent), time: clock(Math.round((minutes * percent) / 10) * 6), from: i === 0 ? null : (settings.starts?.[i - 1] ?? null) };
  });
}

/**
 * When a workout logged in Rituals was done, as he said it (ms): its start, else its end less its minutes, and its end,
 * else its start plus its minutes; null for what is not known (Rituals kept no time before its version 13).
 */
export function loggedSpan({ log }: Pick<LoggedWorkout, "log">): { at: number | null; atEnd: number | null } {
  const lasted = log.minutes === null ? null : Math.round(log.minutes * 60) * 1000;
  const started = log.startedAt ? Date.parse(log.startedAt) : null;
  const ended = log.endedAt ? Date.parse(log.endedAt) : null;
  return {
    at: started ?? (ended !== null && lasted !== null ? ended - lasted : null),
    atEnd: ended ?? (started !== null && lasted !== null ? started + lasted : null),
  };
}

/** The events day a logged workout is matched on: its start's (or, with only an end, its end's), before 06:00 the evening before's, as an activity's; else the ritual day it was logged for. */
export const matchDay = (logged: Pick<LoggedWorkout, "day" | "log">): string => {
  const { at, atEnd } = loggedSpan(logged);
  const when = at ?? atEnd;
  return when === null ? logged.day : calendarDayOf(when);
};

/** A workout logged in Rituals alone, as an activity: its day (and time, when he gave it), sport and duration, its zones as logged, and nothing recorded. */
function loggedDetail(logged: LoggedWorkout, settings: ZoneSettings): ActivityDetail {
  const { id, day, family, log } = logged;
  const { at, atEnd } = loggedSpan(logged);
  const seconds = log.minutes !== null ? Math.round(log.minutes * 60) : at !== null && atEnd !== null ? Math.round((atEnd - at) / 1000) : null;
  const zones = loggedZones(log, settings);
  return {
    id, start: at === null ? day : `${dayKey(at)}T${timeOfDay(at)}`, sport: LOGGED_SPORTS[family] ?? log.type.charAt(0).toUpperCase() + log.type.slice(1), family: family as Family, title: log.title,
    distanceM: null, elapsedS: seconds, movingS: seconds, heartRate: null, heartRateNote: "No heart rate recorded: logged in Rituals",
    thumb: null, map: null, recorder: null, source: RITUALS_SOURCE, alsoIn: [], route: null, heartRateSeries: [], minHeartRate: null,
    zones, zonesBy: zones.length > 0 ? "logged" : null, splits: [], link: null, cannotDelete: RITUALS_KEEPS_IT, logged: log, zone2: null, cannabisAt: null,
  };
}

/** Where a route with box `bounds` lies, for the page to lay it on the map kept here that holds it; null with none. */
export function placeOf(bounds: Bounds | null, maps: readonly MapRegion[]): ActivityDetail["map"] {
  if (!bounds) return null;
  const map = regionHolding(maps, bounds);
  return map ? { region: map.region, maxZoom: map.maxZoom, south: bounds.south, west: bounds.west } : null;
}

/** The highest heart rate a trusted recording holds (the earliest of equals), with when, on what and from where. */
export function peakOf(built: readonly Built[]): Peak | null {
  const trusted = built.filter((b) => b.detail.heartRate && b.heartRateFrom);
  const top = trusted.sort((a, b) => b.detail.heartRate!.maximum - a.detail.heartRate!.maximum || a.detail.start.localeCompare(b.detail.start))[0];
  if (!top) return null;
  return {
    bpm: top.detail.heartRate!.maximum,
    date: top.detail.start.slice(0, 10),
    sensor: top.detail.heartRate!.sensor,
    recorder: top.heartRateFrom!.recorder,
    source: top.heartRateFrom!.source,
    activity: top.detail.id,
  };
}

/**
 * What the page calls the sensor of a trusted copy's heart rate. A copy that does not say where each reading came from
 * (Polar's) is its rule's sensor, the strap the captain named ("Polar H10"), or null when he named none. A copy that
 * does (Garmin's) is named by its readings, its rule's sensor standing for the external one: "Polar H10" when all were
 * the strap's, "wrist" when all were the wrist's, "Polar H10 and wrist" when it had both, and "Polar H10 or wrist" when
 * some cannot be told apart (both sensors listed, no RR intervals beside them: activity.ts).
 */
export function sensorName(rule: TrustRule | null, copy: Pick<WorkoutCopy, "streams">): string | null {
  const sensors = copy.streams.heartRate?.sensors;
  if (!sensors) return rule?.sensor ?? null;
  const strap = rule?.sensor ?? "external sensor";
  const [external, wrist, unknown] = [sensors.external ?? 0, sensors.wrist ?? 0, sensors.unknown ?? 0];
  if (unknown > 0 || external + wrist === 0) return `${strap} or wrist`;
  if (external > 0 && wrist > 0) return `${strap} and wrist`;
  return external > 0 ? strap : "wrist";
}

/** A by-hand run's heart rate, as by-hand.json has it. */
function handHeartRate(run: Run): HeartRate {
  return {
    average: run.avgHr,
    maximum: run.maxHr,
    minimum: run.minHr,
    zones: (run.zones ?? []).map((z) => ({ zone: z.zone, share: z.share, time: z.time ?? null, from: z.from ?? null })),
  };
}

/** A by-hand run as a copy: its heart rate a summary, trusted as by-hand.json says. */
function byHandCopy(run: Run, i: number): WorkoutCopy {
  const at = wallClock(run.start.slice(0, 10), run.start.slice(11));
  // 41:02, or 1:02:03.
  const seconds = run.duration.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return {
    origin: "by-hand", nativeId: `${run.start}#${i}`, event: null, family: sportFamily(run.sport), at, endAt: at + seconds * 1000,
    distanceMeters: run.distanceMi === null ? null : run.distanceMi * 1609.344, recorder: null, streams: {}, summaryHeartRate: true,
    trustedHeartRate: run.trusted,
  };
}

/** A walk or ride of the location history's as a copy: its time and distance, the recorder's, and no heart rate. */
function tripCopy(trip: TripWorkout): WorkoutCopy {
  return {
    origin: TRIP_ORIGIN, nativeId: trip.trip, event: null, family: trip.family, at: trip.at, endAt: trip.atEnd, distanceMeters: trip.distanceM,
    recorder: TRIP_RECORDER, streams: {}, summaryHeartRate: false, trustedHeartRate: false,
  };
}

/** What the page calls a copy's source, crediting its maker. */
export function sourceName(copy: Pick<WorkoutCopy, "origin" | "nativeId">): string {
  if (copy.origin === "by-hand") return "Polar Flow's share page, by hand";
  if (copy.origin === TRIP_ORIGIN) return "Location history";
  if (copy.origin === "polar") return copy.nativeId.startsWith("export/") ? "Polar Flow's account export" : "Polar Flow";
  if (copy.origin === "garmin") return "Garmin Connect";
  if (copy.origin === HEALTH_ORIGIN) return "Apple Health";
  return copy.origin.charAt(0).toUpperCase() + copy.origin.slice(1);
}

/** A source's sport word as the page writes it: RUNNING as Running, TRAIL_RUNNING as Trail running, HealthKit's traditionalStrengthTraining as Traditional strength training. */
export function sportWord(sport: string): string {
  const words = sport.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const NOUNS: Partial<Record<Family, string>> = { run: "Run", ride: "Ride", walk: "Walk", swim: "Swim" };

/**
 * An activity's name, as a feed names one its owner has not: the part of the day it started in (local time) and
 * the sport ("Morning Run", "Lunch Ride", "Evening Walk"; another sport by its own word, "Afternoon Strength training").
 */
export function titleOf(start: string, family: Family, sport: string): string {
  const hour = Number(start.slice(11, 13));
  const part = hour < 4 ? "Night" : hour < 11 ? "Morning" : hour < 14 ? "Lunch" : hour < 17 ? "Afternoon" : hour < 21 ? "Evening" : "Night";
  return `${part} ${NOUNS[family] ?? sport}`;
}

/** What has been worked out of each archive's copies (copyReader), by its folder: one for the Fitness page and the Medical record page. */
const readings = new Map<string, Map<string, Promise<CopyReading | null>>>();

/** Forgets what was worked out of the archive's copies at `dataDir`, so nothing of a deleted one is kept (delete.ts). */
export function forgetReadings(dataDir: string): void {
  readings.delete(dataDir);
}

/**
 * Reads a copy from the archive's folder `dataDir` by its source's format, and works out what the page shows of it,
 * once: the answer is kept by the copy's file, id, size and family, since a copy is written once and never changed
 * (until it is deleted, forgetReadings).
 */
export function copyReader(dataDir: string): NonNullable<ExerciseSources["read"]> {
  return (copy) => {
    const kept = readings.get(dataDir) ?? new Map<string, Promise<CopyReading | null>>();
    readings.set(dataDir, kept);
    if (!readable(copy.origin)) return Promise.resolve(null);
    const key = `${copy.file}\0${copy.rawFile}\0${copy.nativeId}\0${copy.bytes}\0${copy.family}`;
    let answer = kept.get(key);
    if (!answer) {
      answer = readCopy(dataDir, copy).then((read) => reckon(read, copy.family));
      // A copy that could not be read is tried again next time.
      answer.catch(() => kept.delete(key));
      kept.set(key, answer);
    }
    return answer;
  };
}

/**
 * What the page shows of a copy as read: all its heart rate, whether or not it is trusted (the caller decides, by
 * workouts.ts's trustRule). A copy that says where each reading came from (Garmin's) has its readings summed up here
 * (their average, maximum and minimum, its zones counted from them by exercise.json's), every sensor's alike; a Polar
 * copy keeps Polar's own summary.
 */
export function reckon({ track, summary }: ReadCopy, family: Family): CopyReading {
  const distance = distanceOverTime(track);
  return {
    heartRate: track.heartRateSensor ? summed(track.heartRate) : summary,
    heartRateSeries: heartRateSeries(track.heartRate),
    heartRateTime: heartRateTime(track.heartRate, track.heartRateEvery, track.heartRateSeconds),
    movingS: movingSeconds(distance, family, track.running),
    splits: splitsOf(distance, track.heartRate, family, track.running),
    thumb: shapeOf(track.route, THUMB_TOLERANCE),
    route: shapeOf(track.route, ROUTE_TOLERANCE),
    bounds: boundsOf(track.route),
  };
}

/** Readings summed up as the page shows a heart rate: their average, maximum and minimum, with no zones of a source's own; null with none. */
function summed(readings: readonly Timed[]): HeartRate | null {
  if (readings.length === 0) return null;
  const values = readings.map((r) => r.v);
  return { average: Math.round(values.reduce((a, b) => a + b, 0) / values.length), maximum: Math.max(...values), minimum: Math.min(...values), zones: [] };
}
