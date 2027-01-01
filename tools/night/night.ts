// npm run -s night [-- --check | --dry-run | --first <address> --commit <id> | install [--dry-run] | uninstall]: the
// night's publish, one command, run at the commit the night's review read, after its fixes
// (docs/publishing-each-night.md). The owner's words: "just our nightly push to github after privacy check, and keeping
// the demo page up to date with our live modules". Its steps, each passed before the next:
//
//   checkout  the checkout is as committed, at a commit main holds, and no older than the last one published
//             (the branch nightly-reviewed);
//   check     the privacy check of every tracked file with the real archive's names (check.ts): refused when they could
//             not be read, or on any finding, each printed by file, line and rule, never the text found; then whether
//             each module kept beside the checkout would run on this commit (beside.ts), which holds nothing up;
//   build     each demo site built, checked and walked (siteDeploy.ts's prepareSite, whose own steps are named alike);
//   publish   where a remote named `public` exists, one commit there holding exactly the files checked (publicCommit.ts);
//   deploy    each demo site deployed;
//   mark      nightly-reviewed moved to the commit.
//
// Nothing leaves this computer before every check and build has passed, so a refusal leaves the public repository and
// the sites at their last good version. A step that fails after something left says what did, and nightly-reviewed stays;
// the command run again adds no second public commit for the same files. It holds up no merge and no other push, and is
// no hook. --check runs the check alone, at any commit; --dry-run stops where something would first leave.
//
// install makes it a launchd agent of the owner's (local.life-archive-night) with no time of its own: whoever reviews the
// night starts it, and it alone publishes. --first is the public repository's first push, which its owner runs once: the
// check, then that commit's files as the first commit of the empty repository at the address, with no remote saved.
//
// What it says is for a scheduled step to report: everything the steps say goes to standard error, and one line to
// standard output, how it ended; its exit code says which step failed (EXIT).

import "../../server/onPinnedNode.ts";
import "../../server/onSettings.ts";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Data, Effect } from "effect";
import { run } from "../../server/childProcess.ts";
import { archivesOf, jobNode, jobPath, pathSetting, REPO } from "../../server/dataHome.ts";
import { runMain } from "../../server/effectRuntime.ts";
import { installLaunchAgent, launchdPlist, LOG_FOLDER, removeLaunchAgent, requireLaunchd } from "../../server/jobs.ts";
import { besideFolders } from "../../server/modules/installed.ts";
import { notify } from "../../server/notifier/notifier.ts";
import { NamesUnreadable } from "../../server/privacyScan/moduleNames.ts";
import { namesRefusal, privacyOfArchives } from "../../server/privacyScan/names.ts";
import { keptByNpm } from "../../server/trialFlags.ts";
import { publicDemoRun } from "../demo/deploy.ts";
import { moduleSiteRun, readSite, SITE_FILE } from "../demo/moduleSite.ts";
import { checkoutRefusal, deployPrepared, EXIT as SITE_EXIT, exitedWith, prepareSite, type SiteRun, StepFailed } from "../demo/siteDeploy.ts";
import { besideProblem } from "./beside.ts";
import { checkTree, findingLine, readKeptPictures, type TreeCheck } from "./check.ts";
import { hasPublic, PUBLIC_REMOTE, type PublicPush, pushPublic, PushCutShort } from "./publicCommit.ts";

/** The branch that names the last commit a night published. */
export const REVIEWED_BRANCH = "nightly-reviewed";

export type NightStep = "checkout" | "check" | "build" | "publish" | "deploy" | "mark";

/** The exit code for each way it ends: 0 done, 2 asked wrongly, else the step that failed, a demo's own steps with its codes. */
export const EXIT = { ...SITE_EXIT, publish: 7, mark: 8 } as const satisfies Record<NightStep | "done" | "usage", number>;

export const NIGHT_LAUNCHD_LABEL = "local.life-archive-night";
const LOG_FILE = join(LOG_FOLDER, "night.log");

