// A start without modules (docs/modules.md's "A start without modules"): the way out of a module that ends the server's
// process as it is imported, or hangs it, which no catch can reach. The owner's server runs under launchd, which starts
// it again each time it stops, so such a module is a loop with no page to say why. Asked for with the module manager,
//
//   npm run modules -- core-only                       whether the next start is without modules, since when and why
//   npm run modules -- core-only on [--why "<words>"]  the next starts are without modules, until it is ended
//   npm run modules -- core-only off                   they load their modules again
//
// as a marker in the archive's folder, core-only.json, `{ "since": <instant>, "why": <words> }`, written and removed
// under the manager's lock (archiveFiles.ts) and never into a folder that is not there. The server alone reads it, as it
// starts (serverLayer.ts's ServerSettings): with it there, every installed module switched on is listed as not loaded
// (one switched off stays off) and none is imported, and the start writes nothing of its own (the sections that moved, the backups' prune, a new
// calendar's build; only the `pages` key an older settings.json is given once, pagesUpgrade.ts, is written before the
// note is read, as on any start); the log, the console (PageSettings' coreOnly) and the agents' door say so. It is no setting:
// settings.json is read by the NAS backup and every command, which would take it for modules switched off, and
// .env.local is the owner's own keys, which no command rewrites.
//
// The file's presence is the signal; what it holds is a note. One that cannot be read, or is not the note's shape, still
// means a start without modules (the safe reading), and the note's problem is said with it. Plain synchronous code
// (docs/effect.md).

import { readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { atomicWriteSync, isMissingFile } from "../files.ts";
import type { CoreOnly } from "../modules/record.ts";
import { withManagerLock } from "./archiveFiles.ts";

/** The marker, in the archive's folder. */
export const CORE_ONLY_FILE = "core-only.json";

/** A start without modules as asked for: since when and why (record.ts's CoreOnly), and why its note could not be read, when it could not. */
export interface CoreOnlyAsked extends CoreOnly {
  /** Why the marker's note could not be read (it still means a start without modules), or null when it was read. */
  readonly problem: string | null;
}

/** The marker of the archive in `archiveFolder`. */
export const coreOnlyFile = (archiveFolder: string): string => join(archiveFolder, CORE_ONLY_FILE);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Whether the archive in `archiveFolder` asks for a start without modules, and since when and why; null when its marker
 * is not there (a folder that is not there has none). A marker that cannot be read, or holds what is not its note, still
 * asks for one: since when its file was last written, why unknown, and its problem said.
 */
export function readCoreOnly(archiveFolder: string): CoreOnlyAsked | null {
  const file = coreOnlyFile(archiveFolder);
  let written: Date;
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) return null;
    written = stat.mtime;
  } catch (error) {
    // An archive's "folder" that is a file has no marker; one that cannot be looked into may have one, so it is taken as asked.
    if (isMissingFile(error) || (error as NodeJS.ErrnoException).code === "ENOTDIR") return null;
    return { since: new Date().toISOString(), why: null, problem: `${file} could not be looked at (${(error as Error).message}), so it is taken as there` };
  }
  const fallback = (problem: string): CoreOnlyAsked => ({ since: written.toISOString(), why: null, problem: `${file} could not be read as its note (${problem}), so it is taken as written at ${written.toISOString()}` });
  let note: unknown;
  try {
    note = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return fallback((error as Error).message);
  }
  if (!isObject(note) || typeof note.since !== "string" || Number.isNaN(Date.parse(note.since)) || (note.why !== null && note.why !== undefined && typeof note.why !== "string")) {
    return fallback(`it is not { "since": <instant>, "why": <words> }`);
  }
  return { since: note.since, why: typeof note.why === "string" && note.why.trim() !== "" ? note.why.trim() : null, problem: null };
}

/**
 * Whether the archive in `archiveFolder` asks for a start without modules, as the manager says it: readCoreOnly's, but
 * refused (a plain Error) for a folder that is not there, of which "it starts with its modules" would be untrue.
 */
export function coreOnlyAsked(archiveFolder: string): CoreOnlyAsked | null {
  if (!statSync(archiveFolder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`${archiveFolder}, the archive's folder, is not there, so no start of it can be asked about: check that LIFE_ARCHIVE_DATA (the environment, then .env.local) names the archive's folder.`);
  }
  return readCoreOnly(archiveFolder);
}

