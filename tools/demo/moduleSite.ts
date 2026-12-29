// npm run deploy:<module>-demo [-- --dry-run] [--out <dir>], which runs `moduleSite.ts --module <id>`: a module's own demo
// site (docs/demo.md's "Friend Map's own site"), built from this checkout and deployed to its Cloudflare Pages project. What
// makes one module's site its own (the page it opens on, its Pages project and address) is the module's own, in its
// `demo-site.json` (readSite); this file names no module.
//
// The first is Friend Map's, https://friend-map.dascapytal.com. The captain's words: "I would like a situation where that
// demo site is always up to date with whatever the latest on main of of the friend map module is", and of whether it
// shows Friend Map in the archive's frame or alone, "on its own would be good tbh". So it is build.ts's build of the
// module's page alone (--modules <id> --open <its page> --no-console): the page full screen with its own header, views
// and switcher, on the made-up crowd, read-only, with nothing of the console's, never the network; and it is rebuilt and
// deployed by the night command (tools/night/), from the commit the night's review read, by the refusing run every demo
// site's deploy is (siteDeploy.ts: checkout, build, check, deploy, the first that fails deploying nothing).
//
// A site at a domain of its own says what its project's *.pages.dev addresses answer (`pagesDev`, oneAddress.ts): sent
// on to the domain, or switched off. Friend Map's are off, the captain's "Switch it off so it no longer answers." of
// 7 December 2026.

import "../../server/onPinnedNode.ts";
import "../../server/onSettings.ts";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { archivesOf, REPO } from "../../server/dataHome.ts";
import { modulesFolder } from "../../server/modules/installed.ts";
import { runMain } from "../../server/effectRuntime.ts";
import { buildDemo } from "./build.ts";
import { addressRefusal, PAGES_DEV_ANSWERS, type PagesDev } from "./oneAddress.ts";
import { realDataRefusal } from "./realData.ts";
import { askedFlags, deploySite, EXIT, type Outcome, outcomeLine, type Site, type SiteOptions, type SiteRun } from "./siteDeploy.ts";
import { walkBuilt } from "./walk.ts";

/** A module's own site: a demo site (its name the module's id), the module, the page it opens on, where it is built, and, at a domain of its own, what its *.pages.dev addresses answer. */
export interface ModuleSite extends Site {
  readonly module: string;
  readonly open: string;
  readonly out: string;
  readonly pagesDev?: PagesDev;
}

/**
 * The file of a module's folder that says what its site is: `{ "open": "/pages/<its page>[/<view>]", "project": "<Pages project>",
 * "address": "<the site's address: its custom domain, or https://<project>.pages.dev>", "pagesDev": "send" | "off",
 * "branch": "main" }`. `pagesDev` is said for a site at a custom domain alone (what its project's *.pages.dev addresses
 * answer: sent on to it, or switched off; oneAddress.ts), never for one at its pages.dev address; branch is optional.
 */
export const SITE_FILE = "demo-site.json";

/** The site the module `id` of the checkout at `root` says (its SITE_FILE), or an error saying what is missing or wrong. */
export function readSite(id: string, root = REPO): ModuleSite {
  const file = join(modulesFolder(root), id, SITE_FILE);
  if (!existsSync(file)) throw new Error(`the ${id} module has no ${SITE_FILE} (${file}), which says where its demo site opens and which Pages project it is deployed to`);
  let said: unknown;
  try {
    said = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} is not JSON: ${(error as Error).message}`);
  }
  const { open, project, address, pagesDev, branch = "main", ...rest } = (typeof said === "object" && said !== null && !Array.isArray(said) ? said : {}) as Record<string, unknown>;
  const isAddress = typeof address === "string" && /^https:\/\/[a-z0-9.-]+$/.test(address);
  // At a custom domain, its pages.dev addresses answer as it says; at its pages.dev address, there is nothing to say.
  const ownDomain = isAddress && addressRefusal(address) === null;
  const wrong = [
    ...Object.keys(rest).map((key) => `${key} is not a key of it`),
    ...(typeof open === "string" && /^\/\S+$/.test(open) ? [] : ["open is not a page's address from the site's root (as /pages/<its page>)"]),
    ...(typeof project === "string" && /^[a-z0-9][a-z0-9-]*$/.test(project) ? [] : ["project is not a Cloudflare Pages project's name"]),
    ...(isAddress ? [] : ["address is not an https address of a host alone"]),
    ...(!isAddress || (ownDomain ? (PAGES_DEV_ANSWERS as readonly unknown[]).includes(pagesDev) : pagesDev === undefined)
      ? []
      : ownDomain
        ? [`pagesDev is not what the project's *.pages.dev addresses answer, the site being at a domain of its own: ${PAGES_DEV_ANSWERS.map((answer) => JSON.stringify(answer)).join(" or ")}`]
        : ["pagesDev is said only for a site at a domain of its own, and this one is at its pages.dev address"]),
    ...(typeof branch === "string" && /^[\w./-]+$/.test(branch) ? [] : ["branch is not a branch's name"]),
  ];
  if (wrong.length > 0) throw new Error(`${file} is not a module's site: ${wrong.join("; ")}`);
  const site = { name: id, module: id, open: open as string, project: project as string, branch: branch as string, address: address as string, out: join(REPO, `dist-${id}-demo`) };
  if (!ownDomain) return site;
  return { ...site, pagesDev: pagesDev === "off" ? { answer: "off" } : { answer: "send", address: address as string } };
}

