// Compose (compose.ts), through the archive as it opens (archive/index.ts), on made-up modules beside the made-up
// module (server/fixtures/garden.ts): each hook that throws as a module starts, and each answer the core cannot take
// (an editor for another's table, an editor that lacks add, delete and undo for a table with rows of the captain's own,
// a tool badly named), breaks that module whole, at "hooks", naming the hook, and nothing of it runs: the archive opens
// all the same, the garden runs, and the broken module's tables, editors, tools, routes and services are nowhere. A
// module broken as it starts has its connectors withdrawn from the host and its calendar rows left as they are, and is
// said once on standard error, at the step it stopped at; the agents' door says it from the record of the start. A
// hook that answers a promise breaks its module too, and what the promise fails with stops nothing; and a module whose
// rows cannot be read as a new calendar is built is broken, the others built all the same.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineTool, Effect, Layer, sendJson, type AnyModuleDefinition } from "../../sdk/server.ts";
import { Archive } from "../archive/index.ts";
import { tableEditsOf } from "../edits/edits.ts";
import garden from "../fixtures/garden/module.ts";
import { GARDEN, GARDEN_DATABASE, GARDEN_TAB } from "../fixtures/garden/garden.ts";
import { RAIN } from "../fixtures/garden/rain.ts";
import { GardenHarvest } from "../fixtures/garden/services.ts";
import { offParts } from "../mcp/door.ts";
import type { CalendarRow } from "../calendar/rows.ts";
import type { Tab } from "../viewer/tab.ts";
import { Claims } from "./claims.ts";
import { composeModules, HOOKS, moduleEditors, moduleMounts, moduleOwners, moduleRows, moduleViewerSettings, readyModules, type ComposedModule } from "./compose.ts";
import { moduleTabs } from "./loader.ts";
import { StartRecord } from "./record.ts";
import { moduleDatabaseFile, openModuleDatabase, type ModuleStore, type ModuleStores } from "./store.ts";

/** A made-up module's table that takes rows of the captain's own: Add and Delete need an editor that adds, deletes and undoes. */
const LEDGER_TAB = { ...GARDEN_TAB, spec: { ...GARDEN_TAB.spec, kind: "made-up-ledger", label: "Made-up ledger", edits: [{ key: "note", label: "Note", input: "note" }], own: { add: [], deletes: "every one" } } } as unknown as Tab;

const boom = (what: string): never => {
  throw new Error(`a made-up ${what} throws`);
};

const tool = (name: string) => defineTool({ name, title: name, description: name, access: "facts", input: {}, run: () => Effect.succeed(null) });

/** A made-up module with a route at its own mount and a table, and whatever `hooks` it is given besides. */
const madeUp = (id: string, hooks: Record<string, unknown>): AnyModuleDefinition => ({
  id,
  mounts: [`/made-up/${id}`],
  tabs: [{ ...GARDEN_TAB, spec: { ...GARDEN_TAB.spec, kind: `${id}-table`, label: id } } as unknown as Tab],
  routes: () => (_req: unknown, res: never) => Effect.sync(() => sendJson(res, 200, { id })),
  services: () => Layer.succeed(GardenHarvest, { picked: Effect.succeed([]) }),
  agents: () => ({ about: "made up", tools: [tool(`${id.replace(/-/g, "_")}_status`)] }),
  ...hooks,
}) as unknown as AnyModuleDefinition;

/** Each way a module breaks as it starts: the module, and the problem its hook is named in. */
const CASES: Array<{ id: string; hooks: Record<string, unknown>; problem: string }> = [
  ...HOOKS.map((hook) => {
    const id = `${hook.toLowerCase()}-throws`;
    return { id, hooks: { [hook]: () => boom(hook) }, problem: `its ${hook} failed as it started: a made-up ${hook} throws` };
  }),
  { id: "editor-elsewhere", hooks: { edits: () => [{ table: GARDEN }] }, problem: `its edits answered what the core cannot take: an editor for the ${GARDEN} table, which is not its own` },
  {
    id: "editor-half",
    hooks: { tabs: [LEDGER_TAB], edits: () => [{ table: "made-up-ledger" }] },
    problem: "its edits answered what the core cannot take: the made-up-ledger table takes rows of the captain's own, but its editor cannot add, delete and undo them",
  },
  { id: "tool-unsnaked", hooks: { agents: () => ({ about: "made up", tools: [tool("tool_unsnaked-Status")] }) }, problem: "its agents answered what the core cannot take: the tool tool_unsnaked-Status, whose name is not snake_case" },
  { id: "tool-misnamed", hooks: { agents: () => ({ about: "made up", tools: [tool("tool_misnamed_delete")] }) }, problem: "its agents answered what the core cannot take: tool_misnamed_delete ends in _delete: a tool that takes something out of the archive ends in _remove, and none other does" },
  { id: "tool-elsewhere", hooks: { agents: () => ({ about: "made up", tools: [tool("garden_status")] }) }, problem: "its agents answered what the core cannot take: the tool garden_status, whose name does not begin with tool_elsewhere_" },
];

