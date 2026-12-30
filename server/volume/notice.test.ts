// The owner's ask: right after a restart, one notification that opens the page, quiet at night; one reminder if the
// archive is still locked 30 minutes later; and no other alert for a locked archive.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, expect, it } from "vitest";
import { RunFailed } from "../childProcess.ts";
import type { Notes, PhoneNote } from "../notifier/notifier.ts";
import { openedSince, tellOnce } from "./notice.ts";

const PAGE = "https://your-mac.tail1234.ts.net:8443/life-archive/";
const MINUTE = 60_000;

let folder: string;
let file: string;
let sent: Array<{ id: string; text: string; link: string; quiet: boolean }>;
let shownHere: string[];
let answers: "taken" | "no route" | "refused";

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "life-archive-notice-"));
  file = join(folder, "locked-notice.json");
  sent = [];
  [shownHere, answers] = [[], "taken"];
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

const phone: PhoneNote = (id, note) =>
  Effect.suspend(() => {
    if (answers === "refused") return Effect.fail(new RunFailed({ message: "is the app open", code: 1 }));
    sent.push({ id, ...note });
    return Effect.succeed(answers);
  });
const here: Notes = { note: (_id, words) => Effect.sync(() => void shownHere.push(words)) };

/** The waiting program run from `from` for `minutes`, then stopped, as launchd or an unlock stops it. */
const waits = (from: Date, minutes: number, { start = "start-1", between = Effect.void }: { start?: string; between?: Effect.Effect<void> } = {}) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(from.getTime());
      const telling = yield* Effect.forkChild(tellOnce({ file, start, page: PAGE, phone, here, log: () => {} }), { startImmediately: true });
      for (let minute = 0; minute < minutes; minute += 1) {
        yield* TestClock.adjust(MINUTE);
        if (minute === 1) yield* between;
      }
      yield* Fiber.interrupt(telling);
    }).pipe(Effect.provide(TestClock.layer())),
  );

const noon = new Date(2026, 11, 15, 12, 0);

it("tells once, with the page and what waits, and reminds once at 30 minutes, however long it stays locked", async () => {
  await waits(noon, 29);
  expect(sent.map(({ id }) => id)).toEqual(["archive-locked:start-1"]);
  expect(sent[0]).toMatchObject({ text: expect.stringMatching(/^The archive is locked after a restart\. .+ wait until you unlock\. Nothing is lost\.$/), link: PAGE, quiet: false });
  // Its program started again meanwhile, as a new version of the code does: the 30 minutes still count from the notice.
  await waits(new Date(noon.getTime() + 29 * MINUTE), 2);
  expect(sent.map(({ id }) => id)).toEqual(["archive-locked:start-1", "archive-still-locked:start-1"]);
  await waits(new Date(noon.getTime() + 31 * MINUTE), 24 * 60);
  expect(sent).toHaveLength(2);
});

it("asks for a quiet delivery at night", async () => {
  await waits(new Date(2026, 11, 15, 3, 10), 1);
  expect(sent[0]!.quiet).toBe(true);
});

it("says nothing of an archive its owner locks after it was opened, and tells of the next restart", async () => {
  openedSince(file, "start-1");
  await waits(noon, 60);
  expect(sent).toEqual([]);
  await waits(noon, 1, { start: "start-2" });
  expect(sent.map(({ id }) => id)).toEqual(["archive-locked:start-2"]);
});

it("sends a notice again until it is taken, once", async () => {
  answers = "refused";
  await waits(noon, 5, { between: Effect.sync(() => void (answers = "taken")) });
  expect(sent.map(({ id }) => id)).toEqual(["archive-locked:start-1"]);
  expect(shownHere).toEqual([]);
});

// Infinitary saves a note no rule listens for, passes it on to nobody, and answers a second one of the same id as the first.
it("counts a note nothing passes on to the phone as unsent: says it once on this Mac, and tries as a new note until one is", async () => {
  answers = "no route";
  await waits(noon, 25);
  expect(sent.map(({ id }) => id)).toEqual(["archive-locked:start-1", "archive-locked:start-1:1", "archive-locked:start-1:2"]);
  expect(shownHere).toEqual([expect.stringMatching(/^The archive is locked after a restart\. .+ https:\/\/your-mac/)]);
  answers = "taken";
  // The 30 minutes count from the one that went.
  await waits(new Date(noon.getTime() + 30 * MINUTE), 29);
  expect(sent.map(({ id }) => id).slice(3)).toEqual(["archive-locked:start-1:3"]);
  await waits(new Date(noon.getTime() + 59 * MINUTE), 60);
  expect(sent.map(({ id }) => id).slice(4)).toEqual(["archive-still-locked:start-1:3"]);
  expect(shownHere).toHaveLength(1);
});
