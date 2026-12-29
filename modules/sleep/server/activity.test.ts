// The flag on a night his own activity falls inside (activity.ts), as the Sleep page's route answers it: the third part
// of the recommended option A of the call on how the page reads a night ("flag nights his own activity falls inside
// sleep"). One made-up night with everything near it that is no sign he was awake (a message as he woke, an agent
// at work, an untimed workout), then the same with something that is. The calendar's rows and friend map's service are
// made-up ones of the shapes those modules give.

import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { Context, Effect, openModuleDatabase, wallClock, type CalendarRow } from "life-archive/sdk/server.ts";
import { readNight } from "../connectors/eight-sleep-export/night.ts";
import { SentMessages } from "../services.ts";
import { SLEEP_API, type SleepAnswer } from "../wire.ts";
import { SLEEP_DATABASE } from "./db.ts";
import { createSleepApi } from "./http.ts";
import { applySleep } from "./nights.ts";

const DAY = "2026-03-10";
const at = (time: string, day = "2026-03-11") => wallClock(day, time);

/** To bed at 23:00; a doze 23:05 to 23:20; asleep 23:30 to 03:00, awake to 03:30 (typing then says nothing), asleep to 07:00. */
const STAGES = [["awake", 5], ["light", 15], ["awake", 10], ["light", 120], ["deep", 90], ["awake", 30], ["rem", 60], ["light", 150], ["awake", 10], ["out", 5]] as const;

const row = (kind: string, from: number, to: number | null, self = true): CalendarRow => ({
  module: kind === "workout" ? "exercise" : "ai-usage", origin: "made-up", nativeId: `${kind}-${from}-${to}-${self}`, shape: "moment", kind, subkind: null,
  at: from, atEnd: to, day: DAY, self, direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
});

/** What the page is answered of the night's activity, with `rows` on the calendar and, when friend map is on, `sent` messages. */
async function flagged(rows: readonly CalendarRow[], sent?: readonly number[]) {
  const { db } = openModuleDatabase(":memory:", SLEEP_DATABASE);
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', 'eight-sleep-export', 'export', 'made up', 0, 0, 'ok')").run().lastInsertRowid);
  const session = { ts: at("23:00", DAY) / 1000, stages: STAGES.map(([stage, minutes]) => ({ stage, duration: minutes * 60 })), timeseries: {} };
  applySleep([readNight(session, "/archive/made-up.zip").night], db, { id: source, platform: "eight-sleep", kind: "export", seenAt: 0, folder: "/archive" });
  const calendar = { rowsBetween: (from: number, to: number, kinds?: readonly string[]) => rows.filter((r) => r.at < to && (r.at >= from || (r.atEnd ?? 0) > from) && (!kinds || kinds.includes(r.kind))) };
  const offered = sent === undefined ? undefined : Context.make(SentMessages, { within: (spans) => Effect.succeed(sent.filter((ms) => spans.some(({ from, to }) => ms >= from && ms < to))) });
  const server = createServer(createSleepApi(db, calendar, offered as Context.Context<never> | undefined));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const answer = (await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${SLEEP_API}`)).json()) as SleepAnswer;
    expect(answer.nights.map((night) => night.day)).toEqual([DAY]);
    return answer.activity.map(({ kind, times }) => [kind, times]);
  } finally {
    server.close();
    db.close();
  }
}

const NO_SIGN = [
  // Typed while the tracker had him awake, and nine minutes before it saw him wake.
  row("llm_prompt", at("03:10"), null),
  row("llm_prompt", at("06:51"), null),
  // An agent's own prompt, and a session that ran on through the night.
  row("llm_prompt", at("05:00"), null, false),
  row("llm_session", at("22:00", DAY), at("06:00")),
  // A workout over the whole doze, which is too short for any of it to be ten minutes from both its ends.
  row("workout", at("22:50", DAY), at("23:25", DAY)),
  // A workout logged with no time, at its day's midnight.
  row("workout", at("00:00"), null),
];

it("flags a night for the messages he sent, the prompts he typed and the workouts he did more than ten minutes inside its sleep, and nothing else", async () => {
  expect(await flagged(NO_SIGN, [at("23:35", DAY), at("02:55"), at("12:00")])).toEqual([]);
  const run = row("workout", at("05:20"), at("05:50"));
  // The run again, as a second device kept it: one workout.
  const again = row("workout", at("05:21"), at("05:52"));
  expect(await flagged([...NO_SIGN, row("llm_prompt", at("06:49"), null), run, again], [at("02:00"), at("02:49"), at("02:55")])).toEqual([
    ["message", [[at("02:00"), at("02:00")], [at("02:49"), at("02:49")]]],
    ["prompt", [[at("06:49"), at("06:49")]]],
    ["workout", [[at("05:20"), at("05:52")]]],
  ]);
});

it("still flags his prompts with friend map off, which has no messages to give", async () => {
  expect(await flagged([row("llm_prompt", at("01:00"), null)])).toEqual([["prompt", [[at("01:00"), at("01:00")]]]]);
});
