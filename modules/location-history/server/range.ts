// The location history over any span of time, as the agents' location_history_range reads it (agents.ts): Google's
// visits, trips and path points, each archive day of the span read from the export the precedence rule picks for it
// (timeline.ts's chosenSnapshot, the Location page's own rule), and the iPhone recorder's points, visits and trips
// beside them (recorderDays.ts's recorderDay, the page's own reading: a visit with no departure yet lasting to the
// phone's next event away from its place, rough fixes kept apart; recorderTrips.ts's trips between its visits, their modes inferred); and,
// for each place asked about, when each source was near it: so an agent can say when the owner left one place and
// reached another.
//
// Whole at the span's edges: a visit or trip the span overlaps is answered whole, with its true start and end, both
// places and all its length, and says when it began before the span or lasts past it (`startsBefore`, `endsAfter`).
// Location is open, coordinates included (privacy.ts), so a record is never cut to the span asked for: a true arrival
// just before it is more use than none. The span chooses which records are answered, and the path points and recorder
// points listed, which are those within it.
//
// "Near" a place is within its radius. Every record answered gives the moments it says where he was (a path point; a
// visit's start and end; a trip's start, at its first end, and its end, at its last; the recorder's points, its visits'
// spans and its trips' starts and ends, an open trip's start alone), each source's moments in time order; a stretch is a run of consecutive moments near the place, with
// the moment before it and the one after, so he reached the place between `before` and `first` and left it between
// `last` and `after`. A rough fix is no moment: it may sit kilometres off (wire.ts's ROUGH_FIX_M).

import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf, calendarDayStart, isoAt } from "life-archive/sdk/server.ts";
import { metresBetween, NAMED_RADIUS_M, type LatLng, type NamedPlace, type RecorderPoint, type RecorderTrip, type RecorderVisit } from "../wire.ts";
import type { FixSignals } from "./recorderBatch.ts";
import { recorderDay, recorderSpan } from "./recorderDays.ts";
import { recorderTrips, type TripWorkout } from "./recorderTrips.ts";
import { chosenSnapshot, namedPlaces, snapshots } from "./timeline.ts";

/** Where a record lies against the span: whether it began before it, and whether it lasts past its end; its times are its own all the same. */
export interface Edges {
  startsBefore: boolean;
  endsAfter: boolean;
}

/** A visit Google inferred, as the span reads it: whole, its times as the export wrote them beside their instants. */
export interface GoogleVisit extends Edges {
  id: number;
  snapshot: number;
  start: number;
  end: number;
  startText: string;
  endText: string;
  place: LatLng;
  placeId: string | null;
  name: string | null;
  address: string | null;
  semantic: string | null;
  probability: number | null;
  placeProbability: number | null;
}

/** A trip Google inferred, as the span reads it: whole. */
export interface GoogleTrip extends Edges {
  id: number;
  snapshot: number;
  start: number;
  end: number;
  startText: string;
  endText: string;
  from: LatLng;
  to: LatLng;
  meters: number | null;
  mode: string | null;
  probability: number | null;
  modeProbability: number | null;
}

/** A path point of Google's, with the export it was read from. */
export interface GooglePoint {
  at: number;
  place: LatLng;
  snapshot: number;
}

/** What the recorder's event says beside its place: its times as the phone wrote them and, of a point, what iOS said with the fix (null when not known). */
export interface RecorderTexts extends FixSignals {
  captured: string;
  arrived: string | null;
  departed: string | null;
}

/** A recorder visit the span overlaps, whole. */
export type SpanVisit = RecorderVisit & Edges;

/** A recorder trip the span overlaps, whole: its points, length and mode the whole trip's. */
export type SpanTrip = RecorderTrip & Edges;

/** One archive day the span reaches: its export by the precedence rule, null when none holds it. */
export interface SpanDay {
  day: string;
  snapshot: number | null;
  importedAt: number | null;
}

/** Everything the span [from, to) holds, of both sources. */
export interface Span {
  from: number;
  to: number;
  days: SpanDay[];
  google: { visits: GoogleVisit[]; trips: GoogleTrip[]; points: GooglePoint[] };
  recorder: { points: RecorderPoint[]; rough: RecorderPoint[]; visits: SpanVisit[]; trips: SpanTrip[]; texts: Map<string, RecorderTexts>; /** The name of the phone that sent each event, by its id: never sent out, as it may name his machine. */ devices: Map<string, string> };
  /** Where the newest export's latest record ends, and the recorder's latest event, whatever the span: what the sources reach yet. */
  reach: { google: number | null; recorder: number | null };
  /** Home and work, as the newest export marks them. */
  named: NamedPlace[];
}

