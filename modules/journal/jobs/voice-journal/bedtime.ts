// The bedtime request (docs/features.md's "Voice journals, transcribed overnight"): how the captain's bedtime routine
// asks the launchd agent for the bedtime pass, the one that takes every recording still waiting, the day's among them
// (arrival.ts says what each pass takes). launchd starts the agent's command with the same arguments however it is
// started (06:00, a change to Voice Memos' folder, `launchctl kickstart`), and only a pass launchd starts runs under
// the launcher's Full Disk Access, so the ask cannot be an argument: it is a file beside the ledger
// (modules/journal/bedtime-request.json in the archive's folder), written by `npm run module -- journal bedtime`, which
// the routine follows with `launchctl kickstart`. The pass that finds it takes it away and is the bedtime pass.
//
// A request is for the night it was made in: one made before the last 06:00 is spent (the 06:00 pass took everything,
// or would have), so a request left behind (the agent was not loaded, the Mac was shut down) never makes a later day's
// pass take that day's recordings. Nothing in it is a word of a recording: only when it was made.

import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { atomicWrite, isMissingFile, isoAt } from "life-archive/sdk/server.ts";
import { lastMorning } from "./arrival.ts";

export const BEDTIME_FILE = "bedtime-request.json";
export const bedtimeFile = (state: string) => join(state, BEDTIME_FILE);

/** What a pass found of a request: one to honour, made at `at`; one it does not honour, and why; or none (null). */
export type BedtimeRequest = { asked: true; at: string } | { asked: false; why: string } | null;

/** Asks for the bedtime pass: the agent's next pass takes every recording still waiting. Returns the request's file. */
export async function askBedtime(state: string, now: number): Promise<string> {
  await mkdir(state, { recursive: true });
  const file = bedtimeFile(state);
  await atomicWrite(file, `${JSON.stringify({ at: isoAt(now) }, null, 2)}\n`);
  return file;
}

/** What a request's file says, at `now`. */
function said(text: string, now: number): NonNullable<BedtimeRequest> {
  let at: unknown;
  try {
    at = (JSON.parse(text) as { at?: unknown }).at;
  } catch {
    at = undefined;
  }
  const made = typeof at === "string" ? Date.parse(at) : Number.NaN;
  if (Number.isNaN(made)) return { asked: false, why: "it does not say when it was made" };
  if (made < lastMorning(now)) return { asked: false, why: `it was made at ${at}, before the last 06:00` };
  return { asked: true, at: at as string };
}

/** The file's text, or null when there is none. */
async function textOf(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/** The request as it stands at `now`, left where it is (a dry run's, and `status`'s). */
export async function readBedtime(state: string, now: number): Promise<BedtimeRequest> {
  const text = await textOf(bedtimeFile(state));
  return text === null ? null : said(text, now);
}

/**
 * The request as a pass takes it: taken away whether honoured or not, so each is answered by one pass. It is moved
 * aside before it is read, so one written just as this is taken is either the one read here or left for the next pass.
 */
export async function takeBedtime(state: string, now: number): Promise<BedtimeRequest> {
  const taken = `${bedtimeFile(state)}.${process.pid}.taken`;
  try {
    await rename(bedtimeFile(state), taken);
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
  try {
    const text = await textOf(taken);
    return text === null ? null : said(text, now);
  } finally {
    await rm(taken, { force: true });
  }
}
