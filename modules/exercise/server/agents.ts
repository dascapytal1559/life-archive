// The exercise module's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/), both facts:
//
//   exercise_activities  the activities over a range of days, one each however many sources have it, as the Fitness
//                        page's feed lists them (http.ts's summaryOf): when, the sport, how far and long, what recorded
//                        it, its minutes in zone 2, when cannabis was logged on a walk (cannabis.ts), his note on it (the
//                        Workouts table's Note) and his words for it in Rituals: his own writing, open to public and held
//                        back, which any key reads directly (the privacy policy); never a heart rate or a route, which are
//                        a page's to draw, not a list's
//   exercise_pillars     a week's five pillars, as the Fitness page's Bryan Johnson tab counts them (viewer/pillars.ts, the same
//                        arithmetic): gym sessions, minutes in zone 2 and in zones 4 and 5, the days stretched and the
//                        days with a single-legged exercise, each against its weekly target (a count of days read from
//                        his Rituals logs' exercise names, never the words themselves)
//
// Minutes in a zone are counted from the trusted heart rate, but are a count of minutes, not a heart rate: they are
// facts here, as they are on the Bryan Johnson tab.

import { addDays, calendarDayAt, calendarDayOf, Clock, defineTool, Effect, Schema, ToolRefused, type ModuleAgents, type ModuleStore } from "life-archive/sdk/server.ts";
import { noteOf } from "./corrections.ts";
import { PILLARS, pillarWeeks, readingText, targetsOf, valueOf, targetOf } from "../viewer/pillars.ts";
import { weekOf } from "../viewer/format.ts";
import { pillarsAnswer, summaryOf } from "./http.ts";
import { ExerciseReads } from "./service.ts";

const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));

/** The archive's day (06:00 to 06:00) an activity began on, from its start as the feed has it: `YYYY-MM-DDTHH:MM`, or a day alone for one with no time. */
export const startDay = (start: string): string => (start.length > 10 ? calendarDayAt(start.slice(0, 10), start.slice(11, 16)) : start);

/** The most activities one call answers. */
const MOST = 200;

/** A number to a tenth. */
const tenths = (n: number) => Math.round(n * 10) / 10;

/** `f` of `n`, or null for none. */
const orNull = (n: number | null, f: (n: number) => number) => (n === null ? null : f(n));