/** The span [from, to) of the location history at `now`, its recorder trips' modes read from `workouts` (workoutsOver.ts gives them). */
export function spanOf(db: DatabaseSync, from: number, to: number, now: number, workouts: readonly TripWorkout[] = []): Span {
  const kept = snapshots(db);
  const imported = new Map(kept.map((snapshot) => [snapshot.id, snapshot.importedAt]));
  const days: SpanDay[] = [];
  const visits = new Map<number, GoogleVisit>();
  const trips = new Map<number, GoogleTrip>();
  const points: GooglePoint[] = [];
  const visitsIn = db.prepare(
    `SELECT id, snapshot_id AS snapshot, start_at AS start, end_at AS end, start_text AS startText, end_text AS endText, lat, lng, place_id AS placeId, name, address, semantic,
            probability, place_probability AS placeProbability
     FROM visit WHERE snapshot_id = ? AND start_at < ? AND end_at > ?`,
  );
  const tripsIn = db.prepare(
    `SELECT id, snapshot_id AS snapshot, start_at AS start, end_at AS end, start_text AS startText, end_text AS endText, from_lat AS fromLat, from_lng AS fromLng,
            to_lat AS toLat, to_lng AS toLng, meters, mode, probability, mode_probability AS modeProbability
     FROM trip WHERE snapshot_id = ? AND start_at < ? AND end_at > ?`,
  );
  const pointsIn = db.prepare("SELECT p.at, p.lat, p.lng FROM point p JOIN path h ON h.id = p.path_id WHERE h.snapshot_id = ? AND p.at >= ? AND p.at < ? ORDER BY p.at, p.rowid");
  for (let day = calendarDayOf(from); calendarDayStart(day) < to; day = addDays(day, 1)) {
    const start = calendarDayStart(day);
    const end = calendarDayStart(addDays(day, 1));
    // The export is chosen for the whole day, as the page chooses it; what is read of it is the part the span holds.
    const snapshot = kept.length === 0 ? null : chosenSnapshot(db, kept, start, end);
    days.push({ day, snapshot, importedAt: snapshot === null ? null : imported.get(snapshot)! });
    if (snapshot === null) continue;
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    for (const v of visitsIn.all(snapshot, b, a) as Array<Omit<GoogleVisit, "place" | keyof Edges> & { lat: number; lng: number }>) {
      visits.set(v.id, {
        id: v.id, snapshot: v.snapshot, start: v.start, end: v.end, startText: v.startText, endText: v.endText, ...edgesOf(v.start, v.end, from, to),
        place: [v.lat, v.lng], placeId: v.placeId, name: v.name, address: v.address, semantic: v.semantic, probability: v.probability, placeProbability: v.placeProbability,
      });
    }
    for (const t of tripsIn.all(snapshot, b, a) as Array<Omit<GoogleTrip, "from" | "to" | keyof Edges> & { fromLat: number; fromLng: number; toLat: number; toLng: number }>) {
      trips.set(t.id, {
        id: t.id, snapshot: t.snapshot, start: t.start, end: t.end, startText: t.startText, endText: t.endText, ...edgesOf(t.start, t.end, from, to),
        from: [t.fromLat, t.fromLng], to: [t.toLat, t.toLng], meters: t.meters, mode: t.mode, probability: t.probability, modeProbability: t.modeProbability,
      });
    }
    for (const p of pointsIn.all(snapshot, a, b) as Array<{ at: number; lat: number; lng: number }>) points.push({ at: p.at, place: [p.lat, p.lng], snapshot });
  }
  const byTime = <T extends { start: number; end: number; id: number }>(a: T, b: T) => a.start - b.start || a.end - b.end || a.id - b.id;
  const recorder = recorderDay(db, now, from, to);
  const recorderVisits = recorder.visits.map((visit): SpanVisit => ({ ...visit, ...edgesOf(visit.from, visit.to, from, to) }));
  const recorderTripsIn = recorderTrips(db, now, from, to, workouts).map((trip): SpanTrip => ({ ...trip, ...edgesOf(trip.start, trip.end, from, to) }));
  const written = [...recorder.points, ...recorder.rough, ...recorder.visits].map(({ id }) => id);
  return {
    from,
    to,
    days,
    google: { visits: [...visits.values()].sort(byTime), trips: [...trips.values()].sort(byTime), points },
    recorder: { ...recorder, visits: recorderVisits, trips: recorderTripsIn, texts: recorderTexts(db, [...written, ...recorderTripsIn.flatMap((t) => [t.fromVisit, ...(t.toVisit === null ? [] : [t.toVisit])])]), devices: recorderDevices(db, written) },
    reach: { google: kept[0]?.lastAt ?? null, recorder: recorderSpan(db, now)?.lastAt ?? null },
    named: kept.length > 0 ? namedPlaces(db, kept[0].id) : [],
  };
}