/**
 * Builds the module's site into `out` and checks it (see the top) against the archives `archives`: what is wrong with it,
 * a line each; none when it may be deployed.
 */
export const buildModuleSite = ({ site, out, archives, log }: { site: ModuleSite; out: string; archives: readonly string[]; log: (line: string) => void }) =>
  Effect.gen(function* () {
    const problems = yield* buildDemo({ out, network: false, keep: false, log, archives, modules: [site.module], open: site.open, withConsole: false, pagesDev: site.pagesDev, mustSeeNames: true });
    const refusal = realDataRefusal(out);
    return refusal ? [refusal, ...problems] : problems;
  });

/** The module's site walked as its visitor finds it (walk.ts): its page of its own alone, with no console; the problems, a line each. */
export const walkModuleSite = (root: string) => (out: string): Effect.Effect<readonly string[], Error> =>
  Effect.tryPromise({ try: async () => (await walkBuilt(out, { console: null, root })).problems, catch: (error) => error as Error });

/** The run (siteDeploy.ts) of the site `site`: walked by walkModuleSite and deployed by wrangler unless given others. */
export const moduleSiteRun = (site: ModuleSite, { root = REPO, out = site.out, archives = archivesOf({ root }), log, walk = walkModuleSite(root), deploy }: SiteOptions): SiteRun =>
  ({ site, what: `the ${site.module} module's demo site`, root, out, archives, log, walk, deploy, build: buildModuleSite({ site, out, archives, log }) });

/** The site's whole run, or, with `dryRun`, all but its deploy. */
export const moduleSite = ({ site, dryRun, ...options }: SiteOptions & { readonly site: ModuleSite; readonly dryRun: boolean }): Effect.Effect<Outcome> => deploySite({ ...moduleSiteRun(site, options), dryRun });

if (import.meta.main) {
  let values: { module?: string; "dry-run"?: boolean; out?: string };
  try {
    // The script npm ran, which names the module: this file names none.
    const command = process.env.npm_lifecycle_event ?? "deploy:<module>-demo";
    values = askedFlags({ module: { type: "string" }, "dry-run": { type: "boolean" }, out: { type: "string" } }, { args: process.argv.slice(2), env: process.env, command });
  } catch (error) {
    console.log(`module demo: ${(error as Error).message}; it takes --module <id>, --dry-run and --out <dir>`);
    process.exit(EXIT.usage);
  }
  const id = values.module;
  if (id === undefined) {
    console.log("module demo: --module <id> names the module whose site it is; it takes --module <id>, --dry-run and --out <dir>");
    process.exit(EXIT.usage);
  }
  let site: ModuleSite;
  try {
    site = readSite(id);
  } catch (error) {
    console.log(`${id} demo: ${(error as Error).message}`);
    process.exit(EXIT.usage);
  }
  const out = resolve(values.out ?? site.out);
  const dryRun = values["dry-run"] ?? false;
  const outcome = await runMain(moduleSite({ site, out, dryRun, log: (line) => console.error(line) }));
  if (outcome === undefined) process.exit(130);
  console.log(outcomeLine(outcome, { site, dryRun, out }));
  process.exit(EXIT[outcome.step]);
}
