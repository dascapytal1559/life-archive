import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { Notifier, RunFailed } from "life-archive/sdk/server.ts";
import { duration, type Failure, type OutageOptions, recordOutcome } from "./outage.ts";
import { readState, writeState } from "./round.ts";

// 2026-10-21, midday in Melbourne; each run 15 minutes after the one before.
const NOW = Date.parse("2026-10-21T12:00:00+11:00");
const run = (n: number) => NOW + n * 15 * 60_000;
const BROWSER: Failure = { message: "the export browser did not start: no Chrome Beta at /made-up/Chrome Beta.app" };
const IMPORT: Failure = { message: "npm run archive -- import-status exited 1" };
const STATE = "platform-exports/.made-up-exports.json";
const JOB: OutageOptions["job"] = { stateFile: STATE, name: "this Mac's exports", status: "npm run module -- friend-map mac-exports status", id: "mac-exports" };

let dataDir: string;
beforeEach(async () => (dataDir = await mkdtemp(join(tmpdir(), "exports-outage-"))));
afterEach(() => rm(dataDir, { recursive: true, force: true }));

/** Infinitary's inbox and this Mac's notifications, both kept. */
function told() {
  const notes: Array<[string, string]> = [];
  const desktop: Array<[string, string]> = [];
  const layer = Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void notes.push([id, text])) });
  const options = (now: number, more: Partial<OutageOptions> = {}): OutageOptions => ({ dataDir, now, job: JOB, desktop: (title, text) => void desktop.push([title, text]), ...more });
  return { notes, desktop, layer, options };
}

describe("recordOutcome", () => {
  it.live("tells the captain once when the runs start failing and once when one works again, never in between", () =>
    Effect.gen(function* () {
      const { notes, desktop, layer, options } = told();
      // A run that works with nothing down: nothing said, nothing kept.
      expect(yield* recordOutcome(null, options(run(0))).pipe(Effect.provide(layer))).toBe("fine");
      expect(yield* Effect.promise(() => readState(dataDir, STATE))).toEqual({ seen: [], imports: [], rounds: [] });

      expect(yield* recordOutcome(BROWSER, options(run(1))).pipe(Effect.provide(layer))).toBe("began");
      expect(notes).toEqual([[
        "mac-exports-outage-20261021011500",
        "[life-archive exports, automated] this Mac's exports stopped working: a run failed. " +
          `${BROWSER.message}. The job tries again every 15 minutes and says once more when it works again; \`npm run module -- friend-map mac-exports status\` shows where it stands.`,
      ]]);
      expect(desktop).toEqual([["The life archive's exports (this Mac's exports) are down", BROWSER.message]]);

      // Two hours more of failing runs, the last for another reason: kept, not told.
      const lines: string[] = [];
      for (let n = 2; n <= 8; n++) {
        expect(yield* recordOutcome(n < 8 ? BROWSER : IMPORT, options(run(n), { log: (line) => lines.push(line) })).pipe(Effect.provide(layer))).toBe("goes on");
      }
      expect(notes).toHaveLength(1);
      expect(desktop).toHaveLength(1);
      expect(lines.at(-1)).toBe("still down since 2026-10-21 12:15 (8 failed runs); told once, at its start");
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).outage).toEqual({
        message: IMPORT.message, since: new Date(run(1)).toISOString(), last: new Date(run(8)).toISOString(), count: 8,
      });

      expect(yield* recordOutcome(null, options(run(9))).pipe(Effect.provide(layer))).toBe("recovered");
      expect(notes[1]).toEqual([
        "mac-exports-outage-20261021011500-over",
        "[life-archive exports, automated] this Mac's exports work again, after 2 hours, since 2026-10-21 12:15, 8 failed runs; " +
          `the last failure: ${IMPORT.message}.`,
      ]);
      expect(desktop[1]).toEqual(["The life archive's exports (this Mac's exports) work again", "After 2 hours, since 2026-10-21 12:15, 8 failed runs."]);
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).outage).toBeUndefined();

      // Working on: nothing more. A new failure later is a new outage, with a note of its own.
      expect(yield* recordOutcome(null, options(run(10))).pipe(Effect.provide(layer))).toBe("fine");
      expect(yield* recordOutcome({ message: "the round folder could not be read" }, options(run(20))).pipe(Effect.provide(layer))).toBe("began");
      expect(notes.map(([id]) => id)).toEqual(["mac-exports-outage-20261021011500", "mac-exports-outage-20261021011500-over", "mac-exports-outage-20261021060000"]);
      expect(notes[2][1]).toMatch(/stopped working: a run failed\. the round folder could not be read\./);
    }));

  it.live("keeps the rest of the state as the run left it", () =>
    Effect.gen(function* () {
      const before = { seen: ["event-round-0001"], imports: [], rounds: [{ run: "run-sample-1", at: "2026-10-20T23:00:00.000Z", why: "daily" as const }] };
      yield* Effect.promise(() => writeState(dataDir, before, STATE));
      const { layer, options } = told();
      yield* recordOutcome(BROWSER, options(run(1))).pipe(Effect.provide(layer));
      expect(yield* Effect.promise(() => readState(dataDir, STATE))).toEqual({ ...before, outage: expect.objectContaining({ message: BROWSER.message, count: 1 }) });
      yield* recordOutcome(null, options(run(2))).pipe(Effect.provide(layer));
      expect(yield* Effect.promise(() => readState(dataDir, STATE))).toEqual(before);
    }));

  it.live("keeps the outage when its note could not be sent, so it is not sent again each run", () =>
    Effect.gen(function* () {
      const desktop: string[] = [];
      const lines: string[] = [];
      const failing = Layer.succeed(Notifier, { note: () => Effect.fail(new RunFailed({ message: "infinitary-axi exited 1" })) });
      const options = (now: number): OutageOptions => ({ dataDir, now, job: JOB, log: (line) => lines.push(line), desktop: (title) => void desktop.push(title) });
      expect(yield* recordOutcome(BROWSER, options(run(1))).pipe(Effect.provide(failing))).toBe("began");
      expect(lines).toEqual(["could not send the note mac-exports-outage-20261021011500: infinitary-axi exited 1"]);
      expect(desktop).toEqual(["The life archive's exports (this Mac's exports) are down"]);
      expect(yield* recordOutcome(BROWSER, options(run(2))).pipe(Effect.provide(failing))).toBe("goes on");
      expect(desktop).toHaveLength(1);
    }));

  it.live("in a dry run says what it would tell, and keeps and sends nothing", () =>
    Effect.gen(function* () {
      const { notes, desktop, layer, options } = told();
      const lines: string[] = [];
      expect(yield* recordOutcome(BROWSER, options(run(1), { dryRun: true, log: (line) => lines.push(line) })).pipe(Effect.provide(layer))).toBe("began");
      expect(lines).toEqual([expect.stringMatching(/^would tell the captain: \[life-archive exports, automated\] this Mac's exports stopped working/)]);
      expect(notes).toEqual([]);
      expect(desktop).toEqual([]);
      expect((yield* Effect.promise(() => readState(dataDir, STATE))).outage).toBeUndefined();
    }));
});

describe("duration", () => {
  it("says minutes under two hours, hours under two days, else days", () => {
    expect(duration(0)).toBe("1 minute");
    expect(duration(15 * 60_000)).toBe("15 minutes");
    expect(duration(119 * 60_000)).toBe("119 minutes");
    expect(duration(5 * 3_600_000)).toBe("5 hours");
    expect(duration(3 * 86_400_000)).toBe("3 days");
  });
});