/** Whether [start, end] began before [from, to) and lasts past it. */
const edgesOf = (start: number, end: number, from: number, to: number): Edges => ({ startsBefore: start < from, endsAfter: end > to });

/** The recorder's events' times as the phone wrote them, by id. */
function recorderTexts(db: DatabaseSync, ids: readonly string[]): Map<string, RecorderTexts> {
  const rows = db
    .prepare(
      `SELECT event_id AS id, captured_text AS captured, arrived_text AS arrived, departed_text AS departed, speed_mps AS speedMps, speed_accuracy_mps AS speedAccuracyMps,
              course_deg AS courseDeg, course_accuracy_deg AS courseAccuracyDeg, altitude_m AS altitudeM, altitude_accuracy_m AS altitudeAccuracyM FROM recorder_event WHERE event_id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids)) as unknown as Array<RecorderTexts & { id: string }>;
  return new Map(rows.map(({ id, ...texts }) => [id, texts]));
}

/** The name of the phone that sent each of the recorder's events `ids`, by id. */
const recorderDevices = (db: DatabaseSync, ids: readonly string[]): Map<string, string> =>
  new Map(
    (db.prepare("SELECT e.event_id AS id, d.name FROM recorder_event e JOIN recorder_device d ON d.id = e.device_id WHERE e.event_id IN (SELECT value FROM json_each(?))").all(JSON.stringify(ids)) as Array<{ id: string; name: string }>).map(({ id, name }) => [id, name]),
  );

/** A place asked about: where, how near counts, and where its coordinates came from. */
export interface NearPlace {
  label: string;
  place: LatLng;
  radiusM: number;
  from: "given" | "home" | "work" | "google-place";
}

/** A place as asked: a label, coordinates, or a name (home, work, or a place Google named), and a radius. */
export interface PlaceAsk {
  label?: string;
  place?: string;
  lat?: number;
  lng?: number;
  radiusM?: number;
}

/** How near counts when the ask does not say, in metres. */
export const NEAR_DEFAULT_M = 250;

/**
 * Where `ask` is: its coordinates; else, for "home" or "work", the latest visit Google marked so that began before `to`
 * (any, failing that); else the place Google named so (or with the words in its name, as whole words) that he visited last before `to`,
 * when all such places lie within NAMED_RADIUS_M of it. A string says why it cannot be found, naming places by their
 * names and last visit's day alone, never their coordinates (a refusal of a facts tool is kept in the call log).
 */
export function placeOf(db: DatabaseSync, ask: PlaceAsk, to: number): NearPlace | string {
  const radiusM = ask.radiusM ?? NEAR_DEFAULT_M;
  if (ask.lat !== undefined || ask.lng !== undefined) {
    if (ask.lat === undefined || ask.lng === undefined) return "a place by coordinates gives both lat and lng";
    return { label: ask.label ?? ask.place ?? "the place given", place: [ask.lat, ask.lng], radiusM, from: "given" };
  }
  const words = ask.place?.trim();
  if (!words) return "each place asked about gives lat and lng, or a place: home, work, or a place Google named";
  const marked = /^(home|work)$/i.exec(words)?.[1].toLowerCase() as "home" | "work" | undefined;
  if (marked) {
    const pick = (before: boolean) =>
      db
        .prepare(`SELECT lat, lng FROM visit WHERE semantic LIKE ? ${before ? "AND start_at < ?" : ""} ORDER BY start_at DESC, id DESC LIMIT 1`)
        .get(...(before ? [`%${marked}%`, to] : [`%${marked}%`])) as { lat: number; lng: number } | undefined;
    const found = pick(true) ?? pick(false);
    if (!found) return `no visit Google marked as ${marked} is kept`;
    return { label: ask.label ?? (marked === "home" ? "Home" : "Work"), place: [found.lat, found.lng], radiusM, from: marked };
  }
  const named = (
    db
      .prepare(
        `SELECT name, lat, lng, start_at AS start FROM visit WHERE name IS NOT NULL AND instr(lower(name), lower(?)) > 0
         ORDER BY (start_at < ?) DESC, (lower(name) = lower(?)) DESC, start_at DESC, id DESC`,
      )
      .all(words, to, words) as Array<{ name: string; lat: number; lng: number; start: number }>
  ).filter((v) => wholeWordsIn(v.name, words));
  if (named.length === 0) return `no place Google named has "${words}" in its name: give its lat and lng`;
  const exact = named.filter((v) => v.name.toLowerCase() === words.toLowerCase());
  const candidates = exact.length > 0 ? exact : named;
  const best = candidates[0];
  const elsewhere = candidates.filter((v) => metresBetween([v.lat, v.lng], [best.lat, best.lng]) > NAMED_RADIUS_M);
  if (elsewhere.length > 0) {
    const places = new Map<string, number>();
    for (const v of candidates) places.set(v.name, Math.max(places.get(v.name) ?? 0, v.start));
    const list = [...places].slice(0, 8).map(([name, last]) => `${name} (last ${calendarDayOf(last)})`);
    return `"${words}" names places Google kept in more than one spot (${list.join("; ")}): give the place's lat and lng`;
  }
  return { label: ask.label ?? best.name, place: [best.lat, best.lng], radiusM, from: "google-place" };
}

