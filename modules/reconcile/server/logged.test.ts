// The day reconcile's writes to his logbook (logged.ts): a meal of a kind it may not log (words.ts's MAY_LOG: lunch and
// dinner alone) never written, whoever asks; and its writes cut short: the server stopping as a run makes, words or erases
// a meal (schedule.ts) never stops one between the logbook's write and the store's record of it. The logbook is the
// made-up stand-in (../testing/standIns.ts), its write pausing once written, where an interruption lands.

import { DatabaseSync } from "node:sqlite";
import { Deferred, Effect, Fiber } from "effect";
import { describe, expect, it } from "vitest";
import { wallClock } from "life-archive/sdk/server.ts";
import type { LogbookEntries } from "../services.ts";
import { standInLogbook } from "../testing/standIns.ts";
import { RECONCILE_DATABASE } from "./db.ts";
import { fromJournal, fromPhotos, READER, worded, type MealWriter } from "./logged.ts";
import { ReconcileStore, type ToldMeal } from "./store.ts";
import { MEALS, MAY_LOG } from "./words.ts";

const DAY = "2026-12-02";
const FIRST = wallClock(DAY, "12:40");
const TOLD: ToldMeal = { meal: "lunch", dish: "made-up soup", food: "made-up soup", words: "A made-up lunch of soup.", time: null, entry: null };

function storeOf(): ReconcileStore {
  const db = new DatabaseSync(":memory:");
  for (const step of RECONCILE_DATABASE.migrations) db.exec(step);
  return new ReconcileStore(db);
}

/**
 * Runs `write` over a logbook whose add, erase and correct each pause once written, interrupts it there, and lets the
 * pause end: the writer it wrote through, with what the store keeps after.
 */
async function cutAfterWrite(write: (writer: MealWriter) => Effect.Effect<unknown, unknown>, before?: (writer: MealWriter, logbook: ReturnType<typeof standInLogbook>) => Promise<void>) {
  const logbook = standInLogbook([]);
  const store = storeOf();
  const plain: MealWriter = { logbook: logbook.service, store, day: DAY, at: 1 };
  await before?.(plain, logbook);
  const wrote = Effect.runSync(Deferred.make<void>());
  const gate = Effect.runSync(Deferred.make<void>());
  const pause = <A, E>(written: Effect.Effect<A, E>) =>
    written.pipe(Effect.tap(() => Deferred.succeed(wrote, undefined)), Effect.tap(() => Deferred.await(gate)));
  const paused: LogbookEntries["Service"] = {
    ...logbook.service,
    add: (entry, by) => pause(logbook.service.add(entry, by)),
    eraseUnchanged: (key, by) => pause(logbook.service.eraseUnchanged(key, by)),
    correctUnchanged: (key, change, by) => pause(logbook.service.correctUnchanged(key, change, by)),
  };
  const fiber = Effect.runFork(Effect.exit(write({ ...plain, logbook: paused })));
  await Effect.runPromise(Deferred.await(wrote));
  const interrupted = Effect.runPromise(Fiber.interrupt(fiber));
  await Effect.runPromise(Deferred.succeed(gate, undefined));
  await interrupted;
  return { store, logbook };
}

describe("the meals it may log", () => {
  it("are lunch and dinner alone", () => {
    expect(MAY_LOG).toEqual(["lunch", "dinner"]);
  });

  it("writes no meal of any other kind, from his journal's words or his photos alone, and keeps nothing of one", async () => {
    for (const meal of MEALS.filter((one) => !MAY_LOG.includes(one))) {
      const logbook = standInLogbook([]);
      const store = storeOf();
      const writer: MealWriter = { logbook: logbook.service, store, day: DAY, at: 1 };
      const asked: Array<Effect.Effect<unknown, Error>> = [
        fromJournal(writer, { ...TOLD, meal }, FIRST, 1, "made-up"),
        fromPhotos(writer, meal, "Snack: made-up salad?", [{ uuid: "MADE-UP-PHOTO-1", taken: FIRST }], "alone", "made-up"),
      ];
      for (const write of asked) expect((await Effect.runPromise(Effect.flip(write))).message).toBe(`the day reconcile logs a meal of its own only for lunch or dinner, never a ${meal}`);
      expect([logbook.added, logbook.entries, store.linksOn(DAY), store.madeEmpty()]).toEqual([[], [], [], []]);
    }
    // Lunch and dinner are written.
    const logbook = standInLogbook([]);
    const writer: MealWriter = { logbook: logbook.service, store: storeOf(), day: DAY, at: 1 };
    await Effect.runPromise(fromJournal(writer, TOLD, FIRST, 1, "made-up"));
    await Effect.runPromise(fromPhotos(writer, "dinner", "Dinner: made-up stew?", [{ uuid: "MADE-UP-PHOTO-2", taken: wallClock(DAY, "19:10") }], "alone", "made-up"));
    expect(logbook.entries.map((entry) => entry.what)).toEqual(["Lunch: made-up soup", "Dinner: made-up stew?"]);
  });
});

describe("a write to his logbook cut short", () => {
  it("keeps a meal made from his journal as made", async () => {
    const { store, logbook } = await cutAfterWrite((writer) => fromJournal(writer, TOLD, FIRST, 1, "made-up"));
    expect(store.madeOf(logbook.entries[0]!.key)).toMatchObject({ from: "journal" });
  });

  it("keeps a meal of photos alone as made, with its photos", async () => {
    const { store, logbook } = await cutAfterWrite((writer) => fromPhotos(writer, "lunch", "Lunch: made-up soup?", [{ uuid: "MADE-UP-PHOTO-1", taken: FIRST }], "alone", "made-up"));
    expect(store.madeOf(logbook.entries[0]!.key)).toMatchObject({ from: "photos" });
    expect(store.linksOn(DAY).map((link) => link.uuid)).toEqual(["MADE-UP-PHOTO-1"]);
  });

  it("forgets a meal of photos alone it erased for the one he logged", async () => {
    const his = { module: "logbook", origin: "logbook", nativeId: "entry/7" };
    let made = his;
    const { store } = await cutAfterWrite(
      (writer) => worded(writer, made, { ...TOLD, entry: his }, "made-up"),
      async (writer) => {
        made = (await Effect.runPromise(fromPhotos(writer, "lunch", "Lunch: made-up soup?", [{ uuid: "MADE-UP-PHOTO-1", taken: FIRST }], "alone", READER))).entry;
      },
    );
    expect(store.madeOf(made)).toBeNull();
    expect(store.linksOn(DAY).map((link) => link.entry.nativeId)).toEqual([his.nativeId]);
  });
});
