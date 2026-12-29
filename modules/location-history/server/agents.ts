// The location history's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   location_history_range  facts  where the owner was over a span of time, each record it overlaps whole (range.ts): Google's visits, trips and path
//                                  points, each day from the export the precedence rule picks, and the iPhone
//                                  recorder's points and visits beside them, with the trips between its visits
//                                  (recorderTrips.ts: their modes inferred, saying from what, and each an id a time's
//                                  time_source can name), each with its source, its time as written,
//                                  its coordinates, its accuracy or Google's confidence and its place's name where one is
//                                  known; when asked, what the phone's motion says he was doing (motionIntervals.ts), his
//                                  steps and the phone's diary (recorderSignals.ts); and, for each place asked about, when each source was near it, so an agent can
//                                  say when he left one place and reached another
//   location_history_walks, location_history_rode, location_history_counts
//                                  his walks and rides, the ride to a place he tells of, and his word on any of them
//                                  (walksTools.ts)
//   location_history_stop_places, location_history_stop_name
//                                  where a stop on a walk could have been, and his word on where it was (stopTools.ts)
//
// Location is open, coordinates included, but for a street address Google names and the coordinates of someone else's
// home, which are personal (privacy.ts): both tiers are a facts read, open to every key, so the tool answers them. What
// is kept of a call (the call log, `mcp_call`) is its scope, which names no coordinate and no place's label (a label
// may name someone), and a refusal names places by their names and days alone, so no coordinate is written to a log.

import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf, calendarDayStart, Clock, defineTool, Effect, isoAt, Schema, ToolRefused, type ModuleAgents } from "life-archive/sdk/server.ts";
import { metresBetween, namedNear, ROUGH_FIX_M, type LatLng, type RecorderPoint } from "../wire.ts";
import { latLng, placeAnswered } from "./answered.ts";
import { googleMoments, NEAR_DEFAULT_M, nearIn, placeOf, recorderMoments, spanOf, tripTimeText, type Moment, type NearPlace, type PlaceAsk, type Span } from "./range.ts";
import { tripLabel, visitLabel } from "./timeline.ts";
import { walksTools } from "./walksTools.ts";
import { motionHeld, motionOver, type Motion } from "./motionIntervals.ts";
import { FLICKER_MS, NO_MOVEMENT, OTHER_MOVING_MAX_MS } from "./motion.ts";
import { accuracyMs, diaryOver, stepsOver, stepsReach, type DiaryEntry, type StepsInterval } from "./recorderSignals.ts";
import { When, whenOf, withinDays } from "./when.ts";
import { tripWorkouts } from "./workoutsOver.ts";

/** The longest span one call reads: a week. */
export const MOST_SPAN_DAYS = 7;

/** The most path points or recorder points one list answers; a longer one is thinned evenly, its first and last kept. */
export const MOST_POINTS = 500;

/** The most intervals of motion one call answers: the first of them, what is left to ask for said. */
export const MOST_INTERVALS = 200;

/** The most intervals of steps, and the most entries of the phone's diary, one call answers: the first of them, said so. */
export const MOST_STEPS = 500;
export const MOST_DIARY = 300;

/** The most places one call asks about, and the most stretches near one answered for each source. */
const MOST_PLACES = 5;
const MOST_STRETCHES = 20;

/** `list` thinned evenly to `most`, its first and last kept. */
export function thinned<T>(list: readonly T[], most: number): T[] {
  if (list.length <= most) return [...list];
  return Array.from({ length: most }, (_, n) => list[Math.round((n * (list.length - 1)) / (most - 1))]);
}

/** A list of points as answered: how many, and those shown (all, thinned, or none when left out). */
const pointList = <T, U>(list: readonly T[], show: boolean, told: (point: T) => U) => ({
  count: list.length,
  ...(show ? { list: thinned(list, MOST_POINTS).map(told) } : {}),
  ...(show && list.length > MOST_POINTS ? { shown: MOST_POINTS, thinned: `every ${Math.ceil(list.length / MOST_POINTS)}th or so, evenly, the first and last kept: narrow from and to for all of them` } : {}),
});

