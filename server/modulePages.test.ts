// A module's own page as the core serves it (modulePages.ts), on made-up modules' pages, through the server's door
// (archive/server.ts) and the one Vite it starts (vite.ts), the console's: a page's html carries Vite's client and the
// React preamble at the console's base, its module script and its icon pointed at its folder by path, where it is
// served (the mount tag the page reads its address from) and the head tags its module declares, read afresh from the
// archive's folder for each page served; and no other page's, and the console's html carries none of it.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin, UserConfig, ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { archiveServer } from "./archive/server.ts";
import { sendJson } from "./jsonApi.ts";
import { pageModules, slashed } from "./moduleList.ts";
import { modulePagesPlugins, ownFilesByPath, PAGE_MOUNT_META, pageHeadTags, pageHtml, type PageHeadTag, type PageSpec } from "./modulePages.ts";
import { ARCHIVE_TITLE } from "./tabTitle.ts";
import { startVite } from "./vite.ts";

// Vite's address for a file by its path: /@fs/ then the path with forward slashes (a drive keeps its C:).
const at = (file: string): string => `/@fs/${slashed(file).replace(/^\//, "")}`;

/** The made-up module's page: at its path, its root a folder of the test's, its head a script of what its file in the archive's folder says, and a tag with an attribute of no value. */
const page = (root: string): PageSpec => ({
  path: "/life-archive/sample",
  root,
  head: async (folder): Promise<PageHeadTag[]> => [
    { tag: "script", attrs: { type: "application/json", id: "sample-saved" }, children: await readFile(join(folder, "sample.json"), "utf8") },
    { tag: "meta", attrs: { name: "sample-offline", "data-on": true } },
  ],
});

/** A second made-up module's page, with a head tag of its own, and a third whose head tags cannot be read. */
const other = (root: string): PageSpec => ({ path: "/life-archive/other", root, head: () => [{ tag: "meta", attrs: { name: "other-only" } }] });
const broken = (root: string): PageSpec => ({ path: "/life-archive/broken", root, head: () => { throw new Error("made-up failure"); } });

