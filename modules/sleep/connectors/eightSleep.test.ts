// The eight-sleep connector: a made-up Codex (a process of its own, so what is sent to it is what is tested) asked for
// a read, when the connector looks, what it says when a read fails, and what of an answer is a night, soon after he is up
// (the captain, 30 December 2026: "let's make it as soon as possible rather than waiting. And if ... we got out of bed and
// then got back in we should reconcile upon the next pause instead").

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { addDays, calendarDayOf, dayKey, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import { testingLifeArchive } from "life-archive/sdk/testing.ts";
import sleep from "../module.ts";
import { nights } from "../server/sleeps.ts";
import { codexReads, NOT_INSTALLED, NOT_SIGNED_IN, type Reads, RECONNECT } from "./eight-sleep/codex.ts";
import { type Cursor, eightSleepConnector, nextLook } from "./eight-sleep/read.ts";
import { readSessions } from "./eight-sleep/sessions.ts";

const EVERY = 2 * 3_600_000;
const DAY = "2026-03-10";
const at = (time: string, day = DAY) => wallClock(day, time);

/** A made-up session that woke on `date`: `hours` of light sleep after ten minutes awake, from 22:00 the evening before. */
const session = (date: string, hours = 7, extra: object = {}) => ({
  id: `seg_${date}`, date, startAt: new Date(at("22:00", addDays(date, -1))).toISOString(), incomplete: false, processing: false,
  stages: [{ stage: "awake", durationSeconds: 600 }, { stage: "light", durationSeconds: hours * 3600 }],
  snoring: { episodes: [{ intensity: "none", durationSeconds: 1200 }, { intensity: "light", durationSeconds: 300 }] },
  ...extra,
});

/** The made-up session of `date` still open, with `stages` so far, each in seconds, and `out` more with nobody in the bed. */
const open = (date: string, stages: Array<[string, number]>, out = 0, extra: object = {}) => {
  const night = { ...session(date), incomplete: true, stages: stages.map(([stage, durationSeconds]) => ({ stage, durationSeconds })), ...extra };
  return { ...night, endAt: new Date(Date.parse(night.startAt) + (stages.reduce((sum, [, seconds]) => sum + seconds, 0) + out) * 1000).toISOString() };
};

/** Answers what `sessions` gives for each read, keeping the windows asked for. */
function madeUpReads(sessions: () => unknown[] | Effect.Effect<never, any>) {
  const asked: string[] = [];
  const reads: Reads = (work) =>
    work((tool, { from, to }) =>
      Effect.suspend((): Effect.Effect<Record<string, unknown>, any> => {
        if (tool === "days") return Effect.succeed({ days: [] });
        asked.push(`${from} ${to}`);
        const found = sessions();
        return Array.isArray(found) ? Effect.succeed({ sessions: found }) : found;
      }),
    );
  return { reads, asked };
}

/** Writes a made-up `codex` at `file`, for its app-server: signed in as `account`, its tool answering `answer`; it asks something of its own first, and keeps every line it is sent in `log`. */
const writeCodex = (file: string, account: object | null, answer: object, log = `${file}.jsonl`) =>
  writeFile(file, `#!${process.execPath}
const { appendFileSync } = require("node:fs");
const { createInterface } = require("node:readline");
const say = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answers = { initialize: {}, "account/read": { account: ${JSON.stringify(account)} }, "config/read": { config: { mcp_servers: { notes: {} } } }, "thread/start": { thread: { id: "t1" } }, "mcpServer/tool/call": ${JSON.stringify(answer)} };
createInterface({ input: process.stdin }).on("line", (line) => {
  appendFileSync(${JSON.stringify(log)}, line + "\\n");
  const { id, method } = JSON.parse(line);
  if (method === "mcpServer/tool/call") say({ id: 99, method: "item/tool/requestApproval", params: {} });
  if (id !== undefined && method) say({ id, result: answers[method] });
});
`, { mode: 0o755 });

describe("a read through Codex", () => {
  /** `work` with the reads of a made-up `codex` (writeCodex), and what it was sent. */
  const codex = (account: object | null, answer: object, work: (asked: ReturnType<typeof codexReads>, sent: () => Promise<any[]>) => Effect.Effect<void, any>) =>
    Effect.gen(function* () {
      const folder = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "eight-sleep-codex-"))), (made) => Effect.promise(() => rm(made, { recursive: true, force: true })));
      const script = join(folder, "codex");
      const log = join(folder, "sent.jsonl");
      yield* Effect.promise(() => writeCodex(script, account, answer, log));
      yield* work(codexReads({ command: [script], workDir: join(folder, "work") }), async () => (await readFile(log, "utf8")).trim().split("\n").map((line) => JSON.parse(line)));
    }).pipe(Effect.scoped);
  const window = { from: "2026-03-01", to: DAY };

  it.live("calls the sleep tool alone, with the owner's own servers off, and approves nothing it is asked", () =>
    codex({ type: "chatgpt" }, { isError: false, structuredContent: { sessions: [] } }, (reads, sent) =>
      Effect.gen(function* () {
        expect(yield* reads((read) => read("sessions", window))).toEqual({ sessions: [] });
        const lines = yield* Effect.promise(sent);
        expect(lines.find(({ method }) => method === "thread/start").params).toMatchObject({ sandbox: "read-only", approvalPolicy: "never", config: { "mcp_servers.notes.enabled": false } });
        expect(lines.filter(({ method }) => method === "mcpServer/tool/call").map(({ params }) => params)).toEqual([{ server: "codex_apps", threadId: "t1", tool: "eight_sleep.get_sleep_sessions", arguments: window }]);
        expect(lines.filter(({ id }) => id === 99).every(({ error }) => error)).toBe(true);
      })));

  it.live("says which sign-in is to be made again, and anything else as a read that failed", () =>
    Effect.gen(function* () {
      const why = (account: object | null, answer: object) => {
        let said: unknown;
        return codex(account, answer, (reads) => Effect.flip(reads((read) => read("sessions", window))).pipe(Effect.map((error) => void (said = [error._tag, error.message])))).pipe(Effect.map(() => said));
      };
      expect(yield* why(null, {})).toEqual(["SignedOut", NOT_SIGNED_IN]);
      expect(yield* why({ type: "chatgpt" }, { isError: true, structuredContent: { error_code: "UNAUTHENTICATED" } })).toEqual(["SignedOut", RECONNECT]);
      expect(yield* why({ type: "chatgpt" }, { isError: true, content: [{ type: "text", text: "the window must be at most 31 days" }], structuredContent: { error_code: "INVALID_ARGUMENT" } })).toEqual(["ReadFailed", expect.stringContaining("at most 31 days")]);
      const missing = yield* Effect.flip(codexReads({ command: [join(tmpdir(), "no-such-codex")], workDir: tmpdir() })((read) => read("sessions", window)));
      expect(missing.message).toBe(NOT_INSTALLED);
    }));
});