/** `fields` with those not known left out. */
const onlyKnown = (fields: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));

/** A point of the recorder's as answered: its accuracy, and the speed, course and altitude iOS gave with the fix, where it did. */
const recorderPoint = (p: RecorderPoint, texts: Span["recorder"]["texts"]) => {
  const { captured, arrived: _arrived, departed: _departed, ...signals } = texts.get(p.id) ?? { captured: isoAt(p.at) };
  return { at: captured, ...latLng(p.place), accuracyM: p.accuracyM, ...onlyKnown(signals) };
};

/** A moment as answered, with how far it is from the place asked about. */
const moment = (m: Moment, near: LatLng) => ({
  at: m.text,
  what: m.what,
  ...(m.record === null ? {} : { record: m.record }),
  ...latLng(m.place),
  ...(m.accuracyM === null ? {} : { accuracyM: m.accuracyM }),
  metres: Math.round(metresBetween(m.place, near)),
});

/** A trip's end as answered: its place, Home or Work named; null while it is not known (a recorder trip still open). */
const end = (place: LatLng | null, span: Span) => placeAnswered(place, span.named);

/** When each source was near `place`, from its moments in the span. */
function nearAnswer(place: NearPlace, moments: { google: readonly Moment[]; recorder: readonly Moment[] }) {
  const of = (moments: readonly Moment[]) => {
    const { stretches, closest } = nearIn(moments, place);
    return {
      moments: moments.length,
      stretches: stretches.slice(0, MOST_STRETCHES).map((s) => ({
        first: moment(s.first, place.place),
        last: moment(s.last, place.place),
        before: s.before && moment(s.before, place.place),
        after: s.after && moment(s.after, place.place),
      })),
      ...(stretches.length > MOST_STRETCHES ? { more: `${stretches.length - MOST_STRETCHES} more stretches: narrow from and to` } : {}),
      closest: closest && moment(closest, place.place),
    };
  };
  return { label: place.label, ...latLng(place.place), radiusM: place.radiusM, placeFrom: place.from, google: of(moments.google), recorder: of(moments.recorder) };
}

/** The phone's motion over the span [from, to) as answered: its intervals and gaps, the first MOST_INTERVALS of them. */
function motionAnswer({ intervals, texts }: Motion, from: number, to: number, now: number) {
  const text = (at: number | null) => (at === null ? null : (texts.get(at) ?? isoAt(at)));
  const edges = (start: number | null, end: number) => ({ ...((start ?? -Infinity) < from ? { startsBefore: true } : {}), ...(end > to ? { endsAfter: true } : {}) });
  const left = intervals[MOST_INTERVALS];
  return {
    count: intervals.length,
    ...(left ? { cut: `the first ${MOST_INTERVALS} of ${intervals.length}: ask again from ${text(left.from)} for the rest` } : {}),
    intervals: intervals.slice(0, MOST_INTERVALS).map((one) =>
      one.activity === "gap"
        ? { activity: one.activity, start: text(one.from), end: text(one.to), ...edges(one.from, one.to ?? now), lastSaid: one.lastSaid }
        : {
            activity: one.activity,
            record: one.id,
            start: text(one.from),
            end: one.open ? null : text(one.to),
            ...edges(one.from, one.to),
            ...(one.open ? { open: true } : {}),
            seconds: Math.round((one.to - one.from) / 1000),
            said: Object.fromEntries(Object.entries(one.said).map(([activity, ms]) => [activity, Math.round(ms / 1000)])),
            ...(Object.keys(one.together).length === 0 ? {} : { together: Object.fromEntries(Object.entries(one.together).map(([names, ms]) => [names, Math.round(ms / 1000)])) }),
            confidence: one.confidence,
            ...("meters" in one ? { meters: one.meters } : { apartMeters: one.apartMeters }),
            points: one.points,
          },
    ),
  };
}

