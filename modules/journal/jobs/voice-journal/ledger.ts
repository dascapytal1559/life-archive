// The voice journals' ledger (docs/features.md's "Voice journals, transcribed overnight"): which of Voice Memos' recordings
// the transcription has done, found in the journal by firstmate's hand, is waiting on or could not do, keyed by file
// name, in the module's own folder in the archive's folder (modules/journal/ledger.json), its lock beside it. Written
// whole (the SDK's atomicWrite). Nothing in it is a word of a recording: a file name, times, a size, a state and the
// names of the files written for it.

import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicWrite, isMissingFile } from "life-archive/sdk/server.ts";

/** The module's folder in the archive's folder, where the ledger and the lock are kept. */
export const STATE_FOLDER = "modules/journal";
export const LEDGER_FILE = "ledger.json";

export type Entry =
  | { state: "done"; journalDate: string; files: string[]; kind?: "conversation" | "monologue"; noted: boolean; at: string }
  | { state: "in-journal"; journalDate: string; at: string }
  | { state: "failed"; attempts: number; error: string; lasting: boolean; noted: boolean; at: string }
  | { state: "waiting"; since: string; size: number; why: string };

export interface Ledger {
  version: 1;
  /** When the ledger began: recordings made before it are left to firstmate (the ones done by hand among them). */
  since: string;
  recordings: Record<string, Entry>;
}

export const ledgerFile = (state: string) => join(state, LEDGER_FILE);

export async function readLedger(state: string): Promise<Ledger | null> {
  try {
    return JSON.parse(await readFile(ledgerFile(state), "utf8")) as Ledger;
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

export async function saveLedger(state: string, ledger: Ledger): Promise<void> {
  await mkdir(state, { recursive: true });
  await atomicWrite(ledgerFile(state), `${JSON.stringify(ledger, null, 2)}\n`);
}
