// The eight-sleep connector: his latest nights from Eight Sleep's connector in ChatGPT (codex.ts), so last night is on
// the Sleep page without an export being asked for. It gives less than the export (sessions.ts), whose copy of a night
// takes its place (../../server/nights.ts).
//
// Live, in the server, it follows the session Eight Sleep has open (nextLook): every two hours (its settings'
// pollEveryHours) while there is none, every IN_BED_MS from NIGHT_MS after he lay down until he is up, then every
// SETTLING_MS until Eight Sleep closes the session. Eight Sleep keeps one open for some two and a half to three hours
// after he gets up, in case he comes back, but gives its stages all along, so a night is taken as soon as he has left the
// bed (sessions.ts) and read again as it changes: one he went back to bed in stays as it was read until he is up again,
// and that read brings it whole. A sign of his own (a prompt, a message, a workout) is no better a clock: on 20 nights
// compared he typed as many prompts in bed before getting up as after, and most first ones after came over an hour later.
//
// The first run reads FIRST_DAYS back. Each window's nights end in a checkpoint, so one cut short is read again and
// nothing is lost; a read that finds what the last one did writes its checkpoint alone. A read that fails is tried again
// at the next look: a sign-in to be made again is `logged-out`, anything else `error`.
//
// `npm run archive -- import eight-sleep` reads the last FIRST_DAYS by hand.

import { Clock, Effect } from "effect";
import { connectorError, whole, type Connector, type ConnectorEvent } from "life-archive/sdk/connector.ts";
import { addDays, dayKey, sleepUntil, timeOfDay } from "life-archive/sdk/server.ts";
import type { SleepEvent } from "../../events.ts";
import { NAP_SECONDS } from "../../wire.ts";
import { codexReads, ReadFailed, type Reads, type SignedOut, type Window } from "./codex.ts";
import { manifest } from "./manifest.ts";
import { type OpenSession, readSessions, type ReadSessions } from "./sessions.ts";

/** How soon after he lay down he may be up from a night: a nap's most (../../wire.ts's NAP_SECONDS). */
export const NIGHT_MS = NAP_SECONDS * 1000;
/** Between looks once a night may be over, and between looks at one he is up from until Eight Sleep closes it. */
export const IN_BED_MS = 10 * 60_000;
export const SETTLING_MS = 30 * 60_000;
/** A session open longer than this is one the tracker never closed, and is followed no more. */
export const OPEN_MOST_MS = 18 * 3_600_000;
/** How far back the first read goes. */
export const FIRST_DAYS = 30;
/** How far before the last day read a read begins, for a night the bed synced late or Eight Sleep worked out again. */
const OVERLAP_DAYS = 3;
/** The most days asked for at once. The connector takes 31, but leaves out the oldest sessions of a long answer. */
export const WINDOW_DAYS = 14;

export const TALLIES = { unread: "eight-sleep-sessions-not-read", pending: "eight-sleep-sessions-not-over-yet" } as const;

export interface Cursor {
  /** The last day read to, when, and the latest day whose sleep is in whole. */
  through: string;
  readAt: number;
  got: string | null;
  /** The session still open at that read; none in a cursor of before it was kept. */
  open?: OpenSession | null;
}

/** When to look next, at or after `now`, the last read being `cursor`'s and the last try (a failed one too) at `triedAt`; `every` while no session is open. */
export function nextLook(now: number, cursor: Cursor | null, triedAt: number | null, every: number): number {
  const last = Math.max(cursor?.readAt ?? 0, triedAt ?? 0);
  if (last === 0) return now;
  const open = cursor?.open;
  let at = last + every;
  if (open && now - open.since < OPEN_MOST_MS) at = Math.min(at, open.upAt === null ? Math.max(last + IN_BED_MS, open.since + NIGHT_MS) : last + SETTLING_MS);
  return Math.max(now, at);
}

/** The days from `from` to `to`, in windows the connector answers whole, oldest first. */
export function windows(from: string, to: string): Window[] {
  const found: Window[] = [];
  for (let start = from; start <= to; start = addDays(start, WINDOW_DAYS)) {
    const end = addDays(start, WINDOW_DAYS - 1);
    found.push({ from: start, to: end < to ? end : to });
  }
  return found;
}

const listOf = (answer: Record<string, unknown>, name: string) =>
  Array.isArray(answer[name]) ? Effect.succeed(answer[name] as unknown[]) : Effect.fail(new ReadFailed({ message: `Eight Sleep's connector answered with no ${name}` }));

