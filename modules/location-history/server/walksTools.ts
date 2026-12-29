// The walks' and rides' tools at the archive's MCP door (agents.ts lists them with the module's others; docs/agents.md),
// so an agent (Albert) can tell the captain of his walks, and write a ride the moment he says he rode:
//
//   location_history_walks   facts  his walks and rides over a span of days (walksAndRides.ts), each with its stops and
//                                   how it stands: written as a workout, waiting for his yes or no, or said to be neither
//   location_history_rode    write  "I rode to the market": the trip to a place and the trip back, both rides of his
//                                   (rides.ts)
//   location_history_counts  write  his word on records by name: a walk, a ride, neither, or his word taken back
//   and the two for where a stop was (stopTools.ts)
//
// All read the exercise module's sessions, which say what a device or Rituals logged; with that module off they refuse,
// saying why. His word said here is the same as that said in the Events page's drawers, which show it at once.

import type { DatabaseSync } from "node:sqlite";
import {
  addDays, calendarDayOf, calendarDayStart, Clock, defineTool, Effect, isDay, isoAt, Schema, timeOfDay, ToolRefused, type AgentTool,
} from "life-archive/sdk/server.ts";
import { latLng } from "./answered.ts";
import { NAMED_STOP_MAX_MS, STOP_MAX_MS, STOP_MIN_MS, WALK_MIN_MS } from "./outings.ts";
import { GROUND_MIN_M } from "./ground.ts";
import { NEAR_DEFAULT_M, placeOf } from "./range.ts";
import { coveringWorkout, tripSpans } from "./recorderTrips.ts";
import { refusing } from "./refusing.ts";
import { LEGS, staysAt, type Leg } from "./rides.ts";
import { stopTools, toldStop } from "./stopTools.ts";
import { loggedOver, loggedSpan, recordNamed, timeSourceOf, walksAndRides, WORDS, type Changed, type WalkOrRide } from "./walksAndRides.ts";
import { When, whenOf, withinDays } from "./when.ts";
import { sayAndWrite } from "./writer.ts";

/** The longest span one call lists: a month. */
export const MOST_WALK_DAYS = 31;

/** The days listed when none are asked for: today's archive day and the six before. */
const DEFAULT_DAYS = 7;

/** The most records one call says his word on. */
const MOST_RECORDS = 20;

const minutes = (from: number, to: number): number => Math.round((to - from) / 60_000);

/** A walk or ride as an agent reads it: each end its coordinates, Home or Work named beside them. */
const told = (one: WalkOrRide) => ({
  record: one.id,
  what: one.family,
  standing: one.standing,
  byHisWord: one.word !== null,
  start: isoAt(one.start),
  end: isoAt(one.end),
  minutes: minutes(one.start, one.end),
  meters: one.meters,
  points: one.points,
  stops: one.stops.map(toldStop),
  from: one.from === null ? null : { ...latLng(one.from), named: one.fromNamed },
  to: one.to === null ? null : { ...latLng(one.to), named: one.toNamed },
});

/** Records whose word changed, as answered: what each is now, and the call that puts his word back as it was. */
const changesTold = (db: DatabaseSync, now: number, changes: readonly Changed[]) =>
  Effect.gen(function* () {
    const records = [];
    for (const change of changes) {
      const one = yield* recordNamed(db, now, change.id);
      records.push({
        record: change.id, before: change.before, after: change.after,
        ...(one?.standing === "written" ? { workout: { family: one.family, start: isoAt(one.start), end: isoAt(one.end), minutes: minutes(one.start, one.end), meters: one.meters, timeSource: timeSourceOf(one) } } : {}),
        ...(change.after !== null && change.after !== "neither" && change.end === null ? { pending: "not over yet: it is written once he arrives" } : {}),
      });
    }
    // One call for each word there was before.
    const befores = [...new Set(changes.map((change) => change.before))];
    const undo = befores.map((before) => `location_history_counts with records ${JSON.stringify(changes.filter((change) => change.before === before).map((change) => change.id))} and as ${JSON.stringify(before ?? "unsaid")}`);
    return { records, undo: undo.join("; then ") };
  });

/** The trips of [from, to), by record and time, for a refusal that asks which: no place, since a refusal is kept in the call log. */
const tripsListed = (db: DatabaseSync, now: number, from: number, to: number): string =>
  tripSpans(db, now, from, to).map((trip) => `${trip.id}, ${timeOfDay(trip.start)} to ${trip.toVisit === null ? "now" : timeOfDay(trip.end)}`).join("; ");

