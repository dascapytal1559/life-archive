// The attached links' made-up data, for `npm run testing-data` and the tests: links an agent attached as the owner asked,
// to the day before today, the made-up journal's day (the journal module's fixture writes it): one with his words for it
// and one with the page's title alone. Every address is a made-up page of example.com or example.org (RFC 2606's names
// set aside for examples), never anyone's.

import type { DatabaseSync } from "node:sqlite";
import { addDays, dayKey, wallClock } from "life-archive/sdk/server.ts";
import { LinkStore } from "../server/store.ts";

/** The made-up links, as an agent would hand them over. */
export const MADE_UP_LINKS = [
  { url: "https://www.example.com/watch?v=made-up-moon-talk", caption: "The talk on the moons we watched after dinner", title: "A made-up talk on icy moons" },
  { url: "https://example.org/articles/made-up-bread", caption: null, title: "A made-up recipe for sourdough" },
] as const;

/** Writes the made-up links into the module's database `db`. */
export function writeMadeUpLinks(db: DatabaseSync, now = Date.now()): void {
  const day = addDays(dayKey(now), -1);
  new LinkStore(db, { rowsAt: () => [] }).attach({ day }, day, MADE_UP_LINKS, "testing-data", wallClock(day, "21:10"));
}