/** What is cut of `list` at `most`, in words; nothing when all of it is answered. */
const cutOf = <T>(list: readonly T[], most: number, text: (one: T) => string) => (list.length <= most ? {} : { cut: `the first ${most} of ${list.length}: ask again from ${text(list[most])} for the rest` });

/** His steps over the span [from, to): what the intervals that overlap it add up to, how much of it they cover, and, with `show`, the intervals. */
function stepsAnswer(intervals: readonly StepsInterval[], from: number, to: number, show: boolean) {
  const sum = (of: (one: StepsInterval) => number | null) => {
    const known = intervals.map(of).filter((value) => value !== null);
    return known.length === 0 ? null : Math.round(known.reduce((total, value) => total + value, 0));
  };
  return {
    steps: sum((one) => one.steps),
    meters: sum((one) => one.distanceM),
    floorsUp: sum((one) => one.floorsUp),
    floorsDown: sum((one) => one.floorsDown),
    secondsCounted: Math.round(intervals.reduce((total, one) => total + Math.min(one.to, to) - Math.max(one.from, from), 0) / 1000),
    ...(show
      ? {
          ...cutOf(intervals, MOST_STEPS, (one) => one.fromText),
          intervals: intervals.slice(0, MOST_STEPS).map((one) => ({ start: one.fromText, end: one.toText, steps: one.steps, ...onlyKnown({ meters: one.distanceM, paceSecondsPerMeter: one.paceSPerM, floorsUp: one.floorsUp, floorsDown: one.floorsDown }) })),
        }
      : {}),
  };
}

/** The phone's diary over the span as answered: the seconds location ran at each accuracy, and its entries. */
const diaryAnswer = (entries: readonly DiaryEntry[], accuracy: ReturnType<typeof accuracyMs>) => ({
  secondsAt: Object.fromEntries(Object.entries(accuracy).map(([what, ms]) => [what, Math.round(ms / 1000)])),
  ...cutOf(entries, MOST_DIARY, (one) => one.atText),
  entries: entries.slice(0, MOST_DIARY).map(({ kind, atText, endedText, id: _id, at: _at, endedAt: _endedAt, ...fields }) => ({ kind, at: atText, ...onlyKnown({ end: endedText, ...fields }) })),
});

/** What the phone says beside its places and trips, read for the span (the steps always in sum; the rest when asked). */
interface Beside {
  changes: number;
  lastAt: number | null;
  motion: ReturnType<typeof motionAnswer> | null;
  steps: ReturnType<typeof stepsAnswer>;
  stepsAt: number | null;
  diary: ReturnType<typeof diaryAnswer> | null;
}

