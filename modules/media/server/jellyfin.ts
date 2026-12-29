// What an import of Jellyfin's plays did to the diary (module.ts's `afterImport` and `dryRunSaid`), in lines the import
// command says: how many viewings it brought, how many are copies of a viewing already kept (his diary's or
// Letterboxd's) and how many new, and whose time each viewing is shown at now (the Films table's TIME_RANK): Jellyfin's,
// or the time he stated, which Jellyfin's never puts aside.

import type { DatabaseSync } from "node:sqlite";
import { manifest } from "../connectors/jellyfin/manifest.ts";
import { JELLYFIN, OWN } from "./db.ts";
import { Diary, gaveTime, sameViewing } from "./diary.ts";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The lines for the import `sourceId` of connector `connector` into `db`; none for another connector's. */
export function jellyfinLines(db: DatabaseSync, connector: string, sourceId: number): string[] {
  if (connector !== manifest.id) return [];
  const watches = new Diary(db).watches();
  const ids = new Set((db.prepare("SELECT id FROM film_watch WHERE origin = ? AND (first_source_id = ? OR last_source_id = ?)").all(JELLYFIN, sourceId, sourceId) as Array<{ id: number }>).map((row) => row.id));
  const brought = watches.filter((watch) => ids.has(watch.id));
  let joined = 0;
  let stated = 0;
  for (const copy of brought) {
    const others = watches.filter((other) => other.origin !== JELLYFIN && sameViewing(other, copy, watches));
    if (others.length === 0) continue;
    joined++;
    if (others.some(gaveTime)) stated++;
  }
  if (brought.length === 0) return ["Jellyfin: no viewing new or changed."];
  return [
    `Jellyfin: ${plural(brought.length, "viewing", "viewings")} new or changed: ${joined} of a film already logged (your diary or Letterboxd), ${plural(brought.length - joined, "new viewing", "new viewings")}.`,
    `Their times: ${brought.length - stated} shown at the time Jellyfin played them${stated > 0 ? `; ${plural(stated, "keeps", "keep")} the time you gave` : ""}.`,
  ];
}
