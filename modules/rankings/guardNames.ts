// The rankings module's private names for the privacy check (found by its place, server/privacyScan/moduleNames.ts): the name of each person whose ranking the owner keeps (the owner's own has
// none), read from its database in the archive's folder (modules/rankings/rankings.sqlite), opened read-only, afresh
// each time the check runs.
//
// Self-contained: Node's own modules, and of the SDK its types alone, imported with `import type`, which Node erases.
// A check loads this file outside the server, where the SDK's values would bring the whole core in.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Dictionary, GuardNames } from "life-archive/sdk/server.ts";

/** Its database in the archive's folder `archiveDir`. */
export const rankingsFile = (archiveDir: string): string => join(archiveDir, "modules", "rankings", "rankings.sqlite");

/** Its names where it has a database, said by the database's path; none without one. */
export const guardNames: GuardNames = (archiveDir) => {
  const file = rankingsFile(archiveDir);
  return existsSync(file) ? { source: file, read: () => readNames(file) } : null;
};

/** The people's names its rankers are kept by, each once, read-only. */
export function readNames(file: string): Partial<Dictionary> {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 10_000 });
  try {
    // A database the module has not made its tables in yet names no one.
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'ranker'").get()) return { person_names: [] };
    const rows = db.prepare("SELECT DISTINCT name FROM ranker WHERE name IS NOT NULL ORDER BY id").all() as Array<{ name: string }>;
    return { person_names: rows.map((row) => row.name) };
  } finally {
    db.close();
  }
}
