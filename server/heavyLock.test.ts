// The machine-wide lock for heavy runs (heavyLock.ts): its file, the machine's under the home folder unless
// HEAVY_TEST_LOCK names another or says off. Then on a lock file of the test's own: none named, none taken; one
// held, the next waits its turn and gives up at its limit, saying so, or when its wait is given up; let go, the next
// takes it, at once when the release is done.

import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type HeldLock, LockNotTaken, lockTool } from "./fileLock.ts";
import { defaultLockFile, heavyLockFile, LOCK_ENV, LOCK_OFF, takeHeavyLock } from "./heavyLock.ts";

const LOCK_FILE = new URL("./heavyLock.ts", import.meta.url).href;

let folder: string;
let held: HeldLock[];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "life-archive-heavy-lock-"));
  held = [];
});

afterEach(async () => {
  await Promise.all(held.map((lock) => lock.release()));
  rmSync(folder, { recursive: true, force: true });
});

it("finds the lock's file under the home folder unless HEAVY_TEST_LOCK names another, and none when it says off", () => {
  const home = folder;
  const machine = join(home, ".local", "state", "heavy-test.lock");
  expect(defaultLockFile(home)).toBe(machine);
  expect(heavyLockFile({}, home)).toBe(machine);
  expect(existsSync(machine)).toBe(true);
  expect(heavyLockFile({ [LOCK_ENV]: "" }, home)).toBe(machine);
  expect(heavyLockFile({ [LOCK_ENV]: "  " }, home)).toBe(machine);
  expect(heavyLockFile({ [LOCK_ENV]: "/made-up/elsewhere/heavy.lock" }, home)).toBe("/made-up/elsewhere/heavy.lock");
  expect(heavyLockFile({ [LOCK_ENV]: LOCK_OFF }, home)).toBeNull();
  expect(heavyLockFile({ [LOCK_ENV]: " off " }, home)).toBeNull();
});

// A folder's mode keeps no one out as root.
it.skipIf(process.getuid?.() === 0)("goes without the lock, saying so, when the default file cannot be made, but keeps a named one", async () => {
  const home = join(folder, "home");
  mkdirSync(home, { mode: 0o500 });
  try {
    const said: string[] = [];
    expect(heavyLockFile({}, home, (line) => said.push(line))).toBeNull();
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`The heavy-run lock's default file ${defaultLockFile(home)} cannot be made or opened (`);
    expect(said[0]).toContain("so heavy runs go without waiting their turn");
    const named = join(home, "named", "heavy.lock");
    expect(heavyLockFile({ [LOCK_ENV]: named }, home, (line) => said.push(line))).toBe(named);
    expect(said).toHaveLength(1);
    if (lockTool() !== null) await expect(takeHeavyLock({ file: named, what: "the test run", say: () => {} })).rejects.toThrow();
  } finally {
    chmodSync(home, 0o700);
  }
});

it("takes no lock when none is named", async () => {
  const said: string[] = [];
  expect(await takeHeavyLock({ file: "", what: "the test run", say: (line) => said.push(line) })).toBeNull();
  expect(await takeHeavyLock({ file: null, what: "the test run", say: (line) => said.push(line) })).toBeNull();
  expect(said).toEqual([]);
});

it("runs without waiting, and says so, where there is neither lockf nor flock", async () => {
  const said: string[] = [];
  expect(await takeHeavyLock({ file: join(folder, "heavy.lock"), what: "the test run", say: (line) => said.push(line), path: folder })).toBeNull();
  expect(said).toEqual([`The heavy-run lock is ${join(folder, "heavy.lock")}, but this machine has neither lockf nor flock, so the test run runs without waiting its turn.`]);
});

