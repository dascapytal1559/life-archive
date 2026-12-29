// The dated copies in data/platform-exports/ that a newer copy has made a second copy nothing needs, and their removal
// (`npm run archive -- exports prune copies`, run by hand: the Mac's import job removes no dated copy).
//
// A copy is a dated folder holding a copy of a source that is always whole (this Mac's Messages database, its call
// history, its Contacts, Discord's data package: WHOLE_COPIES), when a later dated folder of its platform, or the
// platform's rolling folder (imessage/mac/, calls/mac/, addressbook/mac/), holds a newer copy of the same source, and the
// folder passes the judgement of an export leaving the Mac (exportsLeave.ts's judgeExport: its imports, check-data, the
// warehouse, the NAS's copy restored and compared, two weeks here). Its list of files is then kept as any export's that
// left. The newest copy of each always stays. So does every copy dated on or before the day of the media warehouse's
// move, in the archive's time zone, while the backup that undoes the move is still in backups-kept/: it points into
// them. Once that backup is deleted the move can no longer be undone, and those copies go by the same judgement as any
// later one, by the captain's word of 25 November 2026. A copy of the Contacts has no import of its own (the imports
// read it only to name people): it passes the same checks but that of its import. Any copy with no move on record, or
// that cannot be judged (the NAS out of reach) stays.
// An export that covers a stretch of time (Meta's downloads, an iPhone backup) is never a copy, however many there are;
// it leaves the Mac whole, its zips with it, only by `exports leave`. No zip is ever removed on its own: the zip is the
// export as it came (the captain's word of 25 November 2026, which retired `exports prune zips`).
//
// planPrune reads the folders and removes nothing. applyPrune checks each again just before removing it (the newer copy
// is still there, the copy passes the same judgement), logs each to data/archive/prune-<time>.jsonl, and removes a
// folder by renaming it to a hidden name first, so a removal that stops part way leaves nothing anything reads (each
// later prune finishes it).

import { appendFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { type Db, dayKey, Effect, EXPORTS_FOLDER, getMeta, isDay, type LeftExport, type Restic, runPromise, writeLeftExport } from "life-archive/sdk/server.ts";
import { MAC_BOOK } from "../connectors/addressBook.ts";
import { ADDRESS_BOOKS, broughtBackAt, insideHidden, judgeExport, staysBeforeNas } from "./exportsLeave.ts";
import { DATED_FOLDER, ROLLING_FOLDER } from "./fileRanks.ts";
import { MOVED_AT, undoBackups } from "./mediaMove.ts";

/** The sources whose every copy is whole, so a newer copy has all an older one had: by platform folder, the file at a copy's top that says it is one, and the rolling folder this Mac's copies go to now. */
export const WHOLE_COPIES = [
  { platform: "imessage", marker: "chat.db", what: "this Mac's Messages database", rolling: ROLLING_FOLDER },
  { platform: "calls", marker: "CallHistory.storedata", what: "the call history", rolling: ROLLING_FOLDER },
  { platform: ADDRESS_BOOKS, marker: MAC_BOOK, what: "this Mac's Contacts", rolling: ROLLING_FOLDER },
  { platform: "discord", marker: "package.zip", what: "Discord's data package" },
] as const satisfies ReadonlyArray<{ platform: string; marker: string; what: string; rolling?: string }>;

/** A folder being removed: renamed first, so nothing reads it while it goes. */
const REMOVING = ".pruning-";

/** How the NAS is reached, only for a copy past its cheap checks. */
export type NasReach = Effect.Effect<Restic, Error>;

export interface PrunedCopy {
  /** Relative to the data folder: platform-exports/<platform>/<date>. */
  folder: string;
  platform: string;
  what: string;
  /** The newer copy of the same source, relative to the data folder. */
  newer: string;
  files: number;
  bytes: number;
}

export interface PrunePlan {
  copies: PrunedCopy[];
  /** Older copies that stay, and why (the first check each did not pass). */
  keptCopies: Array<{ folder: string; why: string }>;
}

export interface PruneOptions {
  /** Look for copies (WHOLE_COPIES) on these platforms; all of them when not said. */
  copies?: readonly string[];
  /** The time the copies are judged at. */
  now?: number;
}

/** What pruning would remove: reads the folders, removes nothing. */
export async function planPrune(db: Db, dataDir: string, nas: NasReach, options: PruneOptions = {}): Promise<PrunePlan> {
  const now = options.now ?? Date.now();
  const plan: PrunePlan = { copies: [], keptCopies: [] };
  const exportsDir = join(dataDir, EXPORTS_FOLDER);
  const platforms = options.copies ?? WHOLE_COPIES.map((kind) => kind.platform);
  for (const kind of WHOLE_COPIES.filter((k) => platforms.includes(k.platform))) {
    const holding = [];
    for (const name of await datedFolders(join(exportsDir, kind.platform))) {
      if (await isFile(join(exportsDir, kind.platform, name, kind.marker))) holding.push(name);
    }
    // The rolling folder's copy, where the platform has one, is the newest of all.
    const rolling = "rolling" in kind && (await isFile(join(exportsDir, kind.platform, kind.rolling, kind.marker))) ? kind.rolling : null;
    const newest = rolling ?? holding.at(-1);
    for (const name of rolling ? holding : holding.slice(0, -1)) {
      const folder = `${EXPORTS_FOLDER}/${kind.platform}/${name}`;
      const judged = await judgeCopy(db, dataDir, nas, folder, now);
      if ("why" in judged) {
        plan.keptCopies.push({ folder, why: judged.why });
        continue;
      }
      const { files, bytes } = await sizeOf(join(dataDir, folder));
      plan.copies.push({ folder, platform: kind.platform, what: kind.what, newer: `${EXPORTS_FOLDER}/${kind.platform}/${newest}`, files, bytes });
    }
  }
  return plan;
}

export interface PruneResult {
  removedCopies: number;
  bytes: number;
  /** What was planned but had changed by the time it came to go, and stays. */
  left: Array<{ path: string; why: string }>;
  /** The log of what went, relative to the data folder. */
  log: string;
}

/** Removes what the plan found, each checked again first and logged; returns what went and what stayed. */
export async function applyPrune(db: Db, dataDir: string, nas: NasReach, plan: PrunePlan, now = Date.now()): Promise<PruneResult> {
  const log = join("archive", `prune-${new Date(now).toISOString().replace(/[:.]/g, "-")}.jsonl`);
  await mkdir(join(dataDir, "archive"), { recursive: true });
  const result: PruneResult = { removedCopies: 0, bytes: 0, left: [], log };
  const record = (entry: object) => appendFile(join(dataDir, log), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  for (const copy of plan.copies) {
    const kind = WHOLE_COPIES.find((k) => k.platform === copy.platform);
    const judged = !kind || !(await isFile(join(dataDir, copy.newer, kind.marker))) ? { why: `${copy.newer} no longer holds the newer copy` } : await judgeCopy(db, dataDir, nas, copy.folder, now);
    if ("why" in judged) {
      result.left.push({ path: copy.folder, why: judged.why });
      continue;
    }
    await record({ removed: copy.folder, kind: "copy", what: copy.what, newer: copy.newer, files: copy.files, bytes: copy.bytes });
    await writeLeftExport(dataDir, judged.left);
    await removeFolder(join(dataDir, copy.folder));
    result.removedCopies++;
    result.bytes += copy.bytes;
  }
  // A folder whose removal stopped part way, in any run.
  for (const kind of WHOLE_COPIES) {
    const parent = join(dataDir, EXPORTS_FOLDER, kind.platform);
    for (const name of (await readdir(parent).catch(() => [] as string[])).filter((n) => n.startsWith(REMOVING))) await rm(join(parent, name), { recursive: true, force: true });
  }
  return result;
}

/** Why a dated copy stays, or the list to keep as it goes. A judgement that cannot run keeps it, and never fails the pass. */
async function judgeCopy(db: Db, dataDir: string, nas: NasReach, folder: string, now: number): Promise<{ why: string } | { left: LeftExport }> {
  try {
    // The checks that read only the database first, its two weeks counted from its return for a copy brought back, so the NAS is opened only for one that may leave.
    const early = keptForMove(db, dataDir, folder.split("/").at(-1)!) ?? staysBeforeNas(db, folder, now, await broughtBackAt(dataDir, folder));
    if (early) return { why: early };
    const verdict = await runPromise(Effect.flatMap(nas, (restic) => judgeExport(db, dataDir, restic, folder, now)));
    return verdict.stays === null ? { left: verdict.left! } : { why: verdict.stays };
  } catch (error) {
    return { why: `it could not be judged: ${insideHidden((error as Error).message)}` };
  }
}

/**
 * Why the dated copy `name` stays for the way back from the warehouse's move, or null: with no move on record or its
 * day in doubt, and while the backup that undoes the move is kept, when it is from on or before the move's day.
 */
function keptForMove(db: Db, dataDir: string, name: string): string | null {
  const at = Number(getMeta(db, MOVED_AT) ?? 0);
  const day = name.slice(0, 10);
  if (!(at > 0) || Number.isNaN(new Date(at).getTime()) || !isDay(day)) return "the warehouse's move is not on record or its day cannot be told, so it may be from before the move";
  const moved = dayKey(at);
  if (day > moved) return null;
  const undo = undoBackups(dataDir);
  return undo.length > 0 ? `it is from on or before the warehouse's move (${moved}), and undoing the move needs it while ${undo[0]} is kept` : null;
}

/** Renamed to a hidden name beside it (which nothing reads), then removed. */
export async function removeFolder(folder: string): Promise<void> {
  const hidden = join(folder, "..", `${REMOVING}${folder.split(sep).at(-1)}-${process.pid}`);
  await rename(folder, hidden);
  await rm(hidden, { recursive: true, force: true });
}

/** The dated export folders in `parent`, oldest first. */
async function datedFolders(parent: string): Promise<string[]> {
  return (await readdir(parent, { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && DATED_FOLDER.test(e.name))
    .map((e) => e.name)
    .sort();
}

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isFile() ?? false;
}

/** The files under a folder and their bytes. */
async function sizeOf(folder: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    files++;
    bytes += (await stat(join(entry.parentPath, entry.name))).size;
  }
  return { files, bytes };
}