/** Whether `name` holds `words` as whole words, in any case ("Park" in "Café Park", not in "Parkville"). */
const wholeWordsIn = (name: string, words: string): boolean =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(name);

/** A moment a source says where he was. */
export interface Moment {
  at: number;
  /** As its source wrote it (the archive's zone for a path point). */
  text: string;
  place: LatLng;
  what: "path point" | "visit begins" | "visit ends" | "trip begins" | "trip ends" | "point" | "visit arrives" | "visit first seen" | "visit departs" | "visit lasts to its next event" | "visit lasts to now";
  /** The record it is of: Google's `visit-12`, `trip-7`; the recorder's event id, or its trip's `trip-from-<visit id>`. None for a path point. */
  record: string | null;
  accuracyM: number | null;
}

/** Google's moments in the span, in time order. */
export function googleMoments(span: Span): Moment[] {
  const moments: Moment[] = [
    ...span.google.points.map((p): Moment => ({ at: p.at, text: isoAt(p.at), place: p.place, what: "path point", record: null, accuracyM: null })),
    ...span.google.visits.flatMap((v): Moment[] => [
      { at: v.start, text: v.startText, place: v.place, what: "visit begins", record: `visit-${v.id}`, accuracyM: null },
      { at: v.end, text: v.endText, place: v.place, what: "visit ends", record: `visit-${v.id}`, accuracyM: null },
    ]),
    ...span.google.trips.flatMap((t): Moment[] => [
      { at: t.start, text: t.startText, place: t.from, what: "trip begins", record: `trip-${t.id}`, accuracyM: null },
      { at: t.end, text: t.endText, place: t.to, what: "trip ends", record: `trip-${t.id}`, accuracyM: null },
    ]),
  ];
  return moments.sort(inOrder);
}

/**
 * How far from a visit's place, in metres and before both accuracies, a point its phone took during it may sit and still
 * be of the stay. Wider than STAY_RADIUS_M, which ends a visit of unknown departure: here the visit's span is known, and
 * a phone just arrived may still give a fix from down the street (254 m off, 40 seconds after he arrived: 5 December
 * 2026), while the first point after he leaves sat 500 m or more away (wire.ts).
 */
const OF_A_STAY_M = 400;

/**
 * The recorder's moments in the span, in time order: its points (no rough fix), its visits' spans and its trips' (an
 * open one's start alone). A point the phone of one of its visits took during it and at its place (OF_A_STAY_M) is no
 * moment: he stayed, and a fix a little off never ends the stay, as the page draws it (README's "The iPhone recorder"),
 * so it never splits a visit into two stretches near a place. A point far from that place, or another phone's, is one:
 * a stay left open on an old phone never hides where the new one had him.
 */
