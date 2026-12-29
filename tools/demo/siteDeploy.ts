// A demo site's refusing deploy (docs/demo.md's "The deployed demos"), whichever demo it is: the public demo
// (`npm run deploy:demo`, deploy.ts) and a module's own site (`npm run deploy:<module>-demo`, moduleSite.ts) are each
// this run, over a build of their own; the night command (tools/night/) prepares every site before it deploys any. Each
// step must pass before the next, and the first that fails ends the run with nothing deployed, so the site keeps its last
// good build:
//
//   checkout  the checkout is as committed, no file changed or new, and the commit holds every first-party module the
//             folder does: the site is built from commits, which the deploy names by their id alone (a commit's subject
//             is private and never leaves); and it is read again once the build is done, as what changed meanwhile may
//             be in it;
//   build     the build itself (the caller's), of made-up data alone (never this Mac's override or a snapshot);
//   check     the demo's check (check.ts) found nothing, run here with this process's own HOME and environment over the
//             archives this checkout names (archivesOf), and it could read a real archive's private names: a check
//             that had the patterns alone, or a testing folder's made-up names alone, deploys nothing; and the build,
//             walked in a browser as a visitor opens it (walk.ts), found nothing wrong on any page: what its files' check
//             cannot see, a page that fails in a browser (the public demo of 7 December 2026, whose calendar and tables
//             said "The archive is unavailable: process is not defined"), is never published;
//   deploy    `wrangler pages deploy` to the site's Pages project and branch, run with this process's own environment,
//             so its sign-in is the owner's (never with --dry-run, which stops before it).
//
// What it says is for a scheduled step to report: everything the steps say goes to standard error, and one line to
// standard output, how it ended; its exit code says which step failed (EXIT).

import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { Data, Duration, Effect } from "effect";
import { run, RunFailed } from "../../server/childProcess.ts";
import { REPO } from "../../server/dataHome.ts";
import { firstPartyModules, MODULES_DIR } from "../../server/modules/installed.ts";
import { namesRefusal, privacyOfArchives } from "../../server/privacyScan/names.ts";
import type { PagesDev } from "./oneAddress.ts";

/**
 * A demo site: its name in what the run says ("life-archive", a module's id), the Pages project and branch it is deployed
 * to, its address there, and, at a domain of its own, what its *.pages.dev addresses answer (oneAddress.ts).
 */
export interface Site {
  readonly name: string;
  readonly project: string;
  readonly branch: string;
  readonly address: string;
  readonly pagesDev?: PagesDev;
}

/**
 * The wrangler the deploy runs, through npx (no checkout installs it), pinned so a new release never changes a nightly
 * run unseen: its version, and when that was published (both from `npm view wrangler time --json`, one edit for the
 * two). The pin must be at least `MIN_RELEASE_AGE_DAYS` old: this Mac's npm (`min-release-age` in ~/.npmrc) refuses a
 * younger release, so npx fails with ETARGET and nothing deploys. A test holds the date written here to that; that it is
 * the version's own date is whoever moves the pin's to see.
 */
export const WRANGLER_PIN = { version: "4.167.0", published: "2026-11-23T18:58:13.574Z" } as const;
export const WRANGLER = `wrangler@${WRANGLER_PIN.version}`;

/** The `min-release-age` (days) the Mac's npm applies to every install, npx included. */
export const MIN_RELEASE_AGE_DAYS = 7;

/** How long the deploy is given before it is stopped. */
const DEPLOY_TIMEOUT = Duration.minutes(10);

/** The steps, in order (see the top). */
export type Step = "checkout" | "build" | "check" | "deploy";

/** The exit code for each way it ends: 0 deployed (or, with --dry-run, built and checked), 2 asked wrongly, else the step that failed. */
export const EXIT = { done: 0, usage: 2, checkout: 3, build: 4, check: 5, deploy: 6 } as const satisfies Record<Step | "done" | "usage", number>;

/**
 * Why a run of `npm run <command>` is asked wrongly when npm kept any of `flags` to itself, or null. npm takes a flag
 * written before its own `--` and hands it on in the environment alone (`npm run deploy:demo --dry-run` is
 * npm_config_dry_run), so one there is refused: passed over, it would deploy where only a rehearsal was asked for. The
 * line names every flag kept, so that writing one of them its way never drops another.
 */
export function keptByNpm(flags: readonly string[], env: NodeJS.ProcessEnv, command: string): string | null {
  const kept = flags.filter((flag) => env[`npm_config_${flag.replaceAll("-", "_")}`]).map((flag) => `--${flag}`);
  return kept.length === 0 ? null : `npm kept ${kept.join(" and ")} to itself: write npm run -s ${command} -- ${kept.join(" ")}`;
}