describe("when it looks", () => {
  const said = (now: number, last: Partial<Cursor> | null, tried: number | null = null) => {
    const next = nextLook(now, last && { through: DAY, readAt: now, got: null, ...last }, tried, EVERY);
    return `${dayKey(next)} ${timeOfDay(next)}`;
  };

  it("looks every two hours with no session open, every ten minutes once a night may be over, and every half hour once he is up", () => {
    const since = at("03:00");
    expect(said(at("23:30"), null)).toBe(`${DAY} 23:30`);
    expect(said(at("23:30"), {})).toBe("2026-03-11 01:30");
    // In bed: not before three hours of it, a night's least, but never later than with none open.
    expect(said(at("03:20"), { open: { since, upAt: null } })).toBe(`${DAY} 05:20`);
    expect(said(at("05:20"), { open: { since, upAt: null } })).toBe(`${DAY} 06:00`);
    expect(said(at("11:00"), { open: { since, upAt: null } })).toBe(`${DAY} 11:10`);
    expect(said(at("11:10"), { open: { since, upAt: at("10:58") } })).toBe(`${DAY} 11:40`);
    // A session the tracker never closed is followed no more.
    expect(said(at("21:30"), { open: { since, upAt: null } })).toBe(`${DAY} 23:30`);
    // A read that failed waits as one that found nothing new does; a Mac asleep past the time looks at once.
    expect(said(at("11:10"), { readAt: at("11:00"), open: { since, upAt: null } }, at("11:10"))).toBe(`${DAY} 11:20`);
    expect(said(at("15:20"), { readAt: at("09:00") })).toBe(`${DAY} 15:20`);
  });

  /** The connector running from `cursor` at `time`, each look answered by the next of `answers`: what it wrote, what was asked. */
  const run = (time: number, cursor: Cursor, answers: Array<unknown[] | Effect.Effect<never, any>>, work: (events: any[], asked: string[]) => Effect.Effect<void>) =>
    Effect.gen(function* () {
      yield* TestClock.setTime(time);
      const { reads, asked } = madeUpReads(() => (answers.length > 1 ? answers.shift()! : answers[0]!));
      const events: any[] = [];
      const running = yield* Effect.forkChild(eightSleepConnector(reads).sync!({ sources: [], mediaDir: "/", config: {}, cursor, onCommand: () => {}, emit: async (event) => void events.push(event) }));
      yield* work(events, asked);
      yield* Fiber.interrupt(running);
    });

  it.effect("goes on after a read that failed, and asks again from before the last day it read", () =>
    run(at("09:00"), { through: "2026-03-09", readAt: at("09:00", "2026-03-09"), got: "2026-03-09" },
      [Effect.fail({ _tag: "SignedOut", message: RECONNECT }), Effect.fail({ _tag: "ReadFailed", message: "made up" }), [session(DAY)]], (events, asked) =>
        Effect.gen(function* () {
          yield* TestClock.adjust("119 minutes");
          expect(asked).toHaveLength(1);
          yield* TestClock.adjust("121 minutes");
          expect(events.filter(({ kind }) => kind === "state").map(({ state }) => state)).toEqual(["connected", "logged-out", "error", "connected"]);
          expect(events.filter(({ kind }) => kind === "sleep_night")).toHaveLength(1);
          expect(events.at(-2)).toMatchObject({ kind: "checkpoint", cursor: { through: DAY, got: DAY } });
          expect(asked).toEqual([`2026-03-06 ${DAY}`, `2026-03-06 ${DAY}`, `2026-03-06 ${DAY}`]);
        })));

  it.effect("brings a night in once he is up, leaves it while he is back in bed, and brings it whole at the first look after", () => {
    // In bed from 22:00 to 05:10, back at 06:00 in the same session until 08:10.
    const asleep = open(DAY, [["awake", 600], ["light", 6 * 3600 + 3000]]);
    const up = open(DAY, [["awake", 600], ["light", 7 * 3600]], 900);
    const back = open(DAY, [["awake", 600], ["light", 7 * 3600], ["out", 3000], ["light", 1500]]);
    const upAgain = open(DAY, [["awake", 600], ["light", 7 * 3600], ["out", 3000], ["light", 7800]], 900);
    return run(at("05:05"), { through: DAY, readAt: at("05:00"), got: "2026-03-09", open: { since: at("22:00", "2026-03-09"), upAt: null } }, [asleep, up, back, upAgain].map((session) => [session]), (events, asked) =>
      Effect.gen(function* () {
        const ups = () => events.filter(({ kind }) => kind === "sleep_night").map(({ upAt }) => timeOfDay(upAt));
        yield* TestClock.adjust("10 minutes");
        expect([asked.length, ups()]).toEqual([1, []]);
        yield* TestClock.adjust("10 minutes");
        expect([asked.length, ups()]).toEqual([2, ["05:10"]]);
        // Up: the next look is half an hour on, and finds him back in bed.
        yield* TestClock.adjust("30 minutes");
        expect([asked.length, ups()]).toEqual([3, ["05:10"]]);
        yield* TestClock.adjust("10 minutes");
        expect([asked.length, ups()]).toEqual([4, ["05:10", "08:10"]]);
        expect(events.at(-1).detail).toContain("up at 08:10 and Eight Sleep not done with it");
        // The same night again writes its checkpoint alone.
        yield* TestClock.adjust("30 minutes");
        expect([asked.length, ups()]).toEqual([5, ["05:10", "08:10"]]);
      }));
  });
});

