// The checks that rested on a place since forgotten (db.ts's migration that creates plan_recheck, checks.ts's recheckMarked), over the
// made-up plans: a check worked out from a suburb the day reconcile once taught by name is dropped and its plan marked;
// one at a place taught now, at the venue its words were looked up as, or at no place stays; and the plans marked are
// checked again as the module's work runs, their checks kept and their rows pushed, and unmarked, once his photographs
// have come when they are to come.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it as effectIt } from "@effect/vitest";
import { Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Clock, Effect, Layer, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { stoppedAt, writeMadeUpPlans } from "../fixtures/plans.ts";
import plansModule from "../module.ts";
import { planRowsOf } from "../settings.ts";
import { PhotoPlaces } from "../services.ts";
import { PLANS } from "../wire.ts";
import { recheckMarked, recheckWhenPhotos } from "./checks.ts";
import { PLANS_DATABASE } from "./db.ts";
import { keepChecks } from "./kept.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");
const CLOCK = Layer.succeed(Clock.Clock, stoppedAt(NOW));

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLANS}-recheck-`));
  life = await testingLifeArchive(root, plansModule);
  writeMadeUpPlans(life.module.db!, root, NOW);
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => life.module.db!;
const idOf = (title: string) => (db().prepare("SELECT id FROM plan WHERE title = ?").get(title) as { id: number }).id;
const checkOf = (title: string) => db().prepare("SELECT rule, place FROM plan_check WHERE plan_id = ?").get(idOf(title));
const marked = () => (db().prepare("SELECT plan_id AS id FROM plan_recheck ORDER BY plan_id").all() as Array<{ id: number }>).map(({ id }) => id);

describe("the checks that rested on a place since forgotten", () => {
  it("are dropped and their plans checked again as the module's work runs: those at a place taught, looked up or none stay", async () => {
    // The groceries confirmed at a suburb the day reconcile taught by name, since forgotten; the lunch at the venue its
    // words were looked up as; the picnic at a place taught now (the made-up checks).
    keepChecks(db(), [
      { planId: idOf("Groceries"), rule: "likely", why: null, place: "Sampletown", evidence: [{ source: "recorder", from: NOW - 7_200_000, to: NOW - 3_600_000, count: null, words: "phone: Sampletown" }], checkedAt: NOW },
      { planId: idOf("Lunch with Bruno Example"), rule: "plan", why: "made up", place: "Cafe Placeholder", evidence: [], checkedAt: NOW },
      { planId: idOf("Dentist"), rule: "plan", why: "made up", place: null, evidence: [], checkedAt: NOW },
    ]);
    db().prepare("INSERT INTO place_look (plan_id, title, location, words, label, lat, lng, radius_m, how, looked_by, looked_at) VALUES (?, 'Lunch with Bruno Example', '', 'Cafe Placeholder', 'Cafe Placeholder', 50.5, 10.5, 100, 'made up', 'reconcile', 0)").run(idOf("Lunch with Bruno Example"));
    const picnic = checkOf("Picnic with Ada Sample");
    expect(picnic).toMatchObject({ place: "Sampletown Park" });

    // The migration, as it runs over an archive holding them.
    db().exec("DROP TABLE plan_recheck");
    db().exec(PLANS_DATABASE.migrations.find((migration) => migration.includes("CREATE TABLE plan_recheck"))!);
    expect(marked()).toEqual([idOf("Groceries")]);
    expect(checkOf("Groceries")).toBeUndefined();
    expect([checkOf("Lunch with Bruno Example"), checkOf("Dentist"), checkOf("Picnic with Ada Sample")]).toEqual([{ rule: "plan", place: "Cafe Placeholder" }, { rule: "plan", place: null }, picnic]);

    // The module's work checks it again: no place is found for it now, so it is a plan, its row pushed, and unmarked.
    expect(await Effect.runPromise(recheckMarked(planRowsOf(db()), life.module.context.calendar).pipe(Effect.provide(CLOCK)))).toBe(1);
    expect(checkOf("Groceries")).toEqual({ rule: "plan", place: null });
    expect(marked()).toEqual([]);
    expect(life.archive.calendar.sink.rowsOf(PLANS).find((row) => row.facts.title === "Groceries")!.facts.standing).not.toBe("confirmed");
    expect(await Effect.runPromise(recheckMarked(planRowsOf(db()), life.module.context.calendar).pipe(Effect.provide(CLOCK)))).toBe(0);
  });

  it("wait, marked, while his photographs are still to come, and are checked once they have come or never will", async () => {
    const photos = (loaded: boolean, canLoad: boolean) => Layer.succeed(PhotoPlaces, { canLoad: Effect.succeed(canLoad), between: () => Effect.succeed(loaded ? [] : null) });
    const recheck = (layer: Layer.Layer<PhotoPlaces>) => Effect.runPromise(recheckMarked(planRowsOf(db()), life.module.context.calendar).pipe(Effect.provide(Layer.merge(layer, CLOCK))));
    const mark = () => db().prepare("INSERT INTO plan_recheck (plan_id) VALUES (?)").run(idOf("Groceries"));
    mark();
    expect(await recheck(photos(false, true))).toBeNull();
    expect(marked()).toEqual([idOf("Groceries")]);
    expect(await recheck(photos(true, true))).toBe(1);
    expect(marked()).toEqual([]);
    mark();
    expect(await recheck(photos(false, false))).toBe(1);
    expect(marked()).toEqual([]);
  });

  effectIt.effect("wait for his photographs half an hour at most, saying so: checked once they come, and left marked for the next start when they never do", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      let loaded = false;
      const layer = Layer.succeed(PhotoPlaces, { canLoad: Effect.succeed(true), between: () => Effect.sync(() => (loaded ? [] : null)) });
      const lines: string[] = [];
      const waiting = () => recheckWhenPhotos(planRowsOf(db()), life.module.context.calendar, (line) => void lines.push(line)).pipe(Effect.provide(layer), Effect.forkChild({ startImmediately: true }));
      const mark = () => db().prepare("INSERT INTO plan_recheck (plan_id) VALUES (?)").run(idOf("Groceries"));
      const WAITING = "the plans marked to be checked again wait for his photos to be loaded, at most 30 minutes";

      mark();
      const comes = yield* waiting();
      yield* TestClock.adjust("10 minutes");
      expect(marked()).toEqual([idOf("Groceries")]);
      loaded = true;
      yield* TestClock.adjust("1 minute");
      expect(yield* Fiber.join(comes)).toBe(1);
      expect(marked()).toEqual([]);
      expect(lines).toEqual([WAITING]);

      loaded = false;
      lines.length = 0;
      mark();
      const never = yield* waiting();
      yield* TestClock.adjust("29 minutes");
      expect(lines).toEqual([WAITING]);
      yield* TestClock.adjust("2 minutes");
      expect(yield* Fiber.join(never)).toBeNull();
      expect(marked()).toEqual([idOf("Groceries")]);
      expect(lines).toEqual([WAITING, "his photos were not loaded within 30 minutes: the plans marked to be checked again stay marked, checked as the server next starts"]);
    }));
});
