// A big local model's turn (modelTurn.ts), on a lock file of the test's own: none named, none taken; held until its
// scope closes, the next waiting until then; a wait past its limit fails saying so; a wait interrupted takes nothing.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Exit, Fiber } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { lockTool } from "./fileLock.ts";
import { takeHeavyLock } from "./heavyLock.ts";
import { modelsLock, modelTurn, MODELS_LOCK, TurnNotTaken } from "./modelTurn.ts";

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "life-archive-model-turn-"));
  file = join(folder, "heavy.lock");
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("reads the lock's file from MODELS_LOCK, its ~/ as the home folder, and waits for nothing with none", async () => {
  expect(modelsLock({ [MODELS_LOCK]: file })).toBe(file);
  expect(modelsLock({ [MODELS_LOCK]: "~/.local/state/heavy.lock" })).toMatch(/\/\.local\/state\/heavy\.lock$/);
  await Effect.runPromise(Effect.scoped(modelTurn("a made-up model", { lock: null })));
});

it.skipIf(lockTool() === null)("holds the turn until its scope closes, the next model waiting until then", async () => {
  const said: string[] = [];
  const order: string[] = [];
  let firstLoaded: () => void = () => {};
  const loaded = new Promise<void>((done) => (firstLoaded = done));
  let secondSeen: () => void = () => {};
  const seen = new Promise<void>((done) => (secondSeen = done));
  const model = (name: string, say: (line: string) => void, inTurn: () => Promise<void>) =>
    Effect.scoped(
      Effect.gen(function* () {
        yield* modelTurn(name, { lock: file, say });
        order.push(`${name} loaded`);
        yield* Effect.promise(inTurn);
        order.push(`${name} stopped`);
      }),
    );
  // The first stops once the second says it waits, or has loaded beside it.
  const first = model("first", () => {}, () => {
    firstLoaded();
    return seen;
  });
  const hear = (line: string) => {
    said.push(line);
    secondSeen();
  };
  const second = Effect.andThen(Effect.promise(() => loaded), model("second", hear, async () => secondSeen()));
  await Effect.runPromise(Effect.all([first, second], { concurrency: 2 }));
  expect(order).toEqual(["first loaded", "first stopped", "second loaded", "second stopped"]);
  expect(said[0]).toBe(`Waiting for another heavy run to finish before second (the lock ${file}, at most 180 min)...`);
  expect(said[1]).toMatch(/^Took the heavy-run lock after \d s; second starts now\.$/);
});

it.skipIf(lockTool() === null)("fails saying so when its wait runs out, and takes nothing when interrupted as it waits", async () => {
  const other = await takeHeavyLock({ file, what: "a heavy test run", say: () => {} });
  try {
    const refused = await Effect.runPromiseExit(Effect.scoped(modelTurn("Nemotron", { lock: file, waitSeconds: 1, say: () => {} })));
    expect(Exit.isFailure(refused)).toBe(true);
    const error = Exit.isFailure(refused) ? refused.cause.reasons.find((reason) => reason._tag === "Fail")?.error : null;
    expect(error).toBeInstanceOf(TurnNotTaken);
    expect((error as TurnNotTaken).message).toMatch(/^Nemotron did not get its turn: Waited 1 s for the heavy-run lock /);
    expect((error as TurnNotTaken).timedOut).toBe(true);
    // A lock that cannot be made fails at once, and no wait ran out.
    const unmade = await Effect.runPromise(Effect.flip(Effect.scoped(modelTurn("Nemotron", { lock: join(file, "under-a-file.lock"), say: () => {} }))));
    expect(unmade.timedOut).toBe(false);

    let saw: (waits: boolean) => void = () => {};
    const waits = new Promise<boolean>((done) => (saw = done));
    const gemma = modelTurn("Gemma", { lock: file, say: () => saw(true) });
    const waiting = Effect.runFork(Effect.scoped(gemma.pipe(Effect.andThen(Effect.sync(() => saw(false))), Effect.andThen(Effect.never))));
    expect(await waits).toBe(true);
    await Effect.runPromise(Fiber.interrupt(waiting));
  } finally {
    await other?.release();
  }
  // Nothing was left holding it: the next takes it at once.
  const next = await takeHeavyLock({ file, what: "the next", waitSeconds: 0, say: () => {} });
  await next!.release();
});
