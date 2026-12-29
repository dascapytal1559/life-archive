// The one rule for claims (claims.ts): what a module claims by what it declares, when two claims meet, who is earlier,
// the sentence a refusal is said in, a module refused whole, and the life archive's own claims, read from where the core
// declares each. Made-up modules alone (the garden and its neighbours), so it holds with no real module installed.

import { Context } from "effect";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type AnyModuleDefinition } from "../../sdk/server.ts";
import { CORE_COMMANDS, CORE_OPTIONS, described } from "../archive/commandOptions.ts";
import { CORE_ROUTES, CORE_TREES } from "../archive/server.ts";
import garden from "../fixtures/garden/module.ts";
import { GARDEN, GARDEN_MOUNT, RAIN } from "../fixtures/garden.ts";
import { CORE_LAUNCHD_LABELS } from "../jobs.ts";
import { buildDoor } from "../mcp/door.ts";
import { CORE_TOOLS } from "../mcp/tool.ts";
import { tabsWith } from "../viewer/tabs.ts";
import { EDITS_TABLE } from "../../viewer/console/EditsTable.tsx";
import type { MenuPage } from "../../viewer/wire.ts";
import { claimOrder, Claims, CORE_DOCUMENTS, documentFile, IMPORT_SETTING, CORE_TABLE_KINDS, declaredClaims, RESERVED, refusalPlain, refusalWords, settleClaims, type ClaimKind } from "./claims.ts";
import type { BrokenModule } from "./installed.ts";
import type { LoadedModule, Modules } from "./loader.ts";

/** A made-up module on, declaring `definition` (and, from its manifest, its `name` and `pages`). */
const made = (id: string, definition: Record<string, unknown> = {}, manifest: { name?: string; pages?: MenuPage[] } = {}): LoadedModule =>
  ({ id, folder: `/made-up/modules/${id}`, mark: null, lines: {}, ...manifest, definition: { id, ...definition } as AnyModuleDefinition }) as LoadedModule;

/** A route of no consequence: what makes a module's mounts its addresses. */
const routes = () => () => undefined;
const table = (kind: string) => ({ spec: { kind } });

/** The modules `on`, settled against the life archive's own claims (or `reserved`): each refused one's problem by id, and what is on after. */
function settled(on: readonly LoadedModule[], extra: Partial<Modules> = {}) {
  const { modules } = settleClaims({ on, off: [], broken: [], ...extra });
  return { modules, refused: Object.fromEntries(modules.broken.filter((m) => m.stage === "claims").map((m) => [m.id, m.problem])), on: modules.on.map((m) => m.id) };
}

