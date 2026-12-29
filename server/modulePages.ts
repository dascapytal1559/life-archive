// The pages the modules serve in a frame (sdk/server.ts's `page`: friend map's friend-map page at /life-archive/pages/friend-map/).
// Each is an app of its own, with its own index.html, its own React and its own skin, framed by the console as it frames
// any page: a document of its own, so neither's stylesheets ever reach the other's. But it is served by the console's
// own Vite (server/vite.ts, vite.config.ts), one Vite for the console and every page, so both documents load each
// package, the seam and the SDK's files at one address, once, with one dependency cache and one hot-reload socket.
//
// The core answers the page's html itself, at the page's path and any address under it that is not one of its module's
// mounts (pageHtml): its index.html, read from its folder and changed by that Vite as the console's is (its client, the
// React preamble), the files it names (its module script, its icons) pointed at its folder by path,
// /life-archive/@fs/<its folder>/..., where the console's Vite already serves every module's files. What it loads from
// there goes to that Vite at those addresses, through the console's branch of the server's door.
//
// The core writes two things into the page's html, and nothing else of a module's reaches the Vite: where the page is
// served (<meta name="life-archive-page-mount">, its path, which the page reads its own address from, Vite's base being
// the console's), and the tags the module declares for its
// head (PageSpec's head: friend map's saved view settings), read afresh for each page served. Neither goes into the
// console's html or another page's: the plugin knows each page's html by its file. The demo's build writes the same
// into the page it builds (tools/demo/vite.ts), so what a page learns from its document is one thing, served or built.

import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { slashed } from "./moduleList.ts";
import type { HtmlTagDescriptor, Plugin, ViteDevServer } from "vite";

/**
 * A tag a module's page gets in its html's head (PageSpec's head): its name, its attributes (true for one written with
 * no value), and its text, written as it is, so a script's must be made safe for it by the module (JSON with no "<").
 */
export interface PageHeadTag {
  readonly tag: string;
  readonly attrs?: Readonly<Record<string, string | true>>;
  readonly children?: string;
}

/**
 * What the console frames of a module (sdk/server.ts's `page`): its path, its root, the module's own files outside it
 * that it loads, and the tags its html's head gets.
 */
export interface PageSpec {
  readonly path: string;
  readonly root: string;
  /** The module's own files or folders outside the root that the page loads (what its halves share), each an absolute path. */
  readonly reads?: readonly string[];
  /** The tags its html's head gets, given the archive's folder, asked afresh for each page served and once as the demo builds it. */
  readonly head?: (folder: string) => readonly PageHeadTag[] | Promise<readonly PageHeadTag[]>;
}

/** The name of the tag in a module's page's html that says where the page is served. */
export const PAGE_MOUNT_META = "life-archive-page-mount";

/**
 * The tags the core writes into `page`'s html, its head tags read from the archive's folder `folder`: where it is
 * served first (its path), then the module's own, in its order, each at the end of the head.
 */
export async function pageHeadTags(page: PageSpec, folder: string): Promise<HtmlTagDescriptor[]> {
  const own = (await page.head?.(folder)) ?? [];
  return [
    { tag: "meta", attrs: { name: PAGE_MOUNT_META, content: page.path }, injectTo: "head" },
    ...own.map(({ tag, attrs, children }): HtmlTagDescriptor => ({ tag, attrs: { ...attrs }, children, injectTo: "head" })),
  ];
}

/**
 * What a module's page may load of the repository's, beside its own folder and what it names of its module's
 * (PageSpec's reads): the packages; the SDK's files it may import (sdk.test.ts: sdk/page.ts, wire.ts, demo.ts); the
 * core's src/ (the clock, the words and the shapes sdk/wire.ts hands on); the seam and the skin's reader, sdk/page.ts's;
 * and the files of the viewer's that sdk/wire.ts reaches (its addresses). Each a
 * folder or a file, from the repository's root. No longer a rule of serving: the console's Vite, which serves the page,
 * serves all of viewer/, src/, sdk/, modules/ and the packages. sdk.test.ts holds the page's files to it.
 */
export const PAGE_READS = [
  "node_modules",
  "sdk",
  "src",
  "viewer/ui",
  "viewer/skin",
  "viewer/wire.ts",
  "viewer/console/address.ts",
  "viewer/console/eventsPaths.ts",
];

/** `page`'s html, in its folder. */
const htmlOf = (page: PageSpec): string => slashed(join(page.root, "index.html"));

/** The address the console's Vite serves the file `file` at by its path, below its base (`/@fs/<file>`; on Windows `/@fs/C:/...`, the drive's path with forward slashes after the slash). */
const byPath = (file: string): string => `/@fs/${encodeURI(slashed(file).replace(/^\//, ""))}`;

