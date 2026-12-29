// What the data folder holds, and for whom: all of it; the media warehouse from its index (files and bytes, per
// platform, and those nothing points at any more); and per platform its messages (its share of archive.sqlite) and its
// exports still on this Mac under platform-exports/ (the zips as they came, and what they unpacked to). The exports that
// have left for the NAS are in their kept lists (exportsLeft.ts). Sizes only: no file is opened, and the archive is only
// read.

import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { type Db, EXPORTS_FOLDER, LIVE_FOLDER, readLeftExports } from "life-archive/sdk/server.ts";

export interface ExportStorage {
  /** The export's folder under platform-exports/<platform>/: its date, or "live". */
  folder: string;
  bytes: number;
  /** The zips at its top, kept as they came. */
  zipBytes: number;
}

export interface PlatformStorage {
  platform: string;
  messages: number;
  /** The platform's share of archive.sqlite: its messages' rows, text index, versions, aliases, reactions and attachments' rows. */
  messageBytes: number;
  exports: ExportStorage[];
  /** Distinct files of the warehouse its attachments point at. */
  mediaFiles: number;
  mediaBytes: number;
}

/** The media warehouse, from its index. */
export interface WarehouseStorage {
  files: number;
  bytes: number;
  /** Files no attachment points at: a version a newer export replaced, or one from a message matched to another record. Removing them is the captain's call. */
  unpointedFiles: number;
  unpointedBytes: number;
}

/** An export that has left for the NAS, from its kept list. */
export interface LeftExportStorage {
  folder: string;
  files: number;
  bytes: number;
  snapshot: string;
  leftAt: string;
}

export interface StorageReport {
  /** Everything under the data folder (a file linked twice counted once). */
  totalBytes: number;
  /** archive.sqlite with its write-ahead log. */
  archiveBytes: number;
  /** The part of archive.sqlite that is messages (shared out among the platforms), and the rest (people, changes, indexes of no one platform). */
  messageTablesBytes: number;
  /** Each folder and file at the top of the data folder. */
  top: Array<{ name: string; bytes: number }>;
  warehouse: WarehouseStorage;
  /** The exports that left for the NAS, each with the snapshot it is kept in. */
  left: LeftExportStorage[];
  platforms: PlatformStorage[];
}

/** The tables whose rows belong to one platform's messages, shared among the platforms by the size of their messages' records. */
const MESSAGE_TABLES = new Set(["message", "message_fts", "message_fts_data", "message_fts_idx", "message_fts_docsize", "message_fts_config", "message_version", "message_alias", "message_chars", "reaction", "attachment"]);

/** friend map's archive in the archive's folder `dataDir`. */
export const archivePath = (dataDir: string): string => join(dataDir, "modules", "friend-map", "archive.sqlite");

