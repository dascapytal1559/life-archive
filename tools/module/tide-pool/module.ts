// The tide pool's server half (the SDK's defineModule, imported by the SDK's name): a made-up module that keeps
// what was found in a tide pool on a day in its own database.

import type { DatabaseSync } from "node:sqlite";
import { defineModule, SDK_NAME } from "life-archive/sdk/server.ts";
import { TIDE_POOL, type Find } from "./wire.ts";

/** Keeps a find. */
export function keepFind(db: DatabaseSync, find: Find): void {
  db.prepare("INSERT INTO find (day, what) VALUES (?, ?)").run(find.day, find.what);
}

/** What was found on `day`, in the order kept. */
export const findsOn = (db: DatabaseSync, day: string): string[] =>
  (db.prepare("SELECT what FROM find WHERE day = ? ORDER BY id").all(day) as Array<{ what: string }>).map((row) => row.what);

/** The name this module imports the SDK by, as the SDK itself says it. */
export const IMPORTED_BY = SDK_NAME;

export default defineModule({
  id: TIDE_POOL,
  database: { file: `${TIDE_POOL}.sqlite`, migrations: ["CREATE TABLE find (id INTEGER PRIMARY KEY, day TEXT NOT NULL, what TEXT NOT NULL)"] },
  privacy: { open: ["the tide pool's finds (the tide-pool module: `modules/tide-pool/tide-pool.sqlite`): each find's day and words"] },
});
