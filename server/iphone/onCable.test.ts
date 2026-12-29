// The iPhone's cable trigger: when the phone is on the cable, the configured module commands run, in order, one run at a
// time; when it is not, nothing runs and nothing is said. And what brings it round again, so that no job is lost and no
// run goes on for ever: a command due on a locked phone (until the unlock, or the phone unplugged), the phone plugged in
// again, or a look passed, while the commands ran.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Queue, Stream, SubscriptionRef } from "effect";
import { TestClock } from "effect/testing";
import type { Cable, OnCable } from "./cable.ts";
import { type LockNews, newsIn, SAFETY_READ_MS, untilUnlocked } from "./lock.ts";
import { lookPassed, looksIn, onCableRun, PHONE_LOCKED_EXIT } from "./onCable.ts";

const PHONE = { udid: "00008150-000A1B2C3D4E5F60", name: "a phone" };
const KEY = "00008150000A1B2C3D4E5F60";
const COMMANDS = [["garden", "water"], ["pond", "skim"]];
const ON: OnCable = new Map([[KEY, 1]]);
const OFF: OnCable = new Map();

let dataDir: string;
beforeEach(async () => (dataDir = await mkdtemp(join(tmpdir(), "iphone-cable-"))));
afterEach(async () => rm(dataDir, { recursive: true, force: true }));

/** A run over a made-up cable, `first` on it; each command's exit from `codes` in turn (0 once they are out), and `during` done as each runs. */
const trigger = (first: OnCable, codes: number[] = [], extra: Partial<Parameters<typeof onCableRun>[0]> = {}, during: (ran: number, phones: SubscriptionRef.SubscriptionRef<OnCable>) => Effect.Effect<unknown> = () => Effect.void) =>
  Effect.gen(function* () {
    const phones = yield* SubscriptionRef.make(first);
    const cable: Cable = { now: SubscriptionRef.get(phones), until: (test) => SubscriptionRef.changes(phones).pipe(Stream.filter(test), Stream.runHead, Effect.flatMap(Effect.fromOption), Effect.orDie) };
    const ran: string[] = [];
    const lines: string[] = [];
    const run = onCableRun({
      dataDir, log: (line) => lines.push(line), looks: [], commands: COMMANDS, cable: Effect.succeed(cable), phone: Effect.succeed(PHONE), unlock: () => Effect.die("nothing waits for the unlock"),
      runCommand: (words) => Effect.suspend(() => (ran.push(words.join(" ")), during(ran.length, phones).pipe(Effect.as(codes.shift() ?? 0)))),
      ...extra,
    });
    return { run, ran, lines, phones };
  });

