// The archive's server as a process (main.ts), started on a made-up archive with the made-up module (server/fixtures/
// garden.ts) beside a made-up module for each way a module can break as it starts (compose.ts, running.ts): a hook that
// throws (events, services, routes, agents, edits, viewerSettings, work), services that fail as they are built, an
// editor for another's table, an editor that lacks add, delete and undo for a table of the captain's own rows, a tool
// badly named; and one whose work, begun once the server answers, calls its own route and fails a moment (200 ms)
// after it started. The server starts whatever they do: the archive is
// open, the garden runs, each broken one is said in the modules line at its start, naming its hook, its route is
// nowhere, its mount answers 503 saying why, and the page is told it is not on; the one whose work failed is still on,
// and its stopping is said.

import { spawn, type ChildProcess } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Archive } from "../archive/index.ts";
import { GARDEN_API, GARDEN_MOUNT, gardenInheritedEnv, installGarden } from "../fixtures/garden.ts";
import { GARDEN } from "../fixtures/garden/garden.ts";

const MAIN = fileURLToPath(new URL("../main.ts", import.meta.url));
const FAKE_CODEX = fileURLToPath(new URL("../fixtures/fake-codex.ts", import.meta.url));
const url = (path: string) => JSON.stringify(new URL(path, import.meta.url).href);

/** A made-up module.ts: a route at its own mount, and `hooks` (source text) besides. */
const moduleSource = (id: string, hooks: string) => `
import { archiveUrl, defineModule, defineTool, Effect, Layer, sendJson, serviceKey } from ${url("../../sdk/server.ts")};
import { GardenHarvest } from ${url("../fixtures/garden/services.ts")};
import { GARDEN_TAB } from ${url("../fixtures/garden/garden.ts")};
const boom = (what) => { throw new Error("a made-up " + what + " throws"); };
class Shed extends serviceKey<Shed, { readonly tools: number }>()("life-archive/MadeUpShed") {}
export default defineModule({
  id: ${JSON.stringify(id)},
  mounts: ["/made-up/${id}"],
  routes: () => (_req, res) => Effect.sync(() => sendJson(res, 200, { id: ${JSON.stringify(id)} })),
  ${hooks}
});
`;

/** Each made-up module that breaks as it starts, and the problem the log and its mount say. */
const BROKEN: Array<{ id: string; hooks: string; problem: string }> = [
  ...(["events", "services", "routes", "agents", "edits", "viewerSettings", "work"] as const).map((hook) => ({
    id: `${hook.toLowerCase()}-throws`,
    hooks: `${hook}: () => boom(${JSON.stringify(hook)}),`,
    problem: `its ${hook} failed as it started: a made-up ${hook} throws`,
  })),
  {
    id: "services-built",
    hooks: `services: () => Layer.effect(GardenHarvest, Effect.fail(new Error("a made-up harvest that fails as it is built"))),`,
    problem: "its services failed as they were built: a made-up harvest that fails as it is built",
  },
  { id: "editor-elsewhere", hooks: `edits: () => [{ table: "garden" }],`, problem: "its edits answered what the core cannot take: an editor for the garden table, which is not its own" },
  {
    id: "editor-half",
    hooks: `tabs: [{ ...GARDEN_TAB, spec: { ...GARDEN_TAB.spec, module: "editor-half", kind: "made-up-ledger", label: "Made-up ledger", edits: [{ key: "note", label: "Note", input: "note" }], own: { add: [], deletes: "every one" } } }],
  edits: () => [{ table: "made-up-ledger" }],`,
    problem: "its edits answered what the core cannot take: the made-up-ledger table takes rows of the captain's own, but its editor cannot add, delete and undo them",
  },
  {
    id: "tool-unsnaked",
    hooks: `agents: () => ({ about: "made up", tools: [defineTool({ name: "tool_unsnaked-Status", title: "t", description: "t", access: "facts", input: {}, run: () => Effect.succeed(null) })] }),`,
    problem: "its agents answered what the core cannot take: the tool tool_unsnaked-Status, whose name is not snake_case",
  },
];

/** The one that offers a service under one of the core's own keys: refused at its claims, so nothing of it answers, its mount included. */
const TAKES_THE_CORES = {
  id: "takes-the-cores",
  hooks: `services: () => Layer.succeed(class extends serviceKey()("life-archive/OpenArchive") {}, { archive: new Error("a made-up archive") }),`,
  problem: "The module takes-the-cores claims the service life-archive/OpenArchive, which the life archive itself holds",
};

/**
 * The one whose work fails a moment after it started: it stays on. As it starts, its work calls its own route, as
 * what a module's work starts may (the Photos app the photos' load opens), and says what it was answered. It offers a
 * service of its own beside the garden's, as two running modules may.
 */
const LATE = {
  id: "work-late",
  hooks: `services: () => Layer.succeed(Shed, { tools: 2 }),
  work: () => Effect.promise(() => fetch(archiveUrl() + "/made-up/work-late").then((res) => res.status, () => 0)).pipe(
    Effect.flatMap((status) => Effect.sync(() => console.log("[made-up] work-late's work called its own route: " + status))),
    Effect.andThen(Effect.sleep("200 millis")),
    Effect.andThen(Effect.fail(new Error("a made-up work that fails late"))),
  ),`,
};

let root: string;
let server: ChildProcess | null = null;
let log = "";
let port: number;

