// When a chat export leaves the Mac (`npm run archive -- exports leave`; docs/data.md's "The originals on the NAS"). The
// NAS keeps every export for good; the Mac keeps the database and the media warehouse. An export leaves only when all
// of these hold, or it stays:
//
//   1. the newest import of it and of each part of it, by each connector, succeeded (or that connector's later import
//      of the whole folder did), and check-data finds nothing wrong now
//   2. the warehouse holds every file its messages point at, each read through SHA-256 now
//   3. the NAS gives it back whole: restored from a kept snapshot and compared byte for byte with the Mac's
//   4. that snapshot is at least two nights old (the core's SNAPSHOT_AGE_MS: once the wait for the NAS's second disk,
//      which no longer copies the backup; it goes at contract 6)
//   5. it has been here two weeks (counted from the warehouse's move, for an export older than that)
//   6. a list of its files and the snapshot's id is written, before anything is removed
//
// A live bridge's old folder (<platform>/live/, from before bridges stored straight into the warehouse) has no import
// of its own: it passes the same checks but the first, and leaves by hand, as nothing writes to it any more.
//
// The nightly pass takes only exports imported after the warehouse's move. Those from before it leave by hand
// (`exports leave --apply`), in a supervised run, by the captain's word of 23 November 2026; so does any export an
// import from before the move may have taken though its label cannot say (importedAfterMove). Never read here: any
// file as anything but bytes; never said: a path inside an export, which may name a chat (insideHidden).

import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  bringBackExport, type Db, Effect, EXPORTS_FOLDER, type ExportFile, getMeta, hashedFiles, isDay, keptSnapshotOf, type LeftExport, LIVE_FOLDER, type NightlyRun, openNasRestic,
  readLeftExport, removeExport, type Restic, restoreExport, runPromise, writeLeftExport,
} from "life-archive/sdk/server.ts";
import { mediaFile, mediaFolder, sha256OfFile } from "../mediaStore.ts";
import { checkFriendMap } from "./checkData.ts";
import { DATED_FOLDER } from "./fileRanks.ts";
import { MOVED_AT } from "./mediaMove.ts";

/** The platforms whose exports are chat exports the warehouse has taken in. Others' modules read theirs in place, and they stay. */
export const LEAVING_PLATFORMS = ["messenger", "instagram", "imessage", "whatsapp", "wechat", "signal", "x", "discord"] as const;
/** The platforms with a live bridge's old folder of copies. */
const LIVE_PLATFORMS = ["telegram", "whatsapp"] as const;
/** How long an export stays on the Mac after it came. */
export const STAYS_MS = 14 * 86_400_000;
/** At the top of a folder of `imessage`: this Mac's own rolling copy of Messages, not an export. */
const ROLLING_COPY = "chat.db";

/** One export and how it stands against the checks. */
export interface ExportVerdict {
  /** From the archive's folder: platform-exports/<platform>/<date>. */
  folder: string;
  /** Why it stays, by the first check it failed; null when it may leave. */
  stays: string | null;
  /** For an export that may leave: what the kept list will hold. */
  left?: LeftExport;
}

/** A path inside an export: its folder, then what is past it, to the end of its line. */
const INSIDE_EXPORT = new RegExp(`(${EXPORTS_FOLDER}/[^/\\s'"]+/[^/\\s'"]+)/[^\\n]*`, "g");

/**
 * `text` with each path inside an export cut to the export's folder, the rest of its line left out: a name past the
 * folder (a Meta download's `messages/inbox/<chat>/`, say) may name a chat, which the messages' privacy covers. So
 * every reason an export stays, and every error its checks end with, says at most which export, however the commands
 * that print them (`exports leave`, `exports prune copies`, the nightly pass) are run.
 */
export function insideHidden(text: string): string {
  return text.replace(INSIDE_EXPORT, "$1/… (the rest left out: a path inside an export may name a chat)");
}