/** What asking or ending did: written or removed, or nothing, as it was so already. */
export interface CoreOnlyChange {
  readonly changed: boolean;
  /** As it now stands. */
  readonly asked: CoreOnlyAsked | null;
}

/**
 * Asks for a start without modules in the archive in `archiveFolder`, since `now` (an ISO instant) for `why` (words, or
 * null), under the manager's lock; one asked for already is left as it is, its since and why kept. Throws a plain Error
 * for a folder that is not there (never made here) or a lock another run holds.
 */
export function askCoreOnly(archiveFolder: string, why: string | null, now: string): CoreOnlyChange {
  return withManagerLock(archiveFolder, () => {
    const already = readCoreOnly(archiveFolder);
    if (already) return { changed: false, asked: already };
    const note = { since: now, why: why?.trim() || null };
    atomicWriteSync(coreOnlyFile(archiveFolder), `${JSON.stringify(note, null, 2)}\n`);
    return { changed: true, asked: { ...note, problem: null } };
  });
}

/** Ends a start without modules in the archive in `archiveFolder`, under the manager's lock: its marker removed. Throws as askCoreOnly does. */
export function endCoreOnly(archiveFolder: string): CoreOnlyChange {
  return withManagerLock(archiveFolder, () => {
    if (!readCoreOnly(archiveFolder)) return { changed: false, asked: null };
    rmSync(coreOnlyFile(archiveFolder), { force: true });
    return { changed: true, asked: null };
  });
}

/** Since when and why, in words: "since 2026-11-19T08:00:00.000Z, because: <why>". */
const sinceWords = ({ since, why }: CoreOnly): string => `since ${since}${why ? `, because: ${why}` : ""}`;

/** The note's problem, when there is one, as a sentence to follow. */
const problemWords = ({ problem }: CoreOnlyAsked): string => (problem ? ` Its note: ${problem}.` : "");

/** What to restart after a change, said once. */
const RESTART_SERVER = "Restart the archive's server for it to take effect: it reads this as it starts.";

/** What `npm run modules -- core-only` says of the archive whose marker is `file`, `asked` as it stands. */
export function coreOnlyText(asked: CoreOnlyAsked | null, file: string): string {
  if (!asked) return `The archive's server starts with its modules (there is no ${file}). npm run modules -- core-only on [--why "<words>"] starts it without any, when a module stops it from starting.\n`;
  return `The archive's server starts without modules (${file}), ${sinceWords(asked)}: it loads none of them, lists each one switched on as not loaded (one switched off stays off), and writes nothing as it starts.${problemWords(asked)} npm run modules -- core-only off ends this; then restart the server.\n`;
}

/** What `on` and `off` say of what they did to the marker `file`. */
export function coreOnlyChangeText({ changed, asked }: CoreOnlyChange, file: string): string {
  if (asked) {
    if (!changed) return `The archive's server starts without modules already (${file}), ${sinceWords(asked)}.${problemWords(asked)} Nothing was written.\n`;
    return `The archive's server will start without modules (${file} written): it will load none of them, list each one switched on as not loaded (one switched off stays off), and write nothing as it starts. ${RESTART_SERVER} npm run modules -- list says what is installed, and npm run modules -- off <id> switches off the one at fault; npm run modules -- core-only off ends this.\n`;
  }
  if (!changed) return `The archive's server starts with its modules already (there is no ${file}). Nothing was removed.\n`;
  return `The archive's server will start with its modules again (${file} removed). ${RESTART_SERVER}\n`;
}

/** What `npm run modules -- list` says first while a start without modules is asked for. */
export const coreOnlyListLine = (asked: CoreOnlyAsked, file: string): string =>
  `The archive's server starts without modules (${file}), ${sinceWords(asked)}: whatever is on below is not loaded until npm run modules -- core-only off and a restart.${problemWords(asked)}`;

/** The one line the server's log says as it starts without modules, naming the modules switched on and not loaded (by id). */
export function coreOnlyStartLine(asked: CoreOnlyAsked, file: string, notLoaded: readonly string[]): string {
  const which = notLoaded.length === 0 ? "none is switched on" : `${notLoaded.join(", ")} switched on and not loaded`;
  return `Modules none loaded: the server was started without modules (${file}), ${sinceWords(asked)}; ${which}, and nothing written as it started.${problemWords(asked)} npm run modules -- core-only off, then a restart, loads them again.`;
}
