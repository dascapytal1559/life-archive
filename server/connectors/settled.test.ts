// A watcher's changes gathered as they settle (settled.ts), on Effect's TestClock: a burst passed over once, a moment
// after its last change, and changes that keep coming passed over at most maxWaitMs after the first.

import { Effect, Fiber, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "@effect/vitest";
import { type Change, type Changes, settled } from "./settled.ts";

describe("the changes a sync passes over", () => {
  it.effect("are gathered until none has come for settleMs, or at most maxWaitMs after the first", () =>
    Effect.gen(function* () {
      const changes = yield* Queue.unbounded<Change>();
      const passes: Changes[] = [];
      const fiber = yield* Effect.forkChild(
        settled(changes, { settleMs: 2_000, maxWaitMs: 10_000 }).pipe(Stream.runForEach((only) => Effect.sync(() => passes.push(only)))),
        { startImmediately: true },
      );
      const change = (folder: string, name: string | null) => Queue.offer(changes, { folder, name });

      // Two changes 1.5 s apart settle 2 s after the second.
      yield* change("a", "x.jsonl");
      yield* TestClock.adjust(1_500);
      yield* change("a", "y.jsonl");
      yield* change("b", "z.jsonl");
      yield* TestClock.adjust(1_999);
      expect(passes).toEqual([]);
      yield* TestClock.adjust(1);
      expect(passes).toEqual([new Map([["a", new Set(["x.jsonl", "y.jsonl"])], ["b", new Set(["z.jsonl"])]])]);

      // A change the watcher cannot name stands for its whole folder.
      yield* change("a", "x.jsonl");
      yield* change("a", null);
      yield* change("a", "y.jsonl");
      yield* TestClock.adjust(2_000);
      expect(passes[1]).toEqual(new Map([["a", null]]));

      // Changes that keep coming are passed over 10 s after the first, and the rest after they settle.
      for (let i = 0; i < 8; i++) {
        yield* change("a", `${i}.jsonl`);
        yield* TestClock.adjust(1_500);
      }
      expect(passes.length).toBe(3);
      expect([...(passes[2].get("a") as Set<string>)]).toEqual(["0.jsonl", "1.jsonl", "2.jsonl", "3.jsonl", "4.jsonl", "5.jsonl", "6.jsonl"]);
      yield* TestClock.adjust(2_000);
      expect([...(passes[3].get("a") as Set<string>)]).toEqual(["7.jsonl"]);
      yield* Fiber.interrupt(fiber);
    }));
});
