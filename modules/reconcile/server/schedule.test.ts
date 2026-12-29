// When the day reconcile runs (schedule.ts) on a made-up store and a clock of the test's own: when a day is done, which
// days the server catches up as it starts, and each trigger while the nightly job is on (his journal filed, the 06:00
// backstop, late photos, a failure tried again, the photo models come to this machine, a day's close moved), nothing at all while it is off, and a run that waits for his photos
// then goes without them. No AI and no photo: a run is a stand-in that keeps a run.

import { Effect, Fiber, Layer, Queue, Stream } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PHOTOS_WAIT_MS, wallClock } from "life-archive/sdk/server.ts";
import { PhotoPictures, PhotoPlaces } from "../services.ts";
import { NO_COUNTS } from "../wire.ts";
import { RECONCILE_DATABASE } from "./db.ts";
import { catchUpDays, dayDone, nightlyWork, photoPlacesLoaded, RETRIES, RETRY_MS, Runs } from "./schedule.ts";
import { ReconcileStore, type DayRun } from "./store.ts";
import { DatabaseSync } from "node:sqlite";

const runOf = (day: string, at: number, error: string | null = null, pictures = true): DayRun => ({
  ...NO_COUNTS, day, at, seconds: 1, fingerprint: "same", journals: "day", pictures, unlooked: null, calls: 0, error, failures: error === null ? 0 : 1, checkedAt: null,
});

function storeOf(): ReconcileStore {
  const db = new DatabaseSync(":memory:");
  for (const step of RECONCILE_DATABASE.migrations) db.exec(step);
  return new ReconcileStore(db);
}

afterEach(() => vi.useRealTimers());

describe("a day done", () => {
  it("is one a run begun after it closed finished with no error and with his pictures, or a later look found unchanged", () => {
    const closes = wallClock("2026-12-03", "06:00");
    expect(dayDone(runOf("2026-12-02", closes))).toBe(true);
    expect(dayDone(runOf("2026-12-02", closes - 1))).toBe(false);
    expect(dayDone(runOf("2026-12-02", closes, "the AI did not answer"))).toBe(false);
    expect(dayDone(runOf("2026-12-02", closes, null, false))).toBe(false);
    expect(dayDone({ ...runOf("2026-12-02", wallClock("2026-12-02", "22:00")), checkedAt: closes + 1 })).toBe(true);
  });

  it("is not caught up as the server starts; each of the last seven days that is not, the earliest first, is", () => {
    const store = storeOf();
    const now = wallClock("2026-12-05", "09:00");
    store.ran(runOf("2026-12-04", wallClock("2026-12-05", "07:00")));
    store.ran(runOf("2026-12-03", wallClock("2026-12-03", "22:00")));
    store.ran(runOf("2026-11-20", wallClock("2026-11-20", "22:00")));
    expect(catchUpDays(store, now)).toEqual(["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"]);
  });
});