/** A made-up page's index.html, as a page writes its own: its icon and its module script by their paths from its folder. */
const PAGE_HTML = `<!doctype html>
<html>
  <head>
    <link rel="icon" href="/src/icon.svg" type="image/svg+xml" />
    <title>Sample</title>
  </head>
  <body>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

describe("the tags the core writes into a module's page", () => {
  it("are where it is served first, then the module's own in its order", async () => {
    const sample: PageSpec = { path: "/life-archive/sample", root: "/nowhere", head: () => [{ tag: "meta", attrs: { name: "sample" } }] };
    expect(await pageHeadTags(sample, "/folder")).toEqual([
      { tag: "meta", attrs: { name: PAGE_MOUNT_META, content: "/life-archive/sample" }, injectTo: "head" },
      { tag: "meta", attrs: { name: "sample" }, children: undefined, injectTo: "head" },
    ]);
    // A page that declares no head tags gets the mount alone.
    expect(await pageHeadTags({ path: "/life-archive/sample", root: "/nowhere" }, "/folder")).toEqual([
      { tag: "meta", attrs: { name: PAGE_MOUNT_META, content: "/life-archive/sample" }, injectTo: "head" },
    ]);
  });
});

describe("a page's own files, named in its html", () => {
  it("are pointed at its folder by path, from its folder or relative to its html, however quoted; links and other addresses are left alone", () => {
    const html = [
      '<link rel="icon" href="/src/icon.svg?v=2" />',
      "<script type='module' src='./src/main.tsx'></script>",
      "<img src=../shared/face.png>",
      '<script src="//cdn.example/x.js"></script>',
      '<link rel="preconnect" href="https://example.com" />',
      '<a href="/life-archive">the console</a>',
      '<meta name="sample" content="/not/a/file" />',
    ].join("\n");
    expect(ownFilesByPath(html, "/repo/modules/sample/page/").split("\n")).toEqual([
      '<link rel="icon" href="/@fs/repo/modules/sample/page/src/icon.svg?v=2" />',
      "<script type='module' src='/@fs/repo/modules/sample/page/src/main.tsx'></script>",
      "<img src=/@fs/repo/modules/sample/shared/face.png>",
      '<script src="//cdn.example/x.js"></script>',
      '<link rel="preconnect" href="https://example.com" />',
      '<a href="/life-archive">the console</a>',
      '<meta name="sample" content="/not/a/file" />',
    ]);
    expect(ownFilesByPath('<script src="/src/my page.tsx"></script>', "/repo/page")).toBe('<script src="/@fs/repo/page/src/my%20page.tsx"></script>');
    // A Windows root has a drive and backslashes; Vite's address for a file by its path is /@fs/C:/....
    expect(ownFilesByPath('<script src="/src/main.tsx"></script>', "C:\\Users\\someone\\page")).toBe('<script src="/@fs/C:/Users/someone/page/src/main.tsx"></script>');
  });
});

describe("the console's Vite, told of the modules' pages", () => {
  it("scans each page's entry for packages beside the console's html, and keeps an html list already given", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "life-archive-module-page-scan-"));
    try {
      await writeFile(join(scratch, "index.html"), PAGE_HTML);
      const pages = [{ path: "/life-archive/sample", root: scratch }, { path: "/life-archive/none", root: join(scratch, "missing") }];
      const config = (given: UserConfig) => ((modulePagesPlugins(pages, "/folder")[0] as Plugin & { config: (c: UserConfig) => UserConfig }).config(given));
      // Vite's own default, the console's html, kept; a page with no html adds nothing.
      expect(config({}).optimizeDeps?.entries).toEqual(["**/*.html", slashed(join(scratch, "src", "main.tsx"))]);
      // Laid over a list already given, which Vite joins to it.
      expect(config({ optimizeDeps: { entries: ["index.html"] } }).optimizeDeps?.entries).toEqual([slashed(join(scratch, "src", "main.tsx"))]);
      // Each page's folder allowed by path where the config allows by path.
      expect(config({ server: { fs: { allow: ["/viewer"] } } }).server?.fs?.allow).toEqual([scratch, join(scratch, "missing")]);
      expect(config({}).server).toBeUndefined();
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });
});

describe("a module's page, served by the console's one Vite", { timeout: 60_000 }, () => {
  let scratch: string;
  let folder: string;
  let root: string;
  let vite: ViteDevServer;
  let close: () => Promise<unknown>;
  let base: string;

  beforeAll(async () => {
    scratch = realpathSync(await mkdtemp(join(tmpdir(), "life-archive-module-page-")));
    folder = join(scratch, "archive");
    await mkdir(folder);
    await writeFile(join(folder, "sample.json"), '{"look":"first"}');
    // Each page in a folder of its own, as each module's is.
    const roots = ["sample", "other", "broken"].map((name) => join(scratch, name, "page"));
    for (const at of roots) {
      await mkdir(join(at, "src"), { recursive: true });
      await writeFile(join(at, "index.html"), PAGE_HTML);
      await writeFile(join(at, "src", "main.tsx"), 'export const sample: string = "made up";\n');
      await writeFile(join(at, "src", "icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
    }
    root = roots[0]!;
    const pages = [page(root), other(roots[1]!), broken(roots[2]!)];
    // The console's Vite, as the server starts it (vite.ts), with the pages, its packages left alone and its cache the test's.
    const started = await startVite({ server: false, hosts: [], pages, folder }, {
      cacheDir: join(scratch, "cache"),
      logLevel: "silent",
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    if (started instanceof Error) throw started;
    vite = started;
    // Each request through the server's door (archive/server.ts), as serverLayer.ts wires it: a page's path to its html, the rest of /life-archive/ to the Vite.
    const server = archiveServer({
      hosts: [],
      viewer: {
        api: async (_req, res) => sendJson(res, 404, { error: "no API here" }),
        pages: pages.map((spec) => ({ path: spec.path, page: (req: IncomingMessage, res: ServerResponse) => void pageHtml(vite, spec, req, res) })),
        page: (req, res) => vite.middlewares(req, res),
      },
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise((resolve) => server.close(resolve));
  });

  afterAll(async () => {
    await vite?.close();
    await close?.();
    await rm(scratch, { recursive: true, force: true });
  });

  const html = async (path: string): Promise<string> => {
    const answer = await fetch(`${base}${path}`, { headers: { accept: "text/html" } });
    expect(answer.status).toBe(200);
    return answer.text();
  };

  it("says in its html where it is served, and carries the module's head tags, read afresh for each page", async () => {
    const first = await html("/life-archive/sample/a-view");
    const head = first.slice(first.indexOf("<head>"), first.indexOf("</head>"));
    expect(head).toContain(`<meta name="${PAGE_MOUNT_META}" content="/life-archive/sample">`);
    expect(head).toContain('<script type="application/json" id="sample-saved">{"look":"first"}</script>');
    expect(head).toContain('<meta name="sample-offline" data-on>');
    // The mount before the module's own, each after what the page's html had.
    expect(head.indexOf("<title>")).toBeLessThan(head.indexOf(PAGE_MOUNT_META));
    expect(head.indexOf(PAGE_MOUNT_META)).toBeLessThan(head.indexOf("sample-saved"));
    // The archive's one title, in place of the page's own (server/tabTitle.ts).
    expect(head).toContain(`<title>${ARCHIVE_TITLE}</title>`);
    expect(head).not.toContain("<title>Sample</title>");
    await writeFile(join(folder, "sample.json"), '{"look":"second"}');
    expect(await html("/life-archive/sample/")).toContain('id="sample-saved">{"look":"second"}</script>');
  });

  it("is changed by the console's Vite: its client and the React preamble at the console's base, its module script and icon at its folder's path, each served", async () => {
    const page = await html("/life-archive/sample/a-view");
    expect(page).toContain('<script type="module" src="/life-archive/@vite/client"></script>');
    expect(page).toContain("/life-archive/@react-refresh");
    expect(page).toContain(`<script type="module" src="/life-archive${at(root)}/src/main.tsx"></script>`);
    expect(page).toContain(`<link rel="icon" href="/life-archive${at(root)}/src/icon.svg" type="image/svg+xml" />`);
    const script = await fetch(`${base}/life-archive${at(root)}/src/main.tsx`);
    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toMatch(/javascript/);
    expect(await script.text()).toContain("made up");
    const icon = await fetch(`${base}/life-archive${at(root)}/src/icon.svg`);
    expect(icon.status).toBe(200);
    expect(icon.headers.get("content-type")).toMatch(/^image\/svg\+xml/);
    // Its packages are scanned from its entry as the Vite starts, after each installed module's page half (server/moduleList.ts).
    const viewers = pageModules().flatMap((module) => (module.viewer ? [slashed(module.viewer)] : []));
    expect(vite.config.optimizeDeps.entries).toEqual(["**/*.html", ...viewers, ...["sample", "other", "broken"].map((name) => slashed(join(scratch, name, "page", "src", "main.tsx")))]);
  });

  it("carries its own module's tags and no other page's", async () => {
    const sample = await html("/life-archive/sample/");
    const second = await html("/life-archive/other/a-view");
    expect(second).toContain(`<meta name="${PAGE_MOUNT_META}" content="/life-archive/other">`);
    expect(second).toContain('<meta name="other-only">');
    expect(second).not.toContain("sample-saved");
    expect(second).not.toContain('content="/life-archive/sample"');
    expect(sample).not.toContain("other-only");
    expect(sample.match(new RegExp(PAGE_MOUNT_META, "g"))).toHaveLength(1);
  });

  it("writes neither into the console's html", async () => {
    const consoleHtml = await html("/life-archive");
    expect(consoleHtml).toContain(`<title>${ARCHIVE_TITLE}</title>`);
    expect(consoleHtml).not.toContain(PAGE_MOUNT_META);
    expect(consoleHtml).not.toContain("sample-saved");
    expect(consoleHtml).not.toContain("sample-offline");
    expect(consoleHtml).not.toContain("other-only");
    expect(consoleHtml).not.toContain(root);
  });

  it("answers a page whose head tags fail 500, saying why, and the console and the other pages go on", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const answer = await fetch(`${base}/life-archive/broken/`, { headers: { accept: "text/html" } });
      expect(answer.status).toBe(500);
      expect(await answer.json()).toEqual({ error: "the page at /life-archive/broken/ could not be served: made-up failure" });
    } finally {
      quiet.mockRestore();
    }
    expect(await html("/life-archive")).toContain(`<title>${ARCHIVE_TITLE}</title>`);
    expect(await html("/life-archive/sample/")).toContain(PAGE_MOUNT_META);
  });

  it("answers under its path only a request for a page, as Vite's own fallback to the html decides: its files are under the console's base", async () => {
    // A request that takes anything is a page's, as Vite has it.
    const script = await fetch(`${base}/life-archive/sample/src/main.tsx`, { headers: { accept: "*/*" } });
    expect(script.status).toBe(200);
    expect(await script.text()).toContain(PAGE_MOUNT_META);
    const asked = await fetch(`${base}/life-archive/sample/src/main.tsx`, { headers: { accept: "application/javascript" } });
    expect(asked.status).toBe(404);
    const posted = await fetch(`${base}/life-archive/sample/`, { method: "POST", headers: { accept: "text/html" } });
    expect(posted.status).toBe(404);
  });
});
