// SQLite as every store here opens it (node:sqlite): the connection's type, the schema version a database is at, one
// transaction (a savepoint inside another), the core's stores' migrations run a step at a time, the read-only address
// ATTACH takes, deletes overwritten for good, and the `meta` table each store keeps of itself. The core's database (coreDb.ts), the calendar (server/calendar/db.ts) and
// every module's database (server/modules/store.ts) are opened with these; each store's own schema is its own.

import type { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

/** The schema version of the database open in `db`. */
export function schemaVersion(db: Db): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

/**
 * Runs `work` in a transaction that rolls back if it throws. Inside another
 * transaction it is a savepoint: its work rolls back alone if it throws, and
 * commits with the outer one (so a changeset, changes.ts, holds edits that are
 * transactions of their own).
 */
export function transaction<T>(db: Db, work: () => T): T {
  const nested = db.isTransaction;
  db.exec(nested ? "SAVEPOINT nested" : "BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec(nested ? "RELEASE nested" : "COMMIT");
    return result;
  } catch (error) {
    db.exec(nested ? "ROLLBACK TO nested; RELEASE nested" : "ROLLBACK");
    throw error;
  }
}

/**
 * Brings `db` up to the last of `migrations`, each step in a transaction of its own, `user_version` counting them;
 * refused when it is at a later version than they know. `what` names the database in that refusal. `before` runs in a
 * step's transaction ahead of it, given the version the step makes: throwing there leaves the database as it was.
 */
export function migrateSteps(db: Db, what: string, migrations: readonly string[], before?: (version: number) => void): void {
  let version = knownVersion(db, what, migrations.length);
  while (version < migrations.length) {
    version = transaction(db, () => {
      // Read again under the write lock: another process (the server and an archive command starting together after an
      // update) may have run this step, or every one, while this one waited. Running one twice fails, or passes and
      // sets the version back below what the schema is, so every later open runs steps again and fails.
      const at = knownVersion(db, what, migrations.length);
      if (at === migrations.length) return at;
      before?.(at + 1);
      db.exec(migrations[at]!);
      db.exec(`PRAGMA user_version = ${at + 1}`);
      return at + 1;
    });
  }
}

/** The schema version of the database open in `db`, which `what` names; refused when it is newer than this code's, `known`. */
function knownVersion(db: Db, what: string, known: number): number {
  const version = schemaVersion(db);
  if (version > known) throw new Error(`${what} is at schema version ${version}, newer than this code knows (${known})`);
  return version;
}

/** Whether `error` is SQLite's busy or locked: the database held by another write past its wait, no fault of what was asked. */
export const heldPastWait = (error: Error): boolean => {
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === "number" && [5, 6].includes(code & 0xff);
};

/** A file's read-only address, for ATTACH: what is attached by it can only be read. */
export const readOnlyAddress = (file: string): string => `file:${file.split("/").map(encodeURIComponent).join("/")}?mode=ro`;

/**
 * `work`'s deletes on `db`, for good: with SQLite's secure_delete on, so their bytes are overwritten, and the WAL
 * checkpointed after, so no older page of them stays in it. Outside any transaction of `db`: `work` makes its own.
 * A checkpoint another connection keeps from finishing (one reading an older snapshot: the old pages stay in the WAL)
 * is tried again a few times, each waiting a moment for it (CHECKPOINT_TRIES); still kept, it is said once on standard
 * error, never thrown, as the deletes are made: the next delete for good there, or the last connection to the
 * database closing, empties the log.
 */
export function overwriting<T>(db: Db, work: () => T): T {
  const before = (db.prepare("PRAGMA secure_delete").get() as { secure_delete: number }).secure_delete;
  db.exec("PRAGMA secure_delete = ON");
  let result: T;
  try {
    result = work();
  } finally {
    db.exec(`PRAGMA secure_delete = ${before ? "ON" : "OFF"}`);
  }
  emptyLog(db);
  return result;
}

/**
 * How many times overwriting's checkpoint is tried, and how long each waits for the connections in its way (its busy
 * timeout, in place of the connection's own: ten seconds, which a reader holding a snapshot would take whole each time).
 */
export const CHECKPOINT_TRIES = 4;
const CHECKPOINT_WAIT_MS = 250;

/** What `PRAGMA wal_checkpoint(TRUNCATE)` answers: whether it was kept from finishing, and the log's pages (-1 when there is no log). */
interface Checkpoint {
  readonly busy: number;
  readonly log: number;
}

/** Checkpoints `db`'s WAL and truncates it, tried again while another connection keeps it from finishing; said when it never did. */
function emptyLog(db: Db): void {
  const wait = (db.prepare("PRAGMA busy_timeout").get() as { timeout: number }).timeout;
  let last: Checkpoint | Error | null = null;
  try {
    db.exec(`PRAGMA busy_timeout = ${CHECKPOINT_WAIT_MS}`);
    for (let tried = 0; tried < CHECKPOINT_TRIES; tried++) {
      try {
        last = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as unknown as Checkpoint;
      } catch (error) {
        last = error instanceof Error ? error : new Error(String(error));
        continue;
      }
      if (last.busy === 0 && (last.log === 0 || last.log === -1)) return;
    }
  } finally {
    db.exec(`PRAGMA busy_timeout = ${wait}`);
  }
  const file = db.location() ?? "the database";
  const why = last instanceof Error ? last.message : `another connection is reading or writing it, and ${last?.log ?? "some"} pages are still in the log`;
  console.error(
    `What was just deleted for good from ${file} is overwritten there, but its old pages may still be in ${file}-wal: its checkpoint could not finish after ${CHECKPOINT_TRIES} tries (${why}). The next delete for good there, or the last connection to it closing, empties the log.`,
  );
}

/** A value kept in the meta table, or null when it has never been set. */
export function getMeta(db: Db, key: string): string | null {
  return (db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
}

/** Adds one to a counter kept in the meta table (people_version, links_version; see people.ts). */
export function bumpMeta(db: Db, key: string): void {
  setMeta(db, key, String(Number(getMeta(db, key) ?? 0) + 1));
}
