// Runs the archive's migrations (db.ts's MIGRATIONS), each step in a transaction of its own.

import { type Db, schemaVersion, transaction } from "life-archive/sdk/server.ts";
import type { MIGRATIONS, MigrationContext } from "./db.ts";

/** Brings the archive open in `db`, its foreign keys off, up to `context.version`, or the last of `migrations`. */
export function migrate(db: Db, migrations: typeof MIGRATIONS, context: MigrationContext): void {
  const latest = context.version ?? migrations.length;
  let version = knownVersion(db, migrations.length);
  while (version < latest) {
    version = transaction(db, () => {
      // Read again under the write lock: another process (the server and an archive command starting together after an
      // update) may have run this step, or every one, while this one waited, and running one twice fails.
      const next = knownVersion(db, migrations.length);
      if (next >= latest) return next;
      const migration = migrations[next]!;
      if (typeof migration === "string") db.exec(migration);
      else migration(db, context);
      // Foreign keys stay off while migrating (SQLite's way to rebuild a table), so they are checked before each commit.
      const broken = db.prepare("PRAGMA foreign_key_check").all();
      if (broken.length > 0) throw new Error(`migration ${next + 1} left ${broken.length} broken references, e.g. ${JSON.stringify(broken[0])}`);
      db.exec(`PRAGMA user_version = ${next + 1}`);
      return next + 1;
    });
  }
}

/** The schema version of the archive open in `db`; refused when it is newer than this code's, `known`. */
function knownVersion(db: Db, known: number): number {
  const version = schemaVersion(db);
  if (version > known) throw new Error(`the archive is at schema version ${version}, newer than this code knows (${known})`);
  return version;
}