/** The private key pushes to the public repository sign in with, as .env.local names it; unset, the owner's own ssh settings say. */
const publicKey = () => pathSetting("LIFE_ARCHIVE_PUBLIC_KEY");

/** What a run does: the check alone, all but what leaves this computer, or the whole night. */
export type NightMode = "check" | "dry-run" | "publish";

/**
 * How a run ended: done, with what it said of each step, or the step that failed, why, and what had already left; and,
 * either way, why each module kept beside the checkout that would not run on the commit would not.
 */
export type NightOutcome = { readonly beside?: readonly string[] } & (
  | { readonly step: "done"; readonly commit: string; readonly did: readonly string[] }
  | { readonly step: NightStep; readonly commit?: string; readonly reason: string; readonly left: readonly string[] });

class NightFailed extends Data.TaggedError("NightFailed")<{ readonly step: NightStep; readonly reason: string }> {}

const reasonOf = (error: unknown): string => (error instanceof Error ? exitedWith(error.message, "git") : String(error)).replace(/\s+/g, " ").trim().slice(0, 600);

/** `effect`, any way it fails (a defect too) the step `step`'s failure; a demo's own step keeps its name. */
const asStep = <A, E, R>(step: NightStep, effect: Effect.Effect<A, E, R>): Effect.Effect<A, NightFailed, R> =>
  effect.pipe(
    Effect.catchDefect((defect) => Effect.fail(defect)),
    Effect.mapError((error) => new NightFailed({ step: error instanceof StepFailed ? error.step : step, reason: error instanceof StepFailed ? error.reason : reasonOf(error) })),
  );

const git = (root: string, ...args: string[]) => run("git", ["-C", root, ...args]).pipe(Effect.map(({ stdout }) => stdout.trim()));

/** Whether `ref` holds the commit `commit` in its history. */
const holds = (root: string, commit: string, ref: string) => git(root, "merge-base", "--is-ancestor", commit, ref).pipe(Effect.match({ onSuccess: () => true, onFailure: () => false }));

const branchAt = (root: string, branch: string) => git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`).pipe(Effect.match({ onSuccess: (oid) => oid, onFailure: () => null }));

/** Why the checkout at `root`, at `commit`, is not one a night publishes from, or null (the checkout step). */
const checkoutProblem = (root: string, commit: string) =>
  Effect.gen(function* () {
    const changed = checkoutRefusal(yield* git(root, "status", "--porcelain", "--untracked-files=normal"));
    return changed ?? (yield* landedProblem(root, commit));
  });

/** Why `commit` may not be published, or null: main must hold it, and no later one may have been published. */
const landedProblem = (root: string, commit: string) =>
  Effect.gen(function* () {
    if (!(yield* holds(root, commit, "refs/heads/main"))) return "main does not hold this commit, and only what has landed is published: check out the commit the review read";
    const last = yield* branchAt(root, REVIEWED_BRANCH);
    if (last !== null && !(yield* holds(root, last, commit))) return `this commit is older than ${REVIEWED_BRANCH}, or beside it: check out the commit the review read`;
    return null;
  });

/** The privacy check of `commit`'s tree with the names of `archives`, its findings said by `log`; fails when they could not be read, or on any finding. */
const privacyCheck = (root: string, commit: string, archives: readonly string[], log: (line: string) => void): Effect.Effect<TreeCheck, Error> =>
  Effect.try({
    try: () => {
      const privacy = privacyOfArchives(archives);
      const unseen = namesRefusal(privacy);
      if (unseen) throw new Error(unseen);
      log(`Checking every tracked file of ${commit} with the archive's private names.`);
      const checked = checkTree(root, commit, privacy.scanner, readKeptPictures(root, commit));
      if (checked.findings.length > 0) {
        for (const finding of checked.findings) log(findingLine(finding));
        const files = new Set(checked.findings.map((finding) => finding.file)).size;
        throw new Error(`${checked.findings.length} finding${checked.findings.length === 1 ? "" : "s"} in ${files} of ${checked.paths.length} tracked files, each listed above by file, line and rule`);
      }
      return checked;
    },
    catch: (error) => (error instanceof NamesUnreadable ? new Error(`the private names could not be read (${error.where}): ${error.message}`) : (error as Error)),
  });

