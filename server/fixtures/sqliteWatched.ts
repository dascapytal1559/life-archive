// `node:sqlite` as sqliteWatch.ts hands it to a watched process: the same module, but every DatabaseSync has SQLite's
// authorizer set as it opens, which logs each statement prepared outside the module's code that reads or writes one of
// its tables (sqliteWatch.ts's WatchOrder and WatchedCrossing).

import { appendFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import * as sqlite from "node:sqlite";
import type { WatchedCrossing, WatchOrder } from "./sqliteWatch.ts";

const order = JSON.parse(process.env.SQLITE_WATCH ?? "null") as WatchOrder | null;
if (!order) throw new Error("SQLITE_WATCH is not set: say what is watched (sqliteWatch.ts's WatchOrder)");
const tables = new RegExp(order.tables);
const owner = [order.owner, pathToFileURL(order.owner).href];
// Every frame, so the module's own is found however deep below it the statement was prepared.
Error.stackTraceLimit = Infinity;

const { SQLITE_DELETE, SQLITE_INSERT, SQLITE_OK, SQLITE_READ, SQLITE_UPDATE } = sqlite.constants;
const ACTIONS = new Map<number, WatchedCrossing["action"]>([[SQLITE_READ, "read"], [SQLITE_INSERT, "insert"], [SQLITE_UPDATE, "update"], [SQLITE_DELETE, "delete"]]);

/**
 * Sets the authorizer on `db`, which is open; but not on one in memory, which holds only what its process made (a
 * schema built from nothing to describe it, friend map's schema.ts): what was copied into one was read where it was.
 */
function watch(db: sqlite.DatabaseSync): void {
  const database = db.location();
  if (database === null) return;
  const own = basename(database) === order!.file;
  db.setAuthorizer((code, table) => {
    const action = ACTIONS.get(code);
    if (!action || table === null || table.startsWith("sqlite_")) return SQLITE_OK;
    if (!tables.test(table) && !(own && table !== "meta")) return SQLITE_OK;
    const stack = new Error().stack ?? "";
    if (!owner.some((frame) => stack.includes(frame))) appendFileSync(order!.log, `${JSON.stringify({ action, table, database, stack } satisfies WatchedCrossing)}\n`);
    return SQLITE_OK;
  });
}

export class DatabaseSync extends sqlite.DatabaseSync {
  constructor(...args: ConstructorParameters<typeof sqlite.DatabaseSync>) {
    super(...args);
    if (this.isOpen) watch(this);
  }

  override open(): void {
    super.open();
    watch(this);
  }
}

// The rest as it is (a name exported here wins over the same one from `export *`).
export * from "node:sqlite";
