// The demo build's two options for making one demo or another from the same build (build.ts; docs/demo.md's "One
// module's demo"): --modules, exactly the modules on whatever their marks, as the made-up folder's settings say it to
// the server it records; and --open, the place the site's root opens, in the console or a page of its own full screen.
// Each refuses what it cannot build before any of the build runs. The builds themselves are check.test.ts's (the
// default one) and the proof in this task's report; here, what decides them, on made-up modules (the base and the
// modules this repository ships are shipped/tools/demo/options.test.ts's).

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SETTINGS_FILE } from "../../server/settings.ts";
import { buildDemo, demoChoices } from "./build.ts";
import { asFreshInstall, exactSwitches, withDemoAddresses } from "./record.ts";
import { oneAddressWorker, WORKER_FILE } from "./oneAddress.ts";
import { DEFAULT_OPEN, DEMO_HOME, openingAddress, writeSite } from "./site.ts";

let scratch: string;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-options-"));
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("--modules", () => {
  it("switches exactly the named modules on and every other off, whatever their marks", () => {
    const installed = ["garden", "greenhouse", "orchard", "pond"];
    expect(exactSwitches(["garden"], installed)).toEqual({ garden: true, greenhouse: false, orchard: false, pond: false });
    expect(exactSwitches([], installed)).toEqual({ garden: false, greenhouse: false, orchard: false, pond: false });
    expect(() => exactSwitches(["garden", "meadow"], installed)).toThrow(/no module "meadow" in this repository: a demo can hold garden, greenhouse, orchard, pond/);
  });

  it("leaves the base's modules to their mark, so a module's demo is the base with that module", () => {
    const installed = ["garden", "greenhouse", "shed"];
    expect(exactSwitches(["garden"], installed, ["shed"])).toEqual({ garden: true, greenhouse: false });
    expect(exactSwitches([], installed, ["shed"])).toEqual({ garden: false, greenhouse: false });
  });

  it("replaces the made-up folder's switches, with a module switched on by name over them", () => {
    const folder = join(scratch, "settings");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, SETTINGS_FILE), JSON.stringify({ pages: "all", modules: { meadow: true }, timeZone: "UTC" }));
    const exact = { meadow: false, garden: true, orchard: false };
    expect(asFreshInstall(folder, "ready", [], exact)).toEqual({ pages: "ready", modules: exact });
    expect(asFreshInstall(folder, "ready", ["orchard"], exact)).toEqual({ pages: "ready", modules: { ...exact, orchard: true } });
    expect(JSON.parse(readFileSync(join(folder, SETTINGS_FILE), "utf8"))).toEqual({ pages: "ready", modules: { ...exact, orchard: true }, timeZone: "UTC" });
  });
});

describe("--pages and --modules as given", () => {
  const installed = ["garden", "shed", "orchard"];
  const choose = (pages: string | undefined, modules?: string[]) => demoChoices(pages, modules, installed, ["shed"]);

  it("take every page (the public demo's), the ready pages, or the base and the modules named", () => {
    expect(choose(undefined)).toEqual({ pages: "all" });
    expect(choose("ready")).toEqual({ pages: "ready" });
    expect(choose(undefined, ["garden,orchard"])).toEqual({ pages: "ready", modules: ["garden", "orchard"] });
    expect(choose(undefined, ["garden", " orchard "])).toEqual({ pages: "ready", modules: ["garden", "orchard"] });
    expect(choose(undefined, ["none"])).toEqual({ pages: "ready", modules: [] });
  });

  it("build the base alone one way only, --modules none", () => {
    expect(() => choose("added")).toThrow(/--pages added is the base alone: build it with --modules none/);
    for (const modules of [[""], [","], [" , "]]) expect(() => choose(undefined, modules), JSON.stringify(modules)).toThrow(/--modules takes the modules on .*or none for the base alone/);
  });

  it("refuse anything else they cannot build", () => {
    expect(() => choose("some")).toThrow(/--pages takes ready or all, not "some"/);
    expect(() => choose(undefined, ["none,orchard"])).toThrow(/--modules none is the base alone, never with a module beside it/);
    expect(() => choose("all", ["orchard"])).toThrow(/--pages is for a build without it/);
    expect(() => choose(undefined, ["meadow"])).toThrow(/no module "meadow" in this repository/);
  });
});

describe("a recorded answer's addresses", () => {
  it("are the demo site's: each string that is an address of the archive's server, whole, and nothing else", () => {
    const answer = { model3d: { url: "/life-archive/api/m/garden/models/1.glb" }, pages: ["/life-archive/pages/garden", "/api/archive/people"], project: "/home/sample/Projects/life-archive", count: 3, none: null, said: "see /life-archive/events" };
    expect(withDemoAddresses(answer)).toEqual({ model3d: { url: "/api/m/garden/models/1.glb" }, pages: ["/pages/garden", "/api/archive/people"], project: "/home/sample/Projects/life-archive", count: 3, none: null, said: "see /life-archive/events" });
  });
});