describe("the triggers", () => {
  /**
   * The nightly work from `now`, its runs a stand-in that keeps a run (answering `errors`' next each time, null for
   * none, with his photos left unlooked at as `unlooked` says; with `hangs`, one that never ends, as a run waiting hours on this Mac's models), its journals and photo loads queues the test offers to, its fingerprint `print`'s.
   */
  function from(now: number, { nightly = true, errors = [] as Array<string | null>, loaded = (): boolean => true, placesLoaded = undefined as (() => boolean) | undefined, print = (_day: string): string => "same", modelsHere = (): boolean => true, store = storeOf(), unlooked = (): string | null => null, hangs = false, waiting = [] as string[], listErrors = [] as Array<string | null>, unbacked = [] as string[] } = {}) {
    vi.useFakeTimers({ now, toFake: ["Date", "setTimeout", "clearTimeout"] });
    store.setNightly(nightly);
    const ran: Array<[string, boolean]> = [];
    const lines: string[] = [];
    let gone = 0;
    const runs = new Runs((day, pictures) =>
      hangs ? Effect.sync(() => void ran.push([day, pictures])).pipe(Effect.andThen(Effect.never)) : Effect.sync(() => {
        ran.push([day, pictures]);
        const { failures, checkedAt: _checkedAt, ...run } = { ...runOf(day, Date.now(), errors.shift() ?? null, pictures), unlooked: unlooked() };
        store.ran(run);
        return store.runOf(day) ?? { ...run, failures, checkedAt: null };
      }),
    );
    const journals = Effect.runSync(Queue.unbounded<string>());
    const loads = Effect.runSync(Queue.unbounded<readonly string[]>());
    const moved = Effect.runSync(Queue.unbounded<string>());
    const told = Effect.runSync(Queue.unbounded<string>());
    const lists: string[] = [];
    const located = Effect.runSync(Queue.unbounded<readonly string[]>());
    const plans: Array<[string, boolean]> = [];
    const hangouts = new Map<string, string>();
    const fiber = Effect.runFork(nightlyWork({
      runs, store, log: (line) => lines.push(line),
      fingerprint: (day) => Effect.sync(() => print(day)), modelsHere, photosLoaded: () => Effect.sync(loaded), photoPlacesLoaded: () => Effect.sync(placesLoaded ?? loaded),
      journals: Stream.fromQueue(journals), moved: Stream.fromQueue(moved), photoLoads: Stream.fromQueue(loads), gone: () => Effect.sync(() => void gone++),
      held: {
        changes: Stream.fromQueue(told), waiting: () => [...waiting],
        over: (day) => Effect.sync(() => {
          lists.push(day);
          const error = listErrors.shift() ?? null;
          if (error === null) waiting.splice(waiting.indexOf(day), 1);
          return { day, heldJoined: 0, heldMade: 0, heldAsked: error === null ? 1 : 0, calls: 1, seconds: 1, error };
        }),
      },
      late: {
        located: Stream.fromQueue(located), unbacked: (days) => Effect.sync(() => unbacked.filter((day) => days === null || days.includes(day))), hangouts: (day) => hangouts.get(day) ?? "",
        over: (day, journals) => Effect.sync(() => (plans.push([day, journals]), { day, plans: 1, journals: journals ? "day" : "none", placesAsked: 0, placed: [], unreached: 0, planWords: 0, inferred: 0, folded: 0, conflicts: 0, calls: 0, seconds: 0, error: null })),
      },
    }));
    const until = async (at: number) => {
      await vi.advanceTimersByTimeAsync(Math.max(0, at - Date.now()));
      for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    };
    return {
      store, ran: () => ran.map(([day]) => day), pictures: () => ran.map(([, pictures]) => pictures), lines, gone: () => gone, until,
      journal: (day: string) => Queue.offerUnsafe(journals, day), move: (day: string) => Queue.offerUnsafe(moved, day), load: (days: readonly string[]) => Queue.offerUnsafe(loads, days),
      plans: () => plans.splice(0), locate: (days: readonly string[]) => Queue.offerUnsafe(located, days), hangout: (day: string, text: string) => void hangouts.set(day, text),
      lists: () => lists, tell: (day: string) => { waiting.push(day); Queue.offerUnsafe(told, day); },
      stop: () => Effect.runPromise(Fiber.interrupt(fiber)),
    };
  }

  it("run nothing at all while the nightly job is off, but take the photos gone out at each load", async () => {
    const at = from(wallClock("2026-12-03", "12:00"), { nightly: false });
    at.journal("2026-12-03");
    at.load(["2026-12-02"]);
    await at.until(wallClock("2026-12-05", "07:00"));
    expect(at.ran()).toEqual([]);
    expect(at.gone()).toBe(1);
    await at.stop();
  });

  it("catch up the last seven days not done as the server starts", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store });
    await at.until(wallClock("2026-12-03", "12:01"));
    expect(at.ran()).toEqual(["2026-12-02"]);
    expect(at.lines[0]).toMatch(/^reconciled 2026-12-02: .*\(caught up as the server started\)$/);
    await at.stop();
  });

  it("run a day once his journal for it has been quiet ten minutes, and the day before too when its last run is recent", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    store.ran(runOf("2026-12-02", wallClock("2026-12-03", "06:30")));
    const at = from(wallClock("2026-12-03", "08:00"), { store });
    at.journal("2026-12-03");
    await at.until(wallClock("2026-12-03", "08:05"));
    at.journal("2026-12-03");
    await at.until(wallClock("2026-12-03", "08:14"));
    expect(at.ran()).toEqual([]);
    await at.until(wallClock("2026-12-03", "08:16"));
    expect(at.ran()).toEqual(["2026-12-03", "2026-12-02"]);
    // A day whose last run is old, or that never ran, is not run again by the next day's journal.
    at.store.ran(runOf("2026-11-20", wallClock("2026-11-21", "07:00")));
    at.journal("2026-11-21");
    at.journal("2026-11-26");
    await at.until(wallClock("2026-12-03", "08:30"));
    expect(at.ran()).toEqual(["2026-12-03", "2026-12-02", "2026-11-21", "2026-11-26"]);
    await at.stop();
  });

  it("at 06:00 run the day that closed when it has no run, mark it done unchanged, and run it again changed", async () => {
    const changed = new Set<string>();
    const at = from(wallClock("2026-12-02", "07:00"), { print: (day) => (changed.has(day) ? "changed" : "same") });
    await at.until(wallClock("2026-12-02", "07:01"));
    const caught = at.ran().length;
    await at.until(wallClock("2026-12-03", "06:01"));
    expect(at.ran().slice(caught)).toEqual(["2026-12-02"]);
    // Run again before the next close, by hand say: unchanged at 06:00, it is marked done with no run.
    at.store.ran({ ...runOf("2026-12-03", wallClock("2026-12-03", "22:00")), fingerprint: "same" });
    await at.until(wallClock("2026-12-04", "06:01"));
    expect(at.ran().slice(caught)).toEqual(["2026-12-02"]);
    expect(dayDone(at.store.runOf("2026-12-03")!)).toBe(true);
    // Changed since: run again.
    at.store.ran({ ...runOf("2026-12-04", wallClock("2026-12-04", "22:00")), fingerprint: "same" });
    changed.add("2026-12-04");
    await at.until(wallClock("2026-12-05", "06:01"));
    expect(at.ran().slice(caught)).toEqual(["2026-12-02", "2026-12-04"]);
    expect(at.lines.at(-1)).toMatch(/changed since its last run/);
    // A day done days ago, opened again by what came in since (a plan ended, location data late).
    changed.clear();
    changed.add("2026-12-01");
    await at.until(wallClock("2026-12-06", "06:01"));
    expect(at.ran().slice(caught)).toEqual(["2026-12-02", "2026-12-04", "2026-12-01", "2026-12-05"]);
    await at.stop();
  });

  it("at 06:00 run the day that closed though a catch-up begun before it is still waiting, and each other of the last days not done once, whichever runs it first", async () => {
    const store = storeOf();
    for (const day of ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]) store.ran(runOf(day, wallClock("2026-12-01", "07:00")));
    // Started at 05:45, the catch-up of 2026-11-30 and 2026-12-01 waits for his photos until 06:10.
    const at = from(wallClock("2026-12-03", "05:45"), { store, loaded: () => Date.now() >= wallClock("2026-12-03", "06:10") });
    await at.until(wallClock("2026-12-03", "06:15"));
    expect(at.ran()).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(at.pictures()).toEqual([true, true, true]);
    await at.stop();
  });

  it("at 06:00 run the day that closed within a minute of the Mac waking, when it slept through 06:00", async () => {
    const store = storeOf();
    for (const day of ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    const at = from(wallClock("2026-12-02", "22:00"), { store });
    await at.until(wallClock("2026-12-02", "23:00"));
    expect(at.ran()).toEqual([]);
    // Asleep from 23:00 to 07:30: the wall clock moves on, the timers' clock does not.
    vi.setSystemTime(wallClock("2026-12-03", "07:30"));
    await at.until(wallClock("2026-12-03", "07:31"));
    expect(at.ran()).toEqual(["2026-12-02"]);
    await at.stop();
  });

  it("say a 06:00 backstop that broke in the log, and look again the next morning", async () => {
    const store = storeOf();
    for (const day of ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    store.ran({ ...runOf("2026-12-02", wallClock("2026-12-02", "22:00")), fingerprint: "same" });
    let print = (_day: string): string => {
      throw new Error("database is locked");
    };
    const at = from(wallClock("2026-12-02", "23:00"), { store, print: (day) => print(day) });
    await at.until(wallClock("2026-12-03", "06:01"));
    expect(at.lines).toEqual(["the 06:00 backstop broke: database is locked"]);
    print = (day) => (day === "2026-12-02" ? "changed" : "same");
    await at.until(wallClock("2026-12-04", "06:01"));
    expect(at.ran()).toEqual(["2026-12-02", "2026-12-03"]);
    await at.stop();
  });

  it(`try a failed run again ${RETRY_MS / 60_000} minutes later, ${RETRIES} times, then at the next trigger`, async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store, errors: ["one", "two", "three", "four", "five"] });
    await at.until(wallClock("2026-12-03", "12:01"));
    expect(at.ran()).toEqual(["2026-12-02"]);
    await at.until(wallClock("2026-12-03", "13:10"));
    expect(at.ran()).toEqual(Array(RETRIES + 1).fill("2026-12-02"));
    expect(at.lines.at(-1)).toMatch(/did not finish/);
    await at.until(wallClock("2026-12-03", "23:59"));
    expect(at.ran()).toHaveLength(RETRIES + 1);
    // The next trigger: 06:00 runs the day that closed, and the day that failed.
    await at.until(wallClock("2026-12-04", "06:01"));
    expect(at.ran().slice(RETRIES + 1)).toEqual(["2026-12-02", "2026-12-03"]);
    await at.stop();
  });

  // The captain's agreed change of 9 December 2026: models missing is how the machine stands, not a failure.
  it("run a day once while the photo models are not on this machine, neither tried again nor run each morning, and again once they are", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    let here = false;
    const at = from(wallClock("2026-12-03", "12:00"), { store, modelsHere: () => here, unlooked: () => (here ? null : "made-up: no models") });
    await at.until(wallClock("2026-12-05", "07:00"));
    expect(at.ran()).toEqual(["2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(store.runOf("2026-12-02")).toMatchObject({ error: null, unlooked: "made-up: no models", failures: 0 });
    here = true;
    await at.until(wallClock("2026-12-06", "06:01"));
    expect(at.ran().slice(3)).toEqual(["2026-12-05", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(store.unlooked()).toEqual([]);
    await at.stop();
  });

  it("not try a failed run again when another trigger ran the day with no error before its turn", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store, errors: ["one"] });
    await at.until(wallClock("2026-12-03", "12:01"));
    expect(at.ran()).toEqual(["2026-12-02"]);
    at.journal("2026-12-02");
    const failed = () => at.ran().filter((day) => day === "2026-12-02");
    await at.until(wallClock("2026-12-03", "12:12"));
    expect(failed()).toHaveLength(2);
    await at.until(wallClock("2026-12-03", "12:30"));
    expect(failed()).toHaveLength(2);
    await at.stop();
  });

  it("run a day that ran again when a load brings photos of it late, once quiet, and not a day that never ran", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]) store.ran(runOf(day, wallClock("2026-12-03", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store });
    at.load(["2026-12-01", "2026-12-03"]);
    await at.until(wallClock("2026-12-03", "12:09"));
    expect(at.ran()).toEqual([]);
    await at.until(wallClock("2026-12-03", "12:11"));
    expect(at.ran()).toEqual(["2026-12-01"]);
    expect(at.gone()).toBe(1);
    await at.stop();
  });

  // The captain, 24 December 2026: a day's close is "a tentative 6 a.m. until a sleep tells us otherwise", so a day
  // that ran by its tentative span runs again once the sleep moves it (module.ts's refileDay tells the move).
  it("run a day that ran again when its close moved, once quiet, and not a day that never ran", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]) store.ran(runOf(day, wallClock("2026-12-03", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store });
    at.move("2026-12-02");
    at.move("2026-12-03");
    await at.until(wallClock("2026-12-03", "12:09"));
    expect(at.ran()).toEqual([]);
    await at.until(wallClock("2026-12-03", "12:11"));
    expect(at.ran()).toEqual(["2026-12-02"]);
    expect(at.lines.at(-1)).toMatch(/^reconciled 2026-12-02: .*\(its close moved\)$/);
    await at.stop();
  });

  // The journal's re-file tells the days it moved a memo between as journals filed, beside the move: one run of each.
  it("leave a moved day another trigger ran since the move", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]) store.ran(runOf(day, wallClock("2026-12-03", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store });
    at.journal("2026-12-02");
    at.move("2026-12-02");
    await at.until(wallClock("2026-12-03", "12:20"));
    expect(at.ran().filter((day) => day === "2026-12-02")).toEqual(["2026-12-02"]);
    await at.stop();
  });

  it("work over the holding list alone of a day that ran when he tells of it later, tried again when it fails, and leave one of a day still to run to its run", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]) store.ran(runOf(day, wallClock("2026-12-03", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store, waiting: ["2026-10-01", "2026-12-03"], listErrors: [null, "the AI did not answer"] });
    await at.until(wallClock("2026-12-03", "12:01"));
    expect(at.lists()).toEqual(["2026-10-01"]);
    at.tell("2026-12-02");
    await at.until(wallClock("2026-12-03", "12:30"));
    expect([at.lists(), at.ran()]).toEqual([["2026-10-01", "2026-12-02", "2026-12-02"], []]);
    await at.stop();
  });

  // The captain's approved plan (21 December 2026): a journal, photos, hangout or location import that arrives late has
  // the unbacked events of its days checked again, however old.
  it("look again at the plans alone of an old day with one nothing backs: as the server starts, and once each source of it comes late", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]) store.ran(runOf(day, wallClock("2026-12-03", "07:00")));
    const old = "2025-06-14";
    const at = from(wallClock("2026-12-03", "12:00"), { store, unbacked: [old, "2026-12-03"] });
    await at.until(wallClock("2026-12-03", "12:05"));
    // Its journals unread, as nothing of them is new; the day still open left to its own run.
    expect(at.plans()).toEqual([[old, false]]);
    // An export of his Timeline: the days it brings, once it has been quiet, of which one has such a plan.
    at.locate([old, "2025-06-15", "2026-12-03"]);
    await at.until(wallClock("2026-12-03", "12:14"));
    expect(at.plans()).toEqual([]);
    await at.until(wallClock("2026-12-03", "12:16"));
    expect(at.plans()).toEqual([[old, false]]);
    at.load([old]);
    await at.until(wallClock("2026-12-03", "12:27"));
    expect(at.plans()).toEqual([[old, false]]);
    at.hangout(old, "a hangout logged late");
    await at.until(wallClock("2026-12-03", "12:50"));
    expect(at.plans()).toEqual([[old, false]]);
    // The next day's journal may tell of it: read this time.
    at.journal("2025-06-15");
    await at.until(wallClock("2026-12-03", "13:05"));
    expect([at.plans(), at.ran()]).toEqual([[[old, true]], ["2025-06-15"]]);
    await at.stop();
  });

  it("check unbacked plans on start-up using photoPlacesLoaded without calling photosLoaded", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]) store.ran(runOf(day, wallClock("2026-12-03", "07:00")));
    let picturesAsked = 0;
    let placesReady = false;
    const old = "2025-06-14";
    const at = from(wallClock("2026-12-03", "12:00"), {
      store,
      unbacked: [old],
      loaded: () => {
        picturesAsked++;
        return false;
      },
      placesLoaded: () => placesReady,
    });
    await at.until(wallClock("2026-12-03", "12:00:10"));
    expect(at.plans()).toEqual([]);
    expect(picturesAsked).toBe(0);
    placesReady = true;
    await at.until(wallClock("2026-12-03", "12:01"));
    expect(at.plans()).toEqual([[old, false]]);
    expect(picturesAsked).toBe(0);
    await at.stop();
  });

  it("read photoPlacesLoaded from PhotoPlaces without touching PhotoPictures", async () => {
    let picturesBetween = 0;
    let placed: readonly [] | null = null;
    const layer = Layer.merge(
      Layer.succeed(PhotoPictures, {
        canLoad: Effect.succeed(true),
        between: () => Effect.sync(() => { picturesBetween++; return null; }),
        pictures: () => Effect.succeed(new Map()),
        missing: () => Effect.succeed(null),
        changes: Stream.empty,
      }),
      Layer.succeed(PhotoPlaces, {
        canLoad: Effect.succeed(true),
        between: () => Effect.sync(() => placed),
      }),
    );
    expect(await Effect.runPromise(photoPlacesLoaded().pipe(Effect.provide(layer)))).toBe(false);
    placed = [];
    expect(await Effect.runPromise(photoPlacesLoaded().pipe(Effect.provide(layer)))).toBe(true);
    expect(picturesBetween).toBe(0);
    const unloadable = Layer.succeed(PhotoPlaces, { canLoad: Effect.succeed(false), between: () => Effect.succeed(null) });
    expect(await Effect.runPromise(photoPlacesLoaded().pipe(Effect.provide(unloadable)))).toBe(true);
    expect(await Effect.runPromise(photoPlacesLoaded())).toBe(true);
  });

  it(`wait for his photos to be loaded, at most ${PHOTOS_WAIT_MS / 60_000} minutes, then run without them`, async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]) store.ran(runOf(day, wallClock("2026-12-02", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store, loaded: () => false });
    await at.until(wallClock("2026-12-03", "12:29"));
    expect(at.ran()).toEqual([]);
    await at.until(wallClock("2026-12-03", "12:31"));
    expect([at.ran(), at.pictures()]).toEqual([["2026-12-02"], [false]]);
    expect(dayDone(at.store.runOf("2026-12-02")!)).toBe(false);
    await at.stop();
  });

  it("stop at once when the server stops, a run under way after his journal or late photos cut short and nothing kept", async () => {
    const store = storeOf();
    for (const day of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]) store.ran(runOf(day, wallClock("2026-12-03", "07:00")));
    const at = from(wallClock("2026-12-03", "12:00"), { store, hangs: true });
    at.journal("2026-12-03");
    at.load(["2026-12-02"]);
    await at.until(wallClock("2026-12-03", "12:11"));
    expect(at.ran()).toEqual(["2026-12-03"]);
    const stopped = await Promise.race([at.stop().then(() => "stopped"), new Promise((resolve) => setImmediate(() => setImmediate(() => resolve("still waiting"))))]);
    expect(stopped).toBe("stopped");
    expect(store.runOf("2026-12-03")).toBeNull();
  });
});
