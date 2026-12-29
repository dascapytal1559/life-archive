// The heavy tests' list (heavyTests.ts): the repository's list names test files that are there; a run is heavy by a
// listed file or by its size. And the
// plugin's queue: on by default, a heavy run waits its turn on the machine's file with no setting made, a small one
// never; HEAVY_TEST_LOCK names another file or turns it off; what a run starts is handed "off"; and a run that has its
// place in Infinitary's line never waits (a run held 6 processors idle for 10 minutes that way, 29 December 2026).

import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { Reporter } from "vitest/node";
import { lockTool } from "../../server/fileLock.ts";
import { defaultLockFile, LINE_PLACE_ENV, LOCK_ENV, LOCK_OFF, takeHeavyLock } from "../../server/heavyLock.ts";
import { HEAVY_FILE, HEAVY_FILE_COUNT, heavyListProblems, heavyTests, isHeavyRun, readHeavyTests } from "./heavyTests.ts";

it("lists only test files that are in the repository, each with what it guards", () => {
  expect(heavyListProblems()).toEqual([]);
  expect(Object.keys(readHeavyTests()).length).toBeGreaterThan(0);
});

it("says each entry whose file is gone, that is no test file or says nothing, and passes over an absent first-party module's", () => {
  const root = mkdtempSync(join(tmpdir(), "life-archive-heavy-list-"));
  try {
    mkdirSync(join(root, "server"));
    writeFileSync(join(root, "server", "slow.test.ts"), "");
    writeFileSync(join(root, HEAVY_FILE), JSON.stringify({
      "server/slow.test.ts": "A made-up slow test",
      "server/gone.test.ts": "One that was deleted",
      "server/slow.ts": "Not a test",
      "modules/pond/server/deep.test.ts": "A module that is not here",
      "modules/kept/server/deep.test.ts": "A module that is here, without the file",
      "server/quiet.test.ts": " ",
    }));
    writeFileSync(join(root, "server", "quiet.test.ts"), "");
    expect(heavyListProblems(root, new Set(["pond"]))).toEqual([
      "server/gone.test.ts is no longer in the repository: remove it from heavy-tests.json.",
      "server/slow.ts in heavy-tests.json is no test file: list test files only, by their paths from the repository's root.",
      "modules/kept/server/deep.test.ts is no longer in the repository: remove it from heavy-tests.json.",
      "server/quiet.test.ts in heavy-tests.json says nothing of what it guards: write that, and why it is heavy.",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("passes over shipped/'s entries in a copy of the core alone, which has no shipped/, and not where shipped/ is", () => {
  const root = mkdtempSync(join(tmpdir(), "life-archive-heavy-list-"));
  try {
    writeFileSync(join(root, HEAVY_FILE), JSON.stringify({ "shipped/tools/slow.test.ts": "A shipped test, absent with shipped/" }));
    expect(heavyListProblems(root, new Set())).toEqual([]);
    mkdirSync(join(root, "shipped"));
    expect(heavyListProblems(root, new Set())).toEqual(["shipped/tools/slow.test.ts is no longer in the repository: remove it from heavy-tests.json."]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("calls a run heavy when it holds a listed file or more files than the limit", () => {
  const listed = { "server/listed.test.ts": "slow" };
  const many = Array.from({ length: HEAVY_FILE_COUNT + 1 }, (_, i) => `server/f${i}.test.ts`);
  expect(isHeavyRun(["server/a.test.ts"], listed)).toBe(false);
  expect(isHeavyRun(many.slice(1), listed)).toBe(false);
  expect(isHeavyRun(many, listed)).toBe(true);
  expect(isHeavyRun(["server/listed.test.ts"], listed)).toBe(true);
});

/** The plugin's reporter, made with HEAVY_TEST_LOCK as `setting` (undefined: unset), the home folder `home` and the line's place `place` (none unless given, whatever this run itself has); and what it left HEAVY_TEST_LOCK as, for what the run starts. */
function pluginUnder(setting: string | undefined, home: string, place = ""): { reporter: Reporter; handedOn: string | undefined } {
  vi.stubEnv("HOME", home);
  vi.stubEnv(LOCK_ENV, setting);
  vi.stubEnv(LINE_PLACE_ENV, place);
  let handedOn: string | undefined;
  let plugin: ReturnType<typeof heavyTests>;
  try {
    plugin = heavyTests(home);
    handedOn = process.env[LOCK_ENV];
  } finally {
    vi.unstubAllEnvs();
  }
  const reporters: Reporter[] = [];
  (plugin as { configureVitest: (run: unknown) => void }).configureVitest({ vitest: { config: { reporters } } });
  return { reporter: reporters[0]!, handedOn };
}

/**
 * Whether the reporter's start of a run of `count` test files waits its turn while another run holds `file`: true once
 * it says it is waiting (as a start still waiting does after a second), false once it has started.
 */
async function waitsWhileHeld(reporter: Reporter, count: number, file: string, home: string): Promise<boolean> {
  const held = await takeHeavyLock({ file, what: "another run", say: () => {} });
  let saidWaiting: () => void = () => {};
  const waiting = new Promise<boolean>((done) => (saidWaiting = () => done(true)));
  const said = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    if (String(line).startsWith("Waiting for")) saidWaiting();
  });
  const files = Array.from({ length: count }, (_, i) => ({ moduleId: join(home, `t${i}.test.ts`) }));
  const start = Promise.resolve(reporter.onTestRunStart!(files as never)).then(() => false);
  try {
    return await Promise.race([start, waiting]);
  } finally {
    await held!.release();
    await start;
    await reporter.onTestRunEnd!([], [], "passed");
    said.mockRestore();
  }
}

it.skipIf(lockTool() === null)("queues a heavy run on the machine's file with no setting made, never a small one, and hands what it starts the queue off", { timeout: 20_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "life-archive-heavy-home-"));
  try {
    const machine = defaultLockFile(home);
    expect(machine).toBe(join(home, ".local", "state", "heavy-test.lock"));
    const unset = pluginUnder(undefined, home);
    expect(unset.handedOn).toBe(LOCK_OFF);
    expect(await waitsWhileHeld(unset.reporter, HEAVY_FILE_COUNT + 1, machine, home)).toBe(true);
    expect(await waitsWhileHeld(pluginUnder(undefined, home).reporter, HEAVY_FILE_COUNT, machine, home)).toBe(false);
    // Empty is unset: the machine's file.
    expect(await waitsWhileHeld(pluginUnder("", home).reporter, HEAVY_FILE_COUNT + 1, machine, home)).toBe(true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

it.skipIf(lockTool() === null)("queues on the file HEAVY_TEST_LOCK names instead, and on none when it says off", { timeout: 20_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "life-archive-heavy-home-"));
  try {
    const other = join(home, "elsewhere", "heavy.lock");
    const named = pluginUnder(other, home);
    expect(named.handedOn).toBe(LOCK_OFF);
    expect(await waitsWhileHeld(named.reporter, HEAVY_FILE_COUNT + 1, defaultLockFile(home), home)).toBe(false);
    expect(await waitsWhileHeld(pluginUnder(other, home).reporter, HEAVY_FILE_COUNT + 1, other, home)).toBe(true);
    const off = pluginUnder(LOCK_OFF, home);
    expect(off.handedOn).toBe(LOCK_OFF);
    expect(await waitsWhileHeld(off.reporter, HEAVY_FILE_COUNT + 1, defaultLockFile(home), home)).toBe(false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

it.skipIf(lockTool() === null)("starts a heavy run that has its place in the line beside whoever holds the lock, and takes the lock when it is free", { timeout: 20_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "life-archive-heavy-home-"));
  try {
    const file = join(home, "heavy.lock");
    const { reporter } = pluginUnder(file, home, "a-made-up-place");
    expect(await waitsWhileHeld(reporter, HEAVY_FILE_COUNT + 1, file, home)).toBe(false);
    const files = Array.from({ length: HEAVY_FILE_COUNT + 1 }, (_, i) => ({ moduleId: join(home, `t${i}.test.ts`) }));
    await reporter.onTestRunStart!(files as never);
    await expect(takeHeavyLock({ file, what: "a model", waitSeconds: 0, say: () => {} })).rejects.toThrow("still holds");
    await reporter.onTestRunEnd!([], [], "passed");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

it.skipIf(process.getuid?.() === 0)("starts a heavy run without the lock, saying so, when the machine's file cannot be made", async () => {
  const home = mkdtempSync(join(tmpdir(), "life-archive-heavy-home-"));
  const said = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    chmodSync(home, 0o500);
    const { reporter, handedOn } = pluginUnder(undefined, home);
    expect(handedOn).toBe(LOCK_OFF);
    const files = Array.from({ length: HEAVY_FILE_COUNT + 1 }, (_, i) => ({ moduleId: join(home, `t${i}.test.ts`) }));
    await reporter.onTestRunStart!(files as never);
    await reporter.onTestRunEnd!([], [], "passed");
    expect(said.mock.calls.flat().join("\n")).toContain(`The heavy-run lock's default file ${defaultLockFile(home)} cannot be made or opened`);
  } finally {
    said.mockRestore();
    chmodSync(home, 0o700);
    rmSync(home, { recursive: true, force: true });
  }
});