/** What a site's deploy command, `npm run <command>`, is asked for by `args`, of the flags `options`; throws when it is asked wrongly, a flag npm kept to itself among them. */
export function askedFlags<const T extends ParseArgsOptionsConfig>(options: T, { args, env, command }: { args: readonly string[]; env: NodeJS.ProcessEnv; command: string }) {
  const kept = keptByNpm(Object.keys(options), env, command);
  if (kept) throw new Error(kept);
  return parseArgs({ args: [...args], options }).values;
}

/** How a run ended: done (with the deployment's own address when it deployed), or the step that failed and why, and whether it may have deployed all the same (a deploy stopped part way). */
export type Outcome = { readonly step: "done"; readonly commit: string; readonly deployment?: string } | { readonly step: Step; readonly commit?: string; readonly reason: string; readonly mayHaveDeployed?: true };

/** The one line a run ends with, on standard output: what a scheduled step reports. */
export function outcomeLine(outcome: Outcome, { site, dryRun, out }: { site: Pick<Site, "name" | "address">; dryRun: boolean; out: string }): string {
  const at = outcome.commit ? ` ${outcome.commit.slice(0, 12)}` : "";
  if (outcome.step === "done") {
    return dryRun
      ? `${site.name} demo: built and checked${at} in ${out}; not deployed (--dry-run)`
      : `${site.name} demo: deployed${at} to ${site.address}${outcome.deployment ? ` (${outcome.deployment})` : ""}`;
  }
  if (outcome.mayHaveDeployed) return `${site.name} demo: may have deployed${at}, the ${outcome.step} step did not finish: ${outcome.reason}; look at ${site.address}`;
  return `${site.name} demo: nothing deployed, the ${outcome.step} step failed${at ? ` at${at}` : ""}: ${outcome.reason}; ${site.address} keeps its last good site`;
}

/** Why the repository `what`, whose `git status --porcelain` printed `status`, is not a commit to build from, or null: files changed, or new and not ignored, which a build may take in. */
export function checkoutRefusal(status: string, what = "the checkout"): string | null {
  const changed = status.split("\n").filter((line) => line.trim() !== "").length;
  return changed === 0 ? null : `${changed} ${changed === 1 ? "file" : "files"} of ${what} ${changed === 1 ? "is" : "are"} changed or new and not committed, and the site is built from a commit: commit them or set them aside`;
}

/** The arguments npx is given to deploy the build at `out` as the commit `commit`, the deployment's message `message`, to the site's project and branch. */
export const wranglerArgs = (site: Pick<Site, "project" | "branch">, out: string, commit: string, message: string): string[] => [
  "--yes",
  WRANGLER,
  "pages",
  "deploy",
  out,
  "--project-name",
  site.project,
  "--branch",
  site.branch,
  "--commit-hash",
  commit,
  "--commit-message",
  message,
];

/**
 * The deployment's own address in what wrangler printed (https://<id>.<the project>.pages.dev: Pages' own, whatever
 * domain the site is at, which names the deployment; a site at a domain of its own sends it there, oneAddress.ts), or
 * undefined: none either for a site whose *.pages.dev addresses are switched off, where it answers only a 404.
 */
export function deploymentOf(site: Pick<Site, "project" | "pagesDev">, printed: string): string | undefined {
  if (site.pagesDev?.answer === "off") return undefined;
  return printed.match(new RegExp(`https://[0-9a-z-]+\\.${site.project}\\.pages\\.dev\\b`))?.[0];
}

/** A step that failed (see the top): which, why, and the commit it was building when it knew it. */
export class StepFailed extends Data.TaggedError("StepFailed")<{ readonly step: Step; readonly reason: string; readonly commit?: string; readonly mayHaveDeployed?: true }> {}

/** A deploy stopped before it said how it ended. */
export class DeployCutShort extends Data.TaggedError("DeployCutShort")<{ readonly message: string }> {}

/** An error's message on one line, as the outcome's line holds it. */
const oneLine = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").trim().slice(0, 600);

/** `effect`, any way it fails (a defect too: a build's own code throwing) the step `step`'s failure. */
const asStep = <A, E, R>(step: Step, effect: Effect.Effect<A, E, R>, commit?: string): Effect.Effect<A, StepFailed, R> =>
  effect.pipe(
    Effect.catchDefect((defect) => Effect.fail(defect)),
    Effect.mapError((error) => new StepFailed({ step, reason: oneLine(error), ...(commit ? { commit } : {}), ...(error instanceof DeployCutShort ? { mayHaveDeployed: true } : {}) })),
  );

/** Runs `git` in the checkout at `root`: what it printed, trimmed. */
const git = (root: string, args: string[]) => run("git", ["-C", root, ...args]).pipe(Effect.map(({ stdout }) => stdout.trim()));

