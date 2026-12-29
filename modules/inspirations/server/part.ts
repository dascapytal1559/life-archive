// The inspirations open over the module's database (db.ts): their store and their own change log, the one object
// the routes, the work and the commands share (module.ts). Opened once a database, its change log pruned to its last
// KEEP_DAYS days as it opens.

import { Changes, type Db } from "life-archive/sdk/server.ts";
import { INSPIRATION_LOG_TABLES, inspirationsDescriber } from "./changeLog.ts";
import { InspirationMap } from "./mapStore.ts";
import { SeenStore } from "./seen.ts";
import { Inspirations } from "./store.ts";

/** The inspirations open over their database. */
export interface InspirationsPart {
  /** Their items, saves, files, tags and the server's queue (store.ts). */
  readonly store: Inspirations;
  /** What an agent saw of each item on the visits' host, and its description and words (seen.ts). */
  readonly seen: SeenStore;
  /** Their map: the AI's descriptions, the vectors, the clusters and points of either set (mapStore.ts). */
  readonly map: InspirationMap;
  /** Their change log: every edit of his to them, each undoable. */
  readonly changes: Changes;
}

const opened = new WeakMap<Db, InspirationsPart>();

/** The inspirations over the database `db`, opened the first time it is asked for. */
export function openInspirations(db: Db): InspirationsPart {
  let part = opened.get(db);
  if (!part) {
    const changes = new Changes(db, { tables: INSPIRATION_LOG_TABLES, describe: inspirationsDescriber(db) });
    changes.prune();
    part = { store: new Inspirations(db), seen: new SeenStore(db), map: new InspirationMap(db), changes };
    opened.set(db, part);
  }
  return part;
}