describe("--open", () => {
  const built = { aspects: ["events", "garden"], pages: ["/pages/garden"] };

  it("opens a place in the console, or a page of its own full screen", () => {
    expect(openingAddress(DEFAULT_OPEN, built)).toBe(DEMO_HOME);
    expect(DEMO_HOME).toBe("/events");
    expect(openingAddress("events", built)).toBe("/events");
    expect(openingAddress("events/orchard", built)).toBe("/events/orchard");
    // The garden framed in the console, and on its own, each at its address on the demo's site.
    expect(openingAddress("garden", built)).toBe("/garden");
    expect(openingAddress("/pages/garden", built)).toBe("/pages/garden/");
    expect(openingAddress("/pages/garden/", built)).toBe("/pages/garden/");
    expect(openingAddress("/pages/garden/orchard", built)).toBe("/pages/garden/orchard");
  });

  it("refuses a place the build does not have, saying what it has", () => {
    expect(() => openingAddress("meadow", built)).toThrow(/not a place in this build: this build opens on a place in the console \(events, garden, or one of their views as <page>\/<view>\) or a page of its own \(\/pages\/garden\)/);
    expect(() => openingAddress("/pages/meadow", built)).toThrow(/not a page of its own in this build/);
    for (const open of ["/pages/garden/../x", "/pages/garden/orchard/day", "/pages/gardens"]) expect(() => openingAddress(open, built), open).toThrow(/not a page of its own in this build/);
    // The archive's server's address of the page is not the demo's.
    expect(() => openingAddress("/life-archive/pages/garden", built)).toThrow(/not a page of its own in this build/);
    for (const open of ["", "Events", "events/orchard/day", "events/../x", "events//"]) expect(() => openingAddress(open, built), open).toThrow(/not a place in this build/);
    expect(() => openingAddress("/pages/garden", { aspects: ["events"], pages: [] })).toThrow(/console \(events, or one of their views as <page>\/<view>\)$/);
  });

  it("is where the site's root and its 404 page lead", async () => {
    const out = join(scratch, "site");
    for (const page of ["", "pages/garden"]) {
      mkdirSync(join(out, page), { recursive: true });
      writeFileSync(join(out, page, "index.html"), "<!doctype html>");
    }
    await writeSite(out, { pages: ["/pages/garden"], home: "/pages/garden/" });
    expect(readFileSync(join(out, "_redirects"), "utf8").split("\n")[0]).toBe("/ /pages/garden/ 302");
    expect(readFileSync(join(out, "404.html"), "utf8")).toContain('<a href="/pages/garden/">Open the demo</a>');
    // Unless told, the console's Events, which the console at the root opens itself: no rule for the root.
    await writeSite(out, { pages: ["/pages/garden"] });
    expect(readFileSync(join(out, "_redirects"), "utf8")).not.toMatch(/^\/ /m);
    expect(readFileSync(join(out, "_redirects"), "utf8").split("\n")[0]).toBe("/events / 200");
    expect(readFileSync(join(out, "404.html"), "utf8")).toContain(`<a href="${DEMO_HOME}">Open the demo</a>`);
    // A site with no address of its own has no worker; one at a domain of its own has the one that answers its pages.dev
    // addresses as it says: sent there, or switched off.
    expect(existsSync(join(out, WORKER_FILE))).toBe(false);
    for (const pagesDev of [{ answer: "send", address: "https://demo.example.org" }, { answer: "off" }] as const) {
      await writeSite(out, { pages: ["/pages/garden"], pagesDev });
      expect(readFileSync(join(out, WORKER_FILE), "utf8"), pagesDev.answer).toBe(oneAddressWorker(pagesDev));
    }
  });

  it("with no console, opens its page and has nothing of the console's: no rewrite of its pages, no page of its", async () => {
    const out = join(scratch, "alone");
    mkdirSync(join(out, "pages", "garden"), { recursive: true });
    writeFileSync(join(out, "pages", "garden", "index.html"), "<!doctype html>");
    await writeSite(out, { pages: ["/pages/garden"], consolePages: ["events", "garden"], home: "/pages/garden/", withConsole: false });
    expect(readFileSync(join(out, "_redirects"), "utf8")).toBe("/ /pages/garden/ 302\n");
    expect(readFileSync(join(out, "pages", "garden", "404.html"), "utf8")).toBe("<!doctype html>");
    expect(existsSync(join(out, "index.html"))).toBe(false);
    expect(readFileSync(join(out, "404.html"), "utf8")).toContain('<a href="/pages/garden/">Open the demo</a>');
    // Opening on one view of it, that view answers with the page, not as the page's 404 the other views are.
    await writeSite(out, { pages: ["/pages/garden"], home: "/pages/garden/orchard", withConsole: false });
    expect(readFileSync(join(out, "_redirects"), "utf8")).toBe("/ /pages/garden/orchard 302\n/pages/garden/orchard /pages/garden/ 200\n");
  });
});

describe("a build with them", () => {
  const refusal = (options: Partial<Parameters<typeof buildDemo>[0]>) =>
    Effect.runPromise(Effect.flip(buildDemo({ out: join(scratch, "never"), network: false, keep: false, log: () => {}, archives: [join(scratch, "no-archive")], ...options })));

  it("is refused before anything is built, for a module this repository does not have, or a module whose real data it holds left out", async () => {
    expect((await refusal({ modules: ["meadow"] })).message).toMatch(/no module "meadow" in this repository/);
    const real = { id: "garden", day: "2026-03-15", snapshot: join(scratch, "no-snapshot.sqlite3"), store: "garden.sqlite" };
    expect((await refusal({ modules: ["orchard"], real: [real] })).message).toMatch(/a demo with the real garden holds garden: name it among --modules/);
  });

  it("with no console, is refused before anything is built unless it opens on a page of its own", async () => {
    expect((await refusal({ withConsole: false })).message).toMatch(/a demo with no console is a page of its own alone: --open names that page by its address .*not "events"/);
    expect((await refusal({ withConsole: false, open: "garden" })).message).toMatch(/not "garden"/);
  });
});