/**
 * Why the folder of the checkout at `root` holds a first-party module that `committed` (the paths of its commit under
 * modules/) does not, or null: a later line of .gitignore leaving the folder out again hides it from git's status, and
 * the build would hold code no check read.
 */
function ignoredModuleRefusal(root: string, committed: string): string | null {
  const paths = new Set(committed.split("\n"));
  const hidden = firstPartyModules(root).filter((id) => existsSync(join(root, MODULES_DIR, id, "package.json")) && !paths.has(`${MODULES_DIR}/${id}/package.json`));
  return hidden.length === 0 ? null : `.gitignore names ${hidden.join(" and ")} as first-party and git ignores ${hidden.length === 1 ? "it" : "them"} all the same, so the commit does not hold what would be built: mend .gitignore and commit the folder, or take its line out`;
}

/** Fails at the checkout step when the checkout at `root`, built as the commit `commit`, is not as committed (the top). */
const asCommitted = (root: string, commit: string) =>
  Effect.gen(function* () {
    const changed = checkoutRefusal(yield* asStep("checkout", git(root, ["status", "--porcelain", "--untracked-files=normal"]), commit));
    if (changed) return yield* new StepFailed({ step: "checkout", commit, reason: changed });
    const committed = yield* asStep("checkout", git(root, ["ls-tree", "-r", "--name-only", commit, "--", MODULES_DIR]), commit);
    const hidden = yield* asStep("checkout", Effect.try({ try: () => ignoredModuleRefusal(root, committed), catch: (error) => error }), commit);
    if (hidden) return yield* new StepFailed({ step: "checkout", commit, reason: hidden });
  });

/** How many of the last lines of a failed deploy's stderr its refusal carries, and how long each may be: together they fit the outcome's line (oneLine). */
const STDERR_LINES = 5;
const STDERR_LINE_CHARS = 110;

