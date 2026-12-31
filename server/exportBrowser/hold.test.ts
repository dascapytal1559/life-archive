// The export browser's hold (hold.ts), with two made-up jobs on one scratch archive's browser (fixtures/madeUpBrowser.ts):
// while one holds it, the other steps aside at once or waits its bound and then steps aside, saying who holds it, or
// takes it once the first gives it back; a job's end, however it ends, quits the browser and gives the hold back; and a
// browser opened by hand is neither driven nor quit. No test opens an app: each job finds a made-up
// browser left running, quits it and starts another from the same made-up program.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deferred, Effect, Exit, Fiber } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { lockTool } from "../fileLock.ts";
import { byHand, madeUpBrowser, madeUpProgram, scratchBrowser } from "../fixtures/madeUpBrowser.ts";
import { sessionLog } from "./agents.ts";
import { type ExportBrowser, jobProcesses, quitBrowser } from "./browser.ts";
import { HOLDER_FILE, takeExportBrowser } from "./hold.ts";

let scratch: string;
let browser: ExportBrowser;
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), "export-browser-hold-"));
  browser = await scratchBrowser(join(scratch, "data"));
});
afterEach(() => rm(scratch, { recursive: true, force: true }));

/** A made-up job: its log, and the browser taken for its scope, holding it until `done` is let go. */
const job = (name: string, waitSeconds: number, done: Deferred.Deferred<void>, log: string[]) =>
  Effect.scoped(Effect.gen(function* () {
    yield* takeExportBrowser(browser, { job: name, waitSeconds, log: (line) => log.push(line), quitMs: 5000 });
    log.push(`${name} drives it`);
    yield* Deferred.await(done);
  }));