describe("a claim of each kind", () => {
  // Each kind, the name a module and the life archive might both ask for, and the words it is said in.
  const kinds: Array<[ClaimKind, string, string]> = [
    ["page", "beds", "the page beds"],
    ["calendar kind", "watering", "the kind of calendar event watering"],
    ["table", "waterings", "the table waterings"],
    ["address", "/life-archive/api/beds", "the address /life-archive/api/beds"],
    ["command", "water", "the command water"],
    ["connector", "garden-rain", "the connector garden-rain"],
    ["tool", "garden_status", "the tool garden_status"],
    ["service", "life-archive/GardenHarvest", "the service life-archive/GardenHarvest"],
    ["launchd agent", "local.garden-watering", "the launchd agent local.garden-watering"],
    ["document", "docs/garden.md", "the written document docs/garden.md"],
  ];

  it.each(kinds)("%s: refused against another module, and against the life archive itself, in one sentence naming its holder", (kind, name, words) => {
    const between = new Claims([]);
    expect(between.grant("garden", [{ kind, name }])).toBeNull();
    const refusal = between.grant("pond", [{ kind, name }]);
    expect(refusal).toEqual({ claim: { kind, name }, held: { kind, name }, holder: "garden" });
    expect(refusalWords(refusal!)).toBe(`claims ${words}, which the module garden holds`);
    expect(refusalWords(refusal!, (id) => (id === "garden" ? "Garden" : id))).toBe(`claims ${words}, which Garden (garden) holds`);
    // And as a person reads it on the Modules page, in a row that names the module already: its holder by name alone.
    expect(refusalPlain(refusal!, (id) => (id === "garden" ? "Garden" : id))).toBe(`It asks for ${words}, which Garden already has.`);

    const core = new Claims([{ kind, name }]);
    const refused = core.grant("pond", [{ kind, name }]);
    expect(refused).toEqual({ claim: { kind, name }, held: { kind, name }, holder: null });
    expect(refusalWords(refused!)).toBe(`claims ${words}, which the life archive itself holds`);
    expect(refusalPlain(refused!)).toBe(`It asks for ${words}, which the life archive itself already has.`);
  });

  it("is a command option only when declared another way: one declared alike is one option, shared", () => {
    const claims = new Claims([{ kind: "command option", name: "day", shape: described({ type: "string" }) }]);
    expect(claims.grant("garden", [{ kind: "command option", name: "day", shape: described({ type: "string" }) }])).toBeNull();
    expect(claims.grant("pond", [{ kind: "command option", name: "day", shape: described({ type: "string" }) }])).toBeNull();
    const refusal = claims.grant("orchard", [{ kind: "command option", name: "day", shape: described({ type: "string", multiple: true }) }]);
    expect(refusalWords(refusal!)).toBe("claims the command option --day as a string, several, which the life archive itself holds as a string");
  });

  it("is an option of `import` that is a setting of a module's imports: its own, which no other module or the core may declare", () => {
    const { refused } = settled([
      made("garden", { connectors: { connectors: [], importOptions: { depth: { help: "", settings: () => ({}) } } } }),
      made("pond", { connectors: { connectors: [], importOptions: { depth: { help: "", settings: () => ({}) } } } }),
      made("orchard", { commands: { names: ["orchard"], options: { depth: { type: "string" } }, run: async () => {} } }),
      made("shed", { connectors: { connectors: [], importOptions: { why: { help: "", settings: () => ({}) } } } }),
    ]);
    expect(refused).toEqual({
      pond: "The module pond claims the command option --depth as a setting of its connectors' imports, which the module garden holds as a setting of its connectors' imports",
      orchard: "The module orchard claims the command option --depth as a string, which the module garden holds as a setting of its connectors' imports",
      shed: "The module shed claims the command option --why as a setting of its connectors' imports, which the life archive itself holds as a string",
    });
  });

  it("of kinds apart never meets, nor two names apart, an address beside another among them", () => {
    const claims = new Claims([]);
    expect(claims.grant("garden", [{ kind: "page", name: "beds" }, { kind: "address", name: "/life-archive/api/garden" }])).toBeNull();
    expect(claims.grant("pond", [{ kind: "table", name: "beds" }, { kind: "command", name: "beds" }, { kind: "address", name: "/life-archive/api/gardens" }])).toBeNull();
  });
});

describe("two addresses", () => {
  it("meet when one is under the other, either way, and say both", () => {
    const claims = new Claims([]);
    expect(claims.grant("garden", [{ kind: "address", name: "/life-archive/api/garden" }])).toBeNull();
    expect(refusalWords(claims.grant("pond", [{ kind: "address", name: "/life-archive/api/garden/beds" }])!)).toBe(
      "claims the address /life-archive/api/garden/beds, which is under the address /life-archive/api/garden that the module garden holds",
    );
    expect(refusalWords(claims.grant("pond", [{ kind: "address", name: "/life-archive/api" }])!)).toBe(
      "claims the address /life-archive/api, which takes in the address /life-archive/api/garden that the module garden holds",
    );
    // A slash at its end is the same address, and the root takes in every one.
    expect(refusalWords(claims.grant("pond", [{ kind: "address", name: "/life-archive/api/garden/" }])!)).toBe("claims the address /life-archive/api/garden/, which the module garden holds");
    expect(claims.grant("pond", [{ kind: "address", name: "/" }])?.held).toEqual({ kind: "address", name: "/life-archive/api/garden" });
  });

  it("meet a table where the viewer answers its rows, and an address under or over that, across owners", () => {
    const claims = new Claims([]);
    expect(claims.grant("garden", [{ kind: "table", name: "beds" }, { kind: "address", name: "/life-archive/api/sheds/tools" }])).toBeNull();
    expect(refusalWords(claims.grant("pond", [{ kind: "address", name: "/life-archive/api/beds" }])!)).toBe(
      "claims the address /life-archive/api/beds, where the viewer answers the rows of the table beds that the module garden holds",
    );
    expect(refusalWords(claims.grant("pond", [{ kind: "address", name: "/life-archive/api/beds/rows" }])!)).toBe(
      "claims the address /life-archive/api/beds/rows, which is under /life-archive/api/beds, where the viewer answers the rows of the table beds that the module garden holds",
    );
    expect(refusalWords(claims.grant("pond", [{ kind: "table", name: "sheds" }])!)).toBe(
      "claims the table sheds, whose rows the viewer answers at /life-archive/api/sheds, which takes in the address /life-archive/api/sheds/tools that the module garden holds",
    );
    const mounted = new Claims([{ kind: "address", name: "/life-archive/api/meadow" }]);
    expect(refusalWords(mounted.grant("pond", [{ kind: "table", name: "meadow" }])!)).toBe(
      "claims the table meadow, whose rows the viewer answers at /life-archive/api/meadow, an address the life archive itself holds",
    );
  });
});

