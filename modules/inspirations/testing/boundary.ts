// The rig the inspirations' boundary is shown on (server/boundary.test.ts, and beside every module this repository
// ships, shipped/modules/inspirations/server/boundary.test.ts): a made-up archive's folder built by the testing data's
// builder, the archive's own processes run over it (its server, check-data, the CLI, each by the file the SDK names), each watched by the core's
// sqlite watch (sdk/testing.ts's SQLITE_WATCH_PRELOAD), which logs every statement prepared outside the module's code
// that reads or writes an inspiration table (in any database: the core's core.sqlite keeps its old copy) or any table
// of the module's own database; and what the module holds, to show it left as it was. Never the real archive: the
// folder is a temporary one of the rig's own, removed by `close`.

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { REPO } from "life-archive/sdk/server.ts";
import { FAKE_CODEX, SERVER_COMMAND, SQLITE_WATCH_PRELOAD as WATCH, TESTING_DATA_COMMAND, type WatchedCrossing, type WatchOrder } from "life-archive/sdk/testing.ts";
import { API_BASE } from "life-archive/sdk/wire.ts";
import { INSPIRATIONS_DB } from "../server/db.ts";

/** The module's own folder: a statement prepared by its code is the module's, and not logged. */
export const OWN = fileURLToPath(new URL("../", import.meta.url));
/** The testing settings, which vitest's config names for every test. */
export const TESTING_SETTINGS = (): string => process.env.LIFE_ARCHIVE_SETTINGS!;

/** A page's read the server was asked, and how it answered. */
export interface Answer {
  readonly path: string;
  readonly status: number;
}

