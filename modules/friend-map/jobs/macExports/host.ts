// The export rounds on this Mac (docs/data.md's "Exports on this Mac"), as the collector (../cuaExports/round.ts) sees
// them: its RoundHost service, over the round's folder in the module's own folder of the archive's
// (modules/friend-map/mac-exports/), and the export browser's downloads (the SDK's exportBrowser):
//
//   read, write     a file of the round's folder: plan.json, settings.json, events.jsonl, PLAYBOOK.md
//   copyOut         a download of the export browser's, copied whole into the archive's folder
//   removeDownload  the export browser's copy, once the archive has the export
//   runs            the rounds started, from their records in runs/ (each a supervisor process of its own, runner.ts)
//   startRound      a new round: its supervisor started apart from this run (it outlives it), its record kept
//
// A plain native helper lifted once into the service (docs/effect.md, "Which side of the rule").

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Effect, Layer } from "effect";
import { atomicWrite, type ExportBrowser, moduleFolder, prepareExportBrowserStorage, RunFailed } from "life-archive/sdk/server.ts";
import { type ExportEvent, parseEvents } from "../cuaExports/plan.ts";
import { type AgentRun, readState, RoundHost, SHARED } from "../cuaExports/round.ts";
import { type DownloadPlace, downloadPlaces, findDownload } from "./downloads.ts";

/** The Mac's exports' launchd agent, and what the Mac's side keeps of its rounds, in the archive's folder, apart from the other hosts'. */
export const MAC_LABEL = "local.life-archive-mac-exports";
export const MAC_STATE = join("platform-exports", ".mac-exports.json");

/** The rounds' folder: the plan, settings, events and playbook, and runs/ (each round's record and log). */
export const roundFolder = (dataDir: string): string => join(moduleFolder(dataDir, "friend-map"), "mac-exports");

/** The job's command (../mac-exports.ts), by its full path, as the round's supervisor and bridge are started from it. */
export const SCRIPT = fileURLToPath(new URL("../mac-exports.ts", import.meta.url));

/** A round's record in runs/<id>.json: when it started, its supervisor's process, and once it ended, when and how. */
export interface RunRecord {
  readonly id: string;
  readonly at: string;
  readonly pid?: number;
  readonly ended?: string;
  /** The model's exit code; null when it was stopped (its time ran out, or a signal). */
  readonly exit?: number | null;
  /** Why it failed, when it did before or after the model ran: the browser, say. */
  readonly why?: string;
}

/** The longest a round's model may run before it is stopped: its stops wait 45 minutes each, and Messenger's download as long. */
export const ROUND_LIMIT_MS = 4 * 60 * 60 * 1000;

/** How long past its limit a round may take to begin and to end; and how long one may go without its supervisor's process in its record. */
const ROUND_MARGIN_MS = 30 * 60_000;
const START_MS = 60_000;

/** How long a round's record is kept once it ended: the collector looks at its five latest rounds. */
const KEEP_RUNS_DAYS = 30;

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/**
 * A record as the collector reads it: alive while its supervisor runs; failed when it ended badly or its supervisor
 * vanished unended. One older than any round lasts is over, whatever process has its pid now (the Mac may have
 * restarted), and one with no pid is only starting for a minute.
 */
export function agentRun(record: RunRecord, alive: (pid: number) => boolean = isAlive, now = Date.now()): AgentRun {
  if (record.ended) return { id: record.id, alive: false, failed: record.exit !== 0 || record.why !== undefined };
  const age = now - Date.parse(record.at);
  const running = record.pid === undefined ? age < START_MS : age < ROUND_LIMIT_MS + ROUND_MARGIN_MS && alive(record.pid);
  return { id: record.id, alive: running, failed: !running };
}

export async function readRuns(folder: string): Promise<RunRecord[]> {
  const runs = join(folder, "runs");
  if (!existsSync(runs)) return [];
  const records: RunRecord[] = [];
  for (const name of (await readdir(runs)).filter((one) => one.endsWith(".json")).sort()) {
    try {
      records.push(JSON.parse(await readFile(join(runs, name), "utf8")) as RunRecord);
    } catch {
      // a record cut short: none
    }
  }
  return records.sort((a, b) => a.at.localeCompare(b.at));
}

export async function writeRun(folder: string, record: RunRecord): Promise<void> {
  await mkdir(join(folder, "runs"), { recursive: true });
  await atomicWrite(join(folder, "runs", `${record.id}.json`), `${JSON.stringify(record, null, 2)}\n`);
}

