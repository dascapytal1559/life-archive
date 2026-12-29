// The demo's pages leave out the modules that are not first-party: the page's list of modules is made of the
// first-party alone (server/moduleList.ts), none kept beside the checkout among them, and a file of any other module's
// asked for any other way stops the build (vite.ts's firstPartyOnly). The console and each
// module's page are entries of one build, at the site's root, each html put where the site serves it, a page at its
// address on the demo's site (/pages/<its step>, /life-archive taken off) and one not one step under /life-archive/pages/
// refused. A module's page's html, and only its, gets what the server writes into it: where it is served on the demo's
// site, and its head tags from the made-up folder.

import { describe, expect, it, vi } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { MODULE_DEMOS, MODULE_VIEWERS } from "../../server/moduleList.ts";
import { firstPartyModules, MODULES_BESIDE_ENV } from "../../server/modules/installed.ts";
import type { HtmlTagDescriptor, Plugin } from "vite";
import { demoConfig, demoHeld, firstPartyOnly, heldOut, demoPage, type DemoPage } from "./vite.ts";

type Hooks = {
  load: (this: { error: (message: string) => never }, id: string) => void;
};

/** What the page's list of a demo's build serves as `name`: the list's own text. */
const listed = (name: string): string => {
  const list = (demoConfig("/out", "/made-up", []).plugins as Plugin[]).find((plugin) => plugin.name === "life-archive:module-list") as unknown as { load: (id: string) => string };
  return list.load(`\0${name}`);
};