/** The nights of `window`. */
const readWindow = (reads: Reads, window: Window, now: number): Effect.Effect<ReadSessions, SignedOut | ReadFailed> =>
  reads((read) =>
    Effect.gen(function* () {
      const answer = yield* read("sessions", window);
      if (answer.truncated) return yield* new ReadFailed({ message: `Eight Sleep's connector left sessions out of ${window.from} to ${window.to}` });
      const sessions = yield* listOf(answer, "sessions");
      return readSessions(sessions, yield* listOf(yield* read("days", window), "days"), now);
    }),
  );

const eventsOf = ({ nights, unread, pending }: ReadSessions): ConnectorEvent<SleepEvent>[] => [
  ...nights,
  ...(unread > 0 ? [{ kind: "tally" as const, name: TALLIES.unread, count: unread }] : []),
  ...(pending > 0 ? [{ kind: "tally" as const, name: TALLIES.pending, count: pending }] : []),
];

/** The connector, its reads through `reads` (Codex, unless a test gives others). */
export const eightSleepConnector = (reads: Reads = codexReads()): Connector<SleepEvent> => ({
  manifest,

  history: ({ emit }) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const today = dayKey(now);
      for (const window of windows(addDays(today, -FIRST_DAYS), today)) {
        const read = yield* readWindow(reads, window, now);
        yield* whole(async () => {
          for (const event of eventsOf(read)) await emit(event);
        });
      }
    }).pipe(Effect.mapError(connectorError)),

  sync: ({ config, emit, cursor }) =>
    Effect.gen(function* () {
      const hours = config.pollEveryHours;
      const every = typeof hours === "number" && hours > 0 ? hours * 3_600_000 : (manifest.cadence as { everyMs: number }).everyMs;
      let last = (cursor as Cursor | null) ?? null;
      let triedAt: number | null = null;
      let said: string | null = null;
      let wrote: string | null = null;
      const say = (state: "connected" | "logged-out" | "error", detail: string) =>
        Effect.suspend(() => {
          if (said === `${state}: ${detail}`) return Effect.void;
          said = `${state}: ${detail}`;
          return whole(() => emit({ kind: "state", state, detail }));
        });
      const sayRead = ({ readAt, got, open }: Cursor) =>
        say(
          "connected",
          `last read ${dayKey(readAt)} ${timeOfDay(readAt)}, ${got ? `nights in to the morning of ${got}` : "no night in yet"}` +
            (open ? (open.upAt === null ? `, in bed since ${timeOfDay(open.since)}` : `, up at ${timeOfDay(open.upAt)} and Eight Sleep not done with it`) : ""),
        );
      // Started again after a read: what that read said still stands, and the next look may be two hours away.
      if (last) yield* sayRead(last);
      while (true) {
        yield* sleepUntil(nextLook(yield* Clock.currentTimeMillis, last, triedAt, every));
        const now = yield* Clock.currentTimeMillis;
        triedAt = now;
        const today = dayKey(now);
        const from = last ? addDays(last.through, -OVERLAP_DAYS) : addDays(today, -FIRST_DAYS);
        const pass = yield* Effect.result(
          Effect.forEach(windows(from, today), (window) =>
            Effect.gen(function* () {
              const read = yield* readWindow(reads, window, now);
              const got = [...read.daysIn, ...(last?.got ? [last.got] : [])].toSorted().at(-1) ?? null;
              const next: Cursor = { through: window.to, readAt: now, got, open: read.open };
              const events = eventsOf(read);
              const found = JSON.stringify(events);
              // Each batch with a night builds every night's calendar rows again, so the same nights are not written at every look.
              const changed = found !== wrote;
              // A window's nights and its checkpoint, whole, so the cursor never runs ahead of what was applied.
              yield* whole(async () => {
                if (changed) for (const event of events) await emit(event);
                await emit({ kind: "checkpoint", cursor: next });
              });
              last = next;
              wrote = found;
            }),
          ),
        );
        if (pass._tag === "Success") yield* sayRead(last!);
        else if (pass.failure._tag === "SignedOut") yield* say("logged-out", pass.failure.message);
        else if (pass.failure._tag === "ReadFailed") yield* say("error", pass.failure.message);
        // Not the connector's answer but the host gone: nothing is left to say it to.
        else return yield* pass.failure;
      }
    }),
});

export const eightSleep = eightSleepConnector();
