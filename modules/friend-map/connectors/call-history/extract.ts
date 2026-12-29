// Takes the phone's call history out of an encrypted iPhone backup (see ../iphoneBackup.ts) into
// data/platform-exports/calls/iphone/<backup date>/, the folder the call-history imports read (`npm run archive --
// import call-history <folder>`, and each app's, call-history-discord and the rest: ./apps.ts):
//
//   npm run module -- friend-map extract-calls [<backup folder, or host:folder>] [--date YYYY-MM-DD]
//
// With no folder it reads the backup Finder took last. Only an encrypted backup holds the call history (iOS leaves it
// out of an unencrypted one): from one, this says so and takes nothing. Its password comes from the Keychain, else is
// typed at the terminal (../backupPassword.ts). It takes CallHistory.storedata (with its -wal when the backup
// lists one) from HomeDomain's Library/CallHistoryDB/, into a folder filled under a temporary name and given the
// date's name only once whole; one already there is never written over, and is said to be there. It prints counts
// only (calls by app, the days they span), never a number, name or address.

import "life-archive/sdk/command.ts";
import { mkdtemp, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { archiveFolder, dayKey, EXPORTS_FOLDER } from "life-archive/sdk/connector.ts";
import { openCopy } from "../appDb.ts";
import { backupPassword } from "../backupPassword.ts";
import { finderBackup, type IphoneBackup, type OpenOptions, withBackup } from "../iphoneBackup.ts";
import type { DatabaseSync } from "node:sqlite";
import { APPLE_EPOCH_MS, providerOf } from "./read.ts";

export const CALL_HISTORY_DOMAIN = "HomeDomain";
export const CALL_HISTORY_PATH = "Library/CallHistoryDB/CallHistory.storedata";
/** Where the iPhone's copies go, under the exports folder: calls/iphone/<date>/ (the Mac's synced copy is calls/mac/). */
export const IPHONE_CALLS_FOLDER = join("calls", "iphone");

/** What the call history holds, by counts: calls by the app they went through, and the days they span. */
export interface CallsProfile {
  calls: number;
  byApp: Record<string, number>;
  from: string | null;
  to: string | null;
}

export type ExtractedCalls =
  | { kind: "copied"; folder: string; profile: CallsProfile }
  /** The day's folder was there already (an earlier extract-calls), and is never written over. */
  | { kind: "there"; folder: string }
  /** An unencrypted backup: it holds no call history. */
  | { kind: "unencrypted" }
  /** An encrypted backup that lists no call history (a phone that keeps none). */
  | { kind: "none" };

/** Copies the call history from the backup at `location` into the archive in `dataDir`: its platform-exports/calls/iphone/<date>/. */
export async function extractCalls(location: string, dataDir: string, options: OpenOptions & { date?: string } = {}): Promise<ExtractedCalls> {
  return withBackup(location, dataDir, options, (backup) => copyCalls(backup, join(dataDir, EXPORTS_FOLDER), options.date));
}

/** Copies the call history from the opened `backup` into <exportsDir>/calls/iphone/<date>/, the date the backup's day by default. */
export async function copyCalls(backup: IphoneBackup, exportsDir: string, date = dayKey(backup.takenAt)): Promise<ExtractedCalls> {
  if (!backup.encrypted) return { kind: "unencrypted" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`the date must be YYYY-MM-DD, not ${date}`);
  const files = [CALL_HISTORY_PATH, `${CALL_HISTORY_PATH}-wal`].flatMap((path) => backup.file(CALL_HISTORY_DOMAIN, path) ?? []);
  if (!files.some((file) => file.relativePath === CALL_HISTORY_PATH)) return { kind: "none" };
  const folder = join(exportsDir, IPHONE_CALLS_FOLDER, date);
  if (await stat(folder).catch(() => null)) return { kind: "there", folder };
  const partial = `${folder}.partial`;
  await rm(partial, { recursive: true, force: true });
  const missing = await backup.copyOut(files, partial, (file) => file.relativePath.slice(file.relativePath.lastIndexOf("/") + 1));
  if (missing.some((file) => file.relativePath === CALL_HISTORY_PATH)) throw new Error("the backup lists the call history but does not hold it");
  // Counted from a copy of its own in the backup's work folder, so the copy kept stays as the backup held it.
  const work = await mkdtemp(join(backup.work, "calls-"));
  try {
    const db = (await openCopy(join(partial, "CallHistory.storedata"), work))!;
    const profile = profileCalls(db);
    db.close();
    await rename(partial, folder);
    return { kind: "copied", folder, profile };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Counts the calls in a CallHistory.storedata by the app they went through (Apple's phone and FaceTime included), and the days they span. */
export function profileCalls(db: DatabaseSync): CallsProfile {
  const rows = db
    .prepare("SELECT ZSERVICE_PROVIDER AS provider, count(*) AS n, min(ZDATE) AS first, max(ZDATE) AS last FROM ZCALLRECORD GROUP BY 1")
    .all() as Array<{ provider: string | null; n: number; first: number | null; last: number | null }>;
  const byApp = new Map<string, number>();
  for (const { provider, n } of rows) {
    const app = providerOf(provider);
    byApp.set(app, (byApp.get(app) ?? 0) + n);
  }
  const day = (seconds: number) => dayKey(Math.round(seconds * 1000) + APPLE_EPOCH_MS);
  const firsts = rows.flatMap((row) => row.first ?? []);
  const lasts = rows.flatMap((row) => row.last ?? []);
  return {
    calls: rows.reduce((sum, row) => sum + row.n, 0),
    byApp: Object.fromEntries([...byApp].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1))),
    from: firsts.length ? day(Math.min(...firsts)) : null,
    to: lasts.length ? day(Math.max(...lasts)) : null,
  };
}

/** The lines extract-calls prints of what it did: counts only. */
export function extractedLines(result: ExtractedCalls): string[] {
  if (result.kind === "unencrypted") return ["The backup is not encrypted, so it holds no call history: iOS keeps it only in an encrypted backup (Finder's \"Encrypt local backup\")."];
  if (result.kind === "none") return ["The backup is encrypted but lists no call history."];
  if (result.kind === "there") return [`${result.folder} is already there, so the call history was not copied again: it is never written over.`];
  const { profile } = result;
  return [
    `Call history: ${profile.calls} calls${profile.from ? `, ${profile.from} to ${profile.to}` : ""}, into ${result.folder}`,
    ...Object.entries(profile.byApp).map(([app, n]) => `  ${app}: ${n}`),
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { date: { type: "string" } },
  });
  try {
    if (positionals.length > 1) {
      throw new Error("Usage: npm run module -- friend-map extract-calls [<iPhone backup folder, or host:folder>] [--date YYYY-MM-DD]");
    }
    const location = positionals[0] ?? (await finderBackup(homedir()));
    if (!positionals[0]) console.log(`The backup Finder took last: ${location}`);
    const result = await extractCalls(location, archiveFolder(), { date: values.date, password: backupPassword() });
    for (const line of extractedLines(result)) console.log(line);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
