// The one-time move of the database this module kept while it was called Gear (its id `gear`, until 30 November 2026):
// modules/gear/gear.sqlite of the archive's folder becomes modules/inventory/inventory.sqlite, the same file under its
// new name, the first time anything opens the module's database with this code (the server's start, or an
// `npm run archive` command), before the core's runner opens it. Only an archive that had Gear has anything to move;
// every other finds nothing and goes on.
//
// The file moves alone, whole: its write-ahead log is first folded into it by taking it out of WAL mode, which SQLite
// grants only when no other connection has it open, so a server still running the old code (which holds it open) is
// never moved from under: the open fails, saying so, and the module is broken for that process until it is stopped.
// Nothing is copied, so nothing is left to tidy: the old folder goes when the move leaves it empty, and is left, said,
// when it holds anything else.
//
// SUNSET(sunset-la-inventory-page): when the data has moved. Remove this file, and the `open` that runs it
// (store.ts's INVENTORY_DATABASE), once every archive that had Gear has moved (the owner's alone: Gear was never
// released), which the server's log says once ("moved the inventory's database").

import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { moduleFolder } from "life-archive/sdk/server.ts";

/** The id this module had, and so its folder in the archive's folder. */
const OLD_ID = "gear";

/** The file its database had there. */
const OLD_FILE = `${OLD_ID}.sqlite`;

/** Where its database was, in the archive's folder `folder`. */
export const gearDatabaseFile = (folder: string): string => join(moduleFolder(folder, OLD_ID), OLD_FILE);

/**
 * Moves the database at gearDatabaseFile(folder) to `file` when `file` is not there yet and the old one is; does
 * nothing otherwise (an archive that has moved, or that never had Gear). Throws, moving nothing, when another process
 * has the old database open. Says the move in a line through `say`.
 */
export function moveGearOnce(file: string, folder: string, say: (line: string) => void = (line) => console.log(`[inventory] ${line}`)): void {
  if (file === ":memory:" || existsSync(file)) return;
  const old = gearDatabaseFile(folder);
  if (!existsSync(old)) return;
  const db = new DatabaseSync(old);
  try {
    // Folds the write-ahead log into the file and removes it with its index: refused while another connection has it.
    db.exec("PRAGMA journal_mode = DELETE");
  } catch (error) {
    throw new Error(`the database it had as Gear, ${old}, is open in another process (a server still running the code from before it was called Inventory?), so it was not moved: stop that process, then start again (${(error as Error).message})`);
  } finally {
    db.close();
  }
  mkdirSync(dirname(file), { recursive: true });
  renameSync(old, file);
  const oldFolder = dirname(old);
  const left = readdirSync(oldFolder);
  if (left.length === 0) rmdirSync(oldFolder);
  say(`moved the inventory's database from ${old}, where it was kept while the module was called Gear, to ${file}${left.length === 0 ? `, and removed ${oldFolder}, now empty` : `; ${oldFolder} still holds ${left.join(", ")}, left as it is`}`);
}
