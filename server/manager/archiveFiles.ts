// The module manager's hold on the archive's own files: its lock, one run at a time on an archive, and the writer of
// the archive's settings.json, with the pure change it writes (a module's switch under `modules`).
//
// The settings are the archive's, in its folder, whichever checkout runs the manager: so the manager's lock is there
// too, a file only one maker can make, naming the process that made it and since when, and two checkouts on one archive
// keep out of each other's way. It is taken over only when the process it names is dead, and let go however the run
// ends. Its name, .module-manager-running, says what it means; it is hidden, as the other run-long marks are (an
// import's .importing, a backup's .lock).
//
// The lock keeps one manager from another, but not the process that reads the settings first, which may write
// settings.json back as it does (pagesUpgrade.ts) and takes no lock. So the writer reads the file's bytes, changes what
// they parse to, and reads them again just before it writes: bytes that changed meanwhile are another writer's, and it
// refuses rather than write over them. It writes whole or not at all (files.ts's atomicWriteSync), in the layout the
// server's own write-backs use (two spaces, a final newline), keeping the keys in their order; a hand-laid layout is
// lost on the first write, as the server's write-backs lose it. No file is `{}`, and is made only when there is
// something to write. A file LIFE_ARCHIVE_SETTINGS names is never written, as settings.ts never writes one.
//
// It does not check the settings against their schema: settings.ts does that when anything next reads them, and the
// manager checks before and after. This file must stay importable where the settings cannot be loaded, since a
// settings.json that stops every process (a module's section left behind, say) is what the manager may be run to mend;
// it takes from settings.ts only the file's name, which loads nothing. Plain synchronous code (docs/effect.md).

import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isAlive } from "../alive.ts";
import { pathSetting, REPO } from "../dataHome.ts";
import { atomicWriteSync, isMissingFile } from "../files.ts";
import { SETTINGS_FILE } from "../settings.ts";

/** The manager's lock, in the archive's folder, while a run holds it: its process's id, then when it took it, a line each. */
export const MANAGER_LOCK_FILE = ".module-manager-running";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Refuses an archive's folder that is not there (one is never made here), saying what is not done. */
function folderThere(archiveFolder: string, notDone: string): void {
  if (statSync(archiveFolder, { throwIfNoEntry: false })?.isDirectory()) return;
  throw new Error(`${archiveFolder}, the archive's folder, is not there, so ${notDone}: check that LIFE_ARCHIVE_DATA (the environment, then .env.local) names the archive's folder.`);
}

/** The process a lock's text names and since when, or null when it names none (a file half made, or not the manager's). */
function holderOf(text: string): { pid: number; since: string | null } | null {
  const [first = "", second = ""] = text.split("\n");
  const pid = Number(first.trim());
  if (!/^\d+$/.test(first.trim()) || !Number.isSafeInteger(pid) || pid <= 0) return null;
  return { pid, since: Number.isNaN(Date.parse(second.trim())) ? null : second.trim() };
}