/** The span answered, its places' nearness and, what the phone says beside them with it. */
function spanAnswer(span: Span, near: readonly NearPlace[], show: boolean, beside: Beside) {
  const texts = span.recorder.texts;
  const moments = { google: googleMoments(span), recorder: recorderMoments(span) };
  return {
    from: isoAt(span.from),
    to: isoAt(span.to),
    reach: { google: span.reach.google === null ? null : isoAt(span.reach.google), recorder: span.reach.recorder === null ? null : isoAt(span.reach.recorder), motion: beside.lastAt === null ? null : isoAt(beside.lastAt), steps: beside.stepsAt === null ? null : isoAt(beside.stepsAt) },
    days: span.days.map((d) => ({ day: d.day, export: d.snapshot, ...(d.importedAt === null ? {} : { exportImported: isoAt(d.importedAt) }) })),
    google: {
      visits: span.google.visits.map((v) => ({
        record: `visit-${v.id}`,
        export: v.snapshot,
        start: v.startText,
        end: v.endText,
        startsBefore: v.startsBefore,
        endsAfter: v.endsAfter,
        place: visitLabel(v.semantic, v.name).label,
        semantic: v.semantic,
        address: v.address,
        placeId: v.placeId,
        ...latLng(v.place),
        confidence: v.probability,
        placeConfidence: v.placeProbability,
      })),
      trips: span.google.trips.map((t) => ({
        record: `trip-${t.id}`,
        export: t.snapshot,
        start: t.startText,
        end: t.endText,
        startsBefore: t.startsBefore,
        endsAfter: t.endsAfter,
        mode: tripLabel(t.mode),
        modeConfidence: t.modeProbability,
        confidence: t.probability,
        meters: t.meters === null ? null : Math.round(t.meters),
        from: end(t.from, span),
        to: end(t.to, span),
      })),
      points: pointList(span.google.points, show, (p) => ({ at: isoAt(p.at), ...latLng(p.place), export: p.snapshot })),
    },
    recorder: {
      visits: span.recorder.visits.map((v) => ({
        record: v.id,
        arrived: v.arrivedAt === null ? null : (texts.get(v.id)?.arrived ?? isoAt(v.arrivedAt)),
        departed: v.departedAt === null ? null : (texts.get(v.id)?.departed ?? isoAt(v.departedAt)),
        from: isoAt(v.from),
        to: isoAt(v.to),
        startsBefore: v.startsBefore,
        endsAfter: v.endsAfter,
        ends: v.ends,
        ...latLng(v.place),
        accuracyM: v.accuracyM,
        named: namedNear(v.place, span.named),
      })),
      trips: span.recorder.trips.map((t) => ({
        record: t.id,
        fromVisit: t.fromVisit,
        toVisit: t.toVisit,
        start: tripTimeText(span, t.fromVisit, t.start),
        begins: t.begins,
        end: t.toVisit === null ? null : tripTimeText(span, t.toVisit, t.end),
        ends: t.ends,
        startsBefore: t.startsBefore,
        endsAfter: t.endsAfter,
        mode: t.mode,
        modeFrom: t.modeFrom,
        phone: t.phone,
        workout: t.workout === null ? null : { module: t.workout.module, origin: t.workout.origin, nativeId: t.workout.nativeId, family: t.workout.family, start: isoAt(t.workout.start), end: isoAt(t.workout.end) },
        meters: t.meters,
        points: t.points,
        ...(t.toVisit === null && t.lastPointAt !== null ? { lastPoint: isoAt(t.lastPointAt) } : {}),
        from: end(t.from, span),
        to: end(t.to, span),
      })),
      points: pointList(span.recorder.points, show, (p) => recorderPoint(p, texts)),
      rough: pointList(span.recorder.rough, show, (p) => recorderPoint(p, texts)),
      motion: { changes: beside.changes, ...beside.motion },
      steps: beside.steps,
      ...(beside.diary === null ? {} : { diary: beside.diary }),
    },
    ...(near.length > 0 ? { near: near.map((place) => nearAnswer(place, moments)) } : {}),
  };
}

const PlaceInput = Schema.Struct({
  label: Schema.optionalKey(Schema.String.annotate({ description: "What to call it in the answer (\"Cremorne\")." })),
  place: Schema.optionalKey(Schema.String.annotate({ description: "In place of coordinates: \"home\" or \"work\" (as Google's visits mark them), or a place Google named a visit (\"Market hall\")." })),
  lat: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: -90, maximum: 90 }))),
  lng: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: -180, maximum: 180 }))),
  radiusM: Schema.optionalKey(
    Schema.Number.check(Schema.isBetween({ minimum: 10, maximum: 20_000 })).annotate({ description: `How near counts, in metres (${NEAR_DEFAULT_M} unless said): a suburb wants a kilometre or more, a building ${NEAR_DEFAULT_M} or less.` }),
  ),
});

