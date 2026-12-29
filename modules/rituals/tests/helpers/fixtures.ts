// Made-up fixtures by default; RITUAL_FIXTURE_DIR can point at a local evidence folder instead.
import { Effect } from "effect";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sha } from "../../src/encoding.ts";

/** Rituals' own folder: the module, modules/rituals/ of the life archive checkout, with bin/, src/ and tests/. */
export const REPO = path.resolve(import.meta.dirname, "..", "..");
/** Node's own resolution, from the module's own folder: where its code finds each package. */
const fromModule = createRequire(path.join(REPO, "package.json"));

/**
 * The folder Node finds package `name` in from the module's own code: in the module's own node_modules when it is
 * installed by itself, at the life archive's root when npm's workspaces lifted it there or the core provides it, the
 * first of Node's own lookup paths that holds it.
 */
export function packageFolder(name: string): string | null {
  for (const dir of fromModule.resolve.paths(name) ?? []) {
    const at = path.join(dir, name);
    if (fs.existsSync(path.join(at, "package.json"))) return fs.realpathSync(at);
  }
  return null;
}

/**
 * The packages a copy of the module's sources needs beside it: each its package.json lists, and each peer one of
 * those asks for that is installed where the module's code finds it (effect, the core's). A peer installed nowhere
 * (redis, of a part of @effect/platform-node the sources never load) is none.
 */
const SOURCE_PACKAGES: readonly string[] = (() => {
  const listed = Object.keys((JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")) as { dependencies?: Record<string, string> }).dependencies ?? {});
  const peers = listed.flatMap((name) => {
    const folder = packageFolder(name);
    if (folder === null) throw new Error(`${name}, which rituals' package.json lists, is installed nowhere its code would find it: install the module's packages.`);
    return Object.keys((JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")) as { peerDependencies?: Record<string, string> }).peerDependencies ?? {});
  });
  return [...new Set([...listed, ...peers.filter((name) => packageFolder(name) !== null)])].sort();
})();

/**
 * Gives a throwaway installation at `root` (a copy of the module's sources outside the module's folder) a
 * node_modules of its own, holding a link to each package its sources need, at the folder Node finds it in from the
 * module's own code: true whether the packages were lifted to the life archive's root or installed in the module's
 * own folder.
 */
export function lendPackages(root: string): void {
  for (const name of SOURCE_PACKAGES) {
    const at = path.join(root, "node_modules", name);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(packageFolder(name)!, at);
  }
}
export const FIXTURES = process.env.RITUAL_FIXTURE_DIR ?? path.join(REPO, "tests", "fixtures");

const readJson = (name: string): any => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
/** The made-up source import: its habits (the list the tests' stores keep), days, workouts and evidence. */
export const BUNDLE: any = readJson("import-bundle.json");

/** The made-up habits every test store keeps (the bundle's list): two ticks, a yoga some days are not asked, a time held, the journal habit, and one due by midnight from 2026-11-09. */
export const TEST_HABITS: ReadonlyArray<Record<string, unknown>> = BUNDLE.habits;

/** Requests adding TEST_HABITS to a new store, for a test that does not import the bundle. */
export const habitRequests = (prefix = "test-habit"): Array<Record<string, unknown>> =>
  TEST_HABITS.map((record) => ({ op: "habit_add", record, request_id: `${prefix}:${record.id as string}`, source_text: "Made-up test habit." }));
export const PENDING: any = readJson("pending-diary-2026-09-30.json");

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A fresh temporary directory, removed when the test's scope closes. */
export const tempDirectory = Effect.acquireRelease(
  Effect.sync(() => fs.mkdtempSync(path.join(os.tmpdir(), "ritual-test-"))),
  (dir) => Effect.sync(() => fs.rmSync(dir, { recursive: true, force: true })),
);

export const fileSha = (file: string): string => sha(fs.readFileSync(file));

export const listFiles = (folder: string, suffix: string): Array<string> =>
  fs.existsSync(folder) ? fs.readdirSync(folder).filter((name) => name.endsWith(suffix)) : [];

export const mode = (file: string): number => fs.statSync(file).mode & 0o777;

/** Runs bin/<name> of a throwaway installation with `env` alone, through its shell wrapper, which chooses the Node and sets umask 077. */
export const runBin = (root: string, name: string, args: ReadonlyArray<string>, env: NodeJS.ProcessEnv, input?: string): SpawnSyncReturns<string> =>
  spawnSync("/bin/sh", [path.join(root, "bin", name), ...args], { env, input, encoding: "utf8" });

/** Inspect a SQLite file directly (read-only), the way the Python tests opened backups. */
export const inspect = <A>(file: string, use: (db: DatabaseSync) => A): A => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return use(db);
  } finally {
    db.close();
  }
};

/** Run SQL scripts against a new SQLite file, for building old-schema stores. */
export const withDatabase = (file: string, use: (db: DatabaseSync) => void): void => {
  const db = new DatabaseSync(file);
  try {
    use(db);
  } finally {
    db.close();
  }
};

/** The one-line error text, whatever kind of failure it is. */
export const messageOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : String(error);

/**
 * An `events` list saying the time of each habit is unknown. A ritual_put that ticks a habit must carry its event, so
 * a fixture that only needs the tick says so this way.
 */
export const untimed = (...habits: ReadonlyArray<string>): Array<{ habit: string; done_at: null; basis: "unknown" }> =>
  habits.map((habit) => ({ habit, done_at: null, basis: "unknown" }));
