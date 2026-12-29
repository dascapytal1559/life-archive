// The site host's shadow exports, kept beside the archive's in platform-exports/.shadow/site-host/ (cuaExports/round.ts's
// SHADOW_FOLDER) and never imported, go 14 days after their import has succeeded: the window an export keeps on the Mac
// before it may leave (server/exportsLeave.ts's STAYS_MS), by the captain's "ok" of 26 November 2026 on the morning
// report. A shadow's import is the dry run of its import the collector ran as it took it in (its ImportRecord in the
// site host's state file, `ok` when that dry run read it whole): long enough to compare it with its owner's export of
// the same range, which is the one imported, and stays. One whose newest record did not succeed, or that has no record
// (made by hand, or by code before records), stays: what cannot be judged is never removed.
//
// planShadows reads and removes nothing; pruneShadows removes each that goes the way the exports' prune does (renamed to
// a hidden name first, then removed, server/prune.ts's removeFolder), and says each.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { removeFolder } from "../../server/prune.ts";
import { STAYS_MS } from "../../server/exportsLeave.ts";
import { type ImportRecord, SHADOW_FOLDER } from "../cuaExports/round.ts";

/** The site host's shadows, from the archive's folder. */
export const SITE_HOST_SHADOWS = join(SHADOW_FOLDER, "site-host");

/** A shadow export and whether it goes: null when it does, else why it stays. */
export interface ShadowVerdict {
  /** From the archive's folder: platform-exports/.shadow/site-host/<platform>/<day>. */
  folder: string;
  stays: string | null;
}

/** Each shadow export's folder, from the archive's folder: one level of platform folders, one of export folders. */
async function shadowFolders(dataDir: string): Promise<string[]> {
  const folders: string[] = [];
  const dirs = async (path: string) => (await readdir(join(dataDir, path), { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort();
  for (const platform of await dirs(SITE_HOST_SHADOWS)) for (const day of await dirs(join(SITE_HOST_SHADOWS, platform))) folders.push(join(SITE_HOST_SHADOWS, platform, day));
  return folders;
}

/** Each shadow export, judged by its newest import record of `records` (the site host's state's) at `now`. */
export async function planShadows(dataDir: string, records: readonly ImportRecord[], now: number): Promise<ShadowVerdict[]> {
  return (await shadowFolders(dataDir)).map((folder) => {
    const newest = records.filter((r) => r.folder === folder).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    if (!newest) return { folder, stays: "no import of it is on record" };
    if (!newest.ok) return { folder, stays: "its import did not succeed" };
    const at = Date.parse(newest.at);
    if (Number.isNaN(at)) return { folder, stays: "when its import ran is not known" };
    return { folder, stays: now - at < STAYS_MS ? `its import ran ${Math.floor((now - at) / 86_400_000)} days ago, of the 14` : null };
  });
}

/** planShadows, and with `apply` each shadow that goes removed: every verdict, and the folders removed. */
export async function pruneShadows(dataDir: string, records: readonly ImportRecord[], { now, apply, log }: { now: number; apply: boolean; log: (line: string) => void }): Promise<{ verdicts: ShadowVerdict[]; removed: string[] }> {
  const verdicts = await planShadows(dataDir, records, now);
  const removed: string[] = [];
  for (const { folder, stays } of verdicts) {
    if (stays !== null) continue;
    if (!apply) {
      log(`${folder}: would go (its import succeeded 14 days ago or more)`);
      continue;
    }
    await removeFolder(join(dataDir, folder));
    removed.push(folder);
    log(`${folder}: removed (its import succeeded 14 days ago or more)`);
  }
  return { verdicts, removed };
}