it.skipIf(lockTool() === null)("makes a second run wait its turn, give up at its limit, and take the lock once it is let go", async () => {
  // In a folder that is not there yet: it is made.
  const file = join(folder, "state", "heavy.lock");
  const said: string[] = [];
  const first = await takeHeavyLock({ file, what: "the first run", say: (line) => said.push(line) });
  expect(first).not.toBeNull();
  held.push(first!);
  expect(first!.waitedMs).toBeLessThan(1000);

  const refused = takeHeavyLock({ file, what: "the second run", waitSeconds: 2, say: (line) => said.push(line) });
  await expect(refused).rejects.toThrow(LockNotTaken);
  await expect(refused).rejects.toThrow(`Waited 2 s for the heavy-run lock ${file}, which another heavy run (a test run or a big local model) still holds, and gave up. If none is going (a stuck or forgotten one), find its holder with: lsof ${file}`);
  expect(said).toEqual([`Waiting for another heavy run to finish before the second run (the lock ${file}, at most 2 s)...`]);

  const taken = await takeHeavyLock({
    file,
    what: "the third run",
    say: (line) => {
      said.push(line);
      if (line.startsWith("Waiting for")) void first!.release();
    },
  });
  held.push(taken!);
  expect(taken!.waitedMs).toBeGreaterThanOrEqual(1000);
  expect(said.at(-1)).toMatch(/^Took the heavy-run lock after \d s; the third run starts now\.$/);
});

// A test run under load took a lock just let go and found it still held (heavyTests.test.ts, 29 December 2026). Tried
// once each time, with no wait to hide it; several times, as a holder that happens to end fast hides it too.
it.skipIf(lockTool() === null)("has let the lock go once its release is done, so the next takes it without waiting", async () => {
  const file = join(folder, "heavy.lock");
  for (let turn = 1; turn <= 5; turn++) {
    const lock = await takeHeavyLock({ file, what: `run ${turn}`, waitSeconds: 0, say: () => {} });
    expect(lock).not.toBeNull();
    held.push(lock!);
    await lock!.release();
  }
});

it.skipIf(lockTool() === null)("takes nothing when its wait is given up, and leaves the lock to the next", async () => {
  const file = join(folder, "heavy.lock");
  const first = await takeHeavyLock({ file, what: "the first run", say: () => {} });
  held.push(first!);
  const giving = new AbortController();
  const waiting = takeHeavyLock({ file, what: "a model", say: () => {}, signal: giving.signal });
  setTimeout(() => giving.abort(), 300);
  await expect(waiting).rejects.toThrow(`The wait for the heavy-run lock ${file} was given up.`);
  await first!.release();
  // The given-up wait holds nothing: the next takes the lock at once.
  const next = await takeHeavyLock({ file, what: "the next run", waitSeconds: 5, say: () => {} });
  held.push(next!);
  expect(next!.waitedMs).toBeLessThan(1000);
  await expect(takeHeavyLock({ file, what: "a late one", signal: AbortSignal.abort() })).rejects.toThrow(`The wait for the heavy-run lock ${file} was given up before it began.`);
});

it.skipIf(lockTool() === null)("goes on in the turn of a process it runs under that holds the lock, instead of waiting on itself", { timeout: 30_000 }, () => {
  const file = join(folder, "heavy.lock");
  const tool = lockTool()!;
  // A run wrapped in the lock tool on the same file, as whoever starts a run may wrap it.
  const inner = `const { takeHeavyLock } = await import(${JSON.stringify(LOCK_FILE)}); const said = []; const lock = await takeHeavyLock({ file: ${JSON.stringify(file)}, what: "the inner run", waitSeconds: 20, say: (line) => said.push(line) }); console.log(JSON.stringify({ lock, said }));`;
  const ran = spawnSync(tool.path, tool.args(file, 5, [process.execPath, "--no-warnings", "--input-type=module", "-e", inner]), { encoding: "utf8" });
  expect(ran.status, ran.stderr).toBe(0);
  const { lock, said } = JSON.parse(ran.stdout) as { lock: unknown; said: string[] };
  expect(lock).toBeNull();
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(new RegExp(`^The heavy-run lock ${file.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} is held by process \\d+, which this run was started under, so the inner run runs in that turn\\.$`));
});
