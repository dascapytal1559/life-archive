// The static demo's pages as Vite builds them (build.ts; docs/demo.md): the console (viewer/demo/, at the site's root)
// and each module's page of its own that has a demo entry (sdk/server.ts's `page`, its root's demo/, at the page's path
// on the demo's site, which the console frames), each the page the server serves with the demo's backend under it
// (sdk/demo.ts), into the demo's folder. Every address is the archive's server's with /life-archive taken off
// (address.ts's demoAddress): the console's pages at /events and the rest, a module's page at /pages/<its step>, the
// routes at /api/; the pages learn so as they are built (viewer/wire.ts's VIEWER_BASE, DEMO_BASE in the demo).
//
// They are entries of one build, so what they share (React, the UI library, the seam, sql.js and its WebAssembly, the
// server's reads the backend runs) is built once, at one address, and a page the console frames loads what the console
// already has from the browser's cache. The build's root is the repository (every entry's index.html is under it) and
// its base the site's root, /, with every asset under /assets/; each html is put where the site serves it (the
// console's at index.html, a page's at pages/<its step>/index.html), so a page of its own sits one step under /pages/
// (demoPage), and reads its own address from its document, never from the base.
// Each page stays a document of its own, with its own skin: a stylesheet reaches only the document that loads it.
//
// What sets them apart from the pages the server serves:
//
//   - a page's html gets what the server writes into the page it serves (server/modulePages.ts's pageHeadTags): where
//     it is served, and its head tags, read from the made-up
//     folder; the console's html gets neither;
//   - each is told the routes the demo answers (import.meta.env.LIFE_ARCHIVE_DEMO_API, sdk/demo.ts's demoPageRoutes):
//     the archive's, and those of every module page the build holds, under its path, each with its module's id;
//   - the server's code the backend runs in the page (the Events tables, the content reads) is bundled with it, and
//     of the server's files only what the page calls is kept: the server's own modules are taken to do nothing as they
//     load (`moduleSideEffects`), so a module the page imports for one function does not bring the rest of the
//     server with it; the node: modules some of them use as they load (path, url, os, sqlite's constants) are the
//     page's own small stand-ins (viewer/demo/node*.ts), and a file naming one of its own by import.meta.url names
//     nowhere (noServerFiles), so nothing of the server's is copied in as an asset;
//   - nothing from an archive's folder, or any database, can be part of a page: the build stops if one is asked for
//     (noArchiveData). The made-up databases the backend reads are copied beside the pages by build.ts, never bundled.

import react from "@vitejs/plugin-react";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { InlineConfig, Plugin } from "vite";
import { packagesOnce } from "../../server/corePackages.ts";
import { REPO } from "../../server/dataHome.ts";
import { demoPageRoutes } from "../../sdk/demo.ts";
import { demoAddress } from "./address.ts";
import { moduleList, moduleOfFile, pageModules } from "../../server/moduleList.ts";
import { pageHeadTags, type PageSpec } from "../../server/modulePages.ts";
import { archiveTitle } from "../../server/tabTitle.ts";
import { FIRST_PARTY_ONLY, installedModules, pagePathProblem, type InstalledModule } from "../../server/modules/loader.ts";
import type { Workspace } from "../../viewer/workspace.ts";
import { DEMO_BASE, MODULE_PAGES } from "../../viewer/wire.ts";

const at = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/**
 * The server's own files, whose loading does nothing but define what they export (see the top), from the repository's
 * root: the core's server/, sdk/ and src/, and all of a module's but its page halves (viewer/, viewer.tsx, page/).
 */
const SERVER_CODE = /^(?:(?:server|sdk|src)\/.*\.ts|modules\/[^/]+\/(?!viewer\/|page\/)[^]*\.ts)$/;

const inRepo = (id: string): string | null => (id.startsWith(REPO) ? id.slice(REPO.length) : null);

/**
 * The server's files name files of their own by `new URL(path, import.meta.url)` (a job's script, a page's root),
 * which a build would copy in beside the page as assets; in the page they are never opened, so they are named as
 * nowhere instead, and nothing is copied.
 */
function noServerFiles(): Plugin {
  return {
    name: "life-archive:no-server-files",
    enforce: "pre",
    transform(code, id) {
      if (!SERVER_CODE.test(inRepo(id.split("?")[0]) ?? "") || !code.includes("import.meta.url")) return null;
      return { code: code.replaceAll("import.meta.url", JSON.stringify("file:///demo/")), map: null };
    },
  };
}

/**
 * Refuses any module from an archive's folder (`folders`), the checkout's own data/ (a worktree's archive) or any
 * database, whatever it is called.
 */