describe("the demo's first-party modules alone", () => {
  const stop = { error: (message: string): never => { throw new Error(message); } };
  const plugin = firstPartyOnly([{ id: "private-one", folder: `${REPO}modules/private-one` }, { id: "thicket", folder: "/made-up/kept-beside/life-archive-thicket" }]) as unknown as Hooks;

  it("makes the page's list of modules of the first-party ones in the checkout, and of none kept beside it", () => {
    vi.stubEnv(MODULES_BESIDE_ENV, "/made-up/kept-beside/life-archive-thicket");
    try {
      const firstParty = new Set(firstPartyModules(REPO));
      expect([...demoHeld()].filter((id) => !firstParty.has(id))).toEqual([]);
      const ids = (text: string) => [...text.matchAll(/^  "([^"]+)":/gm)].map((line) => line[1]!);
      for (const name of [MODULE_VIEWERS, MODULE_DEMOS]) {
        expect(ids(listed(name)).filter((id) => !firstParty.has(id)), name).toEqual([]);
        expect(listed(name), name).not.toContain("kept-beside");
      }
      // The one kept beside is among what a demo holds nothing of, so a file of its stops the build.
      expect(heldOut().filter((module) => module.folder === "/made-up/kept-beside/life-archive-thicket")).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("stops the build on a file of a module it may not hold, wherever its folder is, and lets a first-party one's through", () => {
    expect(() => plugin.load.call(stop, `${REPO}modules/private-one/viewer.tsx`)).toThrow(/a module that is not first-party here, nor one kept beside the checkout \(modules\/private-one\/viewer\.tsx\)/);
    expect(() => plugin.load.call(stop, "/made-up/kept-beside/life-archive-thicket/demo.ts?import")).toThrow(/a module that is not first-party here, nor one kept beside the checkout \(\/made-up\/kept-beside\/life-archive-thicket\/demo\.ts\)/);
    expect(plugin.load.call(stop, `${REPO}modules/garden/viewer.tsx`)).toBeUndefined();
  });
});

/** A made-up module's page, garden's, at its address on the demo's site (demoPage). */
const garden = { id: "garden", path: "/pages/garden", root: `${REPO}modules/garden/page` };

type Bundle = Record<string, { fileName: string; type: "asset" | "chunk"; source?: string }>;
type Places = { generateBundle: (this: { emitFile: (file: { type: string; fileName: string; source?: string }) => void }, options: unknown, bundle: Bundle) => void };
type Head = { transformIndexHtml: (html: string, context: { filename: string }) => Promise<HtmlTagDescriptor[]> | undefined };
const pluginOf = <T,>(config: ReturnType<typeof demoConfig>, name: string) => (config.plugins as Plugin[]).find((p) => p.name === name) as unknown as T;

describe("the demo's pages as one build", () => {
  it("builds the console and each module page as entries of one build, from the repository, into the demo's folder", () => {
    const config = demoConfig("/out", "/made-up", [], {}, [garden]);
    expect(config.root).toBe(REPO);
    expect(config.build?.outDir).toBe("/out");
    expect(config.build?.rollupOptions?.input).toEqual([`${REPO}viewer/demo/index.html`, `${REPO}modules/garden/page/demo/index.html`]);
    expect(demoConfig("/out", "/made-up", []).build?.rollupOptions?.input).toEqual([`${REPO}viewer/demo/index.html`]);
  });

  it("builds the module pages alone with no console (build.ts's --no-console), at the same places and base, and never with no page at all", () => {
    const alone = demoConfig("/out", "/made-up", [], {}, [garden], { withConsole: false });
    expect(alone.build?.rollupOptions?.input).toEqual([`${REPO}modules/garden/page/demo/index.html`]);
    expect(alone.base).toBe("/");
    expect(alone.build?.outDir).toBe("/out");
    expect(() => demoConfig("/out", "/made-up", [], {}, [], { withConsole: false })).toThrow(/a demo with no console is built of a module's page of its own/);
  });

  it("puts each html where the site serves it, and leaves every other file where the build put it", () => {
    const places = pluginOf<Places>(demoConfig("/out", "/made-up", [], {}, [garden]), "life-archive:html-places");
    const bundle: Bundle = {
      "viewer/demo/index.html": { fileName: "viewer/demo/index.html", type: "asset", source: "console" },
      "modules/garden/page/demo/index.html": { fileName: "modules/garden/page/demo/index.html", type: "asset", source: "garden" },
      "assets/index-1a2b.js": { fileName: "assets/index-1a2b.js", type: "chunk" },
    };
    const emitted: Array<{ fileName: string; source?: string }> = [];
    places.generateBundle.call({ emitFile: ({ fileName, source }) => emitted.push({ fileName, source }) }, {}, bundle);
    expect(emitted).toEqual([{ fileName: "index.html", source: "console" }, { fileName: "pages/garden/index.html", source: "garden" }]);
    expect(Object.keys(bundle)).toEqual(["assets/index-1a2b.js"]);
  });

  it("holds a page one step under /life-archive/pages/ at its address on the demo's site, and refuses one anywhere else", () => {
    const served = { path: "/life-archive/pages/garden", root: garden.root };
    expect(demoPage(served, "garden")).toEqual(garden);
    expect(demoPage({ ...served, path: "/life-archive/pages/kitchen-garden" }, "apiary")).toEqual({ ...garden, id: "apiary", path: "/pages/kitchen-garden" });
    for (const path of ["/garden", "/pages/garden", "/life-archive/garden", "/life-archive/pages/garden/deeper", "/life-archive/assets", "/life-archive/pages", "/life-archive/pages/", "/life-archive/pages/Garden"]) {
      expect(() => demoPage({ ...served, path }, "garden"), path).toThrow(/one step under \/life-archive\/pages\//);
    }
  });
});

describe("the demo's pages as the build tells them", () => {
  it("are built at the site's root, and told they are the demo", () => {
    expect(demoConfig("/out", "/made-up", []).base).toBe("/");
    expect(demoConfig("/out", "/made-up", [], {}, [garden]).base).toBe("/");
    // The demo says it is one, and a build with no workspace of its owner's tells its pages none (viewer/workspace.ts).
    expect(demoConfig("/out", "/made-up", []).define?.["import.meta.env.LIFE_ARCHIVE_DEMO"]).toBe("true");
    // Its addresses at the site's root: the viewer's base, its routes' and its pages' (viewer/wire.ts).
    expect(demoConfig("/out", "/made-up", []).define?.["import.meta.env.LIFE_ARCHIVE_BASE"]).toBe('""');
    expect(demoConfig("/out", "/made-up", []).define?.["import.meta.env.LIFE_ARCHIVE_WORKSPACE"]).toBe("{}");
    // The day its calendar opens on (openingDay.ts).
    expect(demoConfig("/out", "/made-up", [], {}, [], { opensOn: "2026-12-27" }).define?.["import.meta.env.LIFE_ARCHIVE_DEMO_OPENS_ON"]).toBe('"2026-12-27"');
    expect(demoConfig("/out", "/made-up", [], { rail: ["beehive", "events"], modules: ["garden"] }, [garden]).define?.["import.meta.env.LIFE_ARCHIVE_WORKSPACE"]).toBe('{"rail":["beehive","events"],"modules":["garden"]}');
  });

  it("are told the routes of each module page the build holds, under its path, with the module whose page it is", () => {
    const told = (config: ReturnType<typeof demoConfig>) => JSON.parse(JSON.parse(config.define?.["import.meta.env.LIFE_ARCHIVE_DEMO_API"] as string) as string) as Record<string, string>;
    expect(told(demoConfig("/out", "/made-up", []))).toEqual({});
    expect(told(demoConfig("/out", "/made-up", [], {}, [garden]))).toEqual({ "/pages/garden/api/": "garden" });
    expect(told(demoConfig("/out", "/made-up", [], {}, [{ ...garden, id: "apiary", path: "/pages/bees" }]))).toEqual({ "/pages/bees/api/": "apiary" });
  });

  it("write into a module's page's html, and only its, where it is served, and its head tags from the made-up folder", async () => {
    const asked: string[] = [];
    const page: DemoPage = {
      ...garden,
      head: (folder) => {
        asked.push(folder);
        return [{ tag: "script", attrs: { type: "application/json", id: "garden-saved" }, children: "{}" }];
      },
    };
    const tags = (config: ReturnType<typeof demoConfig>, html: string) => pluginOf<Head>(config, "life-archive:pages-head").transformIndexHtml("", { filename: html });
    const gardenHtml = `${REPO}modules/garden/page/demo/index.html`;
    expect(await tags(demoConfig("/out", "/made-up", [], {}, [page]), gardenHtml)).toEqual([
      { tag: "meta", attrs: { name: "life-archive-page-mount", content: "/pages/garden" }, injectTo: "head" },
      { tag: "script", attrs: { type: "application/json", id: "garden-saved" }, children: "{}", injectTo: "head" },
    ]);
    expect(asked).toEqual(["/made-up"]);
    // The console's html gets neither, and its head tags are not asked for it.
    expect(tags(demoConfig("/out", "/made-up", [], {}, [page]), `${REPO}viewer/demo/index.html`)).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  it("give the console's html the archive's title, and leave a page's, which is a site of its own too, its own", () => {
    type Titled = { transformIndexHtml: { handler: (html: string, context: { filename: string }) => string | undefined } };
    const titled = pluginOf<Titled>(demoConfig("/out", "/made-up", [], {}, [garden]), "life-archive:title").transformIndexHtml.handler;
    const html = "<html><head><title>Garden</title></head><body></body></html>";
    expect(titled(html, { filename: `${REPO}viewer/demo/index.html` })).toBe("<html><head><title>Life Archive</title></head><body></body></html>");
    expect(titled(html, { filename: `${REPO}modules/garden/page/demo/index.html` })).toBeUndefined();
  });
});
