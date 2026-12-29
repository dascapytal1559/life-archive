// The module loader (loader.ts), on made-up modules in a temporary checkout: which folders are modules, the switches
// in the settings, a module broken by its id, by a range of the SDK's versions in its manifest this one is
// outside (never imported), by a kind of event of its connectors' the core checks itself, by what it installs
// outside the server declared in a shape the core does not take, by a list declared as something else, or by a table
// naming another module as its own, the services and privacy lines gathered, and the
// routes at MODULES_API/<id>, through the door (archive/server.ts) as the server mounts them.

import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Context, Effect, Option } from "effect";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES_API } from "../../viewer/wire.ts";
import { archiveServer } from "../archive/server.ts";
import type { RouteError } from "../errors.ts";
import { sendJson, serve, type Route } from "../jsonApi.ts";
import { installGardenIn } from "../fixtures/garden.ts";
import { GardenHarvest } from "../fixtures/garden/services.ts";
import { SDK_MAJOR, SDK_VERSION } from "../../sdk/server.ts";
import { settleClaims } from "./claims.ts";
import { composeModules, readyModules } from "./compose.ts";
import { FIRST_PARTY_FILE, firstPartyText } from "./installed.ts";
import { installedModules, installedPrivacy, loadModules, moduleBackups, moduleOf, modulePrivacy, moduleRoutes, modulesLine, moduleMenuPages, moduleSwitches, pagePathProblem, FIRST_PARTY_ONLY, type Modules } from "./loader.ts";
import { buildModuleServices } from "./running.ts";

const SDK = new URL("../../sdk/server.ts", import.meta.url).href;
/** The made-up module's service (server/fixtures/garden/services.ts), which the made-up modules here offer as the garden does. */
const HARVEST = new URL("../fixtures/garden/services.ts", import.meta.url).href;

/** A made-up module's module.ts: `id` as given, answering {module: id, path} at its routes, offering the garden's harvest of one pick. */
const moduleSource = (id: string) => `
import { defineModule, Effect, Layer, sendJson } from ${JSON.stringify(SDK)};
import { GardenHarvest } from ${JSON.stringify(HARVEST)};
export default defineModule({
  id: ${JSON.stringify(id)},
  routes: ({ folder }) => (req, res) => Effect.sync(() => sendJson(res, 200, { module: ${JSON.stringify(id)}, path: new URL(req.url ?? "/", "http://localhost").pathname, folder })),
  services: () => Layer.succeed(GardenHarvest, { picked: Effect.succeed([{ plant: "fern", day: "2026-01-02", grams: 12 }]) }),
  fixtures: { what: "a made-up ${id}", write: async () => {} },
  privacy: { heldBack: ["the ${id} module's held-back line"], open: ["the ${id} module's open line"] },
});
`;

