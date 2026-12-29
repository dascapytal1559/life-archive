// The sleep module's tool at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   sleep_nights   facts  the nights a sleep tracker recorded (sleeps.ts: a night he went back to bed in within two
//                         hours one night, and naps marked), over a range of days: each night's rituals day, whether it
//                         is a nap, when he went to bed, fell asleep, woke and got out of bed (ISO, the archive's zone;
//                         asleep and woke the main sleep's, a short doze cut off from it left out),
//                         how long asleep and in each stage, its score when it has one, and its vitals; newest first
//
// The nights are open (privacy.ts), so the read is facts, open to every key, and answers the values.

import type { DatabaseSync } from "node:sqlite";
import { addDays, Clock, dayKey, defineTool, Effect, isoAt, Schema, ToolRefused, type ModuleAgents } from "life-archive/sdk/server.ts";
import type { SleepNight } from "../wire.ts";
import { nights } from "./sleeps.ts";

const NIGHTS_DEFAULT_DAYS = 14;
const NIGHTS_MAX = 400;

const DayText = (what: string) => Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: `${what}, YYYY-MM-DD: a night's day is the evening he went to bed: the Events calendar's day, which closes at its morning's night (at 06:00 while none is in, or when he fell asleep if he was still up then).` });

/** A night as the tool answers it: its times in the archive's zone, its lengths in minutes. */
const told = (n: SleepNight) => {
  const at = (ms: number | null) => (ms === null ? null : isoAt(ms));
  const minutes = (seconds: number) => Math.round(seconds / 60);
  return {
    day: n.day,
    nap: n.nap,
    source: n.origin,
    wentToBed: at(n.bedAt),
    fellAsleep: at(n.asleepAt),
    woke: at(n.wokeAt),
    gotUp: at(n.upAt),
    session: { from: isoAt(n.at), to: isoAt(n.endAt) },
    minutes: { asleep: minutes(n.sleep), light: minutes(n.light), deep: minutes(n.deep), rem: minutes(n.rem), awakeInBed: minutes(n.awake), outOfBed: minutes(n.out) },
    score: n.score,
    heartRate: n.heartRate,
    hrvRmssdMs: n.rmssd,
    trackerHrvMs: n.hrv,
    nightlyHeartRate: n.nightlyHeartRate,
    nightlyHrvMs: n.nightlyHrv,
    breathsPerMinute: n.breathingRate,
    roomCelsius: n.roomCelsius,
    bedCelsius: n.bedCelsius,
    tossTurns: n.tossTurns,
    snoringMinutes: n.snoring === null ? null : minutes(n.snoring),
  };
};

/** The module's tools, over its database `db`. */
export function sleepAgents(db: DatabaseSync): ModuleAgents {
  return {
    about: "The owner's nights in bed, from his Eight Sleep: when he went to bed, fell asleep, woke and got up, the stages, heart rate and HRV, as the Sleep page shows them. Read them with `sleep_nights`.",
    tools: [
      defineTool({
        name: "sleep_nights",
        title: "Read the nights in bed",
        description: `The nights the owner's sleep tracker (Eight Sleep) recorded, newest first, over the days \`from\` to \`to\` (the last ${NIGHTS_DEFAULT_DAYS} days when neither is given). Each has its \`day\` (the evening he went to bed: a night's day runs 06:00 to 06:00), whether it is a \`nap\` (under three hours asleep: not a night, so left out of any count or average of nights), when he \`wentToBed\`, \`fellAsleep\`, \`woke\` and \`gotUp\` (ISO times with the archive's offset; null when the tracker saw none), its \`minutes\` asleep, in light, deep and REM sleep, awake in bed and out of bed in the night, its \`score\` (null: the export gave none), its \`heartRate\` (average, lowest, highest, bpm), its HRV as RMSSD (\`hrvRmssdMs\`, the usual figure; \`trackerHrvMs\` is the median of the tracker's own hrv signal, a larger measure its export does not explain), breathing rate, the room's and bed's temperature, tosses and turns and minutes of snoring. The latest nights may be read from the tracker's connector, which gives the tracker's own one figure for each of the night's heart rate and HRV (\`nightlyHeartRate\`, bpm, and \`nightlyHrvMs\`: near the lowest heart rate and RMSSD but neither, so never average or compare them with \`heartRate\` or \`hrvRmssdMs\`; null on a night from an export) and no score, \`heartRate\`, RMSSD, temperatures or tosses and turns (each null) until an export brings them, and may put him in bed later than he was, by an hour and more. The tracker starts a session each time he lies down: sessions he was out of bed less than two hours between are one night here (its \`session\` from the first's start to the last's end, the time between them counted in \`minutes.outOfBed\`). A doze of ten minutes or less at either end of a night, parted from the rest of it by half an hour or more out of bed, sets neither \`fellAsleep\` nor \`woke\`, which are the main sleep's; its minutes count in \`minutes.asleep\`.`,
        access: "facts",
        input: {
          from: Schema.optionalKey(DayText("The first day")),
          to: Schema.optionalKey(DayText("The last day")),
        },
        run: (input) =>
          Effect.gen(function* () {
            const today = dayKey(yield* Clock.currentTimeMillis);
            const from = input.from ?? (input.to === undefined ? addDays(today, -NIGHTS_DEFAULT_DAYS) : null);
            const to = input.to ?? null;
            if (from !== null && to !== null && to < from) return yield* new ToolRefused({ message: `to (${to}) is before from (${from})` });
            const found = nights(db, { from, to });
            return {
              found: found.length,
              nights: found.slice(0, NIGHTS_MAX).map(told),
              ...(found.length > NIGHTS_MAX ? { more: `${found.length - NIGHTS_MAX} more: narrow with from and to` } : {}),
            };
          }),
      }),
    ],
  };
}
