// The test run's folder (testRun.ts): what is made in it is made once among everyone who asks at the same time, whole
// or not at all, a make that fails gives the turn to the next, a turn whose worker died is taken from it, and outside a
// run nothing is shared.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { RUN_FOLDER_ENV, runFolder, sharedOnce } from "./testRun.ts";

let run: string;
let before: string | undefined;

beforeEach(async () => {
  before = process.env[RUN_FOLDER_ENV];
  run = await mkdtemp(join(tmpdir(), "life-archive-test-run-test-"));
  process.env[RUN_FOLDER_ENV] = run;
});

afterEach(async () => {
  if (before === undefined) delete process.env[RUN_FOLDER_ENV];
  else process.env[RUN_FOLDER_ENV] = before;
  await rm(run, { recursive: true, force: true });
});

it("is made once among those who ask at the same time, and found whole by each", async () => {
  let makes = 0;
  const make = async (folder: string) => {
    makes++;
    await new Promise((resolve) => setTimeout(resolve, 20));
    await writeFile(join(folder, "made"), "whole");
  };
  // Each looks inside the moment it is answered: never at a folder still being made.
  const found = await Promise.all(Array.from({ length: 5 }, () =>
    sharedOnce("made-up", make).then(async (folder) => [folder, await readFile(join(folder!, "made"), "utf8").catch(() => "not whole")])));
  expect(makes).toBe(1);
  expect(found).toEqual(Array.from({ length: 5 }, () => [join(run, "made-up"), "whole"]));
  // Asked again, it is there: nothing is made.
  expect(await sharedOnce("made-up", make)).toBe(join(run, "made-up"));
  expect(makes).toBe(1);
});

it("gives the turn to the next when a make fails, leaving nothing half made", async () => {
  // The first holds the turn, half made, until the second asks; then it fails.
  let held!: () => void;
  let ask!: () => void;
  const holding = new Promise<void>((resolve) => (held = resolve));
  const asked = new Promise<void>((resolve) => (ask = resolve));
  const failing = sharedOnce("made-up", async (folder) => {
    await writeFile(join(folder, "half"), "half made");
    held();
    await asked;
    throw new Error("a made-up failure");
  });
  await holding;
  const waiting = sharedOnce("made-up", (folder) => writeFile(join(folder, "made"), "whole"));
  ask();
  await expect(failing).rejects.toThrow("a made-up failure");
  expect(await readdir(await waiting as string)).toEqual(["made"]);
  expect((await readdir(run)).filter((name) => name !== "made-up.making")).toEqual(["made-up"]);
});

it("takes the turn of a worker that died making it", async () => {
  const worker = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await once(worker, "exit");
  await mkdir(join(run, "made-up.making"));
  await writeFile(join(run, "made-up.making", "pid"), String(worker.pid));
  const folder = await sharedOnce("made-up", (making) => writeFile(join(making, "made"), "whole"));
  expect(await readFile(join(folder!, "made"), "utf8")).toBe("whole");
  expect((await readdir(run)).filter((name) => name !== "made-up.making")).toEqual(["made-up"]);
});

it("shares nothing outside a run", async () => {
  delete process.env[RUN_FOLDER_ENV];
  expect(runFolder()).toBeNull();
  expect(await sharedOnce("made-up", () => Promise.reject(new Error("never made")))).toBeNull();
  process.env[RUN_FOLDER_ENV] = join(run, "gone");
  expect(runFolder()).toBeNull();
});