describe("a module", () => {
  it("never meets its own claims: the made-up garden's table is where its own mount is", () => {
    const claims = new Claims();
    expect(claims.grant(GARDEN, declaredClaims(made(GARDEN, garden as unknown as Record<string, unknown>)))).toBeNull();
    // Nor what it was granted before: a tool of its own after its declarations.
    expect(claims.grant(GARDEN, [{ kind: "address", name: `${GARDEN_MOUNT}/beds` }, { kind: "tool", name: "garden_status" }])).toBeNull();
    const page = made("pond", { routes, mounts: ["/life-archive/pages/pond/api", "/life-archive/api/pond"], page: { path: "/life-archive/pages/pond", root: "/made-up" }, tabs: [table("pond")] }, { pages: [{ key: "pond" }] });
    expect(claims.grant("pond", declaredClaims(page))).toBeNull();
  });

  it("is refused whole: it holds none of its claims after, so a module after it may have them", () => {
    const { refused, on } = settled([
      made("garden", { tabs: [table("beds")] }),
      made("orchard", { commands: { names: ["water"], run: async () => {} }, tabs: [table("beds")] }),
      made("pond", { commands: { names: ["water"], run: async () => {} } }),
    ]);
    expect(refused).toEqual({ orchard: "The module orchard claims the table beds, which the module garden holds" });
    expect(on).toEqual(["garden", "pond"]);
  });

  it("is granted none of a call's claims when one is refused, and lets go of all it holds once released", () => {
    const claims = new Claims([]);
    expect(claims.grant("garden", [{ kind: "tool", name: "garden_status" }])).toBeNull();
    expect(claims.grant("pond", [{ kind: "tool", name: "pond_status" }, { kind: "tool", name: "garden_status" }])).not.toBeNull();
    expect(claims.grant("orchard", [{ kind: "tool", name: "pond_status" }])).toBeNull();
    claims.release("garden");
    expect(claims.grant("shed", [{ kind: "tool", name: "garden_status" }])).toBeNull();
  });
});

