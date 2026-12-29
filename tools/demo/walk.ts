// A built demo walked in a browser (docs/demo.md's "The walk"): served as Cloudflare Pages serves it (serve.ts) and
// opened in Chrome's headless engine, as a visitor would open it, every page and tab of it, saying each thing a visitor
// would find wrong. The demo's own test walks the public demo's build so (shipped/tools/demo/everyModule.test.ts), and
// every demo site's deploy walks the very build it is about to upload (siteDeploy.ts's check step), so a page that
// fails in a browser is never published, whatever the checks that read its files found.
//
// The walk, with the modules it is told switched on in the console (its visitor's ticks, viewer/demo/switches.ts):
//
//   - the console's Events, then every page its rail holds and every tab of each; and each module's page of its own
//     the build holds (pages/<its step>/), full screen. A site with no console (one module's own, build.ts's
//     --no-console) is its root, where it opens, and its pages of their own alone;
//   - a problem, a line each, naming the module whose page or route it is (or "the core"), for: a page that throws; a
//     question the demo has no answer for (viewer/demo/consoleLines.ts's NO_ANSWER); a live answer that fails
//     (LIVE_FAILED: the server's code run in the page reaching for what a page has not, such as Node's `process`); a
//     page saying its data is "not in the demo" or that "The archive is unavailable"; a page that lands on the site's
//     404 page (the root's 404.html: no page of the demo answers its address); anything the page loads that its
//     Content-Security-Policy refuses (the browser's console says so as an error, and the page goes without it); and an
//     address it went to that names the archive (/life-archive), which no address of a demo does.
//
// A page catches a failed fetch and says so in its own words, so neither an uncaught error nor the console alone is
// enough: the public demo of 7 December 2026 showed "The archive is unavailable: process is not defined" on its
// calendar and every table of its Events, an error no page threw, and every check of its files had passed.
//
// It needs the headless engine Playwright downloads once: npx playwright-core install chromium-headless-shell.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { REPO } from "../../server/dataHome.ts";
import { FIRST_PARTY_ONLY, installedModules } from "../../server/modules/loader.ts";
import { NOT_IN_DEMO } from "../../sdk/demo.ts";
import { LIVE_FAILED, NO_ANSWER } from "../../viewer/demo/consoleLines.ts";
import { SWITCHES_KEY } from "../../viewer/demo/switches.ts";
import { serveDemo } from "./serve.ts";

/** What a page of the console says, in its own words, when what it asked failed (viewer/console's views). */
export const UNAVAILABLE = "The archive is unavailable";

/** What a page says where it asked for what the demo does not have. */
const NOT_THERE = NOT_IN_DEMO.split(":")[0]!;

/**
 * What the browser's console line of type `type` saying `text` says the page's Content-Security-Policy refused (its first
 * line), or null when it is no such refusal. Chrome writes each as an error naming the policy ("Loading the script
 * '<address>' violates the following Content Security Policy directive: ... The action has been blocked.", "Refused to
 * load ..." in older releases); a policy that only reports refuses nothing.
 */
export function cspRefusal(type: string, text: string): string | null {
  if (type !== "error" || text.startsWith("[Report Only]") || !text.includes("Content Security Policy")) return null;
  return text.split("\n")[0]!;
}

/** What the walk is told: the modules to switch on in the console, or null for a site with no console (one module's own). */
export interface WalkOptions {
  readonly console: { readonly on: readonly string[] } | null;
  /** The repository whose modules' manifests say which module a page is (for what is said). */
  readonly root?: string;
}

/** What the walk found: the problems, a line each (none when it is fit to publish); every address it went to; and the pages the console's rail held. */
export interface Walked {
  readonly problems: readonly string[];
  readonly visited: readonly string[];
  readonly rail: readonly string[];
}

/** Which module each page is, by the console's page key or a page of its own's step, from what each module's manifest says (read without loading it). */
const pagesOf = (root: string): ReadonlyMap<string, string> =>
  new Map(
    installedModules(root, { [FIRST_PARTY_ONLY]: "1" }).flatMap((module) => [
      ...("pages" in module ? (module.pages ?? []).map((page) => [page.key, module.id] as const) : []),
      [`pages/${module.id}`, module.id] as const,
    ]),
  );

/** The module whose route an address of the demo's is (its own API, or its page's), else null. */
const moduleOfPath = (path: string): string | null => /^\/(?:api\/m|pages)\/([^/?]+)/.exec(path)?.[1] ?? null;

/** The demo's addresses of the pages of their own the build at `out` holds (pages/<step>/index.html): `/pages/<step>/`. */
export const ownPagesIn = (out: string): string[] => {
  const folder = join(out, "pages");
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(folder, entry.name, "index.html")))
    .map((entry) => `/pages/${entry.name}/`)
    .sort();
};

