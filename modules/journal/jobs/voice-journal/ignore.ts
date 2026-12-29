// The voice journals' ignore list: the Voice Memos recordings the archive leaves alone, whatever their date, by file name,
// in the module's own folder in the archive's folder (modules/journal/ignore.json, beside the ledger). The captain's own
// data, never the repository's. An ignored recording is never transcribed, filed, scored or listed by a pass or by
// `journal -- kinds` (recordings.ts's listRecordings, which every reader of Voice Memos goes through, leaves it out); its
// file in Voice Memos is never touched. Nothing in it is a word of a recording: a file name, why, and when.

import { mkdir, readFile } from "node:fs/promises";
import { Data, Effect } from "effect";
import { basename, join } from "node:path";
import { atomicWrite, isMissingFile } from "life-archive/sdk/server.ts";

export const IGNORE_FILE = "ignore.json";

export interface Ignored {
  /** Why the captain has it left out, in his words. */
  reason: string;
  /** When it was added, 2026-11-13T10:00:00+11:00. */
  at: string;
}

export interface IgnoreList {
  version: 1;
  recordings: Record<string, Ignored>;
}

export const ignoreFile = (state: string) => join(state, IGNORE_FILE);

/** The list in the module's folder: empty when there is none. A file that cannot be read stops the pass: it would otherwise take what the captain left out. */
export async function readIgnoreList(state: string): Promise<IgnoreList> {
  try {
    const list = JSON.parse(await readFile(ignoreFile(state), "utf8")) as IgnoreList;
    if (list.version !== 1 || typeof list.recordings !== "object" || list.recordings === null) throw new Error("not an ignore list of version 1");
    return list;
  } catch (error) {
    if (isMissingFile(error)) return { version: 1, recordings: {} };
    throw new Error(`cannot read ${ignoreFile(state)}: ${(error as Error).message}`, { cause: error });
  }
}

/** The ignore list could not be read: a reader stops rather than take what the captain left out. */
export class IgnoreListUnreadable extends Data.TaggedError("IgnoreListUnreadable")<{ readonly message: string }> {}

/** The file names left out; IgnoreListUnreadable when the list cannot be read. */
export const ignoredNames = (state: string): Effect.Effect<ReadonlySet<string>, IgnoreListUnreadable> =>
  Effect.tryPromise({
    try: async () => new Set(Object.keys((await readIgnoreList(state)).recordings)),
    catch: (error) => new IgnoreListUnreadable({ message: (error as Error).message }),
  });

/** A recording's file name as Voice Memos keeps it: no folder, an audio file. */
const AUDIO_NAME = /\.(m4a|qta|caf|wav)$/i;
export function checkRecordingName(name: string): void {
  if (name !== basename(name) || name.startsWith(".") || !AUDIO_NAME.test(name)) {
    throw new Error(`${JSON.stringify(name)} is not a recording's file name (as \`journal -- kinds\` shows it: 20240301 155600-AAAA1111.m4a)`);
  }
}

/**
 * Adds `names` to the list with the reason, written whole. One already there keeps its first reason and time. Returns
 * the names added and those that were there.
 */
export async function ignoreRecordings(state: string, names: readonly string[], reason: string, at: string): Promise<{ added: string[]; already: string[] }> {
  if (!reason.trim()) throw new Error("ignore needs the reason, --reason \"...\": the captain's words for leaving them out");
  for (const name of names) checkRecordingName(name);
  const list = await readIgnoreList(state);
  const added: string[] = [];
  const already: string[] = [];
  for (const name of new Set(names)) {
    if (list.recordings[name]) already.push(name);
    else {
      list.recordings[name] = { reason: reason.trim(), at };
      added.push(name);
    }
  }
  if (added.length > 0) {
    await mkdir(state, { recursive: true });
    await atomicWrite(ignoreFile(state), `${JSON.stringify(list, null, 2)}\n`);
  }
  return { added, already };
}
