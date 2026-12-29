// The composed modules as the server runs them (running.ts), on made-up modules, the clock moved by hand (TestClock):
// one module's services that fail as they are built break that module alone, at its start, letting go of what they had
// built, while every other module's services are offered; and a module's work that fails two seconds after it started,
// dies or simply ends is said in one line naming it and kept in the record of the start (record.ts), the module still
// on, while work interrupted as the server stops says nothing.

import { describe, expect, it } from "@effect/vitest";
import { Context, Effect, Exit, Layer, Option, Scope } from "effect";
import { TestClock } from "effect/testing";
import type { AnyModuleDefinition } from "../../sdk/server.ts";
import { GardenHarvest } from "../fixtures/garden/services.ts";
import type { ComposedModule, ModuleAnswers } from "./compose.ts";
import { StartRecord } from "./record.ts";
import { buildModuleServices, runModuleWork, stoppedBy } from "./running.ts";

/** A service of a made-up module's own, beside the garden's harvest. */
class Shed extends Context.Service<Shed, { readonly tools: number }>()("life-archive/MadeUpShed") {}

/** A made-up module, composed, with the answers given. */
const composed = (id: string, answers: Partial<ModuleAnswers>): ComposedModule => ({
  id,
  folder: `/made-up/modules/${id}`,
  mark: null,
  lines: {},
  definition: { id, routes: () => () => Effect.void, mounts: [`/made-up/${id}`] } as unknown as AnyModuleDefinition,
  db: null,
  context: { folder: "/made-up/archive" } as ComposedModule["context"],
  answers: { editors: [], ...answers },
});

describe("the modules' services, built", () => {
  it.effect("are each module's own: one that fails as it is built is broken at its start and lets go of what it built, and the others are offered", () =>
    Effect.gen(function* () {
      const released: string[] = [];
      const half = Layer.mergeAll(
        Layer.effect(Shed, Effect.acquireRelease(Effect.succeed({ tools: 3 }), () => Effect.sync(() => released.push("shed")))),
        Layer.effect(GardenHarvest, Effect.fail(new Error("a made-up harvest that fails as it is built"))),
      );
      const dies = Layer.effect(GardenHarvest, Effect.sync(() => {
        throw new Error("a made-up harvest that throws as it is built");
      }));
      const scope = yield* Scope.make();
      const built = yield* buildModuleServices([
        composed("fails-built", { services: half as unknown as Layer.Layer<never> }),
        composed("dies-built", { services: dies as Layer.Layer<never> }),
        composed("offers", { services: Layer.succeed(GardenHarvest, { picked: Effect.succeed([{ plant: "fern", day: "2026-11-02", grams: 5 }]) }) as Layer.Layer<never> }),
        composed("offers-none", {}),
      ]).pipe(Scope.provide(scope));
      expect(built.on.map((m) => m.id)).toEqual(["offers", "offers-none"]);
      expect(built.broken).toEqual([
        { id: "fails-built", folder: "/made-up/modules/fails-built", stage: "hooks", problem: "its services failed as they were built: a made-up harvest that fails as it is built", paths: ["/made-up/fails-built"] },
        { id: "dies-built", folder: "/made-up/modules/dies-built", stage: "hooks", problem: "its services failed as they were built: a made-up harvest that throws as it is built", paths: ["/made-up/dies-built"] },
      ]);
      // What the broken one built is let go at once; what is offered is the running module's alone.
      expect(released).toEqual(["shed"]);
      expect(Option.isNone(Context.getOption(built.services as Context.Context<Shed>, Shed))).toBe(true);
      const harvest = Context.get(built.services as Context.Context<GardenHarvest>, GardenHarvest);
      expect(yield* harvest.picked).toEqual([{ plant: "fern", day: "2026-11-02", grams: 5 }]);
      yield* Scope.close(scope, Exit.void);
    }));
});

