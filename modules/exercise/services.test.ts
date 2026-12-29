// The services the exercise module shares (services.ts), as this module alone can hold them: each tag's key, which is the
// service's identity at run time, so another module's tag of that key (a made-up one here) is the same service; and
// each tag's shape, as the compiler holds it to the shape written here (`npm run typecheck`), field for field.
//
// That each copy it keeps is its offerer's (the health module's RunsByHand, the rituals module's RitualWorkouts and
// RitualHabits), and that the health module's copy of Exercise and the location-history module's of LocalMaps are this
// module's, holds only beside those modules: shipped/modules/exercise/services.test.ts,
// shipped/modules/health/services.test.ts and shipped/modules/location-history/services.test.ts. What the module does with each
// service it asks for, offered (a made-up one) and not: server/exercise.test.ts (RunsByHand, RitualWorkouts) and
// server/pillars.test.ts (RitualHabits).

import { describe, expect, expectTypeOf, it } from "vitest";
import { Context, serviceKey, type Effect, type ServiceKey } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { Exercise, ExerciseSessions, LocalMaps, RitualHabits, RitualWorkouts, RunsByHand, type ExerciseSession, type HabitDay, type LocalMapRegion, type LoggedWorkout, type Peak, type Run } from "./services.ts";

/** Each service the module shares, its tag and the key it keeps: the three it offers, then the three it asks for. */
const KEYS: ReadonlyArray<readonly [Context.Key<unknown, unknown>, ServiceKey]> = [
  [Exercise, "life-archive/Exercise"],
  [LocalMaps, "life-archive/LocalMaps"],
  [ExerciseSessions, "life-archive/ExerciseSessions"],
  [RunsByHand, "life-archive/RunsByHand"],
  [RitualWorkouts, "life-archive/RitualWorkouts"],
  [RitualHabits, "life-archive/RitualHabits"],
];

describe("the services the exercise module shares", () => {
  it("keep their keys, so another module's tag of the same key is the same service, either way round", () => {
    for (const [tag, key] of KEYS) {
      expect(tag.key).toBe(key);
      class Other extends serviceKey<Other, unknown>()(key) {}
      const other: Context.Key<unknown, unknown> = Other;
      const offered = { made: "up" };
      expect([key, Context.get(Context.make(other, offered), tag)]).toEqual([key, offered]);
      expect([key, Context.get(Context.make(tag, offered), other)]).toEqual([key, offered]);
    }
  });

  it("keep their shapes", () => {
    expectTypeOf<Exercise["Service"]>().toEqualTypeOf<{ readonly peak: Effect.Effect<Peak | null> }>();
    expectTypeOf<LocalMaps["Service"]>().toEqualTypeOf<{
      readonly regions: Effect.Effect<readonly LocalMapRegion[]>;
      readonly tile: (region: string, z: number, x: number, y: number) => Effect.Effect<Uint8Array | null>;
      readonly glyphs: (font: string, range: string) => Effect.Effect<Uint8Array | null>;
    }>();
    expectTypeOf<ExerciseSessions["Service"]>().toEqualTypeOf<{
      readonly between: (from: number, to: number) => Effect.Effect<readonly ExerciseSession[]>;
      readonly copiesOf: (key: EntryKey) => Effect.Effect<readonly EntryKey[]>;
    }>();
    expectTypeOf<RunsByHand["Service"]>().toEqualTypeOf<{ readonly runs: Effect.Effect<readonly Run[], Error> }>();
    expectTypeOf<RitualWorkouts["Service"]>().toEqualTypeOf<{ readonly logged: Effect.Effect<readonly LoggedWorkout[], Error> }>();
    expectTypeOf<RitualHabits["Service"]>().toEqualTypeOf<{ readonly days: Effect.Effect<readonly HabitDay[]> }>();
  });
});