let dataDir: string;
let gardenDb: ModuleStore["db"];

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "life-archive-compose-"));
  gardenDb = openModuleDatabase(moduleDatabaseFile(dataDir, GARDEN, GARDEN_DATABASE), GARDEN_DATABASE).db;
});

afterEach(async () => {
  gardenDb?.close();
  await rm(dataDir, { recursive: true, force: true });
});

const store = (definition: AnyModuleDefinition, db: ModuleStore["db"] = null): ModuleStore => ({ id: definition.id, folder: join(dataDir, "checkout", definition.id), mark: null, lines: {}, definition, db });

/** The garden and `others`, loaded and opened, as the archive is handed them. */
const storesOf = (...others: AnyModuleDefinition[]): ModuleStores => ({ on: [store(garden, gardenDb), ...others.map((d) => store(d))], off: [], broken: [] });

describe("a module that breaks as it starts", () => {
  it.each(CASES)("$id is broken whole at its start, naming the hook, and the archive opens with the garden running", async ({ id, hooks, problem }) => {
    const said: string[] = [];
    const archive = await Archive.open(dataDir, { stores: storesOf(madeUp(id, hooks)), warn: (line) => said.push(line) });
    try {
      expect(archive.broken).toEqual([{ id, folder: join(dataDir, "checkout", id), stage: "hooks", problem, paths: [`/made-up/${id}`] }]);
      expect(said).toEqual([`Module ${id} is broken, at its start, and left out: ${problem}`]);
      const running = archive.modules;
      expect(running.map((m) => m.id)).toEqual([GARDEN]);
      // Nothing of it is anywhere a running module's answers are read from: its table, editors, owner, rows, mount, page settings, tools.
      const ran = { on: running, off: [], broken: archive.broken };
      expect(moduleTabs(ran).map((tab) => tab.spec.kind)).toEqual([GARDEN]);
      expect(moduleEditors(running)).toEqual([]);
      expect([...moduleOwners(running).keys()]).toEqual([GARDEN]);
      expect([...moduleRows(running).keys()]).toEqual([GARDEN]);
      expect(moduleMounts(running)).toEqual([{ path: "/life-archive/api/garden", id: GARDEN }]);
      expect(moduleViewerSettings(running)).toEqual({});
      expect(running.flatMap((m) => m.answers.agents?.tools.map((t) => t.name) ?? [])).toEqual(["garden_status", "garden_read", "garden_water"]);
      expect(running.filter((m) => m.answers.services).map((m) => m.id)).toEqual([GARDEN]);
      // The garden's connectors stand; the archive's calendar answers.
      expect(archive.host.manifests().map((m) => m.id)).toEqual([RAIN]);
      expect(archive.calendar.drift()).toEqual([]);
    } finally {
      archive.close();
    }
  });

  it("is broken whole for a hook that answers a promise, whether it fails later or not, and what it fails with stops nothing", async () => {
    const unhandled: unknown[] = [];
    const listen = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listen);
    try {
      const archive = await Archive.open(dataDir, {
        stores: storesOf(
          madeUp("async-events", { events: async () => boom("events") }),
          madeUp("async-settings", { viewerSettings: async () => ({ told: true }) }),
        ),
        warn: () => {},
      });
      try {
        expect(archive.broken.map((m) => [m.id, m.stage, m.problem])).toEqual([
          ["async-events", "hooks", "its events answered what the core cannot take: a promise (an async hook): a hook answers at once"],
          ["async-settings", "hooks", "its viewerSettings answered what the core cannot take: a promise (an async hook): a hook answers at once"],
        ]);
        expect(archive.modules.map((m) => m.id)).toEqual([GARDEN]);
      } finally {
        archive.close();
      }
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listen);
    }
  });

  it("is broken whole when its rows cannot be read as a new calendar is built, the others built all the same, each hook called once", async () => {
    const calls: string[] = [];
    const row = (module: string): CalendarRow => ({
      module, origin: module, nativeId: `${module}/1`, shape: "moment", kind: `${module}_kind`, subkind: null, at: 0, atEnd: null, day: "2026-11-01", self: true,
      direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
    });
    const events = (id: string, rows: () => CalendarRow[]) => () => {
      calls.push(`${id} events`);
      return { labelPeople: () => ({}), detail: () => null, rows };
    };
    const said: string[] = [];
    const archive = await Archive.open(dataDir, {
      stores: storesOf(madeUp("rows-throw", { events: events("rows-throw", () => boom("rows")) }), madeUp("rows-fine", { events: events("rows-fine", () => [row("rows-fine")]) })),
      warn: (line) => said.push(line),
    });
    try {
      const problem = "its events' rows could not be read for the calendar: a made-up rows throws";
      expect(archive.broken).toEqual([{ id: "rows-throw", folder: join(dataDir, "checkout", "rows-throw"), stage: "hooks", problem, paths: ["/made-up/rows-throw"] }]);
      expect(said).toEqual([`Module rows-throw is broken, at its start, and left out: ${problem}`]);
      expect(archive.modules.map((m) => m.id)).toEqual([GARDEN, "rows-fine"]);
      expect([GARDEN, "rows-fine", "rows-throw"].map((id) => archive.calendar.isBuilt(id))).toEqual([true, true, false]);
      expect(archive.calendar.sink.rowsOf("rows-fine").map((r) => r.nativeId)).toEqual(["rows-fine/1"]);
      expect(archive.calendar.sink.rowsOf("rows-throw")).toEqual([]);
      expect(archive.host.manifests().map((m) => m.id)).toEqual([RAIN]);
      expect(calls.sort()).toEqual(["rows-fine events", "rows-throw events"]);
    } finally {
      archive.close();
    }
  });

  it("is said by the agents' door from the record of the start, with the step it stopped at", async () => {
    const archive = await Archive.open(dataDir, { stores: storesOf(madeUp("events-throws", { events: () => boom("events") })), warn: () => {} });
    try {
      const record = new StartRecord({ on: archive.modules, off: [], broken: archive.broken }, 0);
      expect(offParts(record)).toEqual([{ id: "events-throws", entry: null, stage: "hooks", problem: "its events failed as it started: a made-up events throws" }]);
      expect(record.entries()).toEqual([
        { id: "events-throws", state: "broken", stage: "hooks", problem: "its events failed as it started: a made-up events throws" },
        { id: GARDEN, state: "on", stopped: [] },
      ]);
    } finally {
      archive.close();
    }
  });

  it("lets go of what was given it before its hooks were judged: its connectors leave the host, and its calendar rows stay as they are", async () => {
    const row: CalendarRow = {
      module: GARDEN, origin: GARDEN, nativeId: "watering/1", shape: "moment", kind: "garden_watering", subkind: null, at: 0, atEnd: null, day: "2026-11-01", self: true,
      direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
    };
    const first = await Archive.open(dataDir, { stores: storesOf() });
    first.calendar.sink.push(GARDEN, [row]);
    first.close();
    const broken = { ...garden, events: () => boom("events") } as AnyModuleDefinition;
    const archive = await Archive.open(dataDir, { stores: { on: [store(broken, gardenDb)], off: [], broken: [] }, warn: () => {} });
    try {
      expect(archive.broken.map((m) => [m.id, m.stage])).toEqual([[GARDEN, "hooks"]]);
      expect(archive.host.manifests()).toEqual([]);
      expect(() => archive.host.find(RAIN)).toThrow(`no connector ${RAIN}`);
      // Left out of the drift and the rebuild, as one switched off is: the row the store does not hold stays.
      expect(archive.calendar.drift()).toEqual([]);
      archive.calendar.rebuild();
      expect(archive.calendar.sink.rowsOf(GARDEN).map((r) => r.nativeId)).toEqual(["watering/1"]);
    } finally {
      archive.close();
    }
  });

  it("is composed the same way with the archive not open, its context throwing the archive's error", () => {
    const { on, broken } = composeModules(readyModules({ on: [store(madeUp("fine", {})), store(madeUp("routes-throws", { routes: () => boom("routes") }))] }, dataDir, new Error("no archive in this test")));
    expect(on.map((m: ComposedModule) => m.id)).toEqual(["fine"]);
    expect(broken.map((m) => [m.id, m.stage, m.problem])).toEqual([["routes-throws", "hooks", "its routes failed as it started: a made-up routes throws"]]);
  });

  it("calls each hook once, as the archive opens, and every reader reads what it answered", async () => {
    const calls: string[] = [];
    const counted = (hook: string, answer: unknown) => () => {
      calls.push(hook);
      return answer;
    };
    const definition = {
      id: "counted",
      events: counted("events", { labelPeople: () => ({}), detail: () => null, rows: () => [] }),
      services: counted("services", Layer.empty),
      routes: counted("routes", () => Effect.void),
      agents: counted("agents", { about: "made up", tools: [] }),
      edits: counted("edits", []),
      viewerSettings: counted("viewerSettings", { told: true }),
      work: counted("work", Effect.void),
      rowsErased: counted("rowsErased", () => {}),
      nightsSlept: counted("nightsSlept", () => []),
      refileDay: counted("refileDay", () => Effect.succeed([])),
    } as unknown as AnyModuleDefinition;
    const archive = await Archive.open(dataDir, { stores: storesOf(definition) });
    try {
      expect(archive.broken).toEqual([]);
      expect(calls).toEqual([...HOOKS]);
      moduleOwners(archive.modules);
      moduleRows(archive.modules);
      moduleEditors(archive.modules);
      archive.calendar.rebuild();
      tableEditsOf(archive, moduleTabs({ on: archive.modules }));
      expect(moduleViewerSettings(archive.modules)).toEqual({ counted: { told: true } });
      expect(calls).toEqual([...HOOKS]);
    } finally {
      archive.close();
    }
  });

  it("asks only the hooks its caller reads, as a command does: one not asked is never called, answers nothing, and cannot break the module", async () => {
    const calls: string[] = [];
    const counted = (hook: string, answer: () => unknown) => () => {
      calls.push(hook);
      return answer();
    };
    const definition = {
      ...madeUp("asked-in-part", {}),
      events: counted("events", () => ({ labelPeople: () => ({}), detail: () => null, rows: () => [] })),
      edits: counted("edits", () => []),
      // The hooks a command does not read, each of which would break the module were it called.
      routes: counted("routes", () => boom("routes")),
      services: counted("services", () => boom("services")),
      agents: counted("agents", () => boom("agents")),
      viewerSettings: counted("viewerSettings", () => boom("viewerSettings")),
      work: counted("work", () => boom("work")),
    } as unknown as AnyModuleDefinition;
    const archive = await Archive.open(dataDir, { stores: storesOf(definition), hooks: ["events", "edits"] });
    try {
      expect(archive.broken).toEqual([]);
      expect(calls).toEqual(["events", "edits"]);
      const composed = archive.modules.find((m) => m.id === "asked-in-part")!;
      expect(Object.keys(composed.answers).sort()).toEqual(["editors", "events"]);
      // No route was asked for, so it mounts nowhere here, whatever it declares.
      expect(moduleMounts([composed])).toEqual([]);
    } finally {
      archive.close();
    }
    // Asked for them all, as the server asks, the same module is broken at the first that throws.
    const whole = composeModules(readyModules({ on: [store(definition)] }, dataDir, new Error("no archive in this test")));
    expect(whole.broken.map((m) => [m.id, m.stage, m.problem])).toEqual([["asked-in-part", "hooks", "its services failed as it started: a made-up services throws"]]);
  });
});

