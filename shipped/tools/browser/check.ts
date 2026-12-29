// npm run check-browsers [-- --record]: the Safari lane (docs/browsers.md). The same key and mouse steps on the made-up
// archive, in Chrome's engine and in Safari's, compared, and held to browser-checks.json (rules.ts says the rules):
//
//   1. the testing data's crowd, made in a temporary folder, and the archive's server over it on a spare port
//      (tools/madeUpServer.ts: nothing of this machine's reaches it, and the archive's own folder is never opened), both,
//      and the browsers' pages, as on one day (lane.ts's LANE_CLOCK), so a run's result never follows the day it runs on;
//   2. Playwright, as a plain library, drives its headless Chrome and its WebKit (Safari's engine) through the pages
//      of pages.ts (lane.ts);
//   3. what they saw is judged; each problem is a line, and the run exits 1 when there is one.
//
// The Safari half runs on macOS alone, and needs the Mac's Keyboard navigation setting to be the one the file was
// recorded with (rule 4): when it is not, the run says so and stops (exit 2) before opening anything. On Linux only
// Chrome's half runs (rule 1 in Chrome, the contrast hold), and the run says the rest was not.
//
// npm run test:all runs it after the tests (the night's review); npm test does not. Like any heavy run it takes its
// turn on the machine-wide heavy-run lock, on by default (server/heavyLock.ts). It needs the two engines Playwright
// downloads once (about 300 MB, in its own cache, ~/Library/Caches/ms-playwright):
//   npx playwright-core install chromium-headless-shell webkit
//
// --record brings the file down to the run: a page's kinds of faint text no longer seen dropped (filled in where it has
// none), a known difference no longer seen dropped. It never adds anything.
//
// In a checkout that lacks a first-party module (a copy of the core alone, or a deleted folder), the pages and
// flows of that module are passed over, by name, and never opened: their addresses would lead to another page, and the
// lane would judge that one in their place. One line says which were passed over and why; the verdict is on the rest;
// and --record leaves what the file holds for them exactly as it is.

import "../../../server/onPinnedNode.ts";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Data, Effect } from "effect";
import { chromium, webkit, type Browser } from "playwright-core";
import { run } from "../../../server/childProcess.ts";
import { NO_ENV_FILE, REPO } from "../../../server/dataHome.ts";
import { runMain } from "../../../server/effectRuntime.ts";
import { testingSettings } from "../../../server/fixtures/testingSettings.ts";
import { absentFirstParty, FIRST_PARTY_ONLY } from "../../../server/modules/installed.ts";
import { madeUpServer } from "../../../tools/madeUpServer.ts";
import { pinnedClockEnv } from "../../../tools/pinnedClock.ts";
import { LockNotTaken } from "../../../server/fileLock.ts";
import { heavyLockFile, takeHeavyTurn } from "../../../server/heavyLock.ts";
import { LANE_CLOCK, runLane } from "./lane.ts";
import { laneWithout, type Lane } from "./pages.ts";
import { keyboardNavigationOf, laneProblems, lowered, passedOverLine, RECORD_FILE, settingProblem, type BrowserRecord, type LaneSeen } from "./rules.ts";

/** The lane could not run: no browsers, no server, a setting it cannot judge with. Exit 2, nothing judged. */
class LaneFailed extends Data.TaggedError("LaneFailed")<{ readonly message: string }> {}

const INSTALL = "npx playwright-core install chromium-headless-shell webkit";

/** The Mac's Keyboard navigation setting, as `defaults` keeps it (never set reads as off). */
const keyboardNavigation = run("defaults", ["read", "-g", "AppleKeyboardUIMode"]).pipe(
  Effect.map(({ stdout }) => keyboardNavigationOf(Number.parseInt(stdout.trim(), 10))),
  Effect.orElseSucceed(() => keyboardNavigationOf(null)),
);

/** A browser, for as long as the scope lasts. */
const launched = (engine: typeof chromium, name: string) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () => engine.launch(),
      catch: (error) => new LaneFailed({ message: `${name} would not start: ${String((error as Error).message).split("\n")[0]}. Its engine is downloaded once with: ${INSTALL}` }),
    }),
    (browser: Browser) => Effect.promise(() => browser.close()),
  );