/** The exercise module's tools, for the archive kept at `folder`, its notes in `db`. */
export function exerciseAgents({ folder, db }: ModuleStore): ModuleAgents<ExerciseReads> {
  return {
    about:
      "The owner's workouts from every source (Polar, runs transcribed by hand, workouts logged in Rituals), one activity each, as the Fitness page lists them, and Bryan Johnson's five pillars of exercise week by week, as its Bryan Johnson tab counts them.",
    tools: [
      defineTool({
        name: "exercise_activities",
        title: "Workouts over a range of days",
        description:
          "Every activity whose start falls in [from, to] (days, YYYY-MM-DD, the archive's, 06:00 to 06:00: a run begun at 00:30 is the evening before's; the last 7 days to today when left out), newest first: when it started, the sport, distance, elapsed and moving time, what recorded it, the sources that have it, the Rituals category it was logged under, its minutes in zone 2, for a walk with cannabis logged up to 4 hours before it or during it, when that was (`cannabisLoggedAt`, null otherwise: its zone 2 minutes count, but its heart rate is raised, so leave it out of anything that works out heart rate from pace), his `note` on it (the Workouts table's Note; null for none) and, for one logged in Rituals, its title there and his words of it (`ritualsTitle`, `ritualsWords`: the sets, a duration, the zone). His notes and words are his own writing: read them to answer him, and keep them out of anything public. No heart rate or route.",
        access: "facts",
        input: { from: Schema.optionalKey(Day), to: Schema.optionalKey(Day) },
        run: ({ from, to }) =>
          Effect.gen(function* () {
            const today = calendarDayOf(yield* Clock.currentTimeMillis);
            const last = to ?? today;
            const first = from ?? addDays(last, -6);
            if (first > last) return yield* new ToolRefused({ message: `from (${first}) is after to (${last})` });
            const built = yield* (yield* ExerciseReads).activities;
            // His note is on every copy of an activity alike (corrections.ts), so the first copy in the index says it.
            const noteOfBuilt = (b: (typeof built)[number]): string | null => {
              const event = b.copies.find((c) => c.event !== null)?.event;
              return event ? noteOf(db, event.origin, event.nativeId) : null;
            };
            const inRange = built.map((b) => ({ ...summaryOf(b.detail), note: noteOfBuilt(b) })).filter((a) => startDay(a.start) >= first && startDay(a.start) <= last);
            return {
              from: first,
              to: last,
              count: inRange.length,
              ...(inRange.length > MOST ? { shown: MOST } : {}),
              activities: inRange.slice(0, MOST).map((a) => ({
                id: a.id,
                start: a.start,
                sport: a.sport,
                family: a.family,
                distanceKm: orNull(a.distanceM, (m) => Math.round(m / 10) / 100),
                elapsedMinutes: orNull(a.elapsedS, (s) => Math.round(s / 60)),
                movingMinutes: orNull(a.movingS, (s) => Math.round(s / 60)),
                recorder: a.recorder,
                source: a.source,
                alsoIn: a.alsoIn,
                ritualsCategory: a.logged?.type ?? null,
                ritualsTitle: a.logged?.title ?? null,
                ritualsWords: a.logged?.details ?? null,
                note: a.note,
                zone2Minutes: orNull(a.zone2?.minutes ?? null, tenths),
                cannabisLoggedAt: a.cannabisAt,
              })),
            };
          }),
      }),
      defineTool({
        name: "exercise_pillars",
        title: "A week's five pillars",
        description:
          "The five pillars of exercise for the Monday-to-Sunday week holding `week` (this week when left out), as the Fitness page's Bryan Johnson tab counts them: Strength Training (gym sessions), Low Intensity Cardio (minutes in zone 2), High Intensity Cardio (minutes in zones 4 and 5), Mobility & Flexibility (days the Rituals habit exercise.json's mobilityHabit names was done; a ritual day left unanswered counts as not done) and Balance (days with a single-legged exercise logged in Rituals; planks do not count), each with its value, its weekly target and how it is measured.",
        access: "facts",
        input: {
          week: Schema.optionalKey(Day.annotate({ description: "Any day of the week, YYYY-MM-DD." })),
        },
        run: ({ week }) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const { today, targets, habits, mobilityWhy } = yield* pillarsAnswer(folder, now);
            const monday = weekOf(week ?? today);
            if (monday > today) return yield* new ToolRefused({ message: `the week of ${monday} has not begun yet` });
            const built = yield* (yield* ExerciseReads).activities;
            const weeks = pillarWeeks(built.map((b) => summaryOf(b.detail)), habits, today);
            const period = weeks.find((w) => w.from === monday);
            if (!period) return { week: { from: monday, to: addDays(monday, 6) }, counted: false, why: "nothing to count that week: it is before the first workout or ritual day the archive has" };
            const set = targetsOf(targets);
            return {
              week: { from: period.from, to: period.to, isoWeek: period.week, current: period.current },
              ritualsOn: habits !== null,
              pillars: PILLARS.map((p) => ({
                pillar: p.name,
                value: orNull(valueOf(period, p.key), tenths),
                target: targetOf(set, p.key),
                unit: p.unit,
                reading: (({ value, of }) => (value === null ? of : `${value} ${of}`))(readingText(period, p.key, set)),
                how: p.how,
                ...(p.key === "mob" && mobilityWhy !== null ? { why: mobilityWhy } : {}),
              })),
            };
          }),
      }),
    ],
  };
}
