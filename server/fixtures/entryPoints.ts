// The archive's entry points, for the test that each stops on a settings file it cannot use: the core's
// (server/onSettings.test.ts) and the modules' and the shipped set's (shipped/server/onSettings.test.ts). What package.json's scripts run (the core's own files and the shipped set's: no script runs a module's, tools/checks/coreNames.ts), a
// folder's connectors, and an entry point run on such a file in a made-up folder, with no PATH, so one that failed to
// stop could reach nothing. A list here that finds nothing throws, naming what it looked for: the core's connectors went
// to the modules once, and its test then passed on an empty folder; the next such move is said, not passed over.

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../dataHome.ts";

/** `list`, which is expected to hold something: an empty one throws, naming `what`, so a test reading it never passes on nothing. */
export function someOf<T>(list: readonly T[], what: string): T[] {
  if (list.length === 0) throw new Error(`found no ${what}: a test of them would pass on nothing (have they moved?)`);
  return [...list];
}

/** Each file package.json's scripts run with node, from the repository's root, once each. */
export function scriptFiles(): string[] {
  const scripts = Object.values((JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts);
  return someOf([...new Set(scripts.flatMap((script) => [...script.matchAll(/\bnode\b.*?((?:server|tools|shipped)\/\S+\.ts)/g)].map((match) => match[1]!)))], "files package.json's scripts run");
}

/** The connectors in `dir` (from the repository's root), a folder of connectors: each folder's main.ts, where it has one, and at least one. */
export const connectorsIn = (dir: string): string[] =>
  someOf(
    readdirSync(join(REPO, dir), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${dir}/${entry.name}/main.ts`)
      .filter((file) => existsSync(join(REPO, file))),
    `connectors in ${dir} (each a folder with a main.ts)`,
  );

/** Runs the entry point `file` (from the repository's root) in `folder` on the settings file `settings`, asking for no command it has unless `args` say one, with `env` beside its own environment. */
export const runOnSettings = (file: string, folder: string, settings: string, args = ["no-such-command"], env: NodeJS.ProcessEnv = {}): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, ["--no-warnings", join(REPO, file), ...args], {
    cwd: folder,
    encoding: "utf8",
    input: "",
    timeout: 25_000,
    env: { LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_SETTINGS: settings, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, ...env },
  });