/** Each round's record and log older than KEEP_RUNS_DAYS removed, one that never said it ended too. */
export async function pruneRuns(folder: string, now: number): Promise<void> {
  for (const record of await readRuns(folder)) {
    if (now - Date.parse(record.ended ?? record.at) < KEEP_RUNS_DAYS * 86_400_000) continue;
    await rm(join(folder, "runs", `${record.id}.json`), { force: true });
    await rm(join(folder, "runs", `${record.id}.log`), { force: true });
  }
}

/**
 * The events this Mac's rounds wrote, checked (plan.ts), for the site host's shadow of a platform this Mac makes; none
 * when the Mac's exports are not set up, or no round has written any.
 */
export async function macEvents(dataDir: string): Promise<ExportEvent[]> {
  const events = join(roundFolder(dataDir), SHARED.events);
  if (!(await readState(dataDir, MAC_STATE)).schedule || !existsSync(events)) return [];
  return parseEvents(await readFile(events, "utf8")).events;
}

/** A download's path where a round may see it (downloads.ts); its name checked again (plan.ts lets only an export's own through). */
function downloadPath(browser: ExportBrowser, places: readonly DownloadPlace[], name: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error(`refused a download named ${JSON.stringify(name)}`);
  prepareExportBrowserStorage(browser.folder);
  const path = findDownload(places, name);
  if (!path) throw new Error(`there is no download ${name}`);
  return path;
}

const failed = (what: string) => (error: unknown) => new RunFailed({ message: `${what}: ${error instanceof Error ? error.message : String(error)}` });

/**
 * The round's supervisor started apart from this process, which it outlives (`mac-exports.ts round <id>`), its output
 * into runs/<id>.log: its pid.
 */
export async function startSupervisor(dataDir: string, id: string): Promise<number> {
  const folder = roundFolder(dataDir);
  await mkdir(join(folder, "runs"), { recursive: true });
  const out = openSync(join(folder, "runs", `${id}.log`), "a");
  try {
    const child = spawn(process.execPath, ["--no-warnings", SCRIPT, "round", id, "--data", dataDir], { detached: true, stdio: ["ignore", out, out] });
    const pid = await new Promise<number>((done, fail) => {
      child.once("spawn", () => done(child.pid!));
      child.once("error", fail);
    });
    child.unref();
    return pid;
  } finally {
    closeSync(out);
  }
}

/** The Mac's rounds as the collector's RoundHost service: `start` starts a round's supervisor (startSupervisor, unless a test's). */
export const macLayer = (dataDir: string, browser: ExportBrowser, start: (id: string) => Promise<number> = (id) => startSupervisor(dataDir, id), places: readonly DownloadPlace[] = downloadPlaces(browser.downloads)) => {
  const folder = roundFolder(dataDir);
  return Layer.succeed(RoundHost, {
    folder: relative(dataDir, folder),
    read: (name: string) =>
      Effect.tryPromise({
        try: async () => (existsSync(join(folder, name)) ? await readFile(join(folder, name), "utf8") : null),
        catch: failed(`could not read ${name}`),
      }),
    write: (name: string, text: string) =>
      Effect.tryPromise({
        try: async () => {
          await mkdir(folder, { recursive: true });
          await atomicWrite(join(folder, name), text);
        },
        catch: failed(`could not write ${name}`),
      }),
    copyOut: (name: string, to: string) => Effect.tryPromise({ try: () => copyFile(downloadPath(browser, places, name), to), catch: failed(`could not copy ${name}`) }),
    removeDownload: (name: string) => Effect.tryPromise({ try: () => rm(downloadPath(browser, places, name), { force: true }), catch: failed(`could not remove ${name}`) }),
    runs: Effect.tryPromise({ try: async () => (await readRuns(folder)).map((record) => agentRun(record)), catch: failed("could not read the rounds") }),
    startRound: Effect.tryPromise({
      try: async () => {
        const id = `run-${randomBytes(4).toString("hex")}`;
        const at = new Date().toISOString();
        await writeRun(folder, { id, at });
        const pid = await start(id).catch(async (error: unknown) => {
          await writeRun(folder, { id, at, ended: new Date().toISOString(), exit: null, why: `its supervisor could not be started: ${error instanceof Error ? error.message : String(error)}` });
          throw error;
        });
        // The supervisor keeps its own record from here; one that already ended is left as it wrote it.
        const now = (await readRuns(folder)).find((record) => record.id === id);
        if (!now?.ended && now?.pid === undefined) await writeRun(folder, { id, at, pid });
        return id;
      },
      catch: failed("could not start the round"),
    }),
  });
};