let root: string;
let modules: Modules;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-modules-"));
  const write = async (id: string, files: Record<string, string>) => {
    await mkdir(join(root, "modules", id), { recursive: true });
    for (const [name, text] of Object.entries(files)) await writeFile(join(root, "modules", id, name), text);
  };
  const manifest = JSON.stringify({ name: "made-up", private: true, lifeArchive: true });
  await write("sample", { "package.json": manifest, "module.ts": moduleSource("sample") });
  await write("quiet", { "package.json": manifest, "module.ts": moduleSource("quiet") });
  await write("misnamed", { "package.json": manifest, "module.ts": moduleSource("other") });
  // A range from a later major: refused before its code is imported, at its range.
  await write("newer", { "package.json": JSON.stringify({ name: "made-up", private: true, lifeArchive: { sdk: `>=${SDK_MAJOR + 1}.0.0` } }), "module.ts": moduleSource("newer") });
  await write("unloadable", { "package.json": manifest, "module.ts": "import { nothing } from './missing.ts';\nexport default nothing;\n" });
  await write("plain", { "package.json": JSON.stringify({ name: "not-a-module" }), "module.ts": moduleSource("plain") });
  await write("garbled", { "package.json": "{ not json", "module.ts": moduleSource("garbled") });
  await write("folder", { "README.md": "a folder with no package.json" });
  await symlink(join(root, "modules", "sample"), join(root, "modules", "linked"));
  modules = await loadModules({ root, switches: { quiet: false } });
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("finding the modules", () => {
  it("is every folder under modules/ whose package.json says lifeArchive or cannot be read, by id, in order, and no link to one", () => {
    expect(installedModules(root).map((m) => m.id)).toEqual(["folder", "garbled", "misnamed", "newer", "quiet", "sample", "unloadable"]);
    expect(installedModules(join(root, "nowhere"))).toEqual([]);
  });

  it("installs the first-party ones alone when the environment asks (the demo's build), whatever git tracks, and fails closed where the list cannot be read", async () => {
    const checkout = await mkdtemp(join(tmpdir(), "life-archive-first-party-"));
    try {
      const manifest = JSON.stringify({ name: "made-up", private: true, lifeArchive: true });
      for (const id of ["shipped", "private-one"]) {
        await mkdir(join(checkout, "modules", id), { recursive: true });
        await writeFile(join(checkout, "modules", id, "package.json"), manifest);
      }
      const list = join(checkout, FIRST_PARTY_FILE);
      // No list: none, loudly. Git tracking the private one says nothing of whose it is.
      execFileSync("git", ["init", "-q"], { cwd: checkout });
      execFileSync("git", ["add", "modules/private-one/package.json"], { cwd: checkout });
      expect(() => installedModules(checkout, { [FIRST_PARTY_ONLY]: "1" })).toThrow(`${list} is not there, and ${FIRST_PARTY_ONLY} is set, which holds what is installed to the modules it names, so none is installed`);
      await writeFile(list, firstPartyText(["shipped", "not-here"]));
      expect(installedModules(checkout, {}).map((m) => m.id)).toEqual(["private-one", "shipped"]);
      expect(installedModules(checkout, { [FIRST_PARTY_ONLY]: "1" }).map((m) => m.id)).toEqual(["shipped"]);
    } finally {
      await rm(checkout, { recursive: true, force: true });
    }
  });

  it("loads those the switches leave on, lists one switched off, and marks one broken by its manifest, its id, its SDK range or its import", () => {
    expect(modules.on.map((m) => m.id)).toEqual(["sample"]);
    expect(modules.off.map((m) => m.id)).toEqual(["quiet"]);
    expect(modules.broken.map((m) => [m.id, m.problem])).toEqual([
      ["folder", expect.stringMatching(/folder\/package\.json could not be read/)],
      ["garbled", expect.stringMatching(/garbled\/package\.json could not be read/)],
      ["misnamed", expect.stringMatching(/says it is module "other", but its folder is misnamed/)],
      ["newer", expect.stringContaining(`says it runs on SDK >=${SDK_MAJOR + 1}.0.0, and this life archive's SDK is ${SDK_VERSION}: update the life archive`)],
      ["unloadable", expect.stringMatching(/could not be loaded/)],
    ]);
    expect(modules.on[0]!.definition).toMatchObject({ id: "sample" });
    const [folder, garbled, misnamed, newer, unloadable] = modules.broken.map((m) => m.problem);
    expect(modules.broken.map((m) => m.stage)).toEqual(["manifest", "manifest", "declarations", "range", "import"]);
    expect(modulesLine(modules)).toBe(`Modules on: sample; off: quiet; broken: folder, at its package.json (${folder}); garbled, at its package.json (${garbled}); misnamed, at what it declares (${misnamed}); newer, at its SDK range (${newer}); unloadable, at loading its code (${unloadable})`);
  });

  it("gives the installed modules' privacy lines, or `only` those named, and refuses while any wanted one is broken", async () => {
    // A module broken has lines nobody can read: what counts them (the written documents) must not go on without them.
    const refused = installedPrivacy({ root });
    await expect(refused).rejects.toThrow(/the privacy lines of 5 modules could not be read, so nothing that counts them can go on: folder \(.*\); garbled \(.*\); misnamed \(.*\); newer \(.*\); unloadable \(/);
    expect((await installedPrivacy({ root, only: new Set(["sample", "quiet"]) })).flatMap((m) => m.heldBack)).toEqual(["the quiet module's held-back line", "the sample module's held-back line"]);
    await expect(installedPrivacy({ root, only: new Set(["sample", "unloadable"]) })).rejects.toThrow(/the privacy lines of a module could not be read.*unloadable/);
  });

  it("marks broken a module with privacy lines under a key no tier reads, naming it and the key, so its lines are never dropped unread", async () => {
    const checkout = await mkdtemp(join(tmpdir(), "life-archive-privacy-keys-"));
    try {
      await mkdir(join(checkout, "modules", "renamed"), { recursive: true });
      await writeFile(join(checkout, "modules", "renamed", "package.json"), JSON.stringify({ name: "made-up", private: true, lifeArchive: true }));
      await writeFile(join(checkout, "modules", "renamed", "module.ts"), moduleSource("renamed").replace("privacy: { heldBack:", 'privacy: { metadata: ["the renamed module\'s old metadata line"], heldBack:'));
      const loaded = await loadModules({ root: checkout, all: true });
      expect(loaded.on).toEqual([]);
      expect(loaded.broken.map((m) => [m.id, m.problem])).toEqual([["renamed", expect.stringMatching(/declares privacy lines under "metadata", which no tier reads/)]]);
      await expect(installedPrivacy({ root: checkout })).rejects.toThrow(/could not be read.*renamed \(.*"metadata"/);
    } finally {
      await rm(checkout, { recursive: true, force: true });
    }
  });

  it("marks broken a module that declares for its connectors a kind the core checks itself, naming the kind, and loads one whose kinds are its own", async () => {
    // The made-up garden, its connectors' kinds as given: a kind of the envelope's, one a shipped module has too, one with no check.
    const garden = new URL("../fixtures/garden/module.ts", import.meta.url).href;
    const declaring = (kinds: string) => `
import garden from ${JSON.stringify(garden)};
export default { ...garden, connectors: { ...garden.connectors, kinds: ${kinds} } };
`;
    const checkouts = await mkdtemp(join(tmpdir(), "life-archive-own-kinds-"));
    let made = 0;
    try {
      const load = async (kinds: string) => {
        // A module.ts is imported once a process: each case its own checkout.
        const checkout = join(checkouts, String(++made));
        await installGardenIn(checkout);
        await writeFile(join(checkout, "modules", "garden", "module.ts"), declaring(kinds));
        const loaded = await loadModules({ root: checkout, all: true });
        return { on: loaded.on.map((m) => m.id), broken: loaded.broken.map((m) => m.problem) };
      };
      expect(await load(`{ tally: () => null, "rain-reading": () => null }`)).toEqual({ on: [], broken: [expect.stringMatching(/declares the kind of event "tally" for its connectors, which is the envelope's: every connector may write it, and the core checks it$/)] });
      expect(await load(`{ "send-result": () => null }`)).toEqual({ on: [], broken: [expect.stringMatching(/"send-result" for its connectors, which is the envelope's/)] });
      // Any kind but the envelope's is a module's to declare: the core lists none of its own beyond the envelope.
      expect(await load(`{ workout: () => null }`)).toEqual({ on: ["garden"], broken: [] });
      expect(await load(`{ "rain-reading": "a check" }`)).toEqual({ on: [], broken: [expect.stringMatching(/"rain-reading" for its connectors with no check/)] });
      expect(await load(`{ "rain-reading": () => null, "frost-reading": () => null }`)).toEqual({ on: ["garden"], broken: [] });
    } finally {
      await rm(checkouts, { recursive: true, force: true });
    }
  });

  it("marks broken a module that declares a list as something else, naming it, and the rest load and their claims settle", async () => {
    const garden = new URL("../fixtures/garden/module.ts", import.meta.url).href;
    const checkout = await mkdtemp(join(tmpdir(), "life-archive-list-shapes-"));
    try {
      await installGardenIn(checkout);
      await writeFile(join(checkout, "modules", "garden", "module.ts"), `import garden from ${JSON.stringify(garden)};\nexport default { ...garden, calendar: {}, documents: "made-up.md" };\n`);
      await mkdir(join(checkout, "modules", "sample"), { recursive: true });
      await writeFile(join(checkout, "modules", "sample", "package.json"), JSON.stringify({ name: "made-up", private: true, lifeArchive: true }));
      await writeFile(join(checkout, "modules", "sample", "module.ts"), moduleSource("sample"));
      const loaded = await loadModules({ root: checkout, all: true });
      expect(loaded.on.map((m) => m.id)).toEqual(["sample"]);
      expect(loaded.broken.map((m) => [m.id, m.stage, m.problem])).toEqual([["garden", "declarations", expect.stringMatching(/declares calendar, documents as something other than a list/)]]);
      expect(settleClaims(loaded).modules.on.map((m) => m.id)).toEqual(["sample"]);
    } finally {
      await rm(checkout, { recursive: true, force: true });
    }
  });

  it("marks broken a module one of whose tables names another module as its own, in one sentence naming the table and both, and loads one whose tables name it", async () => {
    const garden = new URL("../fixtures/garden/module.ts", import.meta.url).href;
    const sourceTab = new URL("../viewer/sourceTab.ts", import.meta.url).href;
    /** The garden with a second table, its own as written, whose `module` is `named`. */
    const declaring = (named: string) => `
import garden from ${JSON.stringify(garden)};
import { sourceTab } from ${JSON.stringify(sourceTab)};
const orchard = sourceTab({
  kind: "orchard", label: "Orchard", noun: ["apple", "apples"], module: ${JSON.stringify(named)},
  columns: [{ key: "when", label: "When", kind: "time", width: 175, sortable: true }], sort: "when", splits: [],
  source: "SELECT e.id, e.origin, e.native_id, e.kind, e.at FROM event e WHERE e.kind = 'call'", filters: [],
  measures: [{ key: "apples", label: "Apples", unit: "count", expr: "count(r.id)" }], sorts: { when: "at" },
  row: (raw) => ({ id: String(raw.id), cells: {} }),
});
export default { ...garden, tabs: [...garden.tabs, orchard] };
`;
    const checkouts = await mkdtemp(join(tmpdir(), "life-archive-table-module-"));
    let made = 0;
    try {
      const load = async (named: string) => {
        // A module.ts is imported once a process: each case its own checkout.
        const checkout = join(checkouts, String(++made));
        await installGardenIn(checkout);
        await writeFile(join(checkout, "modules", "garden", "module.ts"), declaring(named));
        const loaded = await loadModules({ root: checkout, all: true });
        return { on: loaded.on.map((m) => m.id), broken: loaded.broken.map((m) => [m.stage, m.problem.replace(/^.*module\.ts /, "")]) };
      };
      expect(await load("pond")).toEqual({
        on: [],
        broken: [["declarations", `declares its table orchard as module "pond"'s, but it is module "garden", and a table reads its own module's rows alone`]],
      });
      expect(await load("garden")).toEqual({ on: ["garden"], broken: [] });
    } finally {
      await rm(checkouts, { recursive: true, force: true });
    }
  });

  it("loads a module that declares what it installs outside the server, each kind, and marks broken one whose list is not of that shape, in words that say what is wrong", async () => {
    const checkouts = await mkdtemp(join(tmpdir(), "life-archive-outside-"));
    let made = 0;
    try {
      const load = async (outside: string) => {
        // A module.ts is imported once a process: each case its own checkout.
        const checkout = join(checkouts, String(++made));
        await mkdir(join(checkout, "modules", "pond"), { recursive: true });
        await writeFile(join(checkout, "modules", "pond", "package.json"), JSON.stringify({ name: "made-up", private: true, lifeArchive: true }));
        await writeFile(join(checkout, "modules", "pond", "module.ts"), `import { defineModule } from ${JSON.stringify(SDK)};\nexport default defineModule({ id: "pond", outside: ${outside} } as never);\n`);
        return loadModules({ root: checkout, all: true });
      };
      const each = await load(`[{ kind: "launchd", label: "local.pond-sync", files: ["~/Library/Application Support/Pond/pond-launcher", "/made-up/pond/sync.log"] }, { kind: "launchd", label: "local.pond_rounds" }, { kind: "by-hand", what: "a Full Disk Access entry for the pond's launcher" }]`);
      expect(each.broken).toEqual([]);
      expect(each.on[0]!.definition.outside).toEqual([
        { kind: "launchd", label: "local.pond-sync", files: ["~/Library/Application Support/Pond/pond-launcher", "/made-up/pond/sync.log"] },
        { kind: "launchd", label: "local.pond_rounds" },
        { kind: "by-hand", what: "a Full Disk Access entry for the pond's launcher" },
      ]);
      expect((await load("[]")).on.map((m) => m.id)).toEqual(["pond"]);

      const refused = async (outside: string) => {
        const loaded = await load(outside);
        expect(loaded.on).toEqual([]);
        return loaded.broken[0]!.problem.replace(/^.*module\.ts /, "");
      };
      expect(await refused(`{ kind: "launchd", label: "local.pond-sync" }`)).toBe("declares what it installs outside the server as something other than a list (sdk/server.ts's OutsideThing)");
      expect(await refused(`[{ kind: "cron", line: "0 6 * * *" }]`)).toBe('declares a thing it installs outside the server of kind "cron", which the core does not know: the kinds are launchd and by-hand');
      expect(await refused(`["local.pond-sync"]`)).toBe("declares a thing it installs outside the server of no kind, which the core does not know: the kinds are launchd and by-hand");
      const noLabel = "which is no label of the life archive's agents: local., then words of letters, digits, hyphens and underscores joined by dots (local.life-archive-nas-backup)";
      expect(await refused(`[{ kind: "launchd", label: "pond sync" }]`)).toBe(`declares the launchd agent "pond sync", ${noLabel}`);
      expect(await refused(`[{ kind: "launchd", label: "pond" }]`)).toBe(`declares the launchd agent "pond", ${noLabel}`);
      expect(await refused(`[{ kind: "launchd", label: "../local.pond" }]`)).toBe(`declares the launchd agent "../local.pond", ${noLabel}`);
      expect(await refused(`[{ kind: "launchd" }]`)).toBe(`declares the launchd agent with no label, ${noLabel}`);
      // A label launchd would take, but not the archive's: its start-up refusals would never know the job (jobs.ts's refuseAtLoad).
      expect(await refused(`[{ kind: "launchd", label: "com.example.pond-sync" }]`)).toBe(`declares the launchd agent "com.example.pond-sync", ${noLabel}`);
      // The life archive's own agents are no module's to undo: removing the module would take the server or the backup with it.
      for (const own of ["local.life-archive", "local.life-archive-nas-backup"]) {
        expect(await refused(`[{ kind: "launchd", label: "${own}" }]`)).toBe(`declares the launchd agent ${own}, which is the life archive's own: a module declares only what it installed itself, as removing it undoes each`);
      }
      expect(await refused(`[{ kind: "launchd", label: "local.pond-sync", files: "~/pond-launcher" }]`)).toBe("declares the files of its launchd agent local.pond-sync as something other than a list");
      const notThere = "for its launchd agent local.pond-sync, which is neither absolute nor under the home folder (~/), as a file the core removes must be";
      expect(await refused(`[{ kind: "launchd", label: "local.pond-sync", files: ["pond-launcher"] }]`)).toBe(`declares the file "pond-launcher" ${notThere}`);
      expect(await refused(`[{ kind: "launchd", label: "local.pond-sync", files: ["~pond/launcher"] }]`)).toBe(`declares the file "~pond/launcher" ${notThere}`);
      expect(await refused(`[{ kind: "launchd", label: "local.pond-sync", files: [7] }]`)).toBe(`declares the file that is no path ${notThere}`);
      const notOne = "for its launchd agent local.pond-sync, which is not one file's own path: no step of it may be empty, \".\" or \"..\", and it may not end in /";
      for (const path of ["~/", "/", "~/Library/../pond", "/made-up/pond/", "/made-up//pond", "~/./pond"]) {
        expect(await refused(`[{ kind: "launchd", label: "local.pond-sync", files: [${JSON.stringify(path)}] }]`)).toBe(`declares the file "${path}" ${notOne}`);
      }
      expect(await refused(`[{ kind: "by-hand", what: " " }]`)).toBe("declares a thing to undo by hand with no words for what it is");
      expect(await refused(`[{ kind: "launchd", label: "local.pond-sync", flies: ["~/pond-launcher"] }]`)).toBe('declares the launchd agent local.pond-sync with "flies", which nothing reads: it takes kind, label, files');
      expect(await refused(`[{ kind: "by-hand", what: "a Keychain item", label: "local.pond-sync" }]`)).toBe('declares a thing to undo by hand with "label", which nothing reads: it takes kind, what');
    } finally {
      await rm(checkouts, { recursive: true, force: true });
    }
  });

  it("loads every installed one with `all`, switched off or not", async () => {
    const all = await loadModules({ root, switches: { quiet: false }, all: true });
    expect(all.on.map((m) => m.id)).toEqual(["quiet", "sample"]);
    expect(all.off).toEqual([]);
  });

  it("says so of a switch naming no installed module, which switches nothing, and loads the rest as they are", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const loaded = await loadModules({ root, switches: { helath: false, quiet: false } });
      expect(loaded.on.map((m) => m.id)).toEqual(["sample"]);
      expect(loaded.off.map((m) => m.id)).toEqual(["quiet"]);
      expect(said).toHaveBeenCalledWith(expect.stringMatching(/^the settings' modules name "helath", of a module this checkout does not have, so it switches nothing here \(the installed modules are folder, garbled, misnamed, newer, quiet, sample, unloadable/));
      // Said through `warn` instead when given (the NAS backup's nightly work gives one that says nothing).
      const told: string[] = [];
      await loadModules({ root, switches: { helath: false }, warn: (line) => told.push(line) });
      expect(told).toEqual([expect.stringMatching(/^the settings' modules name "helath"/)]);
      expect(said).toHaveBeenCalledTimes(1);
    } finally {
      said.mockRestore();
    }
  });

  it("takes a switch naming a module whose manifest cannot be read: it is installed, though broken", async () => {
    expect((await loadModules({ root, switches: { garbled: false } })).off.map((m) => m.id)).toEqual(["garbled"]);
  });

  it("leaves a module off until switched on by name or by `pages`, and the base's and a private one on (src/pages.ts)", async () => {
    const marked = await mkdtemp(join(tmpdir(), "life-archive-marks-"));
    try {
      const write = async (id: string, lifeArchive: unknown) => {
        await mkdir(join(marked, "modules", id), { recursive: true });
        await writeFile(join(marked, "modules", id, "package.json"), JSON.stringify({ name: "made-up", lifeArchive }));
        await writeFile(join(marked, "modules", id, "module.ts"), moduleSource(id));
      };
      await write("base", { mark: "base" });
      await write("finished", { mark: "ready" });
      await write("unfinished", { mark: "unfinished" });
      await write("own", true);
      await write("mismarked", { mark: "done" });
      // A private module that said, before the marks, that it was not ready stays off until every page is asked for.
      await mkdir(join(marked, "modules", "older"), { recursive: true });
      await writeFile(join(marked, "modules", "older", "package.json"), JSON.stringify({ name: "made-up", lifeArchive: true, lifeArchiveReady: false }));
      await writeFile(join(marked, "modules", "older", "module.ts"), moduleSource("older"));
      const ids = async (options: Parameters<typeof loadModules>[0]) => {
        const { on, off, broken } = await loadModules({ root: marked, ...options });
        return { on: on.map((m) => m.id), off: off.map((m) => m.id), broken: broken.map((m) => m.id) };
      };
      expect(await ids({})).toEqual({ on: ["base", "own"], off: ["finished", "older", "unfinished"], broken: ["mismarked"] });
      expect(await ids({ switches: { finished: true } })).toEqual({ on: ["base", "finished", "own"], off: ["older", "unfinished"], broken: ["mismarked"] });
      expect(await ids({ pages: "ready" })).toEqual({ on: ["base", "finished", "own"], off: ["older", "unfinished"], broken: ["mismarked"] });
      expect(await ids({ pages: "all" })).toEqual({ on: ["base", "finished", "older", "own", "unfinished"], off: [], broken: ["mismarked"] });
      expect(await ids({ pages: "all", switches: { base: false, unfinished: false, finished: false, mismarked: false, older: false } })).toEqual({ on: ["own"], off: ["base", "finished", "mismarked", "older", "unfinished"], broken: [] });
      // What is off is kept as found, its mark with it, for the registry's suggestions (registry.ts).
      expect((await loadModules({ root: marked })).off.map((m) => ("mark" in m ? m.mark : null))).toEqual(["ready", "unfinished", "unfinished"]);
      const { broken } = await loadModules({ root: marked });
      expect(broken[0]!.problem).toContain('its mark is "done", not one of base, ready, unfinished');
    } finally {
      await rm(marked, { recursive: true, force: true });
    }
  });

  it("refuses a module whose manifest says a range of the SDK's versions this one is outside, before its module.ts is imported, naming both and what to update", async () => {
    const ranged = await mkdtemp(join(tmpdir(), "life-archive-sdk-range-"));
    const seen = globalThis as { importedOutOfRange?: string[] };
    try {
      const write = async (id: string, lifeArchive: unknown, source = moduleSource(id)) => {
        await mkdir(join(ranged, "modules", id), { recursive: true });
        await writeFile(join(ranged, "modules", id, "package.json"), JSON.stringify({ name: "made-up", lifeArchive }));
        await writeFile(join(ranged, "modules", id, "module.ts"), source);
      };
      // A module.ts that says it was imported, then fails: a module out of range is never to reach it.
      const tripwire = (id: string) => `const seen = globalThis as { importedOutOfRange?: string[] };\nseen.importedOutOfRange = [...(seen.importedOutOfRange ?? []), ${JSON.stringify(id)}];\nthrow new Error("the ${id} module was imported");\n`;
      const major = Number(SDK_VERSION.split(".")[0]);
      await write("pond", { sdk: `^${major + 1}.0.0` }, tripwire("pond"));
      await write("orchard", { sdk: `<${SDK_VERSION}` }, tripwire("orchard"));
      await write("shed", { sdk: `<${SDK_VERSION} || >=${major + 1}.0.0` }, tripwire("shed"));
      // Off, so never loaded, and not held to its range: off it stays.
      await write("meadow", { mark: "ready", sdk: `^${major + 1}.0.0` }, tripwire("meadow"));
      // In its range, and saying none (true, or a manifest with no sdk), as before ranges were said.
      await write("garden", { sdk: `^${SDK_VERSION}` });
      await write("compost", { sdk: `${major}.x` });
      await write("nursery", true);
      await write("hedge", { pages: [] });
      const file = (id: string) => join(ranged, "modules", id, "package.json");
      const said = {
        pond: `${file("pond")} says it runs on SDK ^${major + 1}.0.0, and this life archive's SDK is ${SDK_VERSION}: update the life archive`,
        orchard: `${file("orchard")} says it runs on SDK <${SDK_VERSION}, and this life archive's SDK is ${SDK_VERSION}: update the module`,
        shed: `${file("shed")} says it runs on SDK <${SDK_VERSION} || >=${major + 1}.0.0, and this life archive's SDK is ${SDK_VERSION}: update the module or the life archive`,
        meadow: `${file("meadow")} says it runs on SDK ^${major + 1}.0.0, and this life archive's SDK is ${SDK_VERSION}: update the life archive`,
      };
      const loaded = await loadModules({ root: ranged });
      expect(loaded.on.map((m) => m.id)).toEqual(["compost", "garden", "hedge", "nursery"]);
      expect(loaded.off.map((m) => m.id)).toEqual(["meadow"]);
      expect(loaded.broken).toEqual([
        { id: "orchard", folder: join(ranged, "modules", "orchard"), stage: "range", problem: said.orchard },
        { id: "pond", folder: join(ranged, "modules", "pond"), stage: "range", problem: said.pond },
        { id: "shed", folder: join(ranged, "modules", "shed"), stage: "range", problem: said.shed },
      ]);
      expect(modulesLine(loaded)).toBe(`Modules on: compost, garden, hedge, nursery; off: meadow; broken: orchard, at its SDK range (${said.orchard}); pond, at its SDK range (${said.pond}); shed, at its SDK range (${said.shed})`);
      // Every one loaded (the written documents, the testing data), the one switched off is held to it too, and what counts the privacy lines refuses.
      const all = await loadModules({ root: ranged, all: true });
      expect(all.broken.map((m) => [m.id, m.problem])).toEqual([["meadow", said.meadow], ["orchard", said.orchard], ["pond", said.pond], ["shed", said.shed]]);
      await expect(installedPrivacy({ root: ranged })).rejects.toThrow(/could not be read.*meadow \(.*says it runs on SDK/);
      expect(seen.importedOutOfRange).toBeUndefined();
    } finally {
      delete seen.importedOutOfRange;
      await rm(ranged, { recursive: true, force: true });
    }
  });

  it("tells the page each module's switch: on, or off for one switched off or broken", () => {
    expect(moduleSwitches(modules)).toEqual({ sample: true, quiet: false, folder: false, garbled: false, misnamed: false, newer: false, unloadable: false });
  });

  it("tells the page each module's pages in the menu as its manifest says them, on or switched off, and none of a broken one or one with none", async () => {
    expect(moduleMenuPages(modules)).toEqual({});
    const paged = await mkdtemp(join(tmpdir(), "life-archive-pages-"));
    try {
      const write = async (id: string, lifeArchive: unknown, source = moduleSource(id)) => {
        await mkdir(join(paged, "modules", id), { recursive: true });
        await writeFile(join(paged, "modules", id, "package.json"), JSON.stringify({ name: "made-up", lifeArchive }));
        await writeFile(join(paged, "modules", id, "module.ts"), source);
      };
      await write("garden", { mark: "base", pages: [{ key: "garden", order: 2 }, { key: "garden-shed" }] });
      await write("orchard", { mark: "ready", pages: [{ key: "orchard", order: 1 }] });
      await write("pond", { pages: [] });
      await write("compost", { pages: [{ key: "compost" }] }, moduleSource("other"));
      await write("nursery", { mark: "base", pages: [{ key: "Nursery" }] });
      const loaded = await loadModules({ root: paged });
      expect(loaded.on.map((m) => [m.id, m.pages])).toEqual([["garden", [{ key: "garden", order: 2 }, { key: "garden-shed" }]], ["pond", []]]);
      expect(loaded.broken.map((m) => [m.id, m.problem])).toEqual([
        ["compost", expect.stringMatching(/says it is module "other"/)],
        ["nursery", expect.stringMatching(/its page 1's key is "Nursery", not lower-case words joined by dashes/)],
      ]);
      // The pond says it has none, and is told so; a module that says nothing of its pages would be left out.
      expect(moduleMenuPages(loaded)).toEqual({ garden: [{ key: "garden", order: 2 }, { key: "garden-shed" }], orchard: [{ key: "orchard", order: 1 }], pond: [] });
    } finally {
      await rm(paged, { recursive: true, force: true });
    }
  });

  it("gathers the running modules' services into one Context, and their privacy lines", async () => {
    const composed = (loaded: Modules) => composeModules(readyModules({ on: loaded.on.map((m) => ({ ...m, db: null })) }, root, new Error("no archive in this test"))).on;
    const offered = (loaded: Modules) => <A>(asked: Effect.Effect<A>) =>
      Effect.runPromise(Effect.scoped(Effect.gen(function* () {
        const { services } = yield* buildModuleServices(composed(loaded));
        return yield* asked.pipe(Effect.provideContext(services));
      })));
    const picked = await offered(modules)(
      Effect.gen(function* () {
        const found = yield* Effect.serviceOption(GardenHarvest);
        return Option.isSome(found) ? yield* found.value.picked : null;
      }),
    );
    expect(picked).toEqual([{ plant: "fern", day: "2026-01-02", grams: 12 }]);
    expect(await offered({ on: [], off: [], broken: [] })(Effect.serviceOption(GardenHarvest).pipe(Effect.map(Option.isSome)))).toBe(false);
    expect(modulePrivacy(modules)).toEqual([{ heldBack: ["the sample module's held-back line"], open: ["the sample module's open line"] }]);
  });

  it("gives a module the archive's calendar and live connectors, which throw the archive's error while it is not open", () => {
    const [sample] = readyModules({ ...modules, on: modules.on.map((m) => ({ ...m, db: null })) }, root, new Error("could not open it"));
    expect(sample.context.folder).toBe(root);
    expect(() => sample.context.calendar.forget([])).toThrow("the archive is not available: could not open it");
    expect(() => sample.context.pausingLive([], async () => undefined)).toThrow("the archive is not available: could not open it");
  });

  it("gives the NAS backup what each module keeps beyond its database, its folders kept for ever", () => {
    const loaded = (id: string, definition: object) => ({ id, folder: join(root, "modules", id), definition: { id, ...definition } }) as Modules["on"][number];
    const kept: Modules = {
      on: [
        loaded("keeper", { backup: { databases: ["data/keeper.sqlite3"], forever: ["sessions"] } }),
        loaded("plain", { backup: { databases: [] } }),
        loaded("none", {}),
      ],
      off: [],
      broken: [],
    };
    expect(moduleBackups(kept)).toEqual([
      { id: "keeper", databases: ["data/keeper.sqlite3"], exclude: [], forever: ["sessions"] },
      { id: "plain", databases: [], exclude: [], forever: [] },
    ]);
  });
});

describe("the modules' routes", () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    const context = { folder: root };
    // The SDK's services, as the server's Layer gives a module's route them: stand-ins here.
    const services = Context.empty();
    const handlers = new Map(modules.on.map((m) => [m.id, serve(services, m.definition.routes!(context) as Route<RouteError, never>)] as const));
    server = archiveServer({
      hosts: ["mac.tailnet.example"],
      viewer: {
        api: async (_req, res) => sendJson(res, 200, { viewer: true }),
        page: (_req, res) => void sendJson(res, 200, { page: true }),
        modules: moduleRoutes(handlers),
        // A path outside MODULES_API the sample module mounts its route at (sdk/server.ts's `mounts`).
        mounts: [{ path: "/elsewhere", handler: handlers.get("sample")! }],
      },
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, headers }, (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => {
          let body: unknown = text;
          try {
            body = JSON.parse(text);
          } catch {
            // The Host guard answers in words.
          }
          resolve({ status: res.statusCode!, body });
        });
      });
      req.on("error", reject);
      req.end();
    });
  }

  it("names the module a path asks for", () => {
    expect(MODULES_API).toBe("/life-archive/api/m");
    expect(moduleOf("/life-archive/api/m/sample")).toBe("sample");
    expect(moduleOf("/life-archive/api/m/sample/deeper/still")).toBe("sample");
    expect(moduleOf("/life-archive/api/m/")).toBe("");
    expect(moduleOf("/life-archive/api/kinds")).toBe("");
  });

  it("answers a module's routes at /life-archive/api/m/<id> and under it, with the archive's folder, beside the viewer's read API", async () => {
    expect(await get("/life-archive/api/m/sample")).toEqual({ status: 200, body: { module: "sample", path: "/life-archive/api/m/sample", folder: root } });
    expect((await get("/life-archive/api/m/sample/deeper?x=1")).body).toMatchObject({ module: "sample", path: "/life-archive/api/m/sample/deeper" });
    expect((await get("/life-archive/api/kinds")).body).toEqual({ viewer: true });
    // At a path it mounts, the request whole; any other path outside them is none of the modules'.
    expect((await get("/elsewhere/x")).body).toMatchObject({ module: "sample", path: "/elsewhere/x" });
    expect((await get("/api/archive/people")).status).toBe(404);
  });

  it("answers 404 for a module switched off, and for one there is none of", async () => {
    expect(await get("/life-archive/api/m/quiet")).toEqual({ status: 404, body: { error: "no module quiet answers here" } });
    const none = await get("/life-archive/api/m/nothing/here");
    expect(none.status).toBe(404);
    expect((none.body as { error: string }).error).toMatch(/no module nothing answers here/);
    expect((await get("/life-archive/api/m/")).status).toBe(404);
  });

  it("is behind the door's Host guard, as every route is", async () => {
    expect((await get("/life-archive/api/m/sample", { host: "mac.tailnet.example" })).status).toBe(200);
    expect((await get("/life-archive/api/m/sample", { host: "rebound.example" })).status).toBe(403);
  });
});

describe("a module's page of its own", () => {
  it("is one step under /life-archive/pages/, at a slug, and nowhere else: never beside the console's pages", () => {
    expect(pagePathProblem(undefined)).toBeNull();
    expect(pagePathProblem("/life-archive/pages/garden")).toBeNull();
    expect(pagePathProblem("/life-archive/pages/kitchen-garden")).toBeNull();
    for (const path of ["/life-archive/garden", "/life-archive/pages", "/life-archive/pages/", "/life-archive/pages/garden/beds", "/life-archive/pages/Garden", "/garden", 7]) {
      expect(pagePathProblem(path), String(path)).toBe(
        `declares its page at ${JSON.stringify(path)}: a module's page is one step under /life-archive/pages/, at a slug (as /life-archive/pages/garden), never beside the console's pages under /life-archive/`,
      );
    }
  });
});
