// What Cloudflare Pages reads beside the demo's files (build.ts; docs/demo.md), and the pages' 404s:
//
//   Every address is at the site's root, none naming the archive (the archive's server's with /life-archive taken off:
//   address.ts's demoAddress). The console's page is the root's index.html.
//
//   _redirects  each page of the console's (/events and every address under it) its page (a rewrite, 200, to the
//               root), one rule a page: Pages follows a rule even where a file is, so no rule covers a folder with
//               files in it (the root holds the built assets), and a module page's addresses (friend-map's
//               /pages/friend-map/spider) are its 404.html instead, the page itself (below). The root itself is the
//               console, which opens its home (the console's Events, viewer/console/registry.ts's HOME) and writes its
//               address; so there is no rule for the root unless the build's --open names another place
//               (openingAddress): then the root redirects there (302), and where that is one view of a module's page
//               (/pages/friend-map/spider) the view is rewritten to its page (200), so the site never opens on a 404.
//               Any other address is the root's 404.
//   _headers    the page's headers: nothing it loads comes from another site but Cloudflare's Web Analytics beacon
//               and its report (its Content-Security-Policy, demoSite.ts), only the console frames friend-map's page,
//               no referrer, no devices; the built
//               files (named by their hash, every page's in /assets/: one build makes them all, vite.ts)
//               kept a year, the rest asked again each time (a build changes them under the same names).
//   404.html    at the root, a page that says it is not in the demo and links to its home; in each module page's folder, that page again, so an
//               address of its own opens it (with 404), and a question the demo has no answer for is a 404 there too.
//   _worker.js  only for a site at an address of its own: every *.pages.dev address of its project sent there for good
//               (the public demo's, deploy.ts) or switched off, a bare 404 (Friend Map's own site's), as the site
//               says (oneAddress.ts).
//
// A demo with no console (build.ts's --no-console: a page of its own alone, Friend Map's own site) has no console's
// pages to rewrite and no console's 404: its root opens its page, and the root's 404.html leads to that page.
//
// serve.ts serves a built demo as Pages does, to look at it here.

import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEMO_DATA } from "../../sdk/demo.ts";
import { ARCHIVE_TITLE } from "../../server/tabTitle.ts";
import { demoAddress } from "./address.ts";
import { DEMO_HEADERS, demoCsp } from "./demoSite.ts";
import { type PagesDev, writeOneAddress } from "./oneAddress.ts";
import { consolePath, isSlug } from "../../viewer/console/address.ts";
import { CORE_PAGES } from "../../viewer/console/corePages.ts";
import { EVENTS_ASPECT } from "../../viewer/console/eventsPaths.ts";

/** The console's home in the demo, which the site's root, the console, opens unless the build names another place (openingAddress). */
export const DEMO_HOME = demoAddress(consolePath(EVENTS_ASPECT));

/** The console's own address in the demo: the site's root, where its page is. */
const DEMO_CONSOLE = demoAddress(consolePath());

/** What the build's --open names unless told otherwise: the console's Events, DEMO_HOME. */
export const DEFAULT_OPEN = EVENTS_ASPECT;

/**
 * The address the site's root opens for the build's --open `open`, which names either a place in the console, as
 * `<aspect>` or `<aspect>/<view>` (events, rituals/weekly, fitness: an aspect among `aspects`, the console's pages in
 * this build; the view is the console's to know, and an unknown one opens its aspect), or a page of its own by its
 * address on the demo's site, full screen, outside the console (/pages/friend-map: one of `pages`, the module pages in this build),
 * or one view of it (/pages/friend-map/spider; the view is the page's to know).
 * Throws on anything else, saying what this build has.
 */
export function openingAddress(open: string, { aspects, pages }: { aspects: readonly string[]; pages: readonly string[] }): string {
  const choices = () => `this build opens on a place in the console (${aspects.join(", ")}, or one of their views as <page>/<view>)${pages.length ? ` or a page of its own (${pages.join(", ")})` : ""}`;
  if (open.startsWith("/")) {
    const path = open.replace(/\/+$/, "");
    if (pages.includes(path)) return `${path}/`;
    if (pages.some((page) => path.startsWith(`${page}/`) && isSlug(path.slice(page.length + 1)))) return path;
    throw new Error(`--open ${open} is not a page of its own in this build: ${choices()}`);
  }
  const steps = open.split("/");
  if (steps.length <= 2 && steps.every(isSlug) && aspects.includes(steps[0]!)) return demoAddress(consolePath(steps[0], steps[1]));
  throw new Error(`--open ${JSON.stringify(open)} is not a place in this build: ${choices()}`);
}

const notInDemoPage = (home: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark" />
    <title>${ARCHIVE_TITLE}</title>
    <style>body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #070b16; color: #d8deea; font: 16px/1.5 system-ui, sans-serif; } a { color: #5fe08a; }</style>
  </head>
  <body>
    <p>This is not in the life archive's demo. <a href="${home}">Open the demo</a>.</p>
  </body>
</html>
`;

/**
 * Writes _redirects, _headers and the 404s into the built demo at `out`, whose module pages are at `pages`
 * (/pages/friend-map), whose console's pages beside the core's (CORE_PAGES) are keyed `consolePages` (each module's in
 * the build), and whose root opens `home` (openingAddress); with `withConsole` false, nothing of the console's; with
 * `pagesDev`, for a site at an address of its own, its _worker.js answering its *.pages.dev addresses so (see the top).
 */
export async function writeSite(
  out: string,
  { pages = [], consolePages = [], home = DEMO_HOME, withConsole = true, pagesDev }: { pages?: readonly string[]; consolePages?: readonly string[]; home?: string; withConsole?: boolean; pagesDev?: PagesDev } = {},
): Promise<void> {
  const viewOf = pages.find((page) => home.startsWith(`${page}/`) && home !== `${page}/`);
  const redirects = [
    // The console, at the root, opens its home itself; anywhere else the root is sent to.
    ...(withConsole && home === DEMO_HOME ? [] : [`/ ${home} 302`]),
    ...(viewOf === undefined ? [] : [`${home} ${viewOf}/ 200`]),
    // A rewrite names the folder, not its index.html: Pages answers /index.html with a 308 to the folder, and a rewrite
    // whose target redirects fails (every console page was a 404 when it named the file).
    ...(withConsole ? [...new Set([...CORE_PAGES, ...consolePages])].flatMap((key) => [`${demoAddress(consolePath(key))} ${DEMO_CONSOLE} 200`, `${demoAddress(consolePath(key))}/* ${DEMO_CONSOLE} 200`]) : []),
  ];
  await writeFile(join(out, "_redirects"), `${redirects.join("\n")}\n`);
  const headers = [
    "/*",
    `  Content-Security-Policy: ${demoCsp()}`,
    ...DEMO_HEADERS.map(([name, value]) => `  ${name}: ${value}`),
    "  Cache-Control: no-cache",
    // Every page's built files are the one build's, the console's and each module page's alike (vite.ts).
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    `${DEMO_DATA}/db/*`,
    "  Content-Type: application/octet-stream",
  ];
  await writeFile(join(out, "_headers"), `${headers.join("\n")}\n`);
  await writeFile(join(out, "404.html"), notInDemoPage(home));
  for (const page of pages) await copyFile(join(out, page.slice(1), "index.html"), join(out, page.slice(1), "404.html"));
  if (pagesDev !== undefined) await writeOneAddress(out, pagesDev);
}