/** The demo sites a night deploys, from the checkout at `root` whose tree holds `paths`: the public demo, and each tracked module's that has a site of its own (its SITE_FILE). */
export function demoSites(root: string, paths: readonly string[], options: { readonly archives: readonly string[]; readonly log: (line: string) => void }): SiteRun[] {
  const own = paths.flatMap((path) => {
    const [folder, id, file] = path.split("/");
    return folder === "modules" && file === SITE_FILE ? [readSite(id!, root)] : [];
  });
  return [publicDemoRun({ root, ...options }), ...own.map((site) => moduleSiteRun(site, { root, ...options }))];
}

/** What the publish step says it did, of a push that ended as `push`. */
const publicWords = (push: PublicPush | null): string =>
  push === null ? `no remote named ${PUBLIC_REMOTE}, so no public commit` : push.did === "held" ? `the public repository already held these files (${push.commit.slice(0, 12)})` : `added the public commit ${push.commit.slice(0, 12)}`;

/**
 * The night's run (see the top) in the checkout at `root`: the names read of `archives` (archivesOf), the demo sites
 * `sites` gives (demoSites unless given), the public commit's day `now`.
 */
export const runNight = ({
  root = REPO,
  mode,
  archives = archivesOf({ root }),
  log,
  sites = demoSites,
  now = new Date(),
  key = publicKey(),
  beside = besideFolders(root),
  checkBeside = besideProblem,
}: {
  root?: string;
  mode: NightMode;
  archives?: readonly string[];
  log: (line: string) => void;
  sites?: (root: string, paths: readonly string[], options: { readonly archives: readonly string[]; readonly log: (line: string) => void }) => readonly SiteRun[];
  now?: Date;
  key?: string;
  /** The folders of the modules kept beside the checkout. */
  beside?: readonly string[];
  checkBeside?: (folder: string, root: string) => string | null;
}): Effect.Effect<NightOutcome> =>
  Effect.suspend(() => {
    let commit: string | undefined;
    const left: string[] = [];
    const unfit: string[] = [];
    return Effect.gen(function* () {
      const at = yield* asStep("checkout", git(root, "rev-parse", "HEAD"));
      commit = at;
      if (mode !== "check") {
        const problem = yield* asStep("checkout", checkoutProblem(root, at));
        if (problem) return yield* new NightFailed({ step: "checkout", reason: problem });
      }
      const { paths } = yield* asStep("check", privacyCheck(root, at, archives, log));
      for (const folder of beside) {
        const problem = checkBeside(folder, root);
        if (problem) {
          log(problem);
          unfit.push(problem);
        }
      }
      const checked = `checked ${paths.length} tracked files, nothing found`;
      if (mode === "check") return { step: "done", commit: at, did: [checked] } as const;

      const runs = yield* asStep("build", Effect.try({ try: () => sites(root, paths, { archives, log }), catch: (error) => error }));
      const prepared = [];
      for (const site of runs) prepared.push({ site, ready: yield* asStep("build", prepareSite(site)) });
      // Every site is of the commit checked: a checkout moved between two builds would deploy files no check has read.
      if (prepared.some(({ ready }) => ready.commit !== at)) return yield* new NightFailed({ step: "checkout", reason: "the checkout moved to another commit while the demos were built: run it again" });
      const names = runs.map(({ site }) => site.name).join(" and ");
      if (mode === "dry-run") {
        const isPublic = yield* asStep("publish", hasPublic(root));
        return { step: "done", commit: at, did: [checked, `built ${names}`, isPublic ? "left the public repository, the sites and the branch as they were (--dry-run)" : `left the sites and the branch as they were (--dry-run); there is no remote named ${PUBLIC_REMOTE}`] } as const;
      }

      const mayHaveLeft = (what: string) => Effect.sync(() => { left.push(what); });
      const isPublic = yield* asStep("publish", hasPublic(root));
      const push = !isPublic ? null : yield* asStep("publish", pushPublic(root, at, now, { key }).pipe(Effect.tapError((error) => (error instanceof PushCutShort ? mayHaveLeft(`may have added a public commit (look at the remote ${PUBLIC_REMOTE})`) : Effect.void))));
      if (push?.did === "added") left.push(publicWords(push));
      for (const { site, ready } of prepared) {
        yield* asStep("deploy", deployPrepared(site, ready).pipe(Effect.tapError((error) => (error.mayHaveDeployed ? mayHaveLeft(`may have deployed ${site.site.name} (look at ${site.site.address})`) : Effect.void))));
        left.push(`deployed ${site.site.name} to ${site.site.address}`);
      }
      yield* asStep("mark", git(root, "branch", "--force", REVIEWED_BRANCH, at));
      return { step: "done", commit: at, did: [checked, ...(push?.did === "added" ? [] : [publicWords(push)]), ...left, `moved ${REVIEWED_BRANCH}`] } as const;
    }).pipe(
      Effect.catchTag("NightFailed", ({ step, reason }) => Effect.succeed<NightOutcome>({ step, reason, left, ...(commit === undefined ? {} : { commit }) })),
      Effect.map((outcome): NightOutcome => (unfit.length === 0 ? outcome : { ...outcome, beside: unfit })),
    );
  });

