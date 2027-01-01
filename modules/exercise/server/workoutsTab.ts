// The Workouts table, the module's (sdk/server.ts's `tabs`), one of the tables the Events page's Tables lists and
// opens as it is kept: the captain's activities (runs, rides) from the calendar's workouts (this module's rows, pushed from
// its index: calendar.ts), one row each: when, the sport, how far, how long, what recorded it and its source. Metadata
// only, as the index keeps it: never a heart rate, a route or a sample, which stay in the copies.
//
// The captain can edit a row (workoutEdits.ts, the module's editor; server/edits/): its sport, when it started and ended,
// how far, and a note, each kept as his correction beside its copies (corrections.ts), which the row is read with; a
// column he corrected is marked edited (the calendar row's facts.edited).
//
// Every source keeps its own copy of an activity (Polar's API and its export, say), so two copies of one run are one
// row: copies are one activity as workouts.ts matches them (one sport family, starts within two minutes, 80% of
// the shorter shared), and the row is the copy the calendar had first, with how many copies there are. Which copy has
// the most detail is the Medical record page's question, not this one's: the copies of one run agree on its sport, distance and
// time near enough for a list. A workout logged in Rituals that no other source has is a row of its own, at the time he
// gave it, else on its date with no time (loggedActivities.ts); one another source has is that activity's, and no row (the Fitness page's match).
// A walk or ride of his location history's (tripWorkouts.ts) is a copy like a recorded one, from the location history, its
// stops counted beside it. What it is there is his word's to change (COUNTS_AS): a walk, a ride, or neither, which takes
// it away.
//
// The calendar reads its cards through the On the calendar filter (../calendarKind.ts's ON_CALENDAR), which leaves off
// each ride of eBike Flow's of 15 minutes or less, as its Length says it (SHORT_FLOW_RIDE); the table still lists it.

import { dateText, sourceTab, type EditField, type SourceRow } from "life-archive/sdk/server.ts";
import { ON_CALENDAR, SHOWN } from "../calendarKind.ts";
import { FAMILIES, SAME_ACTIVITY } from "./calendar.ts";
import { EXERCISE } from "./db.ts";
import { LOGGED_ORIGIN } from "./loggedActivities.ts";
import { HEALTH_ORIGIN, TRIP_ORIGIN } from "../services.ts";

/** A copy recorded with a time, as against a workout logged in Rituals, which has none and is its own activity. */
const RECORDED = (row: string) => `${row}.origin <> '${LOGGED_ORIGIN}'`;

/**
 * One row for each activity: its first copy, with its sport family, the sport in its source's word, how far and long,
 * and how many copies; a workout logged in Rituals that no other source has (loggedActivities.ts) is one of its own,
 * at its time, or on its date with no time when he gave none, as long as it states.
 */
const SOURCE = `
  SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.at_end, e.day, e.subkind AS family, e.facts ->> '$.sport' AS sport,
    e.facts ->> '$.distance_m' AS distance_m, e.facts ->> '$.recorder' AS recorder, e.facts ->> '$.edited' AS edited, e.facts ->> '$.timed' AS timed, e.facts ->> '$.stops' AS stops,
    CASE WHEN e.at_end IS NOT NULL THEN (e.at_end - e.at) / 1000.0 ELSE (e.facts ->> '$.minutes') * 60.0 END AS seconds,
    CASE WHEN ${RECORDED("e")}
      THEN (SELECT count(*) FROM event o WHERE o.kind = 'workout' AND (o.id = e.id OR (${RECORDED("o")} AND ${SAME_ACTIVITY})))
      ELSE 1 END AS copies
  FROM event e
  WHERE e.kind = 'workout' AND NOT (${RECORDED("e")} AND EXISTS (SELECT 1 FROM event o WHERE o.kind = 'workout' AND ${RECORDED("o")} AND o.id < e.id AND ${SAME_ACTIVITY}))`;

const SOURCES: Record<string, string> = { polar: "Polar", strava: "Strava", garmin: "Garmin", [LOGGED_ORIGIN]: "Rituals", [TRIP_ORIGIN]: "Location history", [HEALTH_ORIGIN]: "Apple Health" };

const name = (names: Record<string, string>) => (value: string) => names[value] ?? value;

/** What Apple Health names Bosch's eBike Flow app, the "Recorded by" of each ride it writes there (healthWorkouts.ts). */
const EBIKE_FLOW = "Flow";

/** The longest an eBike Flow ride is and stays off the calendar, in whole minutes as its Length says them (src/time.ts's durationText). */
const LONGEST_FLOW_RIDE_LEFT_OFF = 15;

