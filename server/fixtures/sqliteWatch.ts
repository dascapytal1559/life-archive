// A watch on one module's tables, for a test that runs the archive's own processes (the testing data's builder, the
// server, check-data, the CLI) and holds that nothing but the module touches them: preloaded with
// `node --import <this file>`, it hands every `node:sqlite` import the watched one beside it (sqliteWatched.ts), whose
// connections each have SQLite's authorizer set. Each statement prepared that reads or writes a watched table, or any
// table but `meta` of the module's own database file, is written to the log, one JSON line, unless the module's own
// code is on the stack that prepared it. SQLITE_WATCH (the environment) says what is watched, as JSON: WatchOrder; in a
// process it is not set in (the test's own, which imports this for its types and its path), nothing is watched.

import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

/** This file, for `node --import`. */
export const SQLITE_WATCH_PRELOAD = fileURLToPath(import.meta.url);

/** What SQLITE_WATCH says: where the log goes, which tables are the module's, its database's file name and its folder. */
export interface WatchOrder {
  /** The file each crossing is appended to, one JSON line (WatchedCrossing). */
  readonly log: string;
  /** The module's tables, as a regular expression's source matched against a table's name: `^inspiration(_|$)`. */
  readonly tables: string;
  /** The module's database's file name (`inspirations.sqlite`): every table but `meta` in a connection to it is the module's. */
  readonly file: string;
  /** The module's folder in the checkout: a stack with a frame in it is the module's own. */
  readonly owner: string;
}

/** One statement prepared outside the module that reads or writes one of its tables. */
export interface WatchedCrossing {
  readonly action: "read" | "insert" | "update" | "delete";
  readonly table: string;
  /** The connection's file. */
  readonly database: string;
  readonly stack: string;
}

const WATCHED = new URL("./sqliteWatched.ts", import.meta.url).href;

if (process.env.SQLITE_WATCH) {
  registerHooks({
    resolve: (specifier, context, nextResolve) =>
      specifier === "node:sqlite" && context.parentURL !== WATCHED ? { url: WATCHED, shortCircuit: true } : nextResolve(specifier, context),
  });
}
