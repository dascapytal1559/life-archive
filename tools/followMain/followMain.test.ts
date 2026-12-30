// The live checkout takes what is merged on another computer. Source: the ask that it still get every change merged to
// main once merges land elsewhere, its server restarted when the change needs it and someone told when that fails,
// never losing an edit not committed and never restarting during an import or an export round.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { gitEnvironment } from "../gitEnvironment.ts";
import { type Machine, pass } from "./followMain.ts";

let work: string;
let merges: string;
let live: string;
/** What the pass did to the computer, in order; `answers` is what the computer says back. */
let did: string[];
let answers: { busy: string | null; trouble: string | null; reached: boolean; started: Date };

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=pond-keeper", "-c", "user.email=keeper@example.invalid", ...args], { cwd, env: gitEnvironment(), encoding: "utf8" }).trim();

const put = (folder: string, file: string, text: string) => {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), text);
};

/** Merges a change of `files` to main on the other computer. */
const merge = (...files: string[]) => {
  for (const file of files) put(merges, file, `${file}, changed\n`);
  git(merges, "add", "-f", ...files);
  git(merges, "commit", "-q", "-m", `Change ${files.join(" and ")}`);
};

const machine: Machine = {
  busy: () => answers.busy,
  startedAt: () => answers.started,
  installPackages: () => void did.push("packages"),
  restart: () => {
    did.push(`restart on ${git(live, "rev-parse", "HEAD") === git(merges, "rev-parse", "HEAD") ? "the merged main" : "an older main"}`);
    answers.started = new Date(Date.now() + 60_000);
  },
  trouble: async () => answers.trouble,
  say: (id, text) => {
    if (answers.reached) did.push(id.endsWith("-over") ? "told it is over" : `told: ${text}`);
    return answers.reached;
  },
  log: () => {},
  now: () => new Date(),
};
const run = (from = [merges]) => pass({ repo: live, from, stateFile: join(work, "state.json") }, machine);

beforeEach(async () => {
  work = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-follow-main-")));
  merges = join(work, "merges");
  live = join(work, "live");
  did = [];
  // A server started after main last moved here runs it already.
  answers = { busy: null, trouble: null, reached: true, started: new Date(Date.now() + 60_000) };
  git(work, "init", "-q", "-b", "main", merges);
  put(merges, ".gitignore", "*.local.md\n");
  put(merges, "server/main.ts", "the server\n");
  put(merges, "docs/running.md", "how it runs\n");
  git(merges, "add", ".");
  git(merges, "commit", "-q", "-m", "A start");
  git(work, "clone", "-q", merges, live);
  await run();
  expect(did).toEqual([]);
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

it.each([
  { change: ["server/main.ts"], then: ["restart on the merged main"] },
  { change: ["modules/pond/viewer/wire.ts", "docs/running.md", "server/main.test.ts"], then: [] },
  { change: ["viewer/wire.ts"], then: ["restart on the merged main"] },
  { change: ["package-lock.json"], then: ["packages", "restart on the merged main"] },
])("brings in a merge of $change, then does $then", async ({ change, then }) => {
  merge(...change);
  answers.started = new Date(0);
  await run();
  expect(git(live, "log", "-1", "--format=%s")).toBe(`Change ${change.join(" and ")}`);
  await run();
  expect(did).toEqual(then);
});

it("restarts the server for a merge made in the live checkout itself, once no import runs", async () => {
  merge("server/main.ts");
  answers.started = new Date(0);
  answers.busy = "server/pond-import.ts";
  git(live, "pull", "-q", "--ff-only");
  await run();
  expect(did).toEqual([]);
  answers.busy = null;
  await run();
  expect(did).toEqual(["restart on the merged main"]);
});

it.each([
  { held: "an edit not committed", file: "server/main.ts" },
  { held: "a file git does not track", file: "server/pond.ts" },
  { held: "a file git ignores", file: "AGENTS.local.md" },
])("leaves $held as it is where a merge brings the same file, and tells once, then once it is over", async ({ file }) => {
  put(live, file, "the owner's own\n");
  merge(file);
  for (let passes = 0; passes < 2; passes++) await run();
  expect(did).toEqual([]);
  for (let passes = 0; passes < 3; passes++) await run();
  expect(did).toEqual([expect.stringContaining(`would be overwritten by merge: ${file}.`)]);
  expect(readFileSync(join(live, file), "utf8")).toBe("the owner's own\n");

  git(live, "clean", "-qfdx");
  git(live, "checkout", "-q", ".");
  await run();
  expect(did.slice(1)).toEqual([...(file.startsWith("server/") ? ["restart on the merged main"] : []), "told it is over"]);
});

it("brings nothing in and restarts nothing while an import runs, then does both", async () => {
  const before = git(live, "rev-parse", "HEAD");
  merge("server/main.ts");
  answers.busy = "server/pond-import.ts";
  await run();
  expect({ did, head: git(live, "rev-parse", "HEAD") }).toEqual({ did: [], head: before });
  answers.busy = null;
  await run();
  expect(did).toEqual(["restart on the merged main"]);
});

it("tells at once of a server that does not come back, and tells again until someone is reached", async () => {
  merge("server/main.ts");
  answers.trouble = "the server answers nothing";
  answers.reached = false;
  await run();
  expect(did).toEqual(["restart on the merged main"]);
  answers.reached = true;
  await run();
  expect(did.slice(1)).toEqual([expect.stringContaining("the server answers nothing")]);
});

it("follows whichever source is ahead, with one of them unreachable, and tells when none answers", async () => {
  const behind = join(work, "behind");
  merge("server/main.ts");
  git(work, "clone", "-q", merges, behind);
  merge("server/pond.ts");
  const gone = join(work, "gone");
  await run([gone, behind, merges]);
  expect(did).toEqual(["restart on the merged main"]);
  for (let passes = 0; passes < 3; passes++) await run([gone]);
  expect(did.slice(1)).toEqual([expect.stringContaining("main could not be read anywhere")]);
});