describe("the services the modules offer, as claims", () => {
  it.effect("are granted in the order claims are granted: a key another module offers already refuses the later one whole, at its claims, and what it built is let go", () =>
    Effect.gen(function* () {
      const released: string[] = [];
      const harvest = (by: string) => Layer.effect(GardenHarvest, Effect.acquireRelease(Effect.succeed({ picked: Effect.succeed([{ plant: by, day: "2026-11-03", grams: 1 }]) }), () => Effect.sync(() => released.push(by))));
      const scope = yield* Scope.make();
      const built = yield* buildModuleServices([
        { ...composed("orchard", { services: harvest("orchard") as Layer.Layer<never> }), name: "Orchard", beside: true as const },
        composed("allotment", { services: harvest("allotment") as Layer.Layer<never> }),
        composed("shed", { services: Layer.succeed(Shed, { tools: 2 }) as Layer.Layer<never> }),
      ]).pipe(Scope.provide(scope));
      // The allotment is in the checkout, so it comes first; the orchard, kept beside it, is refused; the shed,
      // offering a service of its own, stands beside the allotment (what Effect keeps of a built Layer is no one's claim).
      expect(built.on.map((m) => m.id)).toEqual(["allotment", "shed"]);
      expect([...built.services.mapUnsafe.keys()].sort()).toEqual(["life-archive/GardenHarvest", "life-archive/MadeUpShed"]);
      expect(built.broken).toEqual([{ id: "orchard", folder: "/made-up/modules/orchard", stage: "claims", problem: "Orchard (orchard) claims the service life-archive/GardenHarvest, which the module allotment holds", says: "It asks for the service life-archive/GardenHarvest, which allotment already has." }]);
      expect(released).toEqual(["orchard"]);
      expect(yield* Context.get(built.services as Context.Context<GardenHarvest>, GardenHarvest).picked).toEqual([{ plant: "allotment", day: "2026-11-03", grams: 1 }]);
      yield* Scope.close(scope, Exit.void);
    }));
});

describe("the modules' work", () => {
  it.effect("that fails two seconds after it started, dies or ends is said and kept in the record, the module still on; interrupted, it says nothing", () =>
    Effect.gen(function* () {
      const lines: string[] = [];
      const modules = [
        composed("fails-late", { work: Effect.sleep("2 seconds").pipe(Effect.andThen(Effect.fail(new Error("a made-up work that fails")))) as unknown as Effect.Effect<void> }),
        composed("dies-late", { work: Effect.sleep("3 seconds").pipe(Effect.andThen(Effect.die(new Error("a made-up work that dies")))) }),
        composed("ends", { work: Effect.void }),
        composed("watches", { work: Effect.never }),
        composed("idle", {}),
      ];
      const record = new StartRecord({ on: modules, off: [], broken: [] }, 0);
      const scope = yield* Scope.make();
      yield* runModuleWork(modules, record, (line) => lines.push(line)).pipe(Scope.provide(scope));
      yield* TestClock.adjust("1 second");
      expect(lines).toEqual(["[modules] the ends module's work ended: it had no more to do"]);
      yield* TestClock.adjust("1 second");
      expect(lines.at(-1)).toBe("[modules] the fails-late module's work stopped: it failed: a made-up work that fails; the module stays on, and its work runs again when the server restarts");
      yield* TestClock.adjust("1 second");
      expect(lines.at(-1)).toBe("[modules] the dies-late module's work stopped: it died: a made-up work that dies; the module stays on, and its work runs again when the server restarts");
      expect(record.entries()).toEqual([
        { id: "dies-late", state: "on", stopped: [{ at: 3_000, how: "died", why: "a made-up work that dies" }] },
        { id: "ends", state: "on", stopped: [{ at: 0, how: "ended", why: "it ended" }] },
        { id: "fails-late", state: "on", stopped: [{ at: 2_000, how: "failed", why: "a made-up work that fails" }] },
        { id: "idle", state: "on", stopped: [] },
        { id: "watches", state: "on", stopped: [] },
      ]);
      // The server stopping interrupts what still runs, which is no stop to say.
      yield* Scope.close(scope, Exit.void);
      expect(lines).toHaveLength(3);
      expect(record.entries().find((e) => e.id === "watches")).toEqual({ id: "watches", state: "on", stopped: [] });
    }));

  it("is interrupted as it is stopped, which is said as no stop at all", () => {
    expect(stoppedBy(Exit.interrupt(1), 5)).toBeNull();
    expect(stoppedBy(Exit.void, 5)).toEqual({ at: 5, how: "ended", why: "it ended" });
  });
});