describe("what a module declares", () => {
  it("is read as its claims, a mount only with a route to answer it", () => {
    const claims = declaredClaims(made("pond", {
      calendar: [{ kind: "pond-visit" }],
      tabs: [table("pond-visits")],
      routes,
      mounts: ["/life-archive/api/pond"],
      page: { path: "/life-archive/pages/pond", root: "/made-up" },
      commands: { names: ["pond", "pond-net"], options: { net: { type: "string", multiple: true } }, run: async () => {} },
      connectors: { connectors: [{ manifest: { id: "pond-gauge" }, main: "/made-up" }], importOptions: { depth: { help: "", settings: () => ({}) } } },
      outside: [{ kind: "launchd", label: "local.pond-filter" }, { kind: "by-hand", what: "a made-up permission" }],
      sources: { jobs: [{ label: "local.pond-imports" }], exports: [{ label: "local.pond-exports" }] },
      documents: [{ file: "docs/pond.md", text: () => "" }],
    }, { pages: [{ key: "pond" }, { key: "pond-life", order: 4 }] }));
    expect(claims).toEqual([
      { kind: "page", name: "pond" },
      { kind: "page", name: "pond-life" },
      { kind: "calendar kind", name: "pond-visit" },
      { kind: "table", name: "pond-visits" },
      { kind: "address", name: "/life-archive/api/pond" },
      { kind: "address", name: "/life-archive/pages/pond" },
      { kind: "command", name: "pond" },
      { kind: "command", name: "pond-net" },
      { kind: "command option", name: "net", shape: "a string, several" },
      { kind: "command option", name: "depth", shape: IMPORT_SETTING },
      { kind: "connector", name: "pond-gauge" },
      { kind: "launchd agent", name: "local.pond-filter" },
      { kind: "launchd agent", name: "local.pond-imports" },
      { kind: "launchd agent", name: "local.pond-exports" },
      { kind: "document", name: "docs/pond.md" },
    ]);
    expect(declaredClaims(made("pond", { mounts: ["/life-archive/api/pond"] }))).toEqual([]);
  });

  it("is the made-up garden's own, read from its module.ts", () => {
    expect(declaredClaims(made(GARDEN, garden as unknown as Record<string, unknown>))).toEqual([
      { kind: "calendar kind", name: GARDEN },
      { kind: "table", name: GARDEN },
      { kind: "address", name: GARDEN_MOUNT },
      { kind: "command", name: GARDEN },
      { kind: "connector", name: RAIN },
    ]);
  });
});

describe("a module's written document", () => {
  const root = "/made-up/checkout";
  /** Where `npm run docs` writes it: the file from the root, joined to the root. */
  const written = (module: { id: string; folder: string }, file: string) => join(root, documentFile(module, file, root));

  it("is written at the file it names from the repository's root, a bare path under the root wherever the module is kept", () => {
    const inside = { id: "pond", folder: `${root}/modules/pond` };
    const beside = { id: "pond", folder: "/made-up/beside/life-archive-pond" };
    for (const module of [inside, beside]) {
      expect(documentFile(module, "docs/pond.md", root)).toBe("docs/pond.md");
      expect(written(module, "docs/pond.md")).toBe(`${root}/docs/pond.md`);
      // Another module's place is no place of its own: from the root, as any other file.
      expect(written(module, "modules/meadow/docs/pond.md")).toBe(`${root}/modules/meadow/docs/pond.md`);
    }
  });

  it("is written in the module's own folder when it is under the module's own place, modules/<its id>/, wherever that folder is kept", () => {
    // In the checkout's modules/: the very file it names.
    const inside = { id: "pond", folder: `${root}/modules/pond` };
    expect(documentFile(inside, "modules/pond/docs/pond.md", root)).toBe("modules/pond/docs/pond.md");
    // Kept outside the checkout, in a folder of whatever name: in that folder, and nothing is written under the root.
    const beside = { id: "pond", folder: "/made-up/beside/life-archive-pond" };
    expect(documentFile(beside, "modules/pond/docs/pond.md", root)).toBe("../beside/life-archive-pond/docs/pond.md");
    expect(written(beside, "modules/pond/docs/pond.md")).toBe("/made-up/beside/life-archive-pond/docs/pond.md");
  });
});

