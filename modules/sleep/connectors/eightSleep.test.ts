// The eight-sleep connector: a made-up Codex (a process of its own, so what is sent to it is what is tested) asked for
// a read, when the connector looks, what it says when a read fails, and what of an answer is a night.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { addDays, dayKey, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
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

describe("a read through Codex", () => {
  /** A made-up `codex app-server`: signed in as `account`, its tool answering `answer`; it asks something of its own first, and keeps every line it is sent. */
  const codex = (account: object | null, answer: object, work: (asked: ReturnType<typeof codexReads>, sent: () => Promise<any[]>) => Effect.Effect<void, any>) =>
    Effect.gen(function* () {
      const folder = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "eight-sleep-codex-"))), (made) => Effect.promise(() => rm(made, { recursive: true, force: true })));
      const script = join(folder, "codex.mjs");
      const log = join(folder, "sent.jsonl");
      yield* Effect.promise(() => writeFile(script, `
        import { appendFileSync } from "node:fs";
        import { createInterface } from "node:readline";
        const say = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
        const answers = { initialize: {}, "account/read": { account: ${JSON.stringify(account)} }, "config/read": { config: { mcp_servers: { notes: {} } } }, "thread/start": { thread: { id: "t1" } }, "mcpServer/tool/call": ${JSON.stringify(answer)} };
        createInterface({ input: process.stdin }).on("line", (line) => {
          appendFileSync(${JSON.stringify(log)}, line + "\\n");
          const { id, method } = JSON.parse(line);
          if (method === "mcpServer/tool/call") say({ id: 99, method: "item/tool/requestApproval", params: {} });
          if (id !== undefined && method) say({ id, result: answers[method] });
        });`));
      yield* work(codexReads({ command: [process.execPath, script], workDir: join(folder, "work") }), async () => (await readFile(log, "utf8")).trim().split("\n").map((line) => JSON.parse(line)));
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
  const cursor = (readAt: number, got: string | null): Cursor => ({ through: dayKey(readAt), readAt, got });
  const said = (now: number, last: Cursor | null, tried: number | null = null) => {
    const next = nextLook(now, last, tried, EVERY);
    return `${dayKey(next)} ${timeOfDay(next)}`;
  };

  it("looks from nine, every two hours until last night is in, then not until the next morning", () => {
    expect(said(at("23:30"), null)).toBe(`${DAY} 23:30`);
    expect(said(at("07:00"), cursor(at("09:00", "2026-03-09"), "2026-03-09"))).toBe(`${DAY} 09:00`);
    expect(said(at("09:00"), cursor(at("09:00"), "2026-03-09"))).toBe(`${DAY} 11:00`);
    expect(said(at("09:00"), cursor(at("09:00"), DAY))).toBe("2026-03-11 09:00");
    expect(said(at("20:00"), cursor(at("20:00"), "2026-03-09"))).toBe("2026-03-11 09:00");
    // A read that failed waits as one that found nothing does; a Mac asleep past the time looks at once.
    expect(said(at("11:00"), cursor(at("09:00"), null), at("11:00"))).toBe(`${DAY} 13:00`);
    expect(said(at("15:20"), cursor(at("09:00", "2026-03-07"), "2026-03-07"))).toBe(`${DAY} 15:20`);
  });

  it.effect("goes on after a read that failed, and asks again from before the last day it read", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(at("09:00"));
      const answers: Array<unknown[] | Effect.Effect<never, any>> = [Effect.fail({ _tag: "SignedOut", message: RECONNECT }), Effect.fail({ _tag: "ReadFailed", message: "made up" }), [session(DAY)], [session("2026-03-11")]];
      const { reads, asked } = madeUpReads(() => answers.shift()!);
      const events: any[] = [];
      const cursor: Cursor = { through: "2026-03-09", readAt: at("09:00", "2026-03-09"), got: "2026-03-09" };
      const running = yield* Effect.forkChild(eightSleepConnector(reads).sync!({ sources: [], mediaDir: "/", config: {}, cursor, onCommand: () => {}, emit: async (event) => void events.push(event) }));
      const states = () => events.filter(({ kind }) => kind === "state").map(({ state }) => state);
      yield* TestClock.adjust("119 minutes");
      expect(asked).toHaveLength(1);
      yield* TestClock.adjust("1 minute");
      expect(asked).toHaveLength(2);
      yield* TestClock.adjust("2 hours");
      expect(states()).toEqual(["connected", "logged-out", "error", "connected"]);
      expect(events.filter(({ kind }) => kind === "sleep_night")).toHaveLength(1);
      expect(events.at(-2)).toMatchObject({ kind: "checkpoint", cursor: { through: DAY, got: DAY } });
      // Last night is in: nothing more is asked until the next morning.
      yield* TestClock.adjust("19 hours");
      expect(asked).toHaveLength(3);
      yield* TestClock.adjust("1 hour");
      expect(asked).toEqual([`2026-03-06 ${DAY}`, `2026-03-06 ${DAY}`, `2026-03-06 ${DAY}`, "2026-03-07 2026-03-11"]);
      yield* Fiber.interrupt(running);
    }));
});

describe("what it answers", () => {
  it("is a night read as the export's is, with its own key, its day's figures, the heart rate and HRV as the tracker's own, and no file", () => {
    const { nights, daysIn } = readSessions([session(DAY)], [{ mainSessionId: `seg_${DAY}`, biometrics: { heartRate: { current: 51 }, hrv: { current: 41.26 }, respiratoryRate: { current: 12.4 } } }]);
    const start = at("22:00", "2026-03-09");
    expect(nights).toEqual([expect.objectContaining({ id: `seg_${DAY}`, at: start, bedAt: start, asleepAt: start + 600_000, wokeAt: start + 600_000 + 7 * 3_600_000, vitals: { breathingRate: 12.4, nightlyHeartRate: 51, nightlyHrv: 41.3, snoringSeconds: 300 } })]);
    expect(nights[0]).not.toHaveProperty("file");
    expect([...daysIn]).toEqual([DAY]);
  });

  it("leaves a session not over yet for a later read, and the day is not in while one is, nor with a nap alone", () => {
    const pending = session(DAY, 2, { id: "seg_2", processing: true });
    const read = readSessions([session(DAY), pending, session("2026-03-09", 1), { ...session("2026-03-08"), startAt: "then" }], []);
    expect(read).toMatchObject({ pending: 1, unread: 1 });
    expect(read.nights.map(({ id }) => id)).toEqual([`seg_${DAY}`, "seg_2026-03-09"]);
    expect([...read.daysIn]).toEqual([]);
  });
});
