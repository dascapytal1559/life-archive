// The archive's server as a process (main.ts), asked to start without modules (server/manager/coreOnly.ts's marker in
// the archive's folder), on a made-up archive whose calendar is not built yet, with old backups the prune would delete,
// a settings.json the server would write back (a section at the place it has moved from), a made-up module that says
// it was imported, and one that ends the process as it is imported. With the marker it starts: neither module is imported, nothing of the
// archive's is written (the settings' bytes, the backups, no module's rows marked built), no Codex and no connector runs,
// and the log, the page's settings, the Modules page's answer and the agents' start_here each say it was started
// without modules, every module switched on installed and not loaded, one switched off off. Without the marker the same archive is the restart loop the
// marker is for: the server writes the settings back, imports the first module and is ended by the second. (The old
// backup is one the prune would delete, as a dry run of it says.)

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pruneBackups } from "./archive/backups.ts";
import { Archive } from "./archive/index.ts";
import { CALENDAR_FILE } from "./calendar/db.ts";
import { gardenEnv } from "./fixtures/garden.ts";
import { CORE_ONLY_FILE } from "./manager/coreOnly.ts";
import { MCP_PATH } from "./mcp/http.ts";
import { McpKeys } from "./mcp/keys.ts";
import { TIME_ZONE } from "../src/time.ts";
import type { ModulesAnswer } from "../viewer/modulesWire.ts";
import type { PageSettings } from "../viewer/wire.ts";

const MAIN = fileURLToPath(new URL("./main.ts", import.meta.url));
const FAKE_CODEX = fileURLToPath(new URL("./fixtures/fake-codex.ts", import.meta.url));
const SDK = JSON.stringify(new URL("../sdk/server.ts", import.meta.url).href);

/** The module that says it was imported (it is first by id, so a start that imports modules reaches it first). */
const TRIPWIRE = "pond";
/** The module that ends the process as it is imported. */
const ENDER = "shed";
/** A ready module settings.json switches off, which ends the process too, were it ever imported, and which a start with modules would offer to add. */
const DORMANT = "orchard";
/** The made-up archive's settings.json, in the zone its core is made in here: without it the server would take the machine's, and refuse the core. */
const SETTINGS = `{"timeZone":"${TIME_ZONE}","pages":"all","modules":{"${DORMANT}":false}}\n`;
/** A backup two days old and more, which the prune deletes. */
const OLD_BACKUP = "2020-01-01T000000-made-up.sqlite";
const NOTE = { since: "2026-11-19T08:00:00.000Z", why: "shed ends the server as it starts" };

let root: string;
let dataDir: string;
let modules: string;
let key: string;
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

/** `env` without LIFE_ARCHIVE_SETTINGS, which the tests set (vitest.config.ts) and which would stand in for the archive's settings.json. */
const withoutSettingsFile = ({ LIFE_ARCHIVE_SETTINGS: _, ...env }: NodeJS.ProcessEnv): NodeJS.ProcessEnv => env;