/** The module's tools, over its database `db`. */
export function locationAgents(db: DatabaseSync): ModuleAgents {
  return {
    about:
      "Where the owner was: Google Maps' Timeline from his iPhone's exports (visits, trips, path points), and his iPhone's own location recorder (points and visits, sent all day, and the trips between its visits), as the Location page shows them. Read any span of time with `location_history_range`, which also says when he was near a place, to find when he left one place and reached another, and, with `motion: true`, when his phone says he was walking, running, cycling, in a vehicle or none of them, to time a walk or a stop no place or trip shows; it also gives his steps over the span; a time read from it names its record (a recorder trip's `trip-from-…`) in its timeSource. His walks write themselves on his calendar, with their stops: `location_history_walks` lists them, and the few his phone cannot tell, which he is asked of. A bike ride is his word alone: when he says he rode somewhere, call `location_history_rode` with the place, once, for the way there and back both, and never ask him what vehicle a trip was. `location_history_counts` says what any one of them was, or takes it back. A stop on a walk is named when the places list on his Mac has one place there; when he says where another was, keep it with `location_history_stop_name`, and every stop at that spot takes the name.",
    tools: [
      defineTool({
        name: "location_history_range",
        title: "Where he was over a span of time",
        description: [
          `Where the owner was from \`from\` to \`to\` (at most ${MOST_SPAN_DAYS} archive days; today's archive day when neither is given; \`to\` left out, the end of \`from\`'s archive day), from two sources kept apart. Every visit and trip the span overlaps is answered whole, with its true start and end, both places and all its length, \`startsBefore\` true when it began before the span and \`endsAfter\` true when it lasts past its end; the points listed are those within the span:`,
          "`google`: Google Maps' Timeline, each archive day (06:00 to 06:00) read from the one export that holds it best (`days` names it; Google revises and forgets, so exports overlap), its visits (the place's name, Home or Work as Google marks them, else \"Unknown place\"; its address when Google gave one; its coordinates; Google's confidence), trips (mode, distance, both ends' coordinates, Home or Work named) and path points;",
          "`recorder`: the iPhone's own recorder, its points (each with its accuracy in metres and, where iOS gave them with the fix, `speedMps`, `courseDeg` from true north and `altitudeM`, each with how far off it may be) and visits (arrival and departure, null while the phone did not know them; `from` and `to` the span it covers, while no departure is known to its next event that says the phone left, another visit or a point outside its place (farther than the larger of 100 m and the visit's accuracy, plus the point's), else to now); its rough fixes (less precise than 100 m, often a phone tower's, kilometres off) apart, in `rough`;",
          "and its `trips`, the movement between one visit and the next, which the phone never records but the archive works out from them: `record` (`trip-from-<the id of the visit it leaves>`, stable however its end is learned later), `start` (the visit's departure; `begins` says when the phone sent none and it is its next event away from the visit's place), `end` (the next visit's arrival, else when the phone first saw it: `ends`; null while the trip is still open, `ends` \"now\"), both ends' places, `meters` along the recorder's fixes (a lower bound; a fix that jumps away and back within seconds left out, in every length) and its `points`, and `mode` (cycling, running, walking, swimming, in a vehicle or unknown, the whole trip's) with `modeFrom`, how it is known, inferred and never recorded: a workout of his covering at least half of it (`by` workout: the only way a trip is cycling, since he says which were rides); else a vehicle, when it went too fast to be a walk (`by` speed, with `kmh` along the fixes), whatever the phone called it; else what the phone's motion said (`by` activity; its cycling a vehicle too); else walking, at 7 km/h or less (`by` speed); else nothing (`by` none, with `why`); `phone`, what the phone's own motion called it whatever its mode (`activity`, the one that moved him it named longest, null when those it named with medium or high confidence cover less than a quarter of the trip; and `seconds` of each it said): never ask him which vehicle a trip was; and `workout`, the workout of his covering at least half of it whatever set its mode (its calendar key, family, start and end; null with none), so a trip a device already logged is told from one nothing logged.",
          "When he asks for a time to be read from a recorder trip (a ride he logs from where his phone was), name the trip's `record` in the entry's `timeSource` with the times read (\"location history: recorder trip trip-from-…, 15:22 to 15:33\"), rather than the two visits it lies between.",
          "Every time is as its source wrote it, with its offset (a path point's in the archive's zone). Exports are taken by hand, so the latest days are usually the recorder's alone: `reach` says how far each source goes.",
          `The phone's own motion record, what its motion sensor says he was doing whether or not any place was recorded, comes only with \`motion: true\` (else \`recorder.motion\` gives its number of \`changes\` alone). Read the places and trips first; ask for motion when they are missing or too coarse for the question ("when did I start my walk?" with no trip), or to time a stop on the way. Then \`recorder.motion.intervals\`, by time, each whole: \`activity\` (walking, running, cycling, automotive, or \`${NO_MOVEMENT}\`), \`start\`, \`end\`, \`seconds\`, \`said\` (the seconds the phone said each activity in it: \`stationary\` is standing still, \`unknown\` what it named nothing or was not sure of), \`together\` (the seconds it raised several at once: \`automotive+stationary\` is a vehicle standing still; before version 3 of the recorder the phone sent only the first), \`confidence\` (high or medium, of the activity that names it, of no movement \`stationary\`; null when the phone never said it), how many of the recorder's \`points\` it holds, \`meters\` along them when he was moving (a lower bound) or, of no movement, \`apartMeters\`, the straight line between where he was at its start and its end (null when fewer than two fixes tell), \`record\` (the change that began it, to name in a \`timeSource\`: "location history: the phone's motion <record>, 21:45 to 21:58"), and \`startsBefore\` or \`endsAfter\` when it reaches past the span. One rule joins flickers: a break under ${FLICKER_MS / 60_000} minutes between two stretches of the same is part of it, unless the phone named another way of moving in it for over ${OTHER_MOVING_MAX_MS / 1000} seconds (where two would overlap, the one it named longest stands whole).`,
          `So a walk starts at its first walking interval's \`start\`, and a stop or a rest on it is the \`${NO_MOVEMENT}\` interval between two walking ones, its whole length: at rest the phone mostly says \`unknown\`, and \`stationary\` for little of it, so never count \`stationary\` alone. Say it as not walking from \`start\` to \`end\`, with how long of it the phone said he stood still. Rests with only a minute or two of walking between them may be one stop to him: say so when you count them. A ride the phone did not name reads as \`${NO_MOVEMENT}\` too: \`apartMeters\` of several hundred metres or more suggests he was carried (a tram, a car), and near 0 that he stayed, or came back to the same spot. How he moved is never certain from fixes minutes apart, each up to ${ROUGH_FIX_M} m off and now and then much further: say it as likely, never as known.`,
          `The phone's latest change has \`open: true\` and no \`end\`: how long it lasted is not known yet. A \`gap\` is time the phone recorded nothing of (\`end\` null: nothing yet since; \`lastSaid\`: what it said as the gap began): never say he stood still in one, say the record has a gap. At most ${MOST_INTERVALS} intervals are answered; \`cut\` says when there are more and where to ask from.`,
          `\`recorder.steps\` is the phone's step counter over the span, whatever the app was doing: \`steps\`, \`meters\` walked or run, \`floorsUp\` and \`floorsDown\` (null when not known), an interval that reaches past the span counted whole; \`secondsCounted\`, how much of the span it was read for, the rest not known rather than still. With \`steps: true\`, its \`intervals\` too (mostly a minute each, a run of minutes without a step as one), each with its steps, \`meters\` and \`paceSecondsPerMeter\`: steps in a moving minute say on foot, and none say he was carried or rode. At most ${MOST_STEPS}; \`cut\` says when there are more.`,
          `\`diary: true\` answers the phone's own log, only for why a trip is thin or places came late: \`secondsAt\`, how long location ran at each accuracy (\`high\` is the GPS; \`asleep\`, the app was not running when it should have been), and its \`entries\`: \`tracking\` (the \`accuracy\` from then on, and its \`cause\`), \`launch\`, \`asleep\` and \`send\` (its \`route\`, how many \`events\`, and the \`status\` answered or the \`failure\`).`,
          `To answer when he left one place and reached another, ask about both in \`near\` (at most ${MOST_PLACES}): each by \`lat\` and \`lng\` (the archive has no geocoder: give the coordinates of a suburb or place you know, with a \`radiusM\` to fit it) or by \`place\` (home, work, or a place Google named a visit). For each, each source's \`stretches\`: runs of moments within the radius (a point; a visit's or trip's start and end, the recorder's trips' among them, those of a record reaching past the span too; a recorder point taken inside one of its visits is none, since he stayed), each with its \`first\` and \`last\` moment near it and the moment \`before\` and \`after\` (each with \`metres\` from the place), so he reached it between \`before\` and \`first\` and left it between \`last\` and \`after\`; and its \`closest\` moment, near or not.`,
          `Lists of points longer than ${MOST_POINTS} are thinned evenly (\`shown\`); \`points: false\` leaves them out, keeping their counts and \`near\`, which reads every point.`,
        ].join(" "),
        access: "facts",
        input: {
          from: Schema.optionalKey(When("Where the span begins")),
          to: Schema.optionalKey(When("Where it ends (a day: the end of that day)")),
          near: Schema.optionalKey(Schema.Array(PlaceInput).annotate({ description: "Places to say when he was near: each by lat and lng, or by place." })),
          points: Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether to list the path points and the recorder's points (true unless said)." })),
          motion: Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether to list the phone's motion intervals: walking, running, cycling, in a vehicle, no movement named (a stop), and the gaps (false unless said)." })),
          steps: Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether to list the step counter's intervals, and not their sum alone (false unless said)." })),
          diary: Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether to answer the phone's diary: when tracking changed and why, launches, sleeps and sends (false unless said)." })),
        },
        run: (input) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const fromText = input.from ?? (input.to === undefined ? calendarDayOf(now) : null);
            if (fromText === null) return yield* new ToolRefused({ message: "give from with to" });
            const from = whenOf(fromText, "from");
            if (from === null) return yield* new ToolRefused({ message: `from is not a day, a time or an instant: ${JSON.stringify(fromText)}` });
            const to = input.to === undefined ? calendarDayStart(addDays(calendarDayOf(from), 1)) : whenOf(input.to, "to");
            if (to === null) return yield* new ToolRefused({ message: `to is not a day, a time or an instant: ${JSON.stringify(input.to)}` });
            if (to <= from) return yield* new ToolRefused({ message: `to (${isoAt(to)}) is not after from (${isoAt(from)})` });
            if (!withinDays(from, to, MOST_SPAN_DAYS)) return yield* new ToolRefused({ message: `a span is at most ${MOST_SPAN_DAYS} days: ask for it in parts` });
            const asks = input.near ?? [];
            if (asks.length > MOST_PLACES) return yield* new ToolRefused({ message: `at most ${MOST_PLACES} places in near` });
            const places: NearPlace[] = [];
            for (const [n, ask] of asks.entries()) {
              const found = placeOf(db, ask as PlaceAsk, to);
              if (typeof found === "string") return yield* new ToolRefused({ message: `near[${n}]: ${found}` });
              places.push(found);
            }
            const beside: Beside = {
              ...motionHeld(db, from, to),
              motion: input.motion === true ? motionAnswer(motionOver(db, now, from, to), from, to, now) : null,
              steps: stepsAnswer(stepsOver(db, from, to), from, to, input.steps === true),
              stepsAt: stepsReach(db),
              diary: input.diary === true ? diaryAnswer(diaryOver(db, from, to), accuracyMs(db, from, to)) : null,
            };
            return spanAnswer(spanOf(db, from, to, now, yield* tripWorkouts(db, now, from, to)), places, input.points ?? true, beside);
          }),
        // Kept in the call log in place of the arguments: the span and how each place was asked, never a coordinate or a label.
        scope: (input) => ({
          from: input.from,
          to: input.to,
          places: input.near?.length ?? 0,
          placesBy: input.near?.map((ask) => (ask.lat !== undefined || ask.lng !== undefined ? "coordinates" : "name")).join(",") || undefined,
          points: input.points,
          motion: input.motion,
          steps: input.steps,
          diary: input.diary,
        }),
      }),
      ...walksTools(db),
    ],
  };
}
