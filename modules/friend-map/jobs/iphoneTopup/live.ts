// How a top-up's backup is going while it runs (round.ts): iphone-topup/running.json in the archive's folder, beside
// last.json, kept from the moment the backup starts until the run ends, for `iphone-topup status` and whatever else
// reads how far a run is (the first mate, a panel). It holds when the backup began, whether it is the whole phone, its
// stage, the last overall percent idevicebackup2 printed, and when idevicebackup2 last wrote a new line and when the
// backup's folder last changed: counts and times only, never a file's name or a line's words.
//
// The stage is read from idevicebackup2 1.4.0's own lines (tools/idevicebackup2.c): "Receiving files" and the bar with
// sizes while the phone sends files; "Moving N files", "Removing N files" and "Copying ..." while the phone has them
// filed into the backup; "Received N files from device." once the phone is done. Its overall bar, "[===] 45% Finished",
// is the phone's own count of the whole backup; the bar with sizes is only the batch of files on its way.

import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { durationText, isAlive } from "life-archive/sdk/server.ts";

export const RUNNING_FILE = "running.json";

export const STAGES = ["waiting for the phone", "receiving", "filing", "finishing", "importing"] as const;
export type Stage = (typeof STAGES)[number];

export interface Running {
  /** The run's process, so a file left by one that was killed reads as such. */
  pid: number;
  began: string;
  /** A whole-phone backup (the folder's last did not finish, or the phone counts none): hours, not minutes. */
  whole: boolean;
  stage: Stage;
  /** The last overall percent idevicebackup2 printed; null before its first. */
  percent: number | null;
  /** When idevicebackup2 last wrote a line unlike the one before. */
  lineAt: string | null;
  /** When the backup's folder last changed (round.ts's folderMark). */
  folderAt: string | null;
}

const OVERALL = /^\[[= ]*\] +(\d+)% Finished$/;
const RECEIVING = /^Receiving files$|^\[[= >]*\] +\d+% \(/;
const FILING = /^(?:Moving|Removing) \d+ files?$|^Copying '/;
const RECEIVED = /^Received \d+ files from device\.$/;

/** The stage a line of idevicebackup2's says the backup is at; null for one that says none. */
export function stageOfLine(line: string): Stage | null {
  if (RECEIVED.test(line)) return "finishing";
  if (FILING.test(line)) return "filing";
  if (RECEIVING.test(line)) return "receiving";
  return null;
}

/** The overall percent on idevicebackup2's overall bar; null for any other line. */
export const overallPercent = (line: string): number | null => (line.match(OVERALL) ? Number(line.match(OVERALL)![1]) : null);

/** The run's file, kept as it goes: what moved is written at once, a newer time of a line or of the folder at `flush`. */
export interface LiveKeeper {
  line(line: string): void;
  folderChanged(): void;
  stage(stage: Stage): void;
  /** Writes the file when a time moved since it was last written. */
  flush(): void;
  remove(): void;
}

/** Keeps `folder`'s (the state folder's) running.json from now, for a backup begun now. */
export function liveKeeper(folder: string, whole: boolean, now: () => number): LiveKeeper {
  const file = join(folder, RUNNING_FILE);
  const at = () => new Date(now()).toISOString();
  const state: Running = { pid: process.pid, began: at(), whole, stage: "waiting for the phone", percent: null, lineAt: null, folderAt: null };
  let last: string | null = null;
  let unwritten = false;
  const write = () => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${file}.new`, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(`${file}.new`, file);
    unwritten = false;
  };
  write();
  return {
    line(line) {
      if (line === last) return;
      last = line;
      state.lineAt = at();
      unwritten = true;
      const stage = stageOfLine(line);
      const percent = overallPercent(line);
      const moved = (stage !== null && stage !== state.stage) || (percent !== null && percent !== state.percent);
      if (stage !== null) state.stage = stage;
      if (percent !== null) state.percent = percent;
      if (moved) write();
    },
    folderChanged() {
      state.folderAt = at();
      unwritten = true;
    },
    stage(stage) {
      state.stage = stage;
      write();
    },
    flush() {
      if (unwritten) write();
    },
    remove() {
      rmSync(file, { force: true });
    },
  };
}

/** `folder`'s (the state folder's) running.json as it was last kept; null when no backup is going (or it cannot be read). */
export async function running(folder: string): Promise<Running | null> {
  return readFile(join(folder, RUNNING_FILE), "utf8").then((text) => JSON.parse(text) as Running).catch(() => null);
}

/** What `iphone-topup status` says of it: the run going, or one left by a process that is gone. */
export function runningText(state: Running, now: number, alive: (pid: number) => boolean = isAlive): string {
  const ago = (iso: string) => durationText(Math.max(0, Math.round((now - Date.parse(iso)) / 1000)));
  const phone = state.whole ? "the whole iPhone" : "the iPhone";
  const at = `${state.stage}${state.percent === null ? "" : `, ${state.percent}% overall`}`;
  const line = state.lineAt === null ? "idevicebackup2 has written nothing yet" : `idevicebackup2 last wrote a new line ${ago(state.lineAt)} ago`;
  const folder = state.folderAt === null ? "the backup folder has not changed since it began" : `the backup folder last changed ${ago(state.folderAt)} ago`;
  if (!alive(state.pid)) return `iphone-topup stopped: the backup of ${phone} begun ${state.began} ended with its process gone, while ${at}; ${line}, and ${folder}`;
  return `iphone-topup going: backing up ${phone}: ${at}, begun ${state.began} (${ago(state.began)} ago); ${line}, and ${folder}`;
}
