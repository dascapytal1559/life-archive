// What he was doing while the tracker had him asleep: the third part of the recommended option A of the call on how the
// Sleep page reads a night ("flag nights his own activity falls inside sleep"). The tracker scores him lying still on his
// phone as asleep, and would score anyone else on his side of the bed as him, so a night he was typing in is one
// whose times are to be doubted. It is flagged and no more: its times, the averages, the calendar and the agents'
// answer stay the tracker's.
//
// His own activity is what only he can have done, at a time a machine kept:
//   message  a chat message he sent (friend map's SentMessages: when, and nothing else of it);
//   prompt   a prompt he typed to an LLM (ai-usage's `llm_prompt` rows he wrote himself). Never a session's span: an
//            agent works on through the night by itself;
//   workout  a workout with a start and an end (exercise's rows). One logged in Rituals with no time stands at its
//            day's midnight, inside many a night, and is left out.
// Each is read as it stands: with its module off, its kind flags nothing.
//
// It counts only more than EDGE_SECONDS from either edge of a stretch asleep, since the tracker sees him wake some
// minutes late and a message in those minutes says nothing of the night.

import { Effect, Option, type CalendarRow, type ModuleLive } from "life-archive/sdk/server.ts";
import { SentMessages } from "../services.ts";
import { ACTIVITY_KINDS, type ActivityInSleep, type ActivityKind, type SleepNight } from "../wire.ts";

/** How far inside a stretch asleep his activity is before it speaks against it. Ten minutes. */
export const EDGE_SECONDS = 10 * 60;

/** A stretch of time, ms. */
export interface Stretch {
  from: number;
  to: number;
}

/** One thing he did: a message or a prompt at its instant (`from` and `to` alike), a workout from its start to its end. */
export interface Activity extends Stretch {
  kind: ActivityKind;
}

const instant = (kind: ActivityKind, at: number): Activity => ({ kind, from: at, to: at });

/** The workouts of `rows` with a start and an end, in order, those that overlap one: a workout two devices kept is a row of each. */
function workoutsOf(rows: readonly CalendarRow[]): Activity[] {
  const workouts: Activity[] = [];
  for (const { at, atEnd } of rows.toSorted((a, b) => a.at - b.at)) {
    if (atEnd === null || atEnd <= at) continue;
    const last = workouts.at(-1);
    if (last !== undefined && at < last.to) last.to = Math.max(last.to, atEnd);
    else workouts.push({ kind: "workout", from: at, to: atEnd });
  }
  return workouts;
}

/** What he did in bed on each of `nights`, by the night's id: those with something alone. */
export const activityInBed = (calendar: Pick<ModuleLive["calendar"], "rowsBetween">, nights: readonly SleepNight[]): Effect.Effect<Map<number, Activity[]>> =>
  Effect.gen(function* () {
    const inBed = nights.flatMap(({ id, bedAt, upAt }) => (bedAt === null || upAt === null ? [] : [{ id, from: bedAt, to: upAt }])).toSorted((a, b) => a.from - b.from);
    const found = new Map<number, Activity[]>();
    if (inBed.length === 0) return found;
    const messages = yield* Effect.serviceOption(SentMessages);
    const sent = Option.isSome(messages) ? yield* messages.value.within(inBed.map(({ from, to }) => ({ from, to }))) : [];
    // One read over every night: the calendar's index serves a span's end alone, so a read a night would go through every row before it each time.
    const rows = calendar.rowsBetween(inBed[0].from, inBed.at(-1)!.to, ["llm_prompt", "workout"]).filter((row) => row.self);
    const did = [
      ...sent.map((at) => instant("message", at)),
      ...rows.filter((row) => row.kind === "llm_prompt").map((row) => instant("prompt", row.at)),
      ...workoutsOf(rows.filter((row) => row.kind === "workout")),
    ].toSorted((a, b) => a.to - b.to);
    // No two nights overlap (sleeps.ts), so one pass over both, each in order, finds the night each thing is in.
    let night = 0;
    for (const one of did) {
      while (night + 1 < inBed.length && inBed[night + 1].from < one.to) night++;
      const { id, from, to } = inBed[night];
      if (one.to < from || one.from > to) continue;
      const others = found.get(id);
      if (others) others.push(one);
      else found.set(id, [one]);
    }
    return found;
  });

/** What of `did` fell inside `asleep`, a night's stretches asleep, more than EDGE_SECONDS from their edges: a kind each, its times in order. */
export function activityInSleep(night: number, asleep: readonly Stretch[], did: readonly Activity[]): ActivityInSleep[] {
  const edge = EDGE_SECONDS * 1000;
  // A stretch of twice the edge or less has no such inside, and a workout longer than it would otherwise pass both comparisons.
  const insides = asleep.map(({ from, to }) => ({ from: from + edge, to: to - edge })).filter(({ from, to }) => from < to);
  const inside = did.filter((one) => insides.some(({ from, to }) => one.to > from && one.from < to));
  return ACTIVITY_KINDS.flatMap((kind) => {
    const times = inside.filter((one) => one.kind === kind).map(({ from, to }): [number, number] => [from, to]);
    return times.length === 0 ? [] : [{ night, kind, times }];
  });
}