/** The one line a run ends with, on standard output: what a scheduled step reports. */
export function nightLine(outcome: NightOutcome): string {
  const at = outcome.commit ? ` at ${outcome.commit.slice(0, 12)}` : "";
  const unfit = (outcome.beside ?? []).map((problem) => `; ${problem}`).join("");
  if (outcome.step === "done") return `night${at}: ${(outcome as { did: readonly string[] }).did.join("; ")}${unfit}`;
  const { reason, left } = outcome as Extract<NightOutcome, { reason: string }>;
  const kept = left.length === 0 ? "nothing left this computer, so the public repository and the demo sites keep their last good version" : `before it: ${left.join("; ")}; ${REVIEWED_BRANCH} has not moved, and once it is mended the command can run again`;
  return `night${at}: the ${outcome.step} step failed: ${reason}; ${kept}${unfit}`;
}

/**
 * The public repository's first push: the files of `commit`, checked as a night's are, as the first commit of the empty
 * repository at `address`. Null when done, or the step that refused it and why.
 */
export const firstPush = ({ root = REPO, address, commit, archives = archivesOf({ root }), log, now = new Date(), key = publicKey() }: { root?: string; address: string; commit: string; archives?: readonly string[]; log: (line: string) => void; now?: Date; key?: string }): Effect.Effect<{ readonly step: NightStep; readonly reason: string } | null> =>
  Effect.gen(function* () {
    const problem = yield* asStep("checkout", landedProblem(root, commit));
    if (problem) return yield* new NightFailed({ step: "checkout", reason: problem });
    yield* asStep("check", privacyCheck(root, commit, archives, log));
    yield* asStep("publish", pushPublic(root, commit, now, { to: address, key, first: true }));
    return null;
  }).pipe(Effect.catch(({ step, reason }) => Effect.succeed({ step, reason })));

type Asked = NightMode | "install" | "show-install" | "uninstall" | { readonly first: string; readonly commit: string } | { readonly problem: string };