it.skipIf(lockTool() === null)("lets one job drive it at a time: a second steps aside at once, or waits its bound, saying who holds it", { timeout: 30_000 }, async () => {
  const first = await madeUpBrowser(browser, scratch);
  const firstLog: string[] = [];
  const firstDone = Deferred.makeUnsafe<void>();
  const running = Effect.runFork(job("the first made-up job", 0, firstDone, firstLog));
  try {
    await Effect.runPromise(Effect.gen(function* () {
      while (!firstLog.includes("the first made-up job drives it")) yield* Effect.sleep("20 millis");
    }));
    expect(firstLog).toEqual(["quit the export browser a job before left running, and started it anew", "the first made-up job drives it"]);
    expect(JSON.parse(await readFile(join(browser.folder, HOLDER_FILE), "utf8"))).toEqual({ job: "the first made-up job", pid: process.pid, since: expect.any(String) });

    // At once: it steps aside, and its log says who holds the browser.
    const secondLog: string[] = [];
    const aside = await Effect.runPromiseExit(job("the second made-up job", 0, Deferred.makeUnsafe<void>(), secondLog));
    expect(Exit.isFailure(aside) && aside.cause.toString()).toMatch(/ExportBrowserBusy/);
    const busy = Exit.isFailure(aside) ? (aside.cause.reasons[0] as { error?: { _tag: string; message: string } }).error : undefined;
    expect(busy?._tag).toBe("ExportBrowserBusy");
    expect(busy?.message).toMatch(new RegExp(`^the second made-up job steps aside: the export browser is held by the first made-up job \\(process ${process.pid}, since .+\\)$`));
    expect(secondLog).toEqual([]);

    // Waiting its bound: it says what it waits for, and steps aside past it.
    const waited = await Effect.runPromiseExit(job("the second made-up job", 1, Deferred.makeUnsafe<void>(), secondLog));
    const late = Exit.isFailure(waited) ? (waited.cause.reasons[0] as { error?: { message: string } }).error : undefined;
    expect(late?.message).toMatch(/^the second made-up job steps aside: the export browser is held by the first made-up job \(.+\), past the 1 s it waits$/);
    expect(secondLog).toEqual([expect.stringMatching(/^Waiting for the first made-up job \(process \d+, since .+\) to finish before the second made-up job \(the lock .+hold, at most 1 s\)\.\.\.$/)]);

    // Waiting long enough: it takes the hold once the first gives it back, the first's browser quit before, and starts its own.
    secondLog.length = 0;
    const secondDone = Deferred.makeUnsafe<void>();
    const second = Effect.runFork(job("the second made-up job", 20, secondDone, secondLog));
    await Effect.runPromise(Effect.gen(function* () {
      while (secondLog.length === 0) yield* Effect.sleep("20 millis");
    }));
    expect(secondLog).toEqual([expect.stringMatching(/^Waiting for the first made-up job/)]);
    expect(second.pollUnsafe()).toBeUndefined();
    Deferred.doneUnsafe(firstDone, Effect.void);
    await Effect.runPromise(Fiber.join(running));
    expect(firstLog.at(-1)).toBe("quit the export browser");
    Deferred.doneUnsafe(secondDone, Effect.void);
    await Effect.runPromise(Fiber.join(second));
    expect(secondLog).toEqual([
      expect.stringMatching(/^Waiting for the first made-up job/),
      expect.stringMatching(/^Took the export browser's hold after \d+ s; the second made-up job starts now\.$/),
      "started the export browser",
      "the second made-up job drives it",
      "quit the export browser",
    ]);
    expect(await jobProcesses(browser)).toEqual([]);
    expect(existsSync(join(browser.folder, HOLDER_FILE))).toBe(false);
  } finally {
    Deferred.doneUnsafe(firstDone, Effect.void);
    first.child.kill("SIGKILL");
    await quitBrowser(browser, 5000);
  }
});

it.skipIf(lockTool() === null)("gives the hold back and quits the browser when a job fails or is stopped, so the next takes it at once", { timeout: 30_000 }, async () => {
  const one = await madeUpBrowser(browser, scratch);
  const log: string[] = [];
  try {
    const failed = await Effect.runPromiseExit(Effect.scoped(takeExportBrowser(browser, { job: "a failing made-up job", waitSeconds: 0, log: (line) => log.push(line), quitMs: 5000 }).pipe(
      Effect.andThen(Effect.fail("the made-up job's own failure")),
    )));
    expect(Exit.isFailure(failed)).toBe(true);
    expect(log).toEqual(["quit the export browser a job before left running, and started it anew", "quit the export browser"]);
    expect(await jobProcesses(browser)).toEqual([]);
    const stoppedLog: string[] = [];
    const stopped = Effect.runFork(Effect.scoped(takeExportBrowser(browser, { job: "a stopped made-up job", waitSeconds: 0, log: (line) => stoppedLog.push(line), quitMs: 5000 }).pipe(Effect.andThen(Effect.never))));
    await Effect.runPromise(Effect.gen(function* () {
      while (!stoppedLog.includes("started the export browser")) yield* Effect.sleep("20 millis");
    }));
    await Effect.runPromise(Fiber.interrupt(stopped));
    expect(await jobProcesses(browser)).toEqual([]);
    const next: string[] = [];
    await Effect.runPromise(Effect.scoped(takeExportBrowser(browser, { job: "the next made-up job", waitSeconds: 0, log: (line) => next.push(line), quitMs: 5000 })));
    expect(next).toEqual(["started the export browser", "quit the export browser"]);
  } finally {
    one.child.kill("SIGKILL");
    await quitBrowser(browser, 5000);
  }
});

it.skipIf(lockTool() === null)("never drives or quits a browser opened by hand, and gives its hold back", { timeout: 30_000 }, async () => {
  const his = await byHand(browser);
  try {
    for (const name of ["a made-up job", "the next made-up job"]) {
      const refused = await Effect.runPromiseExit(Effect.scoped(takeExportBrowser(browser, { job: name, waitSeconds: 0, log: () => {} })));
      const error = Exit.isFailure(refused) ? (refused.cause.reasons[0] as { error?: { _tag: string; reason: string } }).error : undefined;
      expect(error).toMatchObject({ _tag: "ExportBrowserUnavailable", reason: "by-hand" });
    }
    expect(his.exitCode).toBeNull();
    expect(his.signalCode).toBeNull();
  } finally {
    his.kill("SIGKILL");
  }
});

// The hold, its note and its log are written before the browser starts: what a link leads to is another's, and stays as
// it was, a note of a job long gone too, which a job's end would take away as its own.
it.each<[string, (elsewhere: string) => Promise<unknown>]>([
  ["its folder is a link to another", async (elsewhere) => (await rm(browser.folder, { recursive: true }), symlink(elsewhere, browser.folder))],
  ["its note is a link to another's", (elsewhere) => symlink(join(elsewhere, HOLDER_FILE), join(browser.folder, HOLDER_FILE))],
])("is not taken when %s, and nothing is written there", async (_what, link) => {
  const elsewhere = join(scratch, "elsewhere");
  await mkdir(elsewhere);
  await mkdir(browser.folder, { recursive: true });
  await writeFile(join(elsewhere, HOLDER_FILE), '{"job":"a made-up job long gone","pid":1,"since":"2026-10-01T00:00:00.000Z"}\n');
  await link(elsewhere);
  await madeUpProgram(browser, scratch);
  const all = async () => Promise.all((await readdir(elsewhere)).sort().map(async (name) => [name, await readFile(join(elsewhere, name), "utf8")]));
  const before = await all();
  const refused = await Effect.runPromiseExit(Effect.scoped(takeExportBrowser(browser, { job: "a made-up job", waitSeconds: 0, log: () => {}, startMs: 5000, quitMs: 5000 })));
  const error = Exit.isFailure(refused) ? (refused.cause.reasons[0] as { error?: { message: string } }).error : undefined;
  expect(error).toMatchObject({ _tag: "ExportBrowserUnavailable", reason: "failed", message: expect.stringContaining(browser.folder) });
  await sessionLog(browser)(error!.message);
  expect(await jobProcesses(browser)).toEqual([]);
  expect(await all()).toEqual(before);
});
