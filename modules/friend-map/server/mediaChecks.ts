// The media warehouse's check for `npm run check-data` (../mediaStore.ts), fast, by the index and each file's size:
// every attachment with a file has its `media` row (the foreign key holds that) and every row's file is there at its
// size. The nightly one, which reads every file through SHA-256, is mediaNightly.ts's. It opens no file as anything but
// bytes.

import type { Db } from "life-archive/sdk/server.ts";
import { holdsSync, mediaFolder } from "../mediaStore.ts";

/** Problems with the index against the warehouse, a line each, at most a few named. */
export function checkMediaIndex(db: Db, dataDir: string): string[] {
  // An archive from before the warehouse: its schema's check says what to run.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'media'").get()) return [];
  const folder = mediaFolder(dataDir);
  const problems: string[] = [];
  const unlisted = (db.prepare("SELECT count(*) AS n FROM attachment a WHERE a.sha256 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media f WHERE f.sha256 = a.sha256)").get() as { n: number }).n;
  if (unlisted > 0) problems.push(`media warehouse: ${unlisted} attachments name a file the index does not list`);
  const absent: string[] = [];
  let count = 0;
  for (const { sha256, size } of db.prepare("SELECT sha256, size FROM media").iterate() as Iterable<{ sha256: string; size: number }>) {
    if (holdsSync(folder, sha256, size)) continue;
    count++;
    if (absent.length < 3) absent.push(sha256.slice(0, 12));
  }
  if (count > 0) problems.push(`media warehouse: ${count} files the index lists are not there at their size (${absent.join(", ")}${count > absent.length ? ", ..." : ""}): fetch them back from the NAS by their hash`);
  return problems;
}