describe("the life archive's own claims", () => {
  it("refuse a module that takes the core's address, command, option, tool, page, table, launchd agent or document, each said", () => {
    const { refused } = settled([
      made("garden", { routes, mounts: ["/life-archive/api/settings"] }),
      made("meadow", { routes, mounts: ["/life-archive/mcp"] }),
      made("orchard", { routes, mounts: ["/life-archive/api"] }),
      made("pond", { commands: { names: ["import"], run: async () => {} } }),
      made("pond-life", { commands: { names: ["pond"], options: { json: { type: "string" } }, run: async () => {} } }),
      made("shed", {}, { pages: [{ key: "api" }] }),
      made("shed-a", {}, { pages: [{ key: "events" }] }),
      made("shed-b", { tabs: [table("edits")] }),
      made("shed-c", { outside: [{ kind: "launchd", label: CORE_LAUNCHD_LABELS[0] }] }),
      made("shed-d", { documents: [{ file: "docs/privacy.md", text: () => "" }] }),
      made("shed-e", { tabs: [table("kinds")] }),
      made("shed-f", { routes, mounts: ["/"] }),
      made("shed-g", { page: { path: "/life-archive", root: "/made-up" } }),
      made("shed-h", { routes, mounts: ["/life-archive/@fs/made-up"] }),
      made("shed-i", { routes, mounts: ["/life-archive/events/shed"] }),
      made("shed-j", { page: { path: "/life-archive/modules", root: "/made-up" } }),
    ]);
    expect(refused).toEqual({
      garden: "The module garden claims the address /life-archive/api/settings, which the life archive itself holds",
      meadow: "The module meadow claims the address /life-archive/mcp, which the life archive itself holds",
      orchard: "The module orchard claims the address /life-archive/api, which takes in the address /life-archive/api/settings that the life archive itself holds",
      pond: "The module pond claims the command import, which the life archive itself holds",
      "pond-life": "The module pond-life claims the command option --json as a string, which the life archive itself holds as a boolean",
      shed: "The module shed claims the page api, at /life-archive/api in the console, which takes in the address /life-archive/api/settings that the life archive itself holds",
      "shed-a": "The module shed-a claims the page events, which the life archive itself holds",
      "shed-b": "The module shed-b claims the table edits, whose rows the viewer answers at /life-archive/api/edits, an address the life archive itself holds",
      "shed-c": `The module shed-c claims the launchd agent ${CORE_LAUNCHD_LABELS[0]}, which the life archive itself holds`,
      "shed-d": "The module shed-d claims the written document docs/privacy.md, which the life archive itself holds",
      "shed-e": "The module shed-e claims the table kinds, whose rows the viewer answers at /life-archive/api/kinds, an address the life archive itself holds",
      "shed-f": "The module shed-f claims the address /, which takes in the address /life-archive/api/settings that the life archive itself holds",
      "shed-g": "The module shed-g claims the address /life-archive, which takes in the address /life-archive/api/settings that the life archive itself holds",
      "shed-h": "The module shed-h claims the address /life-archive/@fs/made-up, which is under the address /life-archive/@fs that the life archive itself holds",
      "shed-i": "The module shed-i claims the address /life-archive/events/shed, which is under /life-archive/events, the address of the page events in the console, which the life archive itself holds",
      "shed-j": "The module shed-j claims the address /life-archive/modules, the address of the page modules in the console, which the life archive itself holds",
    });
  });

  it("keep a page of the console's and a module's address apart, whichever came first", () => {
    const { refused } = settled([
      made("garden", {}, { pages: [{ key: "garden" }] }),
      made("meadow", { routes, mounts: ["/life-archive/garden/api"] }),
      made("orchard", { routes, mounts: ["/life-archive/orchard/feed"] }),
      made("pond", {}, { pages: [{ key: "orchard" }] }),
    ]);
    expect(refused).toEqual({
      meadow: "The module meadow claims the address /life-archive/garden/api, which is under /life-archive/garden, the address of the page garden in the console, which the module garden holds",
      pond: "The module pond claims the page orchard, at /life-archive/orchard in the console, which takes in the address /life-archive/orchard/feed that the module orchard holds",
    });
  });

  it("leave a module the ground the core shares: an address of its own under the archive's path or its API, an option declared as the core's", () => {
    const { refused } = settled([
      made("garden", { routes, mounts: ["/life-archive/api/garden", "/api/garden"], page: { path: "/life-archive/pages/garden", root: "/made-up" } }, { pages: [{ key: "garden" }] }),
      made("pond", { commands: { names: ["pond"], options: { last: { type: "string" }, json: { type: "boolean" } }, run: async () => {} } }),
    ]);
    expect(refused).toEqual({});
  });

  it("hold every route the core answers before a module's, and every address it answers on the shared ground", () => {
    for (const { path } of CORE_ROUTES) expect(RESERVED).toContainEqual({ kind: "address", name: path });
    for (const path of CORE_TREES) expect(RESERVED).toContainEqual({ kind: "address", name: path });
  });

  it("hold every command and option of the core's", () => {
    for (const name of CORE_COMMANDS) expect(RESERVED).toContainEqual({ kind: "command", name });
    for (const [name, option] of Object.entries(CORE_OPTIONS)) expect(RESERVED).toContainEqual({ kind: "command option", name, shape: described(option) });
  });

  it("hold every tool the agents' door offers of the core's own", () => {
    const door = buildDoor({ archive: new Error("not opened in this test"), modules: [], off: () => [], tabs: [], owner: null, context: Context.empty() as Context.Context<never> });
    const core = door.parts.find((part) => part.id === CORE_TOOLS)!;
    expect(core.tools.length).toBeGreaterThan(0);
    for (const tool of core.tools) expect(RESERVED).toContainEqual({ kind: "tool", name: tool.name });
  });

  it("hold the console's own pages and the core's own tables, the page's files holding them the same", async () => {
    // With no module's page loaded, the registry's pages are the core's (imported here, as the registry reads the page's settings as it loads).
    const { ASPECTS } = await import("../../viewer/console/registry.ts");
    for (const aspect of ASPECTS) expect(RESERVED).toContainEqual({ kind: "page", name: aspect.key });
    expect(CORE_TABLE_KINDS).toEqual([EDITS_TABLE]);
    for (const tab of tabsWith([])) expect(RESERVED).toContainEqual({ kind: "table", name: tab.spec.kind });
    for (const kind of CORE_TABLE_KINDS) expect(RESERVED).toContainEqual({ kind: "table", name: kind });
  });

  it("hold the core's launchd agents and its written documents", () => {
    for (const name of CORE_LAUNCHD_LABELS) expect(RESERVED).toContainEqual({ kind: "launchd agent", name });
    for (const name of CORE_DOCUMENTS) expect(RESERVED).toContainEqual({ kind: "document", name });
  });
});