export function noArchiveData(folders: readonly string[]): Plugin {
  return {
    name: "life-archive:no-archive-data",
    enforce: "pre",
    load(id) {
      const path = id.split("?")[0];
      const own = inRepo(path);
      if (folders.some((folder) => path.startsWith(folder)) || own?.startsWith("data/") || /\.sqlite\d?(?:-|$)/.test(path)) {
        this.error(`the demo may not include anything from an archive's folder or any database (${path})`);
      }
    },
  };
}

/**
 * Keeps the modules a demo may not hold (`others`: a private module's, and one kept beside the checkout, each with its
 * folder) out of a page. The page's list of modules (server/moduleList.ts, which viewer/modules.ts and
 * viewer/demo/backend.ts import) is made of the first-party modules in the checkout alone (demoConfig), so neither the
 * others' code nor their names are bundled; and here a file of theirs asked for any other way stops the build.
 */
export function firstPartyOnly(others: readonly InstalledModule[]): Plugin {
  return {
    name: "life-archive:first-party-only",
    enforce: "pre",
    load(id) {
      const path = id.split("?")[0]!;
      if (moduleOfFile(others, path)) this.error(`the demo may not include a module that is not first-party here, nor one kept beside the checkout (${inRepo(path) ?? path})`);
    },
  };
}

/**
 * The first-party modules in this checkout's own modules/, by id: the modules a demo holds, tracked by the checkout's
 * git or not, and no other. It fails closed, as installedModules does: where the list of first-party modules cannot be
 * read, it throws.
 */
export const demoHeld = (): Set<string> => new Set(installedModules(REPO, { [FIRST_PARTY_ONLY]: "1" }).map((module) => module.id));

/**
 * The installed modules a demo holds nothing of: those in this checkout that are not first-party (`held` are the ids
 * of those that are), and every module kept beside the checkout, a first-party one's clone included, whose code is no
 * part of the checkout.
 */
export function heldOut(held: ReadonlySet<string> = demoHeld()): InstalledModule[] {
  return [...installedModules(REPO, {}, []).filter((module) => !held.has(module.id)), ...installedModules(REPO, {}).filter((module) => module.beside)];
}

/** Where a module's page keeps its demo's entry: demo/index.html in its root. */
export const pageDemoRoot = (page: PageSpec): string => join(page.root, "demo");

/**
 * A module's page of its own (`page`, as the archive's server serves it, of the module `id`) as the demo holds it: at
 * its address on the demo's site (demoAddress: /pages/friend-map for /life-archive/pages/friend-map), where the build
 * puts its html, one step under /pages/; the one build's base is the site's root, so a page elsewhere or deeper cannot
 * be built with it. The loader refuses a module whose page is anywhere but one step under MODULE_PAGES
 * (server/modules/loader.ts's pagePathProblem); this throws for such a page all the same, saying why.
 */
export function demoPage(page: PageSpec, id: string): DemoPage {
  const problem = pagePathProblem(page.path);
  if (problem !== null) throw new Error(`the page at ${page.path} cannot be built into the demo: a module's page of its own is built with the console, one step under ${MODULE_PAGES}/ (as ${MODULE_PAGES}/garden)`);
  return { ...page, id, path: demoAddress(page.path) };
}

/** The repository's own path of `file`, with / between its steps, as the build names an html entry it emits. */
const fromRepo = (file: string): string => relative(REPO, file).split("\\").join("/");

/** The console's html in the demo, from the repository's root. */
const CONSOLE_HTML = "viewer/demo/index.html";

/**
 * Puts each html entry where the site serves it: `places` maps each one's name as the build emits it (its path from the
 * repository, the build's root) to its path in the console's folder. Emitted again, as the bundler takes no entry of
 * the bundle reassigned.
 */
function htmlPlaces(places: ReadonlyMap<string, string>): Plugin {
  return {
    name: "life-archive:html-places",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const [key, file] of Object.entries(bundle)) {
        const to = places.get(file.fileName);
        if (to === undefined || file.type !== "asset") continue;
        delete bundle[key];
        this.emitFile({ type: "asset", fileName: to, source: file.source });
      }
    },
  };
}

/**
 * Writes into each module page's html, and only into its own, what the server writes into the page it serves
 * (server/modulePages.ts's pageHeadTags): where it is served (on the demo's site), and its head tags, read from the
 * made-up folder `folder`. The console's html gets nothing.
 */
function pagesHead(pages: readonly DemoPage[], folder: string): Plugin {
  const byHtml = new Map(pages.map((page) => [fromRepo(join(pageDemoRoot(page), "index.html")), page]));
  return {
    name: "life-archive:pages-head",
    transformIndexHtml(_html, { filename }) {
      const page = byHtml.get(fromRepo(filename));
      return page ? pageHeadTags(page, folder) : undefined;
    },
  };
}

/** A module's page of its own as the demo holds it (demoPage): the page, at its address on the demo's site, and the module whose page it is. */
export type DemoPage = PageSpec & { readonly id: string };

