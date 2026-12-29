// npm run -s deploy:demo [-- --dry-run] [--out <dir>]: the public demo, https://life-archive.dascapytal.com (docs/demo.md's
// "The deployed demos"), built from this checkout's code and the repository's made-up data alone, checked, and deployed
// to the Cloudflare Pages project life-archive-demo, its production branch main, by the refusing run every demo site's
// deploy is (siteDeploy.ts: checkout, build, check, deploy; the first step that fails deploys nothing and names itself in
// the run's last line and its exit code). The night command (tools/night/) builds and deploys it each night with every other
// demo site; this one deploys it alone.
//
// The captain's words, of 1 December 2026: "a public demo ... that includes each of our daily modules". So it holds
// every module this repository ships (each ships its made-up data: shipped/tools/demo/everyModule.test.ts), not only
// those marked ready, none labelled, and its visitor first finds every one on (of 28 December 2026). It is
// built without the network: no map is fetched (the Fitness page's sample tile holds a name the check stops,
// docs/demo.md's "Every module in it"). And it is at its domain alone, the captain's "host it at
// life-archive.dascapytal.com" of 2 December 2026: the Pages project's own addresses (life-archive-demo.pages.dev, and
// each deployment's) send there for good (oneAddress.ts).
//
// It is build.ts's build with no real data whatever this Mac holds: this Mac's override (override.ts) is never read, no
// snapshot is put in, and the server it records runs as a fresh clone's would, with an empty HOME and no .env.local; a
// build that carries the real-data mark all the same (realData.ts) is refused, as the check refuses it. It is not built
// in a checkout that lacks a first-party module (one whose module folder was taken away): a demo to be
// deployed is meant to be whole, and would go without that module and not say so.

import "../../server/onPinnedNode.ts";
import "../../server/onSettings.ts";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { archivesOf, REPO } from "../../server/dataHome.ts";
import { runMain } from "../../server/effectRuntime.ts";
import { absentFirstParty, absentWords } from "../../server/modules/installed.ts";
import { buildDemo } from "./build.ts";
import { REAL_DATA_MARK, realDataRefusal } from "./realData.ts";
import { demoModuleIds } from "./record.ts";
import { askedFlags, deploySite, EXIT, type Outcome, outcomeLine, type Site, type SiteOptions, type SiteRun } from "./siteDeploy.ts";
import { walkBuilt } from "./walk.ts";

/** The public demo: where it is deployed (the Pages project's production branch), its address (the project's custom domain, its only one), and where it is built. */
export const PUBLIC_DEMO = {
  name: "life-archive",
  project: "life-archive-demo",
  branch: "main",
  address: "https://life-archive.dascapytal.com",
  out: join(REPO, "dist-life-archive-demo"),
} as const satisfies Site & { readonly out: string };

/** Why the public demo is not built from a checkout that lacks the first-party modules `absent`, or null when it lacks none. */
export function absentRefusal(absent: readonly string[]): string | null {
  const words = absentWords(absent);
  return words === null ? null : `the public demo holds every first-party module, and would go without ${absent.length === 1 ? "one" : "some"} and not say so: ${words}; then build again`;
}

/**
 * Builds the public demo into `out` and checks it against the archives `archives` (see the top): what is wrong with it,
 * a line each, none when it may be deployed; a checkout it may not be built from fails it before anything is built.
 */
export const buildPublicDemo = ({ out, log, archives, mustSeeNames = false }: { out: string; log: (line: string) => void; archives: readonly string[]; mustSeeNames?: boolean }) =>
  Effect.gen(function* () {
    const lacking = absentRefusal(absentFirstParty());
    if (lacking) return yield* Effect.fail(new Error(lacking));
    // No real data, whatever the archive's folder holds: buildDemo takes real data only when it is handed it.
    const problems = yield* buildDemo({ out, network: false, keep: false, log, archives, pages: "all", pagesDev: { answer: "send", address: PUBLIC_DEMO.address }, mustSeeNames });
    const refusal = realDataRefusal(out);
    return refusal && !problems.some((problem) => problem.startsWith(REAL_DATA_MARK)) ? [refusal, ...problems] : problems;
  });

/** The public demo walked as its visitor finds it with every module it holds switched on (walk.ts): the problems, a line each. */
export const walkPublicDemo = (root: string) => (out: string): Effect.Effect<readonly string[], Error> =>
  Effect.tryPromise({ try: async () => (await walkBuilt(out, { console: { on: demoModuleIds(root) }, root })).problems, catch: (error) => error as Error });

/** The public demo's run (see the top), as siteDeploy.ts runs it: walked by walkPublicDemo and deployed by wrangler unless given others. */
export const publicDemoRun = ({ root = REPO, out = PUBLIC_DEMO.out, archives = archivesOf({ root }), log, walk = walkPublicDemo(root), deploy }: SiteOptions): SiteRun =>
  ({ site: PUBLIC_DEMO, what: "the public demo", root, out, archives, log, walk, deploy, build: buildPublicDemo({ out, log, archives, mustSeeNames: true }) });

/** The public demo's whole run, or, with `dryRun`, all but its deploy. */
export const deployPublicDemo = ({ dryRun, ...options }: SiteOptions & { readonly dryRun: boolean }): Effect.Effect<Outcome> => deploySite({ ...publicDemoRun(options), dryRun });

if (import.meta.main) {
  let values: { "dry-run"?: boolean; out?: string };
  try {
    values = askedFlags({ "dry-run": { type: "boolean" }, out: { type: "string" } }, { args: process.argv.slice(2), env: process.env, command: "deploy:demo" });
  } catch (error) {
    console.log(`${PUBLIC_DEMO.name} demo: ${(error as Error).message}; it takes --dry-run and --out <dir>`);
    process.exit(EXIT.usage);
  }
  const out = resolve(values.out ?? PUBLIC_DEMO.out);
  const dryRun = values["dry-run"] ?? false;
  const outcome = await runMain(deployPublicDemo({ out, dryRun, log: (line) => console.error(line) }));
  if (outcome === undefined) process.exit(130);
  console.log(outcomeLine(outcome, { site: PUBLIC_DEMO, dryRun, out }));
  process.exit(EXIT[outcome.step]);
}