/** Starts the server on the made-up archive, the stand-in for Codex on its PATH; resolves with how it exited. */
function start(): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  log = "";
  server = spawn(process.execPath, ["--no-warnings", MAIN], {
    // Its settings are the made-up archive's own settings.json, never the tests' made-up file the environment names.
    env: { ...withoutSettingsFile(process.env), LIFE_ARCHIVE_DATA: dataDir, LIFE_ARCHIVE_URL: `http://127.0.0.1:${port}`, PATH: `${join(root, "bin")}:${process.env.PATH}`, ...gardenEnv(modules) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout!.on("data", (chunk) => (log += chunk));
  server.stderr!.on("data", (chunk) => (log += chunk));
  return new Promise((resolve) => server!.once("exit", (code, signal) => resolve({ code, signal })));
}

const get = async <T>(path: string): Promise<{ status: number; body: T }> => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  return { status: res.status, body: (await res.json()) as T };
};

/** Whether the calendar says any module's rows were built (calendar/push.ts's built marks), read without writing. */
function calendarBuilt(): boolean {
  const db = new DatabaseSync(join(dataDir, CALENDAR_FILE), { readOnly: true });
  try {
    return db.prepare("SELECT 1 FROM meta WHERE key LIKE 'built%'").get() !== undefined;
  } finally {
    db.close();
  }
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-core-only-"));
  dataDir = join(root, "data");
  await mkdir(dataDir);
  // The core made, an agent's key in it; then the calendar taken away, so the start would build a new one.
  const archive = await Archive.open(dataDir);
  key = new McpKeys(archive.coreDb).add("tester", [], Date.now());
  archive.close();
  await rm(join(dataDir, CALENDAR_FILE));
  await writeFile(join(dataDir, "settings.json"), SETTINGS);
  await mkdir(join(dataDir, "backups"));
  await writeFile(join(dataDir, "backups", OLD_BACKUP), "made up");
  modules = join(root, "modules");
  for (const [id, body] of [
    [TRIPWIRE, `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(root, "imported"))}, "${TRIPWIRE}");\n`],
    [ENDER, "process.exit(7);\n"],
    [DORMANT, "process.exit(9);\n"],
  ] as const) {
    await mkdir(join(modules, id), { recursive: true });
    const lifeArchive = id === DORMANT ? { mark: "ready", name: "Orchard", tracks: "What the orchard bears.", suggestWhen: ["keep an orchard"], needs: [] } : true;
    await writeFile(join(modules, id, "package.json"), JSON.stringify({ name: `made-up-${id}`, private: true, lifeArchive }));
    await writeFile(join(modules, id, "module.ts"), `${body}import { defineModule } from ${SDK};\nexport default defineModule({ id: ${JSON.stringify(id)} });\n`);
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
}, 60_000);

afterAll(async () => {
  if (server && server.exitCode === null && server.signalCode === null) server.kill("SIGKILL");
  await rm(root, { recursive: true, force: true });
});

describe("the archive's server asked to start without modules", { timeout: 90_000 }, () => {
  it("starts with none loaded, writes nothing of its own, and says so in its log, to the page, to the Modules page and at the agents' door", async () => {
    await writeFile(join(dataDir, CORE_ONLY_FILE), JSON.stringify(NOTE));
    const exited = start();
    await until(() => log.includes("The archive's server running at"), "the server to start");

    // Neither module was imported: the one that ends the process did not, and the tripwire was not touched.
    expect(existsSync(join(root, "imported"))).toBe(false);
    const line = log.split("\n").find((l) => l.startsWith("Modules "));
    expect(line).toBe(
      `Modules none loaded: the server was started without modules (${join(dataDir, CORE_ONLY_FILE)}), since ${NOTE.since}, because: ${NOTE.why}; ${TRIPWIRE}, ${ENDER} switched on and not loaded, and nothing written as it started. npm run modules -- core-only off, then a restart, loads them again.`,
    );
    expect(log).not.toContain("Building the calendar");
    expect(log).not.toContain("is not available");
    // No Codex and no connector: the server runs no process of its own.
    expect(spawnSync("pgrep", ["-P", String(server!.pid)]).stdout.toString().trim()).toBe("");

    const settings = await get<PageSettings>("/life-archive/api/settings");
    expect(settings.status).toBe(200);
    expect(settings.body.modules).toEqual({ [TRIPWIRE]: false, [ENDER]: false, [DORMANT]: false });
    expect(settings.body.moduleSettings).toEqual({});
    expect(settings.body.coreOnly).toEqual(NOTE);

    const list = await get<ModulesAnswer>("/life-archive/api/modules");
    expect(list.status).toBe(200);
    expect(list.body.coreOnly).toMatchObject(NOTE);
    expect(Object.fromEntries(list.body.modules.map((m) => [m.id, m.state]))).toEqual({ [TRIPWIRE]: "not-loaded", [ENDER]: "not-loaded", [DORMANT]: "off" });

    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}${MCP_PATH}`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    const guide = ((await client.callTool({ name: "start_here", arguments: {} })).content as Array<{ text: string }>).map((c) => c.text).join("\n");
    await client.close();
    expect(guide).toContain("## Started without modules");
    expect(guide).toContain(`since ${NOTE.since}, because: ${NOTE.why}. Every module switched on here is installed and not loaded, so nothing of any is offered: \`${TRIPWIRE}\`, \`${ENDER}\`.`);
    expect(guide).not.toContain("## What could be added");
    expect(guide).not.toContain("## What could not be loaded");
    expect(guide).toContain(`Switched off here, so not offered: ${DORMANT}.`);

    server!.kill("SIGTERM");
    expect(await exited).toEqual({ code: 0, signal: null });
    // Nothing of the archive's was written: the settings as they were, the old backup kept, no module's rows marked built.
    expect(readFileSync(join(dataDir, "settings.json"), "utf8")).toBe(SETTINGS);
    expect(readdirSync(join(dataDir, "backups"))).toEqual([OLD_BACKUP]);
    expect(await pruneBackups(join(dataDir, "backups"), { dryRun: true })).toEqual([OLD_BACKUP]);
    expect(calendarBuilt()).toBe(false);
  });

  it("without the marker, is the loop it is the way out of: it imports the modules, and the one at fault ends it", async () => {
    await rm(join(dataDir, CORE_ONLY_FILE));
    expect(await start()).toEqual({ code: 7, signal: null });
    expect(readFileSync(join(root, "imported"), "utf8")).toBe(TRIPWIRE);
    expect(log).not.toContain("The archive's server running at");
  });
});