export async function storageReport(db: Db, dataDir: string): Promise<StorageReport> {
  const sizes = new FolderSizes();
  const top: Array<{ name: string; bytes: number }> = [];
  for (const name of (await readdir(dataDir)).sort((a, b) => a.localeCompare(b))) {
    // A link is named as what it points at (the vault is a link into iCloud Drive).
    const folder = (await stat(join(dataDir, name)).catch(() => null))?.isDirectory();
    top.push({ name: folder ? `${name}/` : name, bytes: await sizes.of(join(dataDir, name)) });
  }
  const totalBytes = top.reduce((sum, t) => sum + t.bytes, 0);
  // The archive with its write-ahead log, in the module's folder.
  const archiveBytes = (await Promise.all(["", "-wal"].map((suffix) => stat(`${archivePath(dataDir)}${suffix}`).then((s) => s.size, () => 0)))).reduce((a, b) => a + b, 0);

  // Pages of each table and its indexes (dbstat), shared out by each platform's bytes of message records.
  const pages = db.prepare(
    `SELECT coalesce(m.tbl_name, d.name) AS tbl, sum(d.pgsize) AS bytes FROM dbstat d LEFT JOIN sqlite_schema m ON m.name = d.name GROUP BY tbl`,
  ).all() as Array<{ tbl: string; bytes: number }>;
  const messageTablesBytes = pages.filter((p) => MESSAGE_TABLES.has(p.tbl)).reduce((sum, p) => sum + p.bytes, 0);
  const weights = db.prepare(
    `SELECT platform, count(*) AS messages, sum(length(CAST(raw_json AS BLOB)) + coalesce(length(CAST(text AS BLOB)), 0)) AS weight FROM message GROUP BY platform`,
  ).all() as Array<{ platform: string; messages: number; weight: number }>;
  const allWeight = weights.reduce((sum, w) => sum + w.weight, 0) || 1;

  // The warehouse from its index: each file once, and per platform the distinct files its attachments point at.
  const whole = db.prepare("SELECT count(*) AS files, coalesce(sum(size), 0) AS bytes FROM media").get() as { files: number; bytes: number };
  const unpointed = db.prepare(
    "SELECT count(*) AS files, coalesce(sum(size), 0) AS bytes FROM media WHERE NOT EXISTS (SELECT 1 FROM attachment a WHERE a.sha256 = media.sha256)",
  ).get() as { files: number; bytes: number };
  const media = new Map((db.prepare(
    `SELECT platform, count(*) AS files, sum(size) AS bytes FROM (
       SELECT DISTINCT m.platform AS platform, f.sha256 AS sha256, f.size AS size FROM attachment a JOIN message m ON m.id = a.message_id JOIN media f ON f.sha256 = a.sha256
     ) GROUP BY platform`,
  ).all() as Array<{ platform: string; files: number; bytes: number }>).map((row) => [row.platform, row]));

  const platformNames = new Set<string>([
    ...weights.map((w) => w.platform),
    ...(await subfolders(join(dataDir, EXPORTS_FOLDER))),
  ]);
  const platforms: PlatformStorage[] = [];
  for (const platform of [...platformNames].sort()) {
    const weight = weights.find((w) => w.platform === platform);
    const report: PlatformStorage = {
      platform, messages: weight?.messages ?? 0, messageBytes: Math.round(messageTablesBytes * (weight?.weight ?? 0) / allWeight), exports: [],
      mediaFiles: media.get(platform)?.files ?? 0, mediaBytes: media.get(platform)?.bytes ?? 0,
    };
    platforms.push(report);
    for (const folder of await subfolders(join(dataDir, EXPORTS_FOLDER, platform))) {
      const root = join(dataDir, EXPORTS_FOLDER, platform, folder);
      const zips = (await readdir(root, { withFileTypes: true })).filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".zip"));
      let zipBytes = 0;
      for (const zip of zips) zipBytes += (await stat(join(root, zip.name))).size;
      report.exports.push({ folder, bytes: await sizes.of(root), zipBytes });
    }
    // Live first, then the exports newest first, as the archive prefers them.
    report.exports.sort((a, b) => (a.folder === LIVE_FOLDER ? -1 : b.folder === LIVE_FOLDER ? 1 : b.folder.localeCompare(a.folder)));
  }
  const left = (await readLeftExports(dataDir)).map(({ folder, files, snapshot, leftAt }) => ({
    folder, files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0), snapshot, leftAt,
  }));
  return {
    totalBytes, archiveBytes, messageTablesBytes, top,
    warehouse: { files: whole.files, bytes: whole.bytes, unpointedFiles: unpointed.files, unpointedBytes: unpointed.bytes },
    left, platforms,
  };
}

async function subfolders(folder: string): Promise<string[]> {
  return (await readdir(folder, { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
}

/** Bytes under a path, each file counted once however many links it has (an APFS clone, which shares its blocks, is counted in full). */
class FolderSizes {
  private readonly seen = new Set<string>();

  async of(path: string): Promise<number> {
    const info = await stat(path).catch(() => null);
    if (!info) return 0;
    if (!info.isDirectory()) return this.count(info);
    let bytes = 0;
    for (const entry of await readdir(path, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      bytes += this.count(await stat(join(entry.parentPath, entry.name)));
    }
    return bytes;
  }

  private count(info: { dev: number; ino: number; size: number; nlink: number }): number {
    if (info.nlink <= 1) return info.size;
    const key = `${info.dev}:${info.ino}`;
    if (this.seen.has(key)) return 0;
    this.seen.add(key);
    return info.size;
  }
}