/** A made-up archive's folder with the watch over it, and the archive's processes to run on it. */
export interface BoundaryRig {
  /** The rig's own temporary folder, which holds the archive's folder and the watch's logs. */
  readonly root: string;
  /** The made-up archive's folder. */
  readonly dataDir: string;
  /** The settings with the module switched off by name. */
  readonly off: string;
  /** What the watch watches and where it logs: a test that wants a log of its own swaps it for a while. */
  order: WatchOrder;
  /** The environment of a watched process over the made-up folder, on the settings `settingsFile`. */
  watchedEnv(settingsFile: string, extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  /** Runs `script` (one of the archive's commands, by its file: the SDK's ARCHIVE_COMMAND or CHECK_DATA_COMMAND) with `args` to its end, watched. */
  runWatched(script: string, args: string[], settingsFile: string): { status: number | null; output: string };
  /** What the watch has logged so far, each as where it was, what and the first of the archive's frames that did it. */
  crossings(): string[];
  /** The module's database, every table's rows, and its kept files with their hashes: what it holds, however it is laid out on disk. */
  moduleHolds(): { schema: string[]; tables: Record<string, string[]>; files: string[] };
  /**
   * Starts the archive's server, watched, on `settingsFile`; once it answers, asks it every table's reads and `others`
   * (each a path from the server's root); then stops it with SIGTERM.
   */
  serveAndAsk(settingsFile: string, others: readonly string[]): Promise<{ answers: Answer[]; log: string }>;
  /** Removes the rig's folder. */
  close(): Promise<void>;
}

/** The core's own pages' reads, as the viewer asks for them: the calendar, the sources and the settings. */
export function coreReads(): string[] {
  const today = new Date().toISOString().slice(0, 10);
  return [`${API_BASE}/calendar/days?from=2020-01-01&to=${today}`, `${API_BASE}/sources`, `${API_BASE}/settings`];
}

/** A port nothing listens on. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** The tables' reads the server answers (every table's rows, facets, chart and first row), and `others`. */
async function askEverything(base: string, others: readonly string[]): Promise<Answer[]> {
  const get = async (path: string) => ({ path, status: (await fetch(`${base}${path}`)).status });
  const { kinds } = (await (await fetch(`${base}${API_BASE}/kinds`)).json()) as { kinds: Array<{ kind: string }> };
  const asked = await Promise.all(kinds.flatMap(({ kind }) => ["rows", "facets", "volume"].map((what) => get(`${API_BASE}/${kind}/${what}`))));
  for (const { kind } of kinds) {
    const { rows } = (await (await fetch(`${base}${API_BASE}/${kind}/rows?limit=1`)).json()) as { rows: Array<{ id: string }> };
    if (rows[0]) asked.push(await get(`${API_BASE}/${kind}/row?id=${encodeURIComponent(rows[0].id)}`));
  }
  return [...asked, ...(await Promise.all(others.map(get)))];
}

/** Builds the testing data in a folder of the rig's own, with a broken stand-in for `codex` on the processes' PATH. */
export async function boundaryRig(): Promise<BoundaryRig> {
  const root = await mkdtemp(join(tmpdir(), "life-archive-inspirations-boundary-"));
  const dataDir = join(root, "data");
  const built = spawnSync(process.execPath, ["--no-warnings", TESTING_DATA_COMMAND, dataDir], { encoding: "utf8" });
  if (built.status !== 0) {
    await rm(root, { recursive: true, force: true });
    throw new Error(`the testing data's build failed:\n${built.stdout}${built.stderr}`);
  }
  const off = join(root, "settings-off.json");
  await writeFile(off, JSON.stringify({ ...JSON.parse(readFileSync(TESTING_SETTINGS(), "utf8")), modules: { inspirations: false } }));
  // `codex` on the servers' PATH is the stand-in, broken: no model answers, so the module's AI tags wait.
  await mkdir(join(root, "bin"));
  await mkdir(join(root, "codex"));
  await writeFile(join(root, "codex", "broken"), "");
  await writeFile(join(root, "bin", "codex"), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_CODEX}" "${join(root, "codex")}" "$@"\n`);
  await chmod(join(root, "bin", "codex"), 0o755);

  const rig: BoundaryRig = {
    root,
    dataDir,
    off,
    order: { log: join(root, "crossings.jsonl"), tables: "^inspiration(_|$)", file: INSPIRATIONS_DB, owner: OWN },
    watchedEnv: (settingsFile, extra = {}) => ({
      ...process.env, LIFE_ARCHIVE_DATA: dataDir, LIFE_ARCHIVE_SETTINGS: settingsFile, SQLITE_WATCH: JSON.stringify(rig.order), PATH: `${join(root, "bin")}:${process.env.PATH}`, ...extra,
    }),
    runWatched(script, args, settingsFile) {
      const run = spawnSync(process.execPath, ["--no-warnings", "--import", WATCH, script, ...args], { env: rig.watchedEnv(settingsFile), encoding: "utf8" });
      return { status: run.status, output: `${run.stdout}${run.stderr}` };
    },
    crossings() {
      if (!existsSync(rig.order.log)) return [];
      return readFileSync(rig.order.log, "utf8").trim().split("\n").filter(Boolean).map((line) => {
        const crossing = JSON.parse(line) as WatchedCrossing;
        // The core's frames are those under the checkout (the SDK's REPO), wherever the module is kept.
        const frame = crossing.stack.split("\n").find((at) => at.includes(REPO) && !at.includes("sqliteWatched.ts"))?.trim() ?? "(no frame of the archive's)";
        return `${crossing.action} ${crossing.table} in ${crossing.database}: ${frame}`;
      });
    },
    moduleHolds() {
      const folder = join(dataDir, "modules", "inspirations");
      const db = new DatabaseSync(join(folder, INSPIRATIONS_DB), { readOnly: true });
      try {
        const schema = (db.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name").all() as Array<{ sql: string }>).map(({ sql }) => sql);
        const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>).map(({ name }) => name);
        const tables = Object.fromEntries(names.map((name) => [name, db.prepare(`SELECT * FROM "${name}"`).all().map((row) => JSON.stringify(row)).sort()]));
        const files = readdirSync(join(folder, "files"), { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => `${join(entry.parentPath, entry.name).slice(folder.length + 1)} ${createHash("sha256").update(readFileSync(join(entry.parentPath, entry.name))).digest("hex")}`)
          .sort();
        return { schema, tables, files };
      } finally {
        db.close();
      }
    },
    async serveAndAsk(settingsFile, others) {
      const port = await freePort();
      const base = `http://127.0.0.1:${port}`;
      let log = "";
      const server: ChildProcess = spawn(process.execPath, ["--no-warnings", "--import", WATCH, SERVER_COMMAND], {
        env: rig.watchedEnv(settingsFile, { LIFE_ARCHIVE_URL: base }),
        stdio: ["ignore", "pipe", "pipe"],
      });
      server.stdout!.on("data", (chunk) => (log += chunk));
      server.stderr!.on("data", (chunk) => (log += chunk));
      const exited = new Promise<number | null>((resolve) => server.once("exit", resolve));
      try {
        for (let i = 0; !log.includes("The archive's server running at"); i++) {
          if (i === 600 || server.exitCode !== null) throw new Error(`the server did not start; its log:\n${log}`);
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return { answers: await askEverything(base, others), log };
      } finally {
        server.kill("SIGTERM");
        await exited;
      }
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
  return rig;
}
