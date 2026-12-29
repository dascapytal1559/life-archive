// What the Eight Sleep routine keeps between its runs (docs/eight-sleep-routine.md): the export it is filing, the stop
// a failure put on it, what it told firstmate once, and what it has filed. One JSON file in the archive's folder,
// `modules/sleep/eight-sleep-routine/state.json`, written whole each time; the run's lock beside it.

import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { atomicWrite, isMissingFile } from "life-archive/sdk/server.ts";
import { SLEEP } from "../../wire.ts";

/** The routine's launchd agent's label; its launcher is named after it (the SDK's launcherPath). */
export const LAUNCHD_LABEL = "local.life-archive-eight-sleep";

/** The routine's folder in the archive's folder, which holds its state and lock. */
export const STATE_FOLDER = join("modules", SLEEP, "eight-sleep-routine");
export const STATE_FILE = "state.json";

/** An export that has come, its email (its number in the mail service, and its time) and the folder it goes in: kept before anything is saved, so a filing that failed or was cut short goes on from it. */
export interface Filing {
  mail: number;
  arrivedAt: string;
  folder: string;
}

/** A filing's failure that stopped the routine until someone looks (the `resume` command). */
export interface Halt {
  at: string;
  step: string;
  why: string;
}

/** An export the routine filed and imported. */
export interface Filed extends Filing {
  importedAt: string;
}

export interface RoutineState {
  filing: Filing | null;
  halt: Halt | null;
  /** Since when the mail could not be read, run after run, and whether firstmate was told, once. */
  searchFailing: { since: string; noted: boolean } | null;
  /** The connector's last good read (ms) that firstmate was told is too long ago, once. */
  staleNoted: number | null;
  filed: Filed[];
}

export const EMPTY_STATE: RoutineState = { filing: null, halt: null, searchFailing: null, staleNoted: null, filed: [] };

export const stateFile = (dataDir: string) => join(dataDir, STATE_FOLDER, STATE_FILE);

export async function readState(dataDir: string): Promise<RoutineState> {
  try {
    const kept = JSON.parse(await readFile(stateFile(dataDir), "utf8")) as Partial<RoutineState>;
    // Only what this version keeps: a file from when the routine also asked for exports holds those requests too.
    return Object.fromEntries(Object.entries(EMPTY_STATE).map(([key, empty]) => [key, kept[key as keyof RoutineState] ?? structuredClone(empty)])) as unknown as RoutineState;
  } catch (error) {
    if (isMissingFile(error)) return structuredClone(EMPTY_STATE);
    throw new Error(`the Eight Sleep routine's state (${stateFile(dataDir)}) cannot be read: ${(error as Error).message}`);
  }
}

export async function writeState(dataDir: string, state: RoutineState): Promise<void> {
  await mkdir(dirname(stateFile(dataDir)), { recursive: true, mode: 0o700 });
  await atomicWrite(stateFile(dataDir), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}