/** Walks the demo served at `base`, whose build is at `out`, in `browser` (see the top). */
export async function walkDemo(browser: Browser, base: string, out: string, { console: onConsole, root = REPO }: WalkOptions): Promise<Walked> {
  const owners = pagesOf(root);
  const notFound = existsSync(join(out, "404.html")) ? readFileSync(join(out, "404.html")) : null;
  /** The module whose page an address of the demo is (`/<page>/...`, at its root), or "the core" for the core's pages. */
  const moduleOfPage = (address: string): string => {
    const [first = "", second = ""] = new URL(address).pathname.slice(1).split("/");
    return owners.get(first === "pages" ? `pages/${second}` : first) ?? "the core";
  };
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    const problems = new Set<string>();
    let at = base;
    const said = (path: string, what: string) => problems.add(`${moduleOfPath(path) ?? moduleOfPage(at)}: ${new URL(at).pathname} asked for ${path}, ${what}`);
    page.on("console", (message) => {
      const text = message.text();
      const missing = text.startsWith(`${NO_ANSWER} GET `) ? text.slice(`${NO_ANSWER} GET `.length).split(/\s/)[0]! : null;
      if (missing) said(missing, "which the demo has no answer for");
      const refused = cspRefusal(message.type(), text);
      if (refused) problems.add(`${moduleOfPage(at)}: ${new URL(at).pathname} loads what its Content-Security-Policy refuses: ${refused}`);
      // Why, which names the module whose demo failed where it is not the route's (viewer/demo/backend.ts's readsOf).
      if (text.startsWith(`${LIVE_FAILED} GET `)) {
        const rest = text.slice(`${LIVE_FAILED} GET `.length);
        const colon = rest.indexOf(": ");
        said(colon < 0 ? rest : rest.slice(0, colon), `whose live answer failed: ${colon < 0 ? "" : rest.slice(colon + 2).split("\n")[0]}`);
      }
    });
    page.on("pageerror", (error) => problems.add(`${moduleOfPage(at)}: ${new URL(at).pathname} threw ${error.message.split("\n")[0]}`));
    const visited = new Set<string>();
    const open = async (address: string, on: Page = page) => {
      at = address;
      const response = await on.goto(address, { waitUntil: "networkidle" });
      await on.waitForTimeout(250);
      const where = `${moduleOfPage(address)}: ${new URL(address).pathname}`;
      if (notFound && response?.status() === 404 && (await response.body()).equals(notFound)) problems.add(`${where} is the site's 404 page: no page of the demo answers it`);
      // Where it is once the page has written its own address (the console writes a place's own).
      visited.add(on.url());
      const text = await on.evaluate(() => (document.querySelector("main") ?? document.body).innerText);
      if (text.includes(NOT_THERE)) problems.add(`${where} says ${JSON.stringify(NOT_THERE)} where its data should be`);
      const unavailable = text.split("\n").find((line) => line.includes(UNAVAILABLE));
      if (unavailable) problems.add(`${where} says ${JSON.stringify(unavailable.trim())}`);
    };
    let rail: string[] = [];
    if (onConsole) {
      // The modules switched on, as a visitor ticking them would.
      await open(`${base}/events`);
      await page.evaluate(([key, ids]) => localStorage.setItem(key, JSON.stringify(Object.fromEntries(ids.map((id) => [id, true])))), [SWITCHES_KEY, onConsole.on] as const);
      await open(`${base}/events`);
      rail = await page.$$eval('nav[aria-label="Aspects"] a[data-part="link"][href]', (links) => links.map((link) => (link as HTMLAnchorElement).href));
      for (const address of rail) {
        await open(address);
        const tabs = await page.$$eval('nav.console__tabs a[data-part="link"][href]:not([data-out])', (links) => links.map((link) => (link as HTMLAnchorElement).href));
        for (const tab of tabs.filter((tab) => tab !== address)) await open(tab);
      }
    }
    else await open(`${base}/`);
    // Each module's page of its own, full screen, at its bare address.
    for (const path of ownPagesIn(out)) await open(`${base}${path}`);
    // Every address it went to is at the demo's root: none names the archive.
    for (const address of visited) if (new URL(address).pathname.startsWith("/life-archive")) problems.add(`${moduleOfPage(address)}: it went to ${new URL(address).pathname}, which names the archive, as no address of a demo does`);
    return { problems: [...problems].sort(), visited: [...visited], rail };
  } finally {
    await context.close();
  }
}

/** Serves the build at `out` on a spare port and walks it in a headless Chrome of its own (see the top), stopping both after. */
export async function walkBuilt(out: string, options: WalkOptions): Promise<Walked> {
  const { chromium } = await import("playwright-core");
  const server = await serveDemo(out, 0);
  try {
    const browser = await chromium.launch().catch((error: Error) => {
      throw new Error(`Chrome's headless engine would not start (${error.message.split("\n")[0]}): it is downloaded once with npx playwright-core install chromium-headless-shell`);
    });
    try {
      return await walkDemo(browser, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, out, options);
    } finally {
      await browser.close();
    }
  } finally {
    await new Promise((closed) => server.close(closed));
  }
}