/**
 * The demo's pages as one build (see the top): the console's and each of `pages`' (the module pages the build holds,
 * each with a demo entry, each at its address one step under /pages/: demoPage), built into the demo's folder `out` (the
 * console at its root, each page at its address under it, every asset in assets/). `folder` is the made-up folder the pages' head tags are read from, `folders` the archive
 * folders it may take nothing from, `workspace` what of its owner's workspace the pages are told. With `withConsole`
 * false (build.ts's --no-console), the pages alone: the console is no entry, so nothing of it is built, and the pages
 * keep the same places and the same base, their files under assets/ all the same. `opensOn` is the day the console's
 * calendar opens on (openingDay.ts), null for the visitor's own today.
 */
export function demoConfig(
  out: string,
  folder: string,
  folders: readonly string[],
  workspace: Workspace = {},
  pages: readonly DemoPage[] = [],
  { withConsole = true, opensOn = null }: { withConsole?: boolean; opensOn?: string | null } = {},
): InlineConfig {
  if (!withConsole && pages.length === 0) throw new Error("a demo with no console is built of a module's page of its own, and none was given");
  const entries = [
    ...(withConsole ? [{ html: at(CONSOLE_HTML), place: "index.html" }] : []),
    ...pages.map((page) => ({ html: join(pageDemoRoot(page), "index.html"), place: `${page.path.slice(1)}/index.html` })),
  ];
  const held = demoHeld();
  return {
    configFile: false,
    root: REPO,
    base: "/",
    logLevel: "warn",
    publicDir: false,
    plugins: [
      noArchiveData(folders),
      // The page's list of modules: the checkout's own first-party ones, and none kept beside it.
      moduleList(pageModules({ only: (id) => held.has(id), beside: [] })),
      firstPartyOnly(heldOut(held)),
      noServerFiles(),
      react(),
      pagesHead(pages, folder),
      // The console's html says the archive's title, as the server writes it (server/tabTitle.ts); a page's, built as
      // a site of its own too (friend map's), keeps its own.
      archiveTitle((file) => fromRepo(file) === CONSOLE_HTML),
      htmlPlaces(new Map(entries.map(({ html, place }) => [fromRepo(html), place]))),
    ],
    // Always a production build, whatever NODE_ENV the build runs under (vitest's "test"): a development one carries
    // each file's path on this machine in its JSX (the home folder's name with it), which the check stops.
    mode: "production",
    // A server file run as a script asks process.argv whether it is the one run (sqlRead.ts), and settings ask
    // process.env, as they load: in the page, no script is run and nothing is set.
    // That it is the demo, served from its site's root (viewer/wire.ts's VIEWER_BASE), with what of
    // its owner's workspace a build on this Mac takes (viewer/workspace.ts): none but there; and the routes its backend
    // answers (sdk/demo.ts's DEMO_API_PATHS), as JSON in a string; and the day its calendar opens on
    // (openingDay.ts; viewer/workspace.ts's DEMO_OPENS_ON).
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      "process.argv": "[]",
      "process.env": "({})",
      "import.meta.env.LIFE_ARCHIVE_DEMO": "true",
      "import.meta.env.LIFE_ARCHIVE_BASE": JSON.stringify(DEMO_BASE),
      "import.meta.env.LIFE_ARCHIVE_WORKSPACE": JSON.stringify(workspace),
      "import.meta.env.LIFE_ARCHIVE_DEMO_API": JSON.stringify(JSON.stringify(demoPageRoutes(pages))),
      "import.meta.env.LIFE_ARCHIVE_DEMO_OPENS_ON": JSON.stringify(opensOn),
    },
    resolve: {
      // One copy of each of the core's packages, the root's, whatever a module's folder holds (server/corePackages.ts).
      dedupe: packagesOnce(),
      alias: {
        "node:path": at("viewer/demo/nodePath.ts"),
        "node:url": at("viewer/demo/nodeUrl.ts"),
        "node:os": at("viewer/demo/nodeOs.ts"),
        "node:sqlite": at("viewer/demo/nodeSqlite.ts"),
      },
    },
    build: {
      outDir: out,
      // build.ts empties the demo's folder first, and has put the server's files in it (under /api/).
      emptyOutDir: false,
      chunkSizeWarningLimit: 4000,
      // No modulepreload polyfill: it fetches, and every browser the demo runs in preloads modules itself.
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: entries.map(({ html }) => html),
        // The SDK hands on the export browser, whose driver imports this as it runs. No demo calls it, and a browser
        // build that follows it in cannot resolve its own optional Node packages.
        external: ["playwright-core"],
        treeshake: { moduleSideEffects: (id) => !SERVER_CODE.test(inRepo(id) ?? "") },
      },
    },
  };
}