/** What `args` ask for, or why they ask wrongly, a flag npm kept to itself among them (keptByNpm): passed over, it would publish where only a check was asked for. */
export function askedMode(args: readonly string[], env: NodeJS.ProcessEnv): Asked {
  const kept = keptByNpm(["check", "dry-run", "first", "commit"], env, "night");
  if (kept) return { problem: kept };
  try {
    const { values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { check: { type: "boolean" }, "dry-run": { type: "boolean" }, first: { type: "string" }, commit: { type: "string" } } });
    const { check, "dry-run": rehearse, first, commit } = values;
    const [verb, ...more] = positionals;
    if (first !== undefined || commit !== undefined) {
      // The whole id: a branch or a shortened id could name another commit by the time the command runs.
      if (first && /^[0-9a-f]{40}$/.test(commit ?? "") && !check && !rehearse && verb === undefined) return { first, commit: commit! };
      return { problem: "the first push takes --first <address> and --commit <the commit's whole id>, and nothing else" };
    }
    if (verb === undefined) return check ? "check" : rehearse ? "dry-run" : "publish";
    if (verb === "install" && more.length === 0 && !check) return rehearse ? "show-install" : "install";
    if (args.length === 1 && verb === "uninstall") return "uninstall";
    throw new Error(`Unexpected ${args.join(" ")}`);
  } catch (error) {
    return { problem: `${(error as Error).message}; it takes --check, --dry-run, --first with --commit, install or uninstall` };
  }
}

const nightPlist = (node: string, repo: string): string =>
  launchdPlist({
    label: NIGHT_LAUNCHD_LABEL,
    comment: `The life archive's night: checks what landed, publishes it and deploys the demos (${repo}, npm run night; docs/publishing-each-night.md). It has no time of its own: whoever reviews the night starts it. Written by npm run night -- install.`,
    program: [node, "--no-warnings", "tools/night/night.ts"],
    repo,
    path: jobPath(node),
    schedule: { times: [] },
    processType: "Standard",
    logFile: LOG_FILE,
  });

async function changeAgent(asked: "install" | "show-install" | "uninstall"): Promise<string> {
  requireLaunchd(NIGHT_LAUNCHD_LABEL);
  if (asked === "uninstall") return (await removeLaunchAgent(NIGHT_LAUNCHD_LABEL)) ? `Removed ${NIGHT_LAUNCHD_LABEL}.` : `There was no ${NIGHT_LAUNCHD_LABEL}.`;
  const text = nightPlist(jobNode(), REPO.replace(/\/$/, ""));
  if (asked === "show-install") return `Would install ${NIGHT_LAUNCHD_LABEL}:\n${text}`;
  return `Wrote ${await installLaunchAgent(NIGHT_LAUNCHD_LABEL, text)} and loaded it. Start a night with: launchctl kickstart gui/$(id -u)/${NIGHT_LAUNCHD_LABEL}`;
}

if (import.meta.main) {
  const asked = askedMode(process.argv.slice(2), process.env);
  const log = (line: string) => console.error(line);
  if (typeof asked === "object" && "problem" in asked) {
    console.log(`night: ${asked.problem}`);
    process.exit(EXIT.usage);
  }
  if (typeof asked === "object") {
    const refused = await runMain(firstPush({ address: asked.first, commit: asked.commit, log }));
    if (refused === undefined) process.exit(130);
    console.log(refused ? `The first push stopped at the ${refused.step} step: ${refused.reason}` : `The public repository's first commit holds the files of ${asked.commit}.`);
    process.exit(refused ? EXIT[refused.step] : EXIT.done);
  }
  if (asked === "install" || asked === "show-install" || asked === "uninstall") {
    const said = await changeAgent(asked).then((line) => ({ line, code: 0 }), (error: Error) => ({ line: error.message, code: 1 }));
    console.log(said.line);
    process.exit(said.code);
  }
  const outcome = await runMain(runNight({ mode: asked, log }));
  if (outcome === undefined) process.exit(130);
  console.log(nightLine(outcome));
  // Started by launchd, nobody may be watching.
  if (outcome.step !== "done" && process.env.XPC_SERVICE_NAME === NIGHT_LAUNCHD_LABEL) notify("The life archive's night failed", nightLine(outcome));
  process.exit(EXIT[outcome.step]);
}
