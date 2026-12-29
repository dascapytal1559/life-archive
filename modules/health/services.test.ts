// The services the health module shares (services.ts), as this module alone can hold them: each tag's key, which is the
// service's identity at run time, so another module's tag of that key (a made-up one here) is the same service; and
// each tag's shape, as the compiler holds it to the shape written here (`npm run typecheck`), field for field.
//
// That its copy of Exercise is the exercise module's, and that the exercise module's copy of RunsByHand is this one,
// holds only beside that module: shipped/modules/health/services.test.ts and shipped/modules/exercise/services.test.ts.
// What the module does with Exercise offered (a made-up one) and not: server/health.test.ts's route.

import { describe, expect, expectTypeOf, it } from "vitest";
import { Context, serviceKey, type Effect, type ServiceKey } from "life-archive/sdk/server.ts";
import { Exercise, RunsByHand, type Peak, type Run } from "./services.ts";

/** Each service the module shares, its tag and the key it keeps: the one it offers, then the one it asks for. */
const KEYS: ReadonlyArray<readonly [Context.Key<unknown, unknown>, ServiceKey]> = [
  [RunsByHand, "life-archive/RunsByHand"],
  [Exercise, "life-archive/Exercise"],
];

describe("the services the health module shares", () => {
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
    expectTypeOf<RunsByHand["Service"]>().toEqualTypeOf<{ readonly runs: Effect.Effect<readonly Run[], Error> }>();
    expectTypeOf<Exercise["Service"]>().toEqualTypeOf<{ readonly peak: Effect.Effect<Peak | null> }>();
  });
});