/** Resolves once `check` holds, looking every 50 ms for up to 30 s. */
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 600; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${what}; the server's log:\n${log}`);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-broken-start-"));
  const dataDir = join(root, "data");
  await mkdir(dataDir);
  (await Archive.open(dataDir)).close();
  const modules = join(root, "modules");
  await installGarden(modules);
  for (const { id, hooks } of [...BROKEN, TAKES_THE_CORES, LATE]) {
    await mkdir(join(modules, id), { recursive: true });
    // Saying no mark, each is on, as a private module is.
    await writeFile(join(modules, id, "package.json"), JSON.stringify({ name: `made-up-${id}`, private: true, lifeArchive: true }));
    await writeFile(join(modules, id, "module.ts"), moduleSource(id, hooks));
  }
  // `codex` on the server's PATH is the stand-in (fixtures/fake-codex.ts), as main.test.ts has it.
  await mkdir(join(root, "bin"));
  await mkdir(join(root, "codex"));
  await writeFile(join(root, "bin", "codex"), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_CODEX}" "${join(root, "codex")}" "$@"\n`);
  await chmod(join(root, "bin", "codex"), 0o755);
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  port = (probe.address() as AddressInfo).port;
  await new Promise((resolve) => probe.close(resolve));
  server = spawn(process.execPath, ["--no-warnings", MAIN], {
    env: { ...process.env, LIFE_ARCHIVE_DATA: dataDir, LIFE_ARCHIVE_URL: `http://127.0.0.1:${port}`, PATH: `${join(root, "bin")}:${process.env.PATH}`, ...gardenInheritedEnv(modules) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout!.on("data", (chunk) => (log += chunk));
  server.stderr!.on("data", (chunk) => (log += chunk));
  await until(() => log.includes("The archive's server running at"), "the server to start");
}, 60_000);

afterAll(async () => {
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server!.once("exit", resolve));
    server.kill("SIGTERM");
    await exited;
  }
  await rm(root, { recursive: true, force: true });
});

const get = async (path: string) => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

describe("the archive's server with modules that break as they start", { timeout: 60_000 }, () => {
  it("starts, the archive open and the garden running, and says each broken module at its start, naming its hook", async () => {
    expect(log).not.toContain("is not available");
    expect(log).not.toContain("could not start");
    const line = log.split("\n").find((l) => l.startsWith("Modules "))!;
    expect(line.startsWith(`Modules on: garden, ${LATE.id}; broken: `)).toBe(true);
    for (const { id, problem } of BROKEN) expect(line).toContain(`${id}, at its start (${problem})`);
    expect(await get(GARDEN_API)).toEqual({ status: 200, body: { waterings: 0 } });
    expect((await get(GARDEN_MOUNT)).status).toBe(200);
    // The archive's own routes answer: it is open.
    expect((await get("/life-archive/api/sources")).status).toBe(200);
  });

  it.each(BROKEN)("leaves nothing of $id running: its route is nowhere, its mount answers 503 saying why, and the page is told it is off", async ({ id, problem }) => {
    expect(await get(`/life-archive/api/m/${id}`)).toEqual({ status: 404, body: { error: `no module ${id} answers here` } });
    expect(await get(`/made-up/${id}`)).toEqual({ status: 503, body: { error: `${id} is not available: ${problem}` } });
    const settings = (await get("/life-archive/api/settings")).body as { modules: Record<string, boolean>; moduleSettings: Record<string, unknown> };
    expect(settings.modules[id]).toBe(false);
    expect(settings.moduleSettings).not.toHaveProperty(id);
  });

  it("refuses a module that offers a service under one of the core's own keys, at its claims: the core's stays, and its mount answers nothing", async () => {
    const line = log.split("\n").find((l) => l.startsWith("Modules "))!;
    expect(line).toContain(`${TAKES_THE_CORES.id}, at what it claims (${TAKES_THE_CORES.problem})`);
    // The archive is the core's own still: its routes answer.
    expect((await get("/life-archive/api/sources")).status).toBe(200);
    expect((await get(`/life-archive/api/m/${TAKES_THE_CORES.id}`)).status).toBe(404);
    expect((await get(`/made-up/${TAKES_THE_CORES.id}`)).status).toBe(404);
    expect(((await get("/life-archive/api/settings")).body as { modules: Record<string, boolean> }).modules[TAKES_THE_CORES.id]).toBe(false);
  });

  it("tells the page the order the running modules' claims were granted in", async () => {
    expect(((await get("/life-archive/api/settings")).body as { claimOrder: string[] }).claimOrder).toEqual([GARDEN, LATE.id]);
  });

  it("begins the modules' work only once the server answers, so what it starts can call back at the module's routes", async () => {
    await until(() => log.includes("[made-up] work-late's work called its own route: "), "the late work to call its route");
    expect(log).toContain("[made-up] work-late's work called its own route: 200");
  });

  it("keeps a module on whose work fails a moment after it started, and says its work stopped", async () => {
    await until(() => log.includes(`[modules] the ${LATE.id} module's work stopped`), "the late work to stop");
    expect(log).toContain(`[modules] the ${LATE.id} module's work stopped: it failed: a made-up work that fails late; the module stays on, and its work runs again when the server restarts`);
    expect(await get(`/made-up/${LATE.id}`)).toEqual({ status: 200, body: { id: LATE.id } });
    expect(((await get("/life-archive/api/settings")).body as { modules: Record<string, boolean> }).modules[LATE.id]).toBe(true);
  });

  it("stops cleanly", async () => {
    const exited = new Promise<number | null>((resolve) => server!.once("exit", resolve));
    server!.kill("SIGTERM");
    expect(await exited).toBe(0);
  });
});