describe("the cable trigger", () => {
  it.effect("runs each command once, in order, when the phone is on the cable, and says how each ended", () =>
    Effect.gen(function* () {
      const { run, ran, lines } = yield* trigger(ON, [0, 1]);
      expect(yield* run).toBe(1);
      expect(ran).toEqual(["garden water", "pond skim"]);
      expect(lines).toEqual(["the iPhone a phone is on the cable: ran garden water: ok; pond skim: exit 1"]);
    }));

  it.effect("waits for a phone usbmuxd has not listed yet; runs nothing, and says nothing, when none comes or it is another's", () =>
    Effect.gen(function* () {
      const late = yield* trigger(OFF);
      const going = yield* Effect.forkChild(late.run);
      yield* SubscriptionRef.set(late.phones, ON);
      expect(yield* Fiber.join(going)).toBe(1);
      for (const phones of [OFF, new Map([["00008101000B2C3D4E5F6071", 1]])]) {
        const { run, ran, lines } = yield* trigger(phones);
        const none = yield* Effect.forkChild(run);
        yield* TestClock.adjust("1 minute").pipe(Effect.repeat({ until: () => none.pollUnsafe() !== undefined }));
        expect([yield* Fiber.join(none), ran, lines]).toEqual([0, [], []]);
      }
    }));

  it.effect("runs every command again once a phone that was locked is unlocked, and ends when it is unplugged first", () =>
    Effect.gen(function* () {
      const unlocked = yield* Deferred.make<{ heard: boolean }>();
      const unlocks = yield* trigger(ON, [0, PHONE_LOCKED_EXIT], { unlock: () => Deferred.await(unlocked) });
      const going = yield* Effect.forkChild(unlocks.run);
      yield* Deferred.succeed(unlocked, { heard: true });
      expect(yield* Fiber.join(going)).toBe(2);
      expect(unlocks.ran).toEqual(["garden water", "pond skim", "garden water", "pond skim"]);

      const waiting = yield* Deferred.make<void>();
      const unplugged = yield* trigger(ON, [PHONE_LOCKED_EXIT], { unlock: () => Deferred.succeed(waiting, undefined).pipe(Effect.andThen(Effect.never)) });
      const ends = yield* Effect.forkChild(unplugged.run);
      yield* Deferred.await(waiting);
      yield* SubscriptionRef.set(unplugged.phones, OFF);
      yield* TestClock.adjust("1 minute").pipe(Effect.repeat({ until: () => ends.pollUnsafe() !== undefined }));
      expect(yield* Fiber.join(ends)).toBe(1);
      expect(unplugged.ran).toHaveLength(2);
    }));

  it.effect("believes a phone found unlocked as a wait begins only once, so a command that still says locked never goes round and round", () =>
    Effect.gen(function* () {
      const asked: boolean[] = [];
      const { run } = yield* trigger(ON, [0, PHONE_LOCKED_EXIT, 0, PHONE_LOCKED_EXIT, 0, 0], { unlock: (_, readFirst) => Effect.sync(() => (asked.push(readFirst), { heard: !readFirst })) });
      expect(yield* run).toBe(3);
      expect(asked).toEqual([true, false]);
    }));

  it.effect("goes round again for a plug-in or a look that came while its commands ran, which launchd drops", () =>
    Effect.gen(function* () {
      const replugged = yield* trigger(ON, [], {}, (ran, phones) => (ran === 2 ? SubscriptionRef.set(phones, new Map([[KEY, 2]])) : Effect.void));
      expect(yield* replugged.run).toBe(2);
      yield* TestClock.setTime(new Date("2026-12-14T07:50:00").getTime());
      const passed = yield* trigger(ON, [], { looks: looksIn("08:00 00:05") }, (ran) => (ran === 2 ? TestClock.adjust("30 minutes") : Effect.void));
      expect(yield* passed.run).toBe(2);
    }));
});

describe("a look", () => {
  it("is passed only when its time comes after the one and by the other, past midnight too", () => {
    const at = (wall: string) => new Date(wall).getTime();
    const looks = looksIn("08:00,00:05,08:00");
    expect(looks).toEqual([{ hour: 0, minute: 5 }, { hour: 8, minute: 0 }]);
    expect(lookPassed(looks, at("2026-12-14T07:59:59"), at("2026-12-14T08:00:00"))).toBe(true);
    // The run launchd started at the look itself.
    expect(lookPassed(looks, at("2026-12-14T08:00:00"), at("2026-12-14T08:40:00"))).toBe(false);
    expect(lookPassed(looks, at("2026-12-14T23:50:00"), at("2026-12-15T00:20:00"))).toBe(true);
    expect(() => looksIn("8:00")).toThrow("not a time of day");
  });
});

describe("waiting for the unlock", () => {
  it.effect("reads the phone at each of its signals until one finds it unlocked, and every so often when it has none to give", () =>
    Effect.gen(function* () {
      expect(['! observing "com.apple.mobile.keybagd.lock_status"', "> com.apple.mobile.keybagd.lock_status", "", "> another"].map(newsIn)).toEqual(["listening", "changed", null, null]);
      const news = yield* Queue.unbounded<LockNews>();
      const states = [false, false, true];
      const unlocked = Effect.sync(() => states.shift()!);
      const waits = yield* Effect.forkChild(untilUnlocked({ unlocked, signals: Stream.fromQueue(news), readFirst: true, log: () => {} }));
      yield* Queue.offerAll(news, ["listening", "changed", "changed"]);
      expect(yield* Fiber.join(waits)).toEqual({ heard: true });
      expect(states).toEqual([]);

      const lines: string[] = [];
      const silent = yield* Effect.forkChild(untilUnlocked({ unlocked: Effect.succeed(true), signals: Stream.fail({ message: "spawn ENOENT" }), readFirst: false, log: (line) => lines.push(line) }));
      yield* TestClock.adjust(SAFETY_READ_MS - 1);
      expect(silent.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust(1);
      expect(yield* Fiber.join(silent)).toEqual({ heard: true });
      expect(lines).toEqual([expect.stringContaining("spawn ENOENT")]);
    }));
});
