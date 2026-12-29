// The testing data's location history (module.ts's `fixtures`): the two made-up exports (timeline.ts) filed as an
// import files them (platform-exports/google-timeline/<export date>/Timeline.json) and kept in the module's database as
// their imports would keep them, the older first, each with its source row, read and applied by the connector's own
// reader and the module's own writer. So the Location page on the testing data shows ten made-up days, and importing
// either file again adds nothing. Then the iPhone recorder's made-up batches (recorder.ts), from a made-up device, read
// and stored as the recorder's door reads and stores them: its layer over the exports' last two days and over today,
// which it alone holds. And his word on one of its trips: that he rode home from the park.

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf, calendarDayStart, wallClock } from "life-archive/sdk/server.ts";
import { readExport } from "../connectors/google-timeline-export/parse.ts";
import { manifest } from "../connectors/google-timeline-export/manifest.ts";
import { applyLocation } from "../server/apply.ts";
import { issueDevice, storeBatch } from "../server/recorder.ts";
import { readBatch } from "../server/recorderBatch.ts";
import { RECORDER_VERSION } from "../wire.ts";
import { recorderBatches, RIDE_HOME } from "./recorder.ts";
import { exportText, firstMadeUpDay, newerExport, olderExport } from "./timeline.ts";

/** Keeps the export `text` in `db` as its import from `label` at `at` would: its source row, then its snapshot and records. */
export function keepExport(db: DatabaseSync, text: string, label: string, at: number): void {
  const sha256 = createHash("sha256").update(text).digest("hex");
  const read = readExport(text, sha256);
  db.exec("BEGIN");
  try {
    const source = Number(
      db
        .prepare("INSERT INTO source (platform, connector, kind, label, content_sha256, started_at, finished_at, status) VALUES (?, ?, 'export', ?, ?, ?, ?, 'ok')")
        .run(manifest.platform, manifest.id, label, sha256, at, at).lastInsertRowid,
    );
    applyLocation([read.snapshot, ...read.records], db, { id: source, platform: manifest.platform, kind: "export", seenAt: at, folder: "" });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Writes the two made-up exports into the testing folder `dataDir` and keeps them in `db`, ten days to `now`'s. */
export async function writeMadeUpTimeline(dataDir: string, db: DatabaseSync, now = Date.now()): Promise<void> {
  const today = calendarDayOf(now);
  const first = firstMadeUpDay(today);
  const exports = [
    { day: addDays(first, 8), text: exportText(olderExport(first)) },
    { day: today, text: exportText(newerExport(first)) },
  ];
  for (const { day, text } of exports) {
    const folder = join("platform-exports", manifest.platform, day);
    await mkdir(join(dataDir, folder), { recursive: true });
    await writeFile(join(dataDir, folder, "Timeline.json"), text);
    keepExport(db, text, `${folder}/Timeline.json`, Math.min(now, calendarDayStart(day) + 12 * 60 * 60 * 1000));
  }
  keepRecorderBatches(db, recorderBatches(first), now);
  // He rode home from the park, and said so that evening.
  const said = wallClock(addDays(first, 8), "21:10");
  db.prepare("INSERT INTO said (record, word, start_at, end_at, said_at) VALUES (?, 'ride', ?, ?, ?)").run(RIDE_HOME, wallClock(addDays(first, 8), "19:28"), wallClock(addDays(first, 8), "19:58"), said);
}

/** Stores the recorder's made-up `batches` as the door would, from a made-up device whose token is thrown away. */
export function keepRecorderBatches(db: DatabaseSync, batches: readonly unknown[], now: number): void {
  issueDevice(db, "sample-phone", now);
  const { id } = db.prepare("SELECT id FROM recorder_device WHERE name = 'sample-phone' AND revoked_at IS NULL").get() as { id: number };
  for (const batch of batches) storeBatch(db, id, readBatch(batch, now, RECORDER_VERSION), now);
}