/** A tag in an html, and its name; a src or href in a tag, and its value as written (in quotes, or not). */
const TAG = /<([a-z][a-z0-9-]*)\b[^>]*>/gi;
const SRC_OR_HREF = /(\s(?:src|href)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
/** A link to another document, not one of the page's files. */
const LINKS = new Set(["a", "area", "base", "form"]);
/** A value naming one of the page's own files: from its folder ("/src/main.tsx", as friend map's index.html writes them), or relative to its html ("./src/main.tsx"). */
const OWN = /^(?:\/(?!\/)|\.\.?\/)/;

/**
 * `html`, a page's index.html from its folder `root`, each src and href naming one of its own files pointed at that file
 * by its path (`/@fs/<root>/src/main.tsx`), which the console's Vite then puts under its base, as it does every address
 * from the root in an html. Links to other documents (a, area, base, form) are left as they are.
 */
export function ownFilesByPath(html: string, root: string): string {
  return html.replace(TAG, (tag, name: string) =>
    LINKS.has(name.toLowerCase())
      ? tag
      : tag.replace(SRC_OR_HREF, (whole, before: string, double?: string, single?: string, bare?: string) => {
          const value = double ?? single ?? bare ?? "";
          if (!OWN.test(value)) return whole;
          const quote = double !== undefined ? '"' : single !== undefined ? "'" : "";
          return `${before}${quote}${byPath(join(root, value))}${quote}`;
        }));
}

/** The files of `page`'s own that its html loads as module scripts (its entry: friend map's src/main.tsx), or none when it has no html. */
function entriesOf(page: PageSpec): string[] {
  let html: string;
  try {
    html = readFileSync(htmlOf(page), "utf8");
  } catch {
    return [];
  }
  return [...html.matchAll(TAG)].flatMap(([tag, name]) => {
    if (name!.toLowerCase() !== "script" || !/\stype\s*=\s*["']?module\b/i.test(tag)) return [];
    const src = [...tag.matchAll(SRC_OR_HREF)].find(([, before]) => /src/i.test(before!));
    const value = src ? (src[2] ?? src[3] ?? src[4] ?? "") : "";
    return OWN.test(value) ? [join(page.root, value.replace(/[?#].*$/, ""))] : [];
  });
}

/**
 * The plugins that make the console's Vite (server/vite.ts) serve `pages` too, their head tags read from the archive's
 * folder `folder`:
 *
 * - its scan for the packages to bundle ahead starts from each page's entry too, beside the console's html (Vite's own
 *   default, kept), so it finds the page's packages as it starts: else it finds them only on the page's first visit,
 *   bundles again and reloads every open document ("optimized dependencies changed. reloading");
 * - it is allowed each page's folder and its reads by path (a module's are under modules/, which it is allowed
 *   already);
 * - in each page's html, known by its file (pageHtml asks for it by its path), its own files are pointed at its folder
 *   (ownFilesByPath) before Vite reads its addresses, and its tags (pageHeadTags) go in after, at the end of its head,
 *   as they did; nothing goes into the console's html or another page's.
 *
 * A page's html is watched once it has been served (Vite watches an html asked for by its file), and a change to it
 * reloads every open document, as a change to the console's html does.
 */
export function modulePagesPlugins(pages: readonly PageSpec[], folder: string): Plugin[] {
  const byHtml = new Map(pages.map((page) => [htmlOf(page), page]));
  return [
    {
      name: "life-archive:module-pages",
      config: (config) => ({
        optimizeDeps: { entries: [...(config.optimizeDeps?.entries === undefined ? ["**/*.html"] : []), ...new Set(pages.flatMap(entriesOf).map(slashed))] },
        ...(config.server?.fs?.allow ? { server: { fs: { allow: pages.flatMap((page) => [page.root, ...(page.reads ?? [])]) } } } : {}),
      }),
      transformIndexHtml: {
        order: "pre",
        handler: (html, { filename }) => {
          const page = byHtml.get(slashed(filename));
          return page ? ownFilesByPath(html, page.root) : html;
        },
      },
    },
    {
      name: "life-archive:module-page-head",
      transformIndexHtml: (_html, { filename }) => {
        const page = byHtml.get(slashed(filename));
        return page ? pageHeadTags(page, folder) : undefined;
      },
    },
  ];
}

/** Whether `req` asks for a page (as Vite's own fallback to the html decides): a GET or HEAD that takes html. */
const asksForHtml = (req: IncomingMessage): boolean =>
  (req.method === "GET" || req.method === "HEAD") && (!req.headers.accept || req.headers.accept.includes("text/html") || req.headers.accept.includes("*/*"));

/**
 * Answers a request under `page`'s path (archive/server.ts sends it every one that is not one of its module's mounts)
 * with its html, changed by `vite`, the console's (modulePagesPlugins): any address, so the page's own router has its
 * views (/life-archive/pages/friend-map/spider). Its files are never asked for under its path (they are under the console's
 * base, by their path), so a request that does not ask for a page is 404. A page whose html cannot be read or changed
 * (its head tags failing, say) answers 500 saying why, and costs the console and the other pages nothing.
 */
export async function pageHtml(vite: ViteDevServer, page: PageSpec, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const answer = (status: number, type: string, body: string) =>
    res.writeHead(status, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-cache" }).end(body);
  if (!asksForHtml(req)) return void answer(404, "application/json", JSON.stringify({ error: `the page at ${page.path}/ answers its html alone; its files are under its folder's path` }));
  try {
    const file = htmlOf(page);
    answer(200, "text/html", await vite.transformIndexHtml(byPath(file), await readFile(file, "utf8"), req.url));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`The page at ${page.path}/ could not be served:`, message);
    answer(500, "application/json", JSON.stringify({ error: `the page at ${page.path}/ could not be served: ${message}` }));
  }
}