describe("what it answers", () => {
  it("is a night read as the export's is, with its own key, its day's figures, the heart rate and HRV as the tracker's own, and no file", () => {
    const { nights, daysIn } = readSessions([session(DAY)], [{ mainSessionId: `seg_${DAY}`, biometrics: { heartRate: { current: 51 }, hrv: { current: 41.26 }, respiratoryRate: { current: 12.4 } } }], at("12:00"));
    const start = at("22:00", "2026-03-09");
    expect(nights).toEqual([expect.objectContaining({ id: `seg_${DAY}`, at: start, bedAt: start, asleepAt: start + 600_000, wokeAt: start + 600_000 + 7 * 3_600_000, vitals: { breathingRate: 12.4, nightlyHeartRate: 51, nightlyHrv: 41.3, snoringSeconds: 300 } })]);
    expect(nights[0]).not.toHaveProperty("file");
    expect([...daysIn]).toEqual([DAY]);
  });

  it("leaves a session he is in bed in for a later read, and the day is not in while there is one, nor with a nap alone", () => {
    const sessions = [session(DAY), open(DAY, [["light", 7200]], 540, { id: "seg_2", startAt: new Date(at("06:00")).toISOString() }), session("2026-03-09", 1), { ...session("2026-03-08"), startAt: "then" }];
    const read = readSessions(sessions, [], at("08:20"));
    expect(read).toMatchObject({ pending: 1, unread: 1, open: { since: at("22:00", "2026-03-09"), upAt: null } });
    expect(read.nights.map(({ id }) => id)).toEqual(["seg_2026-03-09", `seg_${DAY}`]);
    expect([...read.daysIn]).toEqual([]);
    // Nothing read from the bed for half an hour, he is up from it, however little of the bed empty was read.
    expect(readSessions(sessions, [], at("08:39"))).toMatchObject({ pending: 0, open: { upAt: at("08:00") } });
  });

  it("joins the sleep he went back to into the night a read already brought, one row on the calendar, its day closed again", async () => {
    const root = await mkdtemp(join(tmpdir(), "life-archive-eight-sleep-back-"));
    const path = process.env.PATH;
    const life = await testingLifeArchive(root, sleep);
    try {
      await mkdir(join(root, "connectors"), { recursive: true });
      await writeFile(join(root, "connectors", "eight-sleep.json"), JSON.stringify({ enabled: true }));
      process.env.PATH = `${root}:${path}`;
      const today = addDays(dayKey(Date.now()), -1);
      const evening = addDays(today, -1);
      const read = async (...sessions: object[]) => {
        await writeCodex(join(root, "codex"), { type: "chatgpt" }, { structuredContent: { sessions, days: [] } });
        await life.archive.importHistory("eight-sleep", "https://chatgpt.com/");
      };
      const kept = () => ({
        nights: nights(life.module.db!).map(({ bedAt, asleepAt, upAt, sleep: slept, nap }) => [timeOfDay(bedAt!), timeOfDay(asleepAt!), timeOfDay(upAt!), slept / 60, nap]),
        rows: life.archive.calendarDb.prepare("SELECT count(*) AS n FROM event WHERE module = 'sleep'").get(),
        fifty: calendarDayOf(wallClock(today, "06:50")),
        refile: life.archive.calendarDb.prepare("SELECT day FROM day_refile").all(),
      });
      // Up all night, in bed at 06:55, asleep 07:00 to 09:30: a nap so far, so the day before still closes at 06:00.
      const first = open(today, [["awake", 300], ["light", 9000], ["awake", 300]], 900, { startAt: new Date(wallClock(today, "06:55")).toISOString() });
      await read(first);
      expect(kept()).toEqual({ nights: [["06:55", "07:00", "09:35", 150, true]], rows: { n: 1 }, fifty: today, refile: [] });
      // Back in bed 45 minutes later, in a session of its own, until 14:20: one night, so 06:50 is the evening's.
      const second = open(today, [["light", 14400]], 900, { id: "seg_back", startAt: new Date(wallClock(today, "10:20")).toISOString() });
      await read({ ...first, incomplete: false }, second);
      expect(kept()).toEqual({ nights: [["06:55", "07:00", "14:20", 390, false]], rows: { n: 1 }, fifty: evening, refile: [{ day: evening }] });
      expect(life.archive.calendar.drift()).toEqual([]);
    } finally {
      process.env.PATH = path;
      life.close();
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});