/** The made-up archive, served, and the lane run over it: what the browsers saw. */
const seeLane = (safari: boolean, lane: Lane, log: (line: string) => void): Effect.Effect<LaneSeen, LaneFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const scratch = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "life-archive-browsers-"))),
        (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
      );
      const folder = join(scratch, "made-up");
      const home = join(scratch, "home");
      yield* Effect.promise(() => mkdir(home));
      log(`Making the made-up archive (the testing data's crowd) in ${folder}, as on ${LANE_CLOCK}.`);
      yield* run(process.execPath, ["--no-warnings", join(REPO, "server", "fixtures", "testing-data.ts"), folder, "--crowd"], {
        cwd: REPO,
        env: { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR, [NO_ENV_FILE]: "1", [FIRST_PARTY_ONLY]: "1", ...pinnedClockEnv(LANE_CLOCK) },
      }).pipe(Effect.mapError((error) => new LaneFailed({ message: `the made-up archive could not be made: ${error.message}` })));
      const server = yield* madeUpServer(folder, home, LANE_CLOCK).pipe(Effect.mapError((error) => new LaneFailed({ message: error.message })));
      log(`The archive's server is up over it, at ${server.base}.`);
      const browsers = { chromium: yield* launched(chromium, "Chrome's engine"), ...(safari ? { webkit: yield* launched(webkit, "Safari's engine (WebKit)") } : {}) };
      return yield* Effect.tryPromise({
        try: () => runLane(server.base, browsers, (testingSettings() as { timeZone: string }).timeZone, log, lane),
        catch: (error) => new LaneFailed({ message: `the lane stopped: ${(error as Error).stack ?? String(error)}\n${server.output().slice(-2000)}` }),
      });
    }),
  );

/** What the run saw, in a few lines: the walks' counts, the flows that differ, the counts held. */
function summary(seen: LaneSeen): string[] {
  const lines = ["Tab stops: page, Chrome Tab, Safari Tab, Safari Option-Tab"];
  for (const walk of seen.walks) lines.push(`  ${walk.page.padEnd(18)} ${String(walk.chromeTab.length).padStart(4)} ${String(walk.safariTab?.length ?? "-").padStart(4)} ${String(walk.safariOptionTab?.length ?? "-").padStart(4)}`);
  const differ = seen.flows.filter((flow) => flow.webkit && flow.chromium.steps.at(-1)?.focus !== flow.webkit.steps.at(-1)?.focus).map((flow) => flow.name);
  lines.push(`Flows: ${seen.flows.length}${seen.flows.some((flow) => flow.webkit) ? `, ${differ.length} ending differently in the engines${differ.length ? ` (${differ.join("; ")})` : ""}` : ", Chrome's engine alone"}.`);
  lines.push(`Text below the standard contrast, kinds (pieces): ${Object.entries(seen.faintText).map(([page, faint]) => `${page} ${faint.kinds.length} (${faint.pieces})`).join(", ")}.`);
  if (seen.phone) lines.push(`On a phone: ${seen.phone.length} pages opened.`);
  return lines;
}

const program = (record: boolean) =>
  Effect.gen(function* () {
    const log = (line: string) => console.log(line);
    const file = join(REPO, RECORD_FILE);
    const recorded = JSON.parse(yield* Effect.promise(() => readFile(file, "utf8"))) as BrowserRecord;
    const safari = process.platform === "darwin";
    if (safari) {
      const setting = settingProblem(recorded.keyboardNavigation, yield* keyboardNavigation);
      if (setting !== null) return yield* new LaneFailed({ message: setting });
    } else {
      log(`Safari's half of the lane runs on macOS alone (its Keyboard navigation setting decides what Tab does there): on ${process.platform}, Chrome's engine alone.`);
    }
    const lane = laneWithout(absentFirstParty());
    const passedOver = passedOverLine(lane.passedOver);
    if (passedOver !== null) log(passedOver);
    const started = Date.now();
    const seen = yield* seeLane(safari, lane, log);
    summary(seen).forEach((line) => log(line));
    let held = recorded;
    if (record) {
      held = lowered(recorded, seen, lane.passedOver);
      yield* Effect.promise(() => writeFile(file, `${JSON.stringify(held, null, 2)}\n`));
      log(`Wrote ${RECORD_FILE}, lowered to this run${passedOver === null ? "" : "; what it holds for what was passed over is as it was"}.`);
    }
    const problems = laneProblems(seen, held, lane.passedOver);
    log(`Took ${Math.round((Date.now() - started) / 1000)} s.`);
    if (problems.length === 0) {
      log(`The lane holds${passedOver === null ? "" : " for what it visited"}: nothing beyond ${RECORD_FILE}.`);
      return 0;
    }
    console.error(`\n${problems.length} problem${problems.length === 1 ? "" : "s"}:`);
    for (const problem of problems) console.error(`- ${problem}`);
    return 1;
  }).pipe(Effect.catchTag("LaneFailed", (error) => Effect.sync(() => (console.error(`The lane did not run: ${error.message}`), 2))));

if (import.meta.main) {
  const { values } = parseArgs({ options: { record: { type: "boolean" } } });
  // Two browsers for minutes: a heavy run, which takes its turn on the machine-wide lock (server/heavyLock.ts).
  const held = await takeHeavyTurn({ file: heavyLockFile(), what: "the Safari check" }).catch((error: unknown) => {
    if (!(error instanceof LockNotTaken)) throw error;
    console.error(error.message);
    process.exit(2);
  });
  const code = await runMain(program(values.record === true));
  await held?.release();
  process.exit(code ?? 1);
}