/** Over the source's columns: a ride of eBike Flow's of LONGEST_FLOW_RIDE_LEFT_OFF minutes or less. */
const SHORT_FLOW_RIDE = `family = 'ride' AND recorder = '${EBIKE_FLOW}' AND round(round(seconds) / 60.0) <= ${LONGEST_FLOW_RIDE_LEFT_OFF}`;

/** The values of the On the calendar filter. */
const ON_CALENDAR_NAMES: Record<string, string> = { [SHOWN]: "Shown", hidden: `Left off: eBike, ${LONGEST_FLOW_RIDE_LEFT_OFF} min or less` };

/** The sports a workout can be corrected to, in Polar's words (each one's family is the connector's, corrections.ts's familyOf). */
export const SPORTS: readonly string[] = [
  "RUNNING", "TRAIL_RUNNING", "TREADMILL_RUNNING", "WALKING", "HIKING", "CYCLING", "ROAD_BIKING", "MOUNTAIN_BIKING", "INDOOR_CYCLING",
  "SWIMMING", "OPEN_WATER_SWIMMING", "STRENGTH_TRAINING", "CIRCUIT_TRAINING", "YOGA", "PILATES", "ROWING", "OTHER_INDOOR", "OTHER_OUTDOOR",
];

/** What a walk or ride of the location history's counts as, the one field such a row has (workoutEdits.ts): his word on it, kept there. */
export const COUNTS_AS: EditField = {
  key: "counts", label: "Counts as", input: "choice",
  choices: [{ value: "walk", label: "A walk" }, { value: "ride", label: "A ride" }, { value: "neither", label: "Neither: take it away" }],
};

/** The most a distance can be corrected to, in km. */
export const MOST_KM = 1000;

/** A sport in its source's word, as people write it: ROAD_BIKING is "Road biking". */
export function sportName(sport: string): string {
  const words = sport.replace(/_/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** How far, as people say it: "850 m", "12.4 km". */
export function distanceText(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

export const WORKOUTS = sourceTab({
  kind: "workouts",
  label: "Workouts",
  noun: ["workout", "workouts"],
  module: EXERCISE,
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "sport", label: "Sport", kind: "text", width: 150 },
    { key: "distance", label: "Distance", kind: "text", width: 100, numeric: true, sortable: true },
    { key: "length", label: "Length", kind: "duration", width: 110, numeric: true, sortable: true },
    { key: "recorder", label: "Recorded by", kind: "text", width: 170 },
    { key: "origin", label: "From", kind: "text", width: 100 },
  ],
  sort: "when",
  edits: [
    { key: "sport", label: "Sport", input: "choice", choices: SPORTS.map((sport) => ({ value: sport, label: sportName(sport) })) },
    { key: "when", label: "When", input: "datetime" },
    { key: "ended", label: "Ended", input: "datetime" },
    { key: "distance", label: "Distance", input: "number", unit: "km", min: 0, max: MOST_KM, clearable: true },
    { key: "note", label: "Note", input: "note" },
    COUNTS_AS,
  ],
  splits: ["family", "recorder"],
  sorts: { when: "at", distance: "distance_m", length: "seconds" },
  source: SOURCE,
  undated: { when: `origin = '${LOGGED_ORIGIN}' AND timed IS NULL`, day: "day" },
  filters: [
    { key: "family", label: "Sport", kind: "choice", expr: "family", name: name(FAMILIES), order: Object.keys(FAMILIES) },
    { key: "recorder", label: "Recorded by", kind: "choice", expr: "coalesce(recorder, '')", name: (value) => value || "Not known" },
    { key: ON_CALENDAR, label: "On the calendar", kind: "choice", expr: `CASE WHEN ${SHORT_FLOW_RIDE} THEN 'hidden' ELSE '${SHOWN}' END`, name: name(ON_CALENDAR_NAMES), order: Object.keys(ON_CALENDAR_NAMES) },
  ],
  measures: [
    { key: "workouts", label: "Workouts", unit: "count", expr: "count(r.id)" },
    { key: "minutes", label: "Minutes", unit: "minutes", expr: "coalesce(sum(r.seconds), 0) / 60.0" },
  ],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    cells: {
      // A workout logged in Rituals with no time is on its date alone, as a hangout with no time is; with one, at it.
      when: raw.origin === LOGGED_ORIGIN && !raw.timed ? dateText(Number(raw.at)) : raw.at,
      sport: sportName(String(raw.sport)),
      distance: raw.distance_m === null ? null : distanceText(Number(raw.distance_m)),
      length: raw.seconds,
      recorder: raw.recorder,
      origin: SOURCES[String(raw.origin)] ?? String(raw.origin),
      // No column of its own: the calendar's card says it.
      ...(raw.stops === null ? {} : { stops: Number(raw.stops) }),
    },
    ...(raw.edited ? { edited: String(raw.edited).split(",") } : {}),
  }),
});