/** The lock file's text now, or null when it is not there. */
function lockText(lock: string): string | null {
  try {
    return readFileSync(lock, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/** Why a run cannot take the lock `lock` of the archive in `archiveFolder`, which another holds. */
function heldWords(archiveFolder: string, lock: string, holder: { pid: number; since: string | null } | null): string {
  if (!holder) {
    return `${lock} is there but names no process (one may be making it this instant, or it was left half written): if no module manager runs on the archive in ${archiveFolder}, remove it and run this again.`;
  }
  const who = holder.pid === process.pid ? `process ${holder.pid}, this one,` : `process ${holder.pid}`;
  const since = holder.since ? ` since ${holder.since}` : "";
  return `The module manager is running on the archive in ${archiveFolder} already: ${who} has held ${lock}${since}. Wait for it to end; if process ${holder.pid} is no module manager, remove ${lock} and run this again.`;
}

/** Takes the manager's lock `lock`, taking over one whose process is dead; throws, saying who holds it, when another does. */
function takeLock(archiveFolder: string, lock: string): void {
  for (;;) {
    try {
      writeFileSync(lock, `${process.pid}\n${new Date().toISOString()}\n`, { flag: "wx" });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const text = lockText(lock);
    if (text === null) continue; // Let go between the two: try again.
    const holder = holderOf(text);
    if (!holder || holder.pid === process.pid || isAlive(holder.pid)) throw new Error(heldWords(archiveFolder, lock, holder));
    // Its process is dead. Taken away only while it still names that process, so a run that took it over a moment ago
    // keeps it (two takers can still both win in the instant between this read and the removal: rare, and said here).
    if (lockText(lock) === text) rmSync(lock, { force: true });
  }
}

/** Lets go of the lock `lock` when it is still this process's; `loud` says whether a failure to is thrown. */
function letGo(lock: string, loud: boolean): void {
  try {
    const text = lockText(lock);
    if (text !== null && holderOf(text)?.pid === process.pid) rmSync(lock, { force: true });
  } catch (error) {
    if (loud) throw error;
  }
}

/**
 * Runs `work` holding the module manager's lock on the archive in `archiveFolder` (one run at a time on an archive,
 * whichever checkout runs it); throws a plain Error saying which process holds it. `work` is synchronous: the lock is
 * let go as it returns, so one that gives a promise is refused (after the lock is let go, as its work may have begun).
 */
export function withManagerLock<T>(archiveFolder: string, work: () => T): T {
  folderThere(archiveFolder, "no module manager runs on it");
  const lock = join(archiveFolder, MANAGER_LOCK_FILE);
  takeLock(archiveFolder, lock);
  let result: T;
  try {
    result = work();
  } catch (error) {
    // A failure to let go does not hide why the run failed: the lock left names a process that is about to end.
    letGo(lock, false);
    throw error;
  }
  letGo(lock, true);
  if (typeof (result as { then?: unknown } | null)?.then === "function") {
    throw new Error("withManagerLock runs synchronous work only: its lock was let go as the work returned a promise, which ran on without it.");
  }
  return result;
}

/** The bytes of `file`, or null when it is not there. */
function bytesOf(file: string): Buffer | null {
  try {
    return readFileSync(file);
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw new Error(`${file} could not be read: ${(error as Error).message}`);
  }
}

/** A value as a person would name what it is: "an array", "null", "a string". */
function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "number" ? "a number" : typeof value === "boolean" ? "a boolean" : typeof value === "string" ? "a string" : `a ${typeof value}`;
}

/** The settings `bytes` (of `file`) parse to, `{}` for no file; refused, naming the file, when they are not JSON or not an object. */
function parsed(file: string, bytes: Buffer | null): Record<string, unknown> {
  if (bytes === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new Error(`${file} is not JSON (${(error as Error).message}): mend it by hand, then run this again.`);
  }
  if (!isObject(value)) throw new Error(`${file} holds ${kindOf(value)}, not an object of settings (docs/settings.md): mend it by hand, then run this again.`);
  return value;
}

/** The settings' text as the core's own write-backs lay it out (pagesUpgrade.ts's upgradePages). */
const laidOut = (settings: Readonly<Record<string, unknown>>): string => `${JSON.stringify(settings, null, 2)}\n`;

/**
 * Changes the archive's settings.json: reads it, hands the parsed file to `change`, and writes what it returns, whole
 * or not at all, in the layout the server's own write-backs use (two spaces, a final newline); refuses (a plain Error)
 * when the file changed on disk between the read and the write, when it is not JSON or not an object, and for a file
 * LIFE_ARCHIVE_SETTINGS names, which is never written. No file is `{}`. Returns whether anything changed.
 */
export function changeSettings(archiveFolder: string, change: (written: Readonly<Record<string, unknown>>) => Record<string, unknown>): boolean {
  const file = join(archiveFolder, SETTINGS_FILE);
  // As settings.ts tells a named file from the archive's own (its settingsFile): any LIFE_ARCHIVE_SETTINGS at all.
  const named = pathSetting("LIFE_ARCHIVE_SETTINGS");
  if (named) {
    throw new Error(
      `${file} is not changed: this process reads its settings from ${resolve(REPO, named)}, which LIFE_ARCHIVE_SETTINGS names and which is never written. Run this without LIFE_ARCHIVE_SETTINGS (in the environment or .env.local) to change the archive's own settings.`,
    );
  }
  folderThere(archiveFolder, "its settings are not changed");
  const before = bytesOf(file);
  const changed = laidOut(change(parsed(file, before)));
  // Against the file parsed afresh, not the object `change` was handed, which it might have changed in place; and by
  // what would be written, so a file merely laid out by hand is not rewritten when nothing in it changes.
  if (changed === laidOut(parsed(file, before))) return false;
  const now = bytesOf(file);
  if (before === null ? now !== null : now === null || !before.equals(now)) {
    throw new Error(
      `${file} changed on disk while this was changing it (another process wrote it: the archive's server as it starts, or a hand edit), so nothing was written: run this again.`,
    );
  }
  atomicWriteSync(file, changed);
  return true;
}

/** `object` without its key `key`, its other keys in their order. */
const without = (object: Readonly<Record<string, unknown>>, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));

/**
 * `written` with the module `id` switched on or off under `modules` (its other switches and every other key as they
 * were, in their order), or with its switch taken away (`undefined`). A switch new to `modules` goes last in it, and a
 * `modules` new to the file goes last in the file; taking the last switch away takes `modules` with it, while a
 * `"modules": {}` a person wrote stays. A `modules` that is not an object of switches is refused (a plain Error).
 */
export function withSwitch(written: Readonly<Record<string, unknown>>, id: string, on: boolean | undefined): Record<string, unknown> {
  const modules = written.modules;
  if (modules !== undefined && !isObject(modules)) {
    throw new Error(`"modules" in the settings is ${kindOf(modules)}, not an object of switches (docs/settings.md), so ${id}'s switch cannot be written into it: mend it by hand first.`);
  }
  if (on !== undefined) return { ...written, modules: { ...modules, [id]: on } };
  if (modules === undefined || !Object.hasOwn(modules, id)) return { ...written };
  const left = without(modules, id);
  return Object.keys(left).length > 0 ? { ...written, modules: left } : without(written, "modules");
}