/** The walks' and rides' tools, over the module's database `db`. */
export function walksTools(db: DatabaseSync): AgentTool[] {
  return [
    defineTool({
      name: "location_history_walks",
      title: "His walks and rides from his phone",
      description: [
        `The owner's walks and rides as his iPhone shows them, that began from \`from\` to \`to\` (at most ${MOST_WALK_DAYS} days; today's archive day and the ${DEFAULT_DAYS - 1} before when neither is given; \`to\` left out, the end of \`from\`'s day), oldest first.`,
        `A walk is one outing, timed by his phone's motion: ${WALK_MIN_MS / 60_000} minutes or more of walking, its stops on the way (up to ${STOP_MAX_MS / 60_000} minutes each, ${NAMED_STOP_MAX_MS / 60_000} at home or work) within it. It is written as a workout of his, with nobody asked, when his phone's motion says he walked and his locations say it took him somewhere (${GROUND_MIN_M} m or more at a walk's pace); pacing indoors is no walk, and one a device or Rituals logged is that workout alone. It shows about a quarter of an hour after he stops walking.`,
        "A ride is his word alone: the phone cannot tell a bike from a tram or a car, so every trip too fast for a walk is a vehicle, with no event, and he is never asked which it was. When he says he rode, use location_history_rode.",
        `Each with its \`record\` (\`walk-from-…\`, a walk; \`trip-from-…\`, a recorder trip he says he rode, which location_history_range answers too), \`what\` (walk or ride), \`standing\` (written: a workout of his; asked: his phone says he walked but kept too few locations to say it took him anywhere, so his calendar asks him; neither: he said it was no walk), \`byHisWord\`, \`start\`, \`end\`, \`minutes\`, \`meters\` (along the recorder's fixes, a lower bound; null when too few were kept) and \`points\` (how many), \`stops\` (each of ${STOP_MIN_MS / 60_000} minutes or more, with \`named\`, where it was (Home, Work or a place's name) when that is known, and \`namedBy\` (null for Home and Work; him: he said so; before: he named another stop there; places: the open places list has one place there, so say it as likely, not as his word); with \`named\` null, say it as a stop and never guess where: location_history_stop_places has the places to offer him when he wants to name it), and \`from\` and \`to\` (each end's \`lat\` and \`lng\`, \`named\` the same way).`,
        "Mention one still asked when it fits, and say his answer with location_history_counts.",
      ].join(" "),
      access: "facts",
      input: {
        from: Schema.optionalKey(When("Where the span begins")),
        to: Schema.optionalKey(When("Where it ends (a day: the end of that day)")),
      },
      run: (input) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const today = calendarDayOf(now);
          const from = input.from === undefined ? (input.to === undefined ? calendarDayStart(addDays(today, 1 - DEFAULT_DAYS)) : null) : whenOf(input.from, "from");
          if (from === null) return yield* new ToolRefused({ message: input.from === undefined ? "give from with to" : `from is not a day, a time or an instant: ${JSON.stringify(input.from)}` });
          const to = input.to === undefined ? (input.from === undefined ? calendarDayStart(addDays(today, 1)) : calendarDayStart(addDays(calendarDayOf(from), 1))) : whenOf(input.to, "to");
          if (to === null) return yield* new ToolRefused({ message: `to is not a day, a time or an instant: ${JSON.stringify(input.to)}` });
          if (to <= from) return yield* new ToolRefused({ message: `to (${isoAt(to)}) is not after from (${isoAt(from)})` });
          if (!withinDays(from, to, MOST_WALK_DAYS)) return yield* new ToolRefused({ message: `a span is at most ${MOST_WALK_DAYS} days: ask for it in parts` });
          const logged = yield* loggedOver(loggedSpan(from, to));
          return { from: isoAt(from), to: isoAt(to), walksAndRides: walksAndRides(db, now, from, to, logged).map(told) };
        }).pipe(refusing),
      scope: (input) => ({ from: input.from, to: input.to }),
    }),
    defineTool({
      name: "location_history_rode",
      title: "He rode his bike to a place",
      description: [
        "Writes the owner's bike ride to a place, when he says he rode there (\"I rode to the market today\"): the trip that took him there and the trip that took him away again, each a ride of his on his calendar, however short, timed by his phone.",
        "One sentence about a place covers both legs: never ask whether he rode back too, and never ask him what vehicle any trip was. Leave `legs` out unless he says himself that he rode only one way (`there` or `back`).",
        `The place by \`place\` (home, work, or a place Google named a visit) or by its \`lat\` and \`lng\` (from places_find or places_list, for any other), found among the places his phone stayed at on \`day\` (the archive's, 06:00 to 06:00; today's unless said), within \`radiusM\` (${NEAR_DEFAULT_M} unless said). Say it while he is still there and the leg back is written once he arrives home.`,
        "Answers each leg's `record` and the workout written, the legs a device had logged already (`alreadyLogged`, left as they are), and `undo`, the one call that takes it back. Refused, with the day's trips listed by record and time, when his phone kept no stay there or he was there more than once that day: then say which with location_history_counts, as it does for a stop on the way or a ride to nowhere in particular.",
      ].join(" "),
      access: "write",
      input: {
        day: Schema.optionalKey(Schema.String.annotate({ description: "The archive's day he rode, YYYY-MM-DD; today's unless said." })),
        place: Schema.optionalKey(Schema.String.annotate({ description: "\"home\", \"work\", or a place Google named a visit; else give lat and lng." })),
        lat: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: -90, maximum: 90 }))),
        lng: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: -180, maximum: 180 }))),
        radiusM: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 10, maximum: 2_000 })).annotate({ description: `How near the place counts, in metres: ${NEAR_DEFAULT_M} unless said.` })),
        legs: Schema.optionalKey(Schema.Literals(LEGS).annotate({ description: "both (unless said), or there or back when he says he rode only that way." })),
      },
      // Kept in the call log in place of the arguments: never a coordinate or a place's name.
      scope: ({ day, lat, legs }) => ({ op: "location_history_rode", day, placeBy: lat === undefined ? "name" : "coordinates", legs }),
      run: ({ day: asked, legs = "both", ...ask }) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const day = asked?.trim() ?? calendarDayOf(now);
          if (!isDay(day)) return yield* new ToolRefused({ message: `day is YYYY-MM-DD, not ${JSON.stringify(asked)}` });
          const [from, to] = [calendarDayStart(day), calendarDayStart(addDays(day, 1))];
          const place = placeOf(db, ask, to);
          if (typeof place === "string") return yield* new ToolRefused({ message: place });
          const stays = staysAt(db, now, from, to, place.place, place.radiusM);
          if (stays.length !== 1) {
            const trips = tripsListed(db, now, from, to);
            return yield* new ToolRefused({ message: `his phone kept ${stays.length === 0 ? "no stay" : `${stays.length} stays`} there on ${day}. Its trips that day: ${trips || "none"}. Say which he rode with location_history_counts (records, as "ride")` });
          }
          const wanted = stays[0]!.filter((leg) => legs === "both" || leg.leg === legs);
          const ended = wanted.filter((leg): leg is Leg & { start: number; end: number } => leg.start !== null && leg.end !== null);
          const logged = ended.length === 0 ? [] : yield* loggedOver({ from: Math.min(...ended.map((leg) => leg.start)), to: Math.max(...ended.map((leg) => leg.end)) });
          const already = ended.flatMap((leg) => {
            const workout = coveringWorkout(logged, leg.start, leg.end);
            return workout === null ? [] : [{ record: leg.record, leg: leg.leg, workout: { family: workout.family, from: workout.key.origin, start: isoAt(workout.start), end: isoAt(workout.end) } }];
          });
          const rode = wanted.filter((leg) => !already.some((one) => one.record === leg.record));
          if (rode.length === 0) return yield* new ToolRefused({ message: already.length > 0 ? "a device or Rituals logged every leg of it already" : `his phone kept no trip ${legs === "back" ? "from" : "to"} there on ${day}` });
          const changes = yield* sayAndWrite(db, rode.map((leg) => leg.record), "ride");
          const { records, undo } = yield* changesTold(db, now, changes);
          return { day, legs: records.map((record) => ({ leg: rode.find((leg) => leg.record === record.record)!.leg, ...record })), ...(already.length > 0 ? { alreadyLogged: already } : {}), undo };
        }).pipe(refusing),
    }),
    defineTool({
      name: "location_history_counts",
      title: "What a walk or trip of his counts as",
      description: [
        `Keeps the owner's word on up to ${MOST_RECORDS} of his walks and trips, by \`records\` (\`walk-from-…\` from location_history_walks; \`trip-from-…\` from there or location_history_range's recorder trips), only on his word:`,
        "`walk` or `ride` writes each as that workout of his, at the record's times, read from his recorded data; `neither` takes a walk off his calendar for good; `unsaid` takes his word back, so a walk stands as his phone shows it and a trip is a vehicle again.",
        "For a ride to a place, location_history_rode finds both legs by itself. The same as what he says in the Events page's drawers, which show it at once. Answers each record's word before and after with the workout written, and the undo. All or none: refused for a record there is none of, a walk still under way, or one a workout of his already covers.",
      ].join(" "),
      access: "write",
      input: {
        records: Schema.Array(Schema.String).annotate({ description: "The records, `walk-from-…` or `trip-from-…`." }),
        as: Schema.Literals([...WORDS, "unsaid"]).annotate({ description: "walk, ride, neither, or unsaid (his word taken back)." }),
      },
      scope: ({ records, as }) => ({ op: "location_history_counts", records: records.join(","), as }),
      run: ({ records, as }) =>
        Effect.gen(function* () {
          const named = [...new Set(records.map((record) => record.trim().toLowerCase()))];
          if (named.length === 0 || named.length > MOST_RECORDS) return yield* new ToolRefused({ message: `give from 1 to ${MOST_RECORDS} records` });
          const changes = yield* sayAndWrite(db, named, as === "unsaid" ? null : as);
          return yield* changesTold(db, yield* Clock.currentTimeMillis, changes);
        }).pipe(refusing),
    }),
    ...stopTools(db),
  ];
}
