// The migration requires the browser to be handed back even if the SSH client disappears without a release.
import { PassThrough } from "node:stream";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { whileLinked } from "./link.ts";

it("interrupts the holder and waits for its cleanup on EOF, and closes the input on normal release", async () => {
  const input = new PassThrough();
  const events: string[] = [];
  const holder = Effect.scoped(Effect.gen(function* () {
    yield* Effect.addFinalizer(() => Effect.sync(() => events.push("released")));
    input.end("here\n");
    return yield* Effect.never;
  }));
  await Effect.runPromise(whileLinked(holder, input));
  expect(events).toEqual(["released"]);
  const active = new PassThrough();
  await Effect.runPromise(whileLinked(Effect.succeed("released"), active));
  expect(active.destroyed).toBe(true);
});