/** `effect` with whatever it fails or dies with said through insideHidden, as a failure. */
const hidingInside = <A, E extends { message: string }, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, Error, R> =>
  effect.pipe(
    Effect.mapError((error) => new Error(insideHidden(error.message))),
    Effect.catchDefect((defect) => Effect.fail(new Error(insideHidden(defect instanceof Error ? defect.message : String(defect))))),
  );

/** The export folder `path` is in (platform-exports/<platform>/<date>), or null when it is in none. */
function exportOf(path: string): string | null {
  const parts = path.split("/");
  return parts[0] === EXPORTS_FOLDER && parts.length >= 3 ? parts.slice(0, 3).join("/") : null;
}

/** The chat exports on this Mac, by folder from the archive's folder: dated, of LEAVING_PLATFORMS, and not the Mac's rolling copy; and the live bridges' old folders. */
export async function exportsOnMac(dataDir: string): Promise<string[]> {
  const found: string[] = [];
  for (const platform of LEAVING_PLATFORMS) {
    const root = join(dataDir, EXPORTS_FOLDER, platform);
    for (const entry of (await readdir(root, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || !DATED_FOLDER.test(entry.name)) continue;
      if (platform === "imessage" && existsSync(join(root, entry.name, ROLLING_COPY))) continue;
      found.push(`${EXPORTS_FOLDER}/${platform}/${entry.name}`);
    }
  }
  for (const platform of LIVE_PLATFORMS) {
    if (existsSync(join(dataDir, EXPORTS_FOLDER, platform, LIVE_FOLDER))) found.push(`${EXPORTS_FOLDER}/${platform}/${LIVE_FOLDER}`);
  }
  return found;
}

/** One import of an export, or of a file or files in it. */
interface ExportImport {
  id: number;
  connector: string;
  label: string;
  status: string;
  started_at: number;
}

/** How an import of several sources at once is labelled: its first, and how many more (server/connectors/host.ts). */
const SEVERAL = / and \d+ more$/;

/**
 * The imports of this export's folder, newest first: those labelled with it or with a file or files in it (the first
 * of an import of several, whose label names only that one, among them); and, for an export imported before its
 * imports were labelled by folder (Messenger's first, labelled messages.zip and fb-messages-export), those the
 * warehouse records as first bringing a file from it, with every other import by the same connector under the same
 * name, as the same source imported again (unless one of them brought another export's files: `sharedName`). A live
 * bridge's old folder has none: its files' first imports are the
 * bridge's syncs, which are no import of it.
 */
function importsOf(db: Db, folder: string): ExportImport[] {
  const inside = (path: string) => path === folder || path.startsWith(`${folder}/`);
  const columns = "id, connector, label, status, started_at";
  const platform = `${folder.split("/").slice(0, 2).join("/")}/`;
  const found = new Map<number, ExportImport>();
  const add = (rows: unknown[]) => {
    for (const row of rows as ExportImport[]) found.set(row.id, row);
  };
  add((db.prepare(`SELECT ${columns} FROM source WHERE substr(label, 1, ?) = ?`).all(platform.length, platform) as unknown as ExportImport[])
    .filter((row) => inside(row.label.replace(SEVERAL, ""))));
  if (!folder.endsWith(`/${LIVE_FOLDER}`)) {
    const brought = db.prepare(
      `SELECT ${columns} FROM source WHERE id IN (SELECT first_source_id FROM media WHERE origin_path = ? OR substr(origin_path, 1, ?) = ?)`,
    ).all(folder, folder.length + 1, `${folder}/`) as unknown as ExportImport[];
    add(brought);
    const same = db.prepare(`SELECT ${columns} FROM source WHERE connector = ? AND label = ?`);
    for (const each of brought) if (!each.label.startsWith(`${EXPORTS_FOLDER}/`)) add(same.all(each.connector, each.label));
  }
  return [...found.values()].sort((a, b) => b.started_at - a.started_at || b.id - a.id);
}

/**
 * The earliest `folder` can have come, by the day its name begins with: the start of that day in the furthest-ahead
 * time zone (UTC+14); null when its name holds no day.
 */
function cameFrom(folder: string): number | null {
  const day = folder.split("/").at(-1)!.slice(0, 10);
  const start = isDay(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  return Number.isNaN(start) ? null : start - 14 * 3_600_000;
}

/**
 * Why an import of several sources at once may have taken `folder` though its label cannot say (it names only its
 * first, another export of the same platform), or null. Such an import is never guessed to have left this one alone,
 * unless it started before `folder` can have come (cameFrom): so one such import never holds back the exports made
 * after it.
 */
function takenWithOthers(db: Db, folder: string): string | null {
  const platform = folder.split("/").slice(0, 2).join("/");
  const came = cameFrom(folder);
  const several = (db.prepare("SELECT label, started_at FROM source WHERE substr(label, 1, ?) = ?").all(platform.length + 1, `${platform}/`) as Array<{ label: string; started_at: number }>)
    .filter(({ started_at }) => came === null || started_at >= came)
    .map(({ label }) => label)
    .filter((label) => SEVERAL.test(label))
    .map((label) => label.replace(SEVERAL, ""))
    .filter((first) => first !== folder && !first.startsWith(`${folder}/`));
  return several.length > 0 ? `an import took several exports at once and names only the first (${exportOf(several[0]!) ?? several[0]}), so whether it took this one cannot be told` : null;
}

/**
 * Why an import under the old file name of an import that brought a file from `folder` may have been of another
 * export (it first brought a file from outside `folder`), or null. Such a name is never guessed to be this one's alone.
 */
function sharedName(db: Db, folder: string): string | null {
  if (folder.endsWith(`/${LIVE_FOLDER}`)) return null;
  const outside = db.prepare(
    `SELECT DISTINCT m.origin_path FROM source brought
     JOIN source other ON other.connector = brought.connector AND other.label = brought.label
     JOIN media m ON m.first_source_id = other.id
     WHERE brought.id IN (SELECT first_source_id FROM media WHERE origin_path = ? OR substr(origin_path, 1, ?) = ?)
       AND substr(brought.label, 1, ?) <> ?
       AND NOT (m.origin_path IS NOT NULL AND (m.origin_path = ? OR substr(m.origin_path, 1, ?) = ?))
     LIMIT 1`,
  ).get(folder, folder.length + 1, `${folder}/`, EXPORTS_FOLDER.length + 1, `${EXPORTS_FOLDER}/`, folder, folder.length + 1, `${folder}/`) as { origin_path: string | null } | undefined;
  if (!outside) return null;
  const from = outside.origin_path === null ? "no recorded folder" : (exportOf(outside.origin_path) ?? "outside the exports' folder");
  return `an import under the same file's name also brought files from ${from}, so which export it was of cannot be told`;
}

/** Whether the newest import of some (connector, label) did not succeed, with no later success of that connector on the whole folder. */
function anImportFailed(imports: readonly ExportImport[], folder: string): boolean {
  const newest = new Map<string, ExportImport>();
  for (const each of imports) {
    const key = JSON.stringify([each.connector, each.label]);
    if (!newest.has(key)) newest.set(key, each);
  }
  return [...newest.values()].some((last) => last.status !== "ok" && !imports.slice(0, imports.indexOf(last)).some((later) => later.status === "ok" && later.connector === last.connector && later.label === folder));
}

/**
 * Whether `folder` was surely first imported after the warehouse's move, so the nightly pass may take it: its first
 * import on record came after the move, and no import before the move may have taken it unseen (unseenBeforeMove).
 */
export function importedAfterMove(db: Db, folder: string): boolean {
  const movedAt = Number(getMeta(db, MOVED_AT) ?? 0);
  const imports = importsOf(db, folder);
  const first = imports.at(-1)?.started_at ?? null;
  return movedAt > 0 && first !== null && first > movedAt && !unseenBeforeMove(db, folder, movedAt, imports);
}

/**
 * Whether an import from before the warehouse's move may have read `folder` though its label cannot say so: one of
 * its platform's, or by a connector that has imported it, that is no live bridge's sync, started between when `folder`
 * can have come (cameFrom) and the move, and labelled by what names no one folder (an import of several, which names
 * only its first; or a file's name from outside the archive's folder). Such an import is never guessed to have left
 * this one alone: the export is then one from before the move, which leaves only by hand.
 */
function unseenBeforeMove(db: Db, folder: string, movedAt: number, imports: readonly ExportImport[]): boolean {
  const platform = folder.split("/")[1]!;
  const connectors = [...new Set(imports.map((each) => each.connector))];
  const labels = db.prepare(
    `SELECT label FROM source WHERE (platform = ? OR connector IN (SELECT value FROM json_each(?))) AND kind <> 'live' AND started_at >= ? AND started_at <= ?`,
  ).all(platform, JSON.stringify(connectors), cameFrom(folder) ?? 0, movedAt) as Array<{ label: string }>;
  return labels.some(({ label }) => SEVERAL.test(label) || !label.startsWith(`${EXPORTS_FOLDER}/`));
}

/**
 * Why the warehouse does not stand for `folder`'s attachments (check 2), or null: each distinct file named by an
 * attachment of its imports, of a message they first or last touched, or by a row that came from it, read through
 * SHA-256 now.
 */
async function warehouseProblem(db: Db, dataDir: string, folder: string, sources: readonly number[]): Promise<string | null> {
  const marks = sources.map(() => "?").join(", ");
  const rows = db.prepare(
    `SELECT sha256 FROM attachment WHERE sha256 IS NOT NULL AND source_id IN (${marks})
     UNION SELECT a.sha256 FROM attachment a JOIN message m ON m.id = a.message_id
       WHERE a.sha256 IS NOT NULL AND (m.first_source_id IN (${marks}) OR m.last_source_id IN (${marks}))
     UNION SELECT sha256 FROM media WHERE origin_path = ? OR substr(origin_path, 1, ?) = ?`,
  ).all(...sources, ...sources, ...sources, folder, folder.length + 1, `${folder}/`) as Array<{ sha256: string }>;
  const warehouse = mediaFolder(dataDir);
  let bad = 0;
  for (const { sha256 } of rows) {
    const read = await sha256OfFile(mediaFile(warehouse, sha256)).catch(() => null);
    if (read !== sha256) bad++;
  }
  return bad > 0 ? `the warehouse does not hold ${bad} of the ${rows.length} files its messages point at, whole` : null;
}

/**
 * Whether `folder` holds what no import reads as an export of its own, so check 1 has no import to look at: a live
 * bridge's old folder, and a copy of this Mac's Contacts, which the imports read only to name people.
 */
export function noImportOfItsOwn(folder: string): boolean {
  return folder.endsWith(`/${LIVE_FOLDER}`) || folder.startsWith(`${EXPORTS_FOLDER}/${ADDRESS_BOOKS}/`);
}

/** The platform folder of the address book's copies. */
export const ADDRESS_BOOKS = "addressbook";

/**
 * The latest `folder` can have come, when no import says: the end of the day its name begins with, in any time zone
 * (a day's slack after the end of that day in UTC), or 0 when its name holds no day.
 */
function cameBy(folder: string): number {
  const day = folder.split("/").at(-1)!.slice(0, 10);
  const start = isDay(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  return Number.isNaN(start) ? 0 : start + 2 * 86_400_000;
}

/**
 * Why `folder` stays by the checks that read only the database (its imports and its two weeks), or null: they come
 * before anything reaches the NAS. Its two weeks run from when it came (its first import, or for one with no import of
 * its own the day its name says), from the warehouse's move for one older than that, and from when it came back from
 * the NAS (`broughtBackAt`, its kept list's) for one brought back.
 */
export function staysBeforeNas(db: Db, folder: string, now: number, broughtBackAt: number | null = null): string | null {
  const stays = staysByDatabase(db, folder, now, broughtBackAt);
  return stays === null ? null : insideHidden(stays);
}

/** staysBeforeNas's checks, its reason as they word it, before insideHidden. */
function staysByDatabase(db: Db, folder: string, now: number, broughtBackAt: number | null): string | null {
  const imports = importsOf(db, folder);
  const movedAt = Number(getMeta(db, MOVED_AT) ?? 0);
  if (!(movedAt > 0)) return "the warehouse's move has not run";
  const own = !noImportOfItsOwn(folder);
  if (own && imports.length === 0) return "no import of it is on record";
  if (own && anImportFailed(imports, folder)) return "the newest import of it, or of a part of it, did not succeed";
  const unsure = takenWithOthers(db, folder) ?? sharedName(db, folder);
  if (unsure) return unsure;
  const arrived = Math.max(own ? imports.at(-1)!.started_at : cameBy(folder), movedAt, broughtBackAt ?? 0);
  const since = broughtBackAt !== null && arrived === broughtBackAt ? " since it came back from the NAS" : "";
  return now - arrived < STAYS_MS ? `it has been here ${Math.floor((now - arrived) / 86_400_000)} days of the 14${since}` : null;
}

/** When `folder` was last brought back from the NAS, from its kept list, while it is on the Mac; null when it never left, or is away. */
export async function broughtBackAt(dataDir: string, folder: string): Promise<number | null> {
  const left = await readLeftExport(dataDir, folder);
  if (!left?.broughtBackAt || !existsSync(join(dataDir, folder))) return null;
  const at = Date.parse(left.broughtBackAt);
  return Number.isNaN(at) ? null : at;
}

/** How `folder` stands against every check, with `restic` on the NAS (each check in turn, the costly ones last). */
export const judgeExport = (db: Db, dataDir: string, restic: Restic, folder: string, now: number) =>
  hidingInside(Effect.gen(function* () {
    const verdict = (stays: string | null, left?: LeftExport): ExportVerdict => ({ folder, stays: stays === null ? null : insideHidden(stays), ...(left ? { left } : {}) });
    const waiting = staysBeforeNas(db, folder, now, yield* Effect.promise(() => broughtBackAt(dataDir, folder)));
    if (waiting) return verdict(waiting);
    const problems = checkFriendMap(db, dataDir);
    if (problems.length > 0) return verdict(`check-data names ${problems.length} problems`);
    const held = yield* Effect.promise(() => warehouseProblem(db, dataDir, folder, importsOf(db, folder).map((i) => i.id)));
    if (held) return verdict(held);
    const snapshot = yield* keptSnapshotOf(restic, folder, now);
    if (!snapshot) return verdict("no kept snapshot two nights old holds it yet");
    const mine = yield* Effect.promise(() => hashedFiles(join(dataDir, folder)));
    if (mine.others.length > 0) return verdict(`it holds ${mine.others.length} entries that are not files`);
    const differs = yield* restoreExport({ dataDir, restic, folder, snapshot: snapshot.id, wanted: mine.files });
    if (differs) return verdict(`the NAS's copy differs: ${differs}`);
    return verdict(null, { folder, snapshot: snapshot.id, snapshotTime: snapshot.time, leftAt: new Date(now).toISOString(), files: mine.files satisfies ExportFile[] });
  }));

/** Whether an export imported after the move has been here its two weeks (since it came back, for one brought back), so the nightly pass should judge it. */
async function isDue(db: Db, dataDir: string, folder: string, now: number): Promise<boolean> {
  if (!importedAfterMove(db, folder)) return false;
  const came = Math.max(importsOf(db, folder).at(-1)!.started_at, (await broughtBackAt(dataDir, folder)) ?? 0);
  return now - came >= STAYS_MS;
}

/** Keeps the list of an export whose checks all passed, then removes it from the Mac. */
export async function letLeave(dataDir: string, left: LeftExport): Promise<void> {
  await writeLeftExport(dataDir, left);
  await removeExport(dataDir, left.folder);
}

/**
 * `exports leave [<platform>/<date> ...] [--apply]`: how each stands, and with `apply` each that passes leaves.
 * `afterMoveOnly` is the nightly pass's: it judges only exports imported after the warehouse's move.
 */
export const leaveExports = (db: Db, dataDir: string, restic: Restic, { names, apply, afterMoveOnly = false, now = Date.now(), log }: { names?: readonly string[]; apply: boolean; afterMoveOnly?: boolean; now?: number; log: (line: string) => void }) =>
  Effect.gen(function* () {
    const known = yield* Effect.promise(() => exportsOnMac(dataDir));
    const wanted = names?.length ? names.map((name) => (name.startsWith(`${EXPORTS_FOLDER}/`) ? name : `${EXPORTS_FOLDER}/${name}`)) : known;
    const unknown = wanted.filter((folder) => !known.includes(folder));
    if (unknown.length > 0) return yield* Effect.fail(new Error(`not a chat export on this Mac: ${unknown.join(", ")}`));
    let left = 0;
    for (const folder of wanted) {
      if (afterMoveOnly && !importedAfterMove(db, folder)) continue;
      const verdict = yield* judgeExport(db, dataDir, restic, folder, now);
      if (verdict.stays) {
        log(`${folder} stays: ${verdict.stays}`);
        continue;
      }
      if (!apply) {
        log(`${folder} may leave: all six checks pass (${verdict.left!.files.length} files, snapshot ${verdict.left!.snapshot.slice(0, 8)})`);
        continue;
      }
      yield* Effect.promise(() => letLeave(dataDir, verdict.left!));
      left++;
      log(`${folder} left the Mac: its ${verdict.left!.files.length} files are in snapshot ${verdict.left!.snapshot.slice(0, 8)} on the NAS, and listed in archive/exports-left/`);
    }
    return left;
  });

/** The nightly pass (sdk/server.ts's `nightly`): the exports imported since the move that are due leave; the rest are left for the supervised run. */
export const nightlyLeave = (db: Db, folder: string, run: NightlyRun) =>
  hidingInside(Effect.gen(function* () {
    if (run.dryRun) {
      run.log("friend-map: a dry run: no export leaves the Mac");
      return;
    }
    // Most nights nothing is due: the NAS is reached only for an export that is.
    const now = Date.now();
    const due = yield* Effect.promise(async () => {
      const due: string[] = [];
      for (const name of await exportsOnMac(folder)) if (await isDue(db, folder, name, now)) due.push(name);
      return due;
    });
    if (due.length === 0) return;
    const restic = yield* openNasRestic;
    const left = yield* leaveExports(db, folder, restic, { names: due, apply: true, afterMoveOnly: true, now, log: (line) => run.log(`friend-map: ${line}`) });
    if (left > 0) run.log(`friend-map: ${left} ${left === 1 ? "export" : "exports"} left the Mac for the NAS`);
  }));

/** `exports from-nas <platform>/<date>`: brings one back to where it was, checked against its list. */
export async function fromNas(dataDir: string, name: string, log: (line: string) => void): Promise<void> {
  const folder = name.startsWith(`${EXPORTS_FOLDER}/`) ? name : `${EXPORTS_FOLDER}/${name}`;
  const left = await readLeftExport(dataDir, folder);
  if (!left) throw new Error(`${folder} has no kept list: it has not left this Mac`);
  await runPromise(Effect.gen(function* () {
    const restic = yield* openNasRestic;
    yield* bringBackExport({ dataDir, restic, left });
  }));
  log(`${folder} is back, its ${left.files.length} files the same as the list. It leaves again by the same rule, two weeks from now at the soonest; nothing here needs a re-upload.`);
}

/**
 * The phone exports of Messenger that have left and are not back (the repair of unsent texts reads them): when any is,
 * `repair messenger-phone-chats` refuses rather than read "no texts" for them.
 */
export function leftAndAway(dataDir: string, left: readonly LeftExport[]): string[] {
  return left.filter((l) => l.folder.startsWith(`${EXPORTS_FOLDER}/messenger/`) && !existsSync(join(dataDir, l.folder))).map((l) => l.folder);
}
