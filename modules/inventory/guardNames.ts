// The inventory module's private names for the privacy check (found by its place, server/privacyScan/moduleNames.ts): the name of each person who owns an item of the inventory, but the owner of
// the archive (kept as "me"), read from its database in the archive's folder (modules/inventory/inventory.sqlite),
// opened read-only, afresh each time the check runs.
//
// Self-contained: Node's own modules, and of the SDK its types alone, imported with `import type`, which Node erases.
// A check loads this file outside the server, where the SDK's values would bring the whole core in. wire.ts's HIS_OWN is written out below for the same reason.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Dictionary, GuardNames } from "life-archive/sdk/server.ts";

/** Its names where it has a database, said by the database's path; none without one. */
export const guardNames: GuardNames = (archiveDir) => {
  const file = join(archiveDir, "modules", "inventory", "inventory.sqlite");
  return existsSync(file) ? { source: file, read: () => readNames(file) } : null;
};

/** The other people its items name as their owners, each once, read-only. */
export function readNames(file: string): Partial<Dictionary> {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 10_000 });
  try {
    // A database the module has not given the column yet names no one.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('item') WHERE name = 'owner'").get()) return { person_names: [] };
    const rows = db.prepare("SELECT DISTINCT owner FROM item WHERE owner IS NOT NULL AND owner != 'me' ORDER BY owner").all() as Array<{ owner: string }>;
    return { person_names: rows.map((row) => row.owner) };
  } finally {
    db.close();
  }
}