/** What looks like a credential in a line: an authorization and all after it, a bearer header, a key or token named and given (whatever its name is part of), or a long unbroken run of letters and digits (wrangler prints none, but what npm echoes is not ours to vouch for). */
const SECRET_LIKE = [/(authorization)["']?\s*[=:\s].*$/gi, /\bBearer\s+\S+/gi, /(_auth|token|key|secret|password|passwd)\w*["']?(?:\s*[=:]\s*|\s+)(?:"[^"]*"|'[^']*'|\S+)/gi, /[A-Za-z0-9_-]{32,}/g];

/** The last few lines of what a failed program wrote to stderr, as one line, anything that looks like a credential cut: where the cause of a failed deploy is (npm's own refusal of a release, wrangler's error). */
export function stderrTail(stderr: string): string {
  const lines = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(-STDERR_LINES)
    .map((line) => SECRET_LIKE.reduce((cut, pattern) => cut.replace(pattern, (match, name: unknown) => (typeof name === "string" ? `${name} [cut]` : "[cut]")), line))
    .map((line) => (line.length > STDERR_LINE_CHARS ? `${line.slice(0, STDERR_LINE_CHARS - 1)}…` : line));
  return lines.join(" | ");
}

/** What a program that exited with an error is said to have done: `message` is run's (`<program> exited <code>: <the end of its stderr>`, or without the stderr), kept as it says with the stderr cut to its last lines. */
export function exitedWith(message: string, program: string): string {
  const head = message.match(new RegExp(`^${program.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (?:exited (?:\\d+|null)|was stopped by [A-Z0-9]+)`))?.[0];
  if (head === undefined || !message.startsWith(`${head}: `)) return message;
  return `${head}: ${stderrTail(message.slice(head.length + 2))}`;
}

/** wrangler's own deploy of the build at `folder` as the commit `commit`, the deployment's message `message`, with this process's environment (`program` is npx): what it printed; failing, the program's exit and the last lines of its stderr. */
export const wranglerDeploy = (site: Site, program = "npx") => (folder: string, commit: string, message: string): Effect.Effect<string, Error> =>
  run(program, wranglerArgs(site, folder, commit, message), { cwd: tmpdir(), env: process.env }).pipe(
    Effect.mapError((error) => (error instanceof RunFailed ? new Error(exitedWith(error.message, basename(program))) : error)),
    Effect.timeoutOrElse({ duration: DEPLOY_TIMEOUT, orElse: () => Effect.fail(new DeployCutShort({ message: `wrangler did not finish within ${Duration.format(DEPLOY_TIMEOUT)}` })) }),
    Effect.map(({ stdout }) => stdout),
  );

/** What a demo site's run is asked for: the checkout, where it is built, the archives it is checked against (archivesOf), and, as the tests give their own, how it is walked and deployed. */
export interface SiteOptions {
  readonly root?: string;
  readonly out?: string;
  readonly archives?: readonly string[];
  readonly log: (line: string) => void;
  readonly walk?: (out: string) => Effect.Effect<readonly string[], Error>;
  readonly deploy?: (folder: string, commit: string, message: string) => Effect.Effect<string, Error>;
}

/**
 * A site's run (see the top): the site, from the checkout at `root`, into `out`: built by `build` (what is wrong with
 * the build, a line each, its check's among them; none when it may be deployed), checked against `archives`
 * (archivesOf), walked by `walk` (walk.ts's walkBuilt, as the site's own run gives it: the problems it found, a line each),
 * and deployed by `deploy` (wranglerDeploy unless given). `what` names the build in its first line ("Friend Map's own
 * site").
 */
export interface SiteRun<E = Error, R = never> {
  readonly site: Site;
  readonly what: string;
  readonly root?: string;
  readonly out: string;
  readonly archives: readonly string[];
  readonly log: (line: string) => void;
  readonly build: Effect.Effect<readonly string[], E, R>;
  readonly walk: (out: string) => Effect.Effect<readonly string[], Error>;
  readonly deploy?: (folder: string, commit: string, message: string) => Effect.Effect<string, Error>;
}

/** A site built, checked and walked, which may be deployed: the commit it was built from, and the message its deploy names it by. */
export interface PreparedSite {
  readonly commit: string;
  readonly message: string;
}

/** The run's steps before its deploy: checkout, build and check. Nothing leaves this computer. */
export const prepareSite = <E, R>({ what, root = REPO, out, archives, log, build, walk }: SiteRun<E, R>): Effect.Effect<PreparedSite, StepFailed, R> =>
  Effect.gen(function* () {
    const commit = yield* asStep("checkout", git(root, ["rev-parse", "HEAD"]));
    yield* asCommitted(root, commit);
    const message = `demo of commit ${commit}`;
    // Before the minute of building: a check that cannot see a real archive's names would only say so at its end.
    const unseen = namesRefusal(yield* asStep("check", Effect.try({ try: () => privacyOfArchives(archives), catch: (error) => error }), commit));
    if (unseen) return yield* new StepFailed({ step: "check", commit, reason: unseen });
    log(`Building ${what} from ${commit} into ${out}.`);
    const problems = yield* asStep("build", build, commit);
    if (problems.length > 0) {
      for (const problem of problems) log(problem);
      return yield* new StepFailed({ step: "check", commit, reason: `${problems.length} problem${problems.length === 1 ? "" : "s"}, the first: ${problems[0]}` });
    }
    log(`Walking ${what} in a browser.`);
    const walked = yield* asStep("check", walk(out), commit);
    if (walked.length > 0) {
      for (const problem of walked) log(problem);
      return yield* new StepFailed({ step: "check", commit, reason: `walked in a browser, ${walked.length} problem${walked.length === 1 ? "" : "s"}, the first: ${walked[0]}` });
    }
    // Built from what was read before it, then: a commit or an edit meanwhile may be in the build and not in the commits named.
    const after = yield* asStep("checkout", git(root, ["rev-parse", "HEAD"]), commit);
    if (after !== commit) return yield* new StepFailed({ step: "checkout", commit, reason: "what it was built from changed while it was built: run it again" });
    yield* asCommitted(root, commit);
    return { commit, message };
  });

/** The run's deploy, of what prepareSite passed: the deployment's own address, where it has one. */
export const deployPrepared = <E, R>({ site, out, log, deploy = wranglerDeploy(site) }: SiteRun<E, R>, { commit, message }: PreparedSite): Effect.Effect<string | undefined, StepFailed> =>
  Effect.gen(function* () {
    const printed = yield* asStep("deploy", deploy(out, commit, message), commit);
    log(printed.trim());
    return deploymentOf(site, printed);
  });

/** A site's whole run, prepared and then deployed, or, with `dryRun`, prepared alone. */
export const deploySite = <E, R>({ dryRun, ...siteRun }: SiteRun<E, R> & { readonly dryRun: boolean }): Effect.Effect<Outcome, never, R> =>
  Effect.gen(function* () {
    const prepared = yield* prepareSite(siteRun);
    const { commit, message } = prepared;
    if (dryRun) {
      siteRun.log(`Not deployed (--dry-run). The deploy would run: npx ${wranglerArgs(siteRun.site, siteRun.out, commit, message).join(" ")}`);
      return { step: "done", commit } as const;
    }
    const deployment = yield* deployPrepared(siteRun, prepared);
    return deployment ? ({ step: "done", commit, deployment } as const) : ({ step: "done", commit } as const);
  }).pipe(Effect.catchTag("StepFailed", ({ step, reason, commit, mayHaveDeployed }) => Effect.succeed<Outcome>({ step, reason, ...(commit ? { commit } : {}), ...(mayHaveDeployed ? { mayHaveDeployed } : {}) })));