describe("what a module's hooks claim", () => {
  const twin = (id: string, toolName: string, name?: string) => ({ ...store(madeUp(id, { agents: () => ({ about: "made up", tools: [tool(toolName)] }) })), ...(name ? { name } : {}) });

  it("is granted in the order claims are granted: a tool another module holds refuses the later one whole, at its claims, and it holds nothing after", () => {
    // pond-life's id begins with pond's, so pond_life_status is a name each may give.
    const claims = new Claims();
    const { on, broken } = composeModules(readyModules({ on: [twin("pond", "pond_life_status", "Pond"), twin("pond-life", "pond_life_status")] }, dataDir, new Error("no archive in this test")), { claims });
    expect(on.map((m) => m.id)).toEqual(["pond"]);
    expect(broken).toEqual([{ id: "pond-life", folder: join(dataDir, "checkout", "pond-life"), stage: "claims", problem: "The module pond-life claims the tool pond_life_status, which Pond (pond) holds", says: "It asks for the tool pond_life_status, which Pond already has." }]);
    // The one refused let go of its claims: its address is free again.
    expect(claims.grant("other", [{ kind: "address", name: "/made-up/pond-life" }])).toBeNull();
  });

  it("puts a module kept beside the checkout after one in it, whatever its id", () => {
    const { on, broken } = composeModules(readyModules({ on: [{ ...twin("pond", "pond_life_status"), beside: true as const }, twin("pond-life", "pond_life_status")] }, dataDir, new Error("no archive in this test")));
    expect(on.map((m) => m.id)).toEqual(["pond-life"]);
    expect(broken.map((m) => [m.id, m.stage])).toEqual([["pond", "claims"]]);
  });

  it("refuses a tool the life archive's door names itself", () => {
    const { broken } = composeModules(readyModules({ on: [twin("calendar", "calendar_day")] }, dataDir, new Error("no archive in this test")));
    expect(broken.map((m) => m.problem)).toEqual(["The module calendar claims the tool calendar_day, which the life archive itself holds"]);
  });
});