describe("who is earlier", () => {
  const beside = (module: LoadedModule) => ({ ...module, beside: true as const });
  const mods = (...ids: string[]) => ids.map((id) => made(id));

  it("is a module in the checkout before one kept beside it, whatever its id; ties by id", () => {
    const [garden, meadow, pond, shed] = mods("garden", "meadow", "pond", "shed");
    expect(claimOrder([shed!, beside(meadow!), pond!, beside(garden!)]).map((m) => m.id)).toEqual(["pond", "shed", "garden", "meadow"]);
  });

  it("holds what is held: a module kept beside loses to one in the checkout, though its id comes first", () => {
    const { refused, on } = settled([beside(made("garden", { tabs: [table("beds")] })), made("pond", { tabs: [table("beds")] }, { name: "Pond" })]);
    expect(refused).toEqual({ garden: "The module garden claims the table beds, which Pond (pond) holds" });
    expect(on).toEqual(["pond"]);
  });
});

describe("settling the claims", () => {
  it("leaves the modules switched off as they are, and keeps the ids' order in what is on and what is broken", () => {
    const off = [{ id: "shed", folder: "/made-up/modules/shed", mark: null, lines: {} }];
    const broken: BrokenModule[] = [{ id: "meadow", folder: "/made-up/modules/meadow", stage: "import", problem: "made-up: it could not be loaded" }];
    const on = [{ ...made("garden", { tabs: [table("beds")] }), beside: true as const }, made("orchard", { tabs: [table("beds")] }, { name: "Orchard" }), made("pond"), made("shed-b", { tabs: [table("beds")] })];
    const { modules } = settleClaims({ on, off, broken });
    expect(modules.off).toBe(off);
    expect(modules.on.map((m) => m.id)).toEqual(["orchard", "pond"]);
    expect(modules.broken).toEqual([
      { id: "garden", folder: "/made-up/modules/garden", stage: "claims", problem: "The module garden claims the table beds, which Orchard (orchard) holds", says: "It asks for the table beds, which Orchard already has." },
      broken[0],
      { id: "shed-b", folder: "/made-up/modules/shed-b", stage: "claims", problem: "The module shed-b claims the table beds, which Orchard (orchard) holds", says: "It asks for the table beds, which Orchard already has." },
    ]);
  });

  it("answers the modules as they were when none is refused, and the claims granted, for the hooks' to be granted after", () => {
    const modules: Modules = { on: [made("garden", { tabs: [table("beds")] })], off: [], broken: [] };
    const answer = settleClaims(modules);
    expect(answer.modules).toBe(modules);
    expect(answer.claims.grant("pond", [{ kind: "table", name: "beds" }])?.holder).toBe("garden");
  });
});
