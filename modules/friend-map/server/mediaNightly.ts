// The media warehouse's nightly check (../mediaStore.ts), before the NAS's snapshot: every file read through SHA-256, so
// a damaged file is found within a day and fetched back by its hash from the NAS's never-forgotten snapshot; then any
// exports due to leave (exportsLeave.ts). It opens no file as anything but bytes.

import { type Db, Effect, type NightlyRun, transaction } from "life-archive/sdk/server.ts";
import { clearStaleIncoming, mediaFolder, verifyWarehouse } from "../mediaStore.ts";
import { nightlyLeave } from "./exportsLeave.ts";

/** What the warehouse does before each night's snapshot: the full check, then any exports due to leave. */
export const mediaNightly = (db: Db, dataDir: string, run: NightlyRun) =>
  Effect.gen(function* () {
    const folder = mediaFolder(dataDir);
    const check = yield* Effect.promise(() => verifyWarehouse(folder));
    const bad = check.damaged.length + check.misnamed.length;
    run.log(`friend-map: the media warehouse: ${check.files} files read through SHA-256, ${(check.bytes / 1e9).toFixed(1)} GB, ${bad === 0 ? "every one matches its name" : `${bad} DO NOT MATCH`}`);
    if (!run.dryRun) {
      const removed = yield* Effect.promise(() => clearStaleIncoming(folder));
      if (removed > 0) run.log(`friend-map: removed ${removed} files a stopped process left in the warehouse's .incoming`);
      // The check's date on every file it read and found whole.
      const now = Date.now();
      const mark = db.prepare("UPDATE media SET checked_at = ? WHERE sha256 = ?");
      transaction(db, () => {
        for (const sha256 of check.whole) mark.run(now, sha256);
      });
    }
    if (bad > 0) return yield* Effect.fail(new Error(`the media warehouse holds ${bad} damaged or misnamed files: ${[...check.damaged, ...check.misnamed].slice(0, 5).map((name) => name.slice(0, 12)).join(", ")}: fetch each back from the NAS by its hash`));
    yield* nightlyLeave(db, dataDir, run);
  });