export function recorderMoments(span: Span): Moment[] {
  const texts = span.recorder.texts;
  const { devices } = span.recorder;
  const staying = (p: RecorderPoint) =>
    span.recorder.visits.some((v) => v.from < p.at && p.at < v.to && devices.get(v.id) === devices.get(p.id) && metresBetween(v.place, p.place) <= OF_A_STAY_M + v.accuracyM + p.accuracyM);
  const moments: Moment[] = [
    ...span.recorder.points.filter((p) => !staying(p)).map((p): Moment => ({ at: p.at, text: texts.get(p.id)?.captured ?? isoAt(p.at), place: p.place, what: "point", record: p.id, accuracyM: p.accuracyM })),
    ...span.recorder.visits.flatMap((v): Moment[] => {
      const written = texts.get(v.id);
      const ends = v.ends === "departure" ? "visit departs" : v.ends === "next-event" ? "visit lasts to its next event" : "visit lasts to now";
      return [
        { at: v.from, text: v.arrivedAt === v.from && written?.arrived ? written.arrived : isoAt(v.from), place: v.place, what: v.arrivedAt === null ? "visit first seen" : "visit arrives", record: v.id, accuracyM: v.accuracyM },
        { at: v.to, text: v.departedAt === v.to && written?.departed ? written.departed : isoAt(v.to), place: v.place, what: ends, record: v.id, accuracyM: v.accuracyM },
      ];
    }),
    ...span.recorder.trips.flatMap((t): Moment[] => [
      { at: t.start, text: tripTimeText(span, t.fromVisit, t.start), place: t.from, what: "trip begins", record: t.id, accuracyM: null },
      ...(t.to === null ? [] : [{ at: t.end, text: tripTimeText(span, t.toVisit!, t.end), place: t.to, what: "trip ends" as const, record: t.id, accuracyM: null }]),
    ]),
  ];
  return moments.sort(inOrder);
}

/**
 * A recorder trip's start or end as its visit's phone wrote it, where it is that visit's departure or arrival (or the
 * time it was first seen), else in the archive's zone (a next event's time).
 */
export function tripTimeText(span: Span, visitId: string, at: number): string {
  const written = span.recorder.texts.get(visitId);
  return [written?.departed, written?.arrived, written?.captured].find((text) => text !== undefined && text !== null && Date.parse(text) === at) ?? isoAt(at);
}

/** At one instant, what ends comes before a point, and a point before what begins: a visit ends as the trip from it begins. */
const RANK: Record<Moment["what"], number> = {
  "visit ends": 0,
  "trip ends": 0,
  "visit departs": 0,
  "visit lasts to its next event": 0,
  "visit lasts to now": 0,
  "path point": 1,
  point: 1,
  "trip begins": 2,
  "visit begins": 2,
  "visit arrives": 2,
  "visit first seen": 2,
};

const inOrder = (a: Moment, b: Moment): number => a.at - b.at || RANK[a.what] - RANK[b.what] || (a.record ?? "").localeCompare(b.record ?? "");

/** The box an area fills, in degrees. */
export interface PlaceBox {
  readonly south: number;
  readonly north: number;
  readonly west: number;
  readonly east: number;
}

/** The point of `box` nearest `point`: itself when it is inside. */
const nearestIn = (box: PlaceBox, [lat, lng]: LatLng): LatLng => [Math.min(Math.max(lat, box.south), box.north), Math.min(Math.max(lng, box.west), box.east)];

/** A run of moments near a place, with the moment before it and the one after (null at the span's edge). */
export interface Stretch {
  first: Moment;
  last: Moment;
  before: Moment | null;
  after: Moment | null;
}

/**
 * When `moments` (in time order) were near `near` (and, given `nearerThan`, no farther from it than from that point;
 * given the `box` it fills, measured from the box): its stretches, and the moment nearest it.
 */
export function nearIn(moments: readonly Moment[], near: NearPlace, nearerThan?: LatLng, box?: PlaceBox): { stretches: Stretch[]; closest: (Moment & { metres: number }) | null } {
  const stretches: Stretch[] = [];
  let closest: (Moment & { metres: number }) | null = null;
  let open: Stretch | null = null;
  moments.forEach((moment, n) => {
    const metres = metresBetween(moment.place, box ? nearestIn(box, moment.place) : near.place);
    if (!closest || metres < closest.metres) closest = { ...moment, metres };
    if (metres <= near.radiusM && (nearerThan === undefined || metres <= metresBetween(moment.place, nearerThan))) {
      if (open) open.last = moment;
      else stretches.push((open = { first: moment, last: moment, before: moments[n - 1] ?? null, after: null }));
    } else if (open) {
      open.after = moment;
      open = null;
    }
  });
  return { stretches, closest };
}
