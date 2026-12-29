// The schema step of the media warehouse (../mediaStore.ts): the `media` table, one row per file, and attachments that
// point at their file by its hash, with `local_path` gone.
//
// It runs only once the warehouse holds every file an attachment points at, so it can never leave a row naming a file
// that is not there: on an archive whose media have not moved it refuses, and friend map stays broken, saying what to
// run, until `npm run archive -- migrate media-warehouse --apply` (mediaMove.ts) has copied them in. An archive with no
// attached files (a new one) has nothing to wait for, and its media are in the warehouse from its first day: so this
// step records the move as made then (MOVED_AT), as the move records it for an archive it moved, and its exports leave
// the Mac by the same rule (exportsLeave.ts), by the captain's word of 25 November 2026.
//
// Beside the hash, each attachment keeps how current the import that gave it its file is (`file_rank`), which used to
// be read off its path (fileRanks.ts): the newest export holding a file wins, whatever order exports are imported in.

import { getMeta, mediaTypeOf, setMeta } from "life-archive/sdk/server.ts";
import { holdsSync, mediaFolder } from "../mediaStore.ts";
import type { Db, MigrationContext } from "./db.ts";
import { rankOfFolder } from "./fileRanks.ts";

/** When the archive's media came to be in the warehouse, in its meta: the move's time, or a new archive's first day. Exports imported before it leave the Mac only by hand (exportsLeave.ts). */
export const MOVED_AT = "media_warehouse_at";

const OLD_COPIES = "archive/media/";
const EXPORTS = "platform-exports";

/** How current a stored path's home was: any export over a live folder over an old copy, as the path rule said it. */
export function rankOfOldPath(localPath: string, seenAt: number): string {
  const parts = localPath.split("/");
  if (parts[0] !== EXPORTS || parts.length < 4) return "0";
  return parts[2] === "live" ? "1" : rankOfFolder(parts[2]!, seenAt);
}

interface OldRow {
  id: number;
  sha256: string | null;
  size: number | null;
  local_path: string | null;
  mime: string | null;
  source_id: number;
  started_at: number;
}

/** Why the archive's attachments cannot point at the warehouse yet, or null when every file is there. */
export function warehouseShortfall(rows: readonly Pick<OldRow, "sha256" | "size" | "local_path">[], dataDir: string | undefined): string | null {
  const attached = rows.filter((row) => row.local_path !== null);
  if (attached.length === 0) return null;
  const unhashed = attached.filter((row) => row.sha256 === null || row.size === null).length;
  if (unhashed > 0) return `${unhashed} attachments have a file but no recorded hash or size`;
  if (!dataDir) return `${attached.length} attachments have files, and no archive's folder was given to find them in`;
  const folder = mediaFolder(dataDir);
  const seen = new Set<string>();
  let missing = 0;
  for (const { sha256, size } of attached) {
    const key = `${sha256}:${size}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!holdsSync(folder, sha256!, size!)) missing++;
  }
  return missing > 0 ? `the media warehouse does not hold ${missing} of the ${seen.size} files attachments point at` : null;
}

export function mediaWarehouseMigration(db: Db, context: MigrationContext): void {
  const rows = db.prepare(
    `SELECT a.id, a.sha256, a.size, a.local_path, a.mime, a.source_id, s.started_at
     FROM attachment a JOIN source s ON s.id = a.source_id ORDER BY a.id`,
  ).all() as unknown as OldRow[];
  const shortfall = warehouseShortfall(rows, context.dataDir);
  if (shortfall) {
    throw new Error(`friend map's media have not moved into the warehouse yet (${shortfall}): with the server stopped, run npm run archive -- migrate media-warehouse, then again with --apply`);
  }
  db.exec(`
    CREATE TABLE media (
      sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
      size INTEGER NOT NULL CHECK (size >= 0),
      mime TEXT,
      first_source_id INTEGER REFERENCES source(id),   -- the import that first brought it
      origin_path TEXT,                                -- where it lay in that export, from the archive's folder when inside it; NULL for a live bridge's
      added_at INTEGER NOT NULL,
      checked_at INTEGER                               -- when the nightly check last read it through SHA-256
    ) WITHOUT ROWID;
    CREATE INDEX media_first_source ON media (first_source_id);
    CREATE TABLE attachment_new (
      id INTEGER PRIMARY KEY,
      message_id INTEGER NOT NULL REFERENCES message(id),
      ordinal INTEGER NOT NULL,
      platform_attachment_id TEXT,
      type TEXT NOT NULL,
      filename TEXT,
      mime TEXT,
      size INTEGER,
      sha256 TEXT REFERENCES media(sha256),            -- its file in the warehouse; NULL = the source did not have it
      file_rank TEXT,                                  -- how current the import that gave it its file is (fileRanks.ts)
      source_id INTEGER NOT NULL REFERENCES source(id),
      UNIQUE (message_id, ordinal),
      CHECK ((sha256 IS NULL) = (file_rank IS NULL))
    );
    CREATE INDEX attachment_sha256 ON attachment_new (sha256);
  `);
  const now = Date.now();
  const addMedia = db.prepare("INSERT OR IGNORE INTO media (sha256, size, mime, first_source_id, origin_path, added_at) VALUES (?, ?, ?, ?, ?, ?)");
  const fillMime = db.prepare("UPDATE media SET mime = ? WHERE sha256 = ? AND mime IS NULL");
  const copy = db.prepare(
    `INSERT INTO attachment_new (id, message_id, ordinal, platform_attachment_id, type, filename, mime, size, sha256, file_rank, source_id)
     SELECT id, message_id, ordinal, platform_attachment_id, type, filename, ?, size, ?, ?, source_id FROM attachment WHERE id = ?`,
  );
  for (const row of rows) {
    if (row.local_path === null) {
      // A row with no file points at nothing, whatever hash it once recorded (the move's log keeps it).
      copy.run(row.mime, null, null, row.id);
      continue;
    }
    // Warehouse names carry no extension, so a type only the old file name gave is kept now.
    const mime = row.mime ?? mediaTypeOf(row.local_path).mime ?? null;
    addMedia.run(row.sha256, row.size, mime, row.source_id, row.local_path.startsWith(OLD_COPIES) ? null : row.local_path, now);
    if (mime !== null) fillMime.run(mime, row.sha256);
    copy.run(mime, row.sha256, rankOfOldPath(row.local_path, row.started_at), row.id);
  }
  db.exec(`
    DROP TABLE attachment;
    ALTER TABLE attachment_new RENAME TO attachment;
  `);
  // Nothing was outside the warehouse, so nothing waits for the move: the archive has been in it from now.
  if (!rows.some((row) => row.local_path !== null) && getMeta(db, MOVED_AT) === null) setMeta(db, MOVED_AT, String(now));
}
