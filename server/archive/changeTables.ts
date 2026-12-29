// What the change log (changes.ts) logs: a logged table's spec (its key and the columns kept), the change log's own two
// tables, and the TEMP triggers that write a changed row into change_row while a changeset is being recorded (see the
// top of changes.ts), made on each connection for the logged tables its database has. Which tables those are is the
// log's owner's to say, each in its own database: friend map's people and chats
// (modules/friend-map/server/changeTables.ts), the inspirations' (modules/inspirations/server/changeLog.ts), the
// exercise module's corrections.

import type { Db } from "./db.ts";

/** A logged row: its key's and kept columns' values. */
export type Row = Record<string, string | number | null>;

export interface TableSpec {
  key: readonly string[];
  columns: readonly string[];
  /** Columns an undo neither checks nor insists on: put back only when unchanged since. */
  loose: readonly string[];
  /** Only updates are logged (the table's rows are made and deleted by imports or captures, never by an edit). */
  updateOnly?: boolean;
  /**
   * Never the captain's decision, nor the reason for a changeset: worked out again by the owner's rules, or saved
   * outside any changeset (friend map's proposals and drafts). An undo puts its rows back where it can, and it never
   * refuses one.
   */
  lenient?: boolean;
}

/**
 * The change log's own two tables, for a module's database that keeps one (sdk/server.ts: the exercise module's, over
 * its corrections): the same as the archive's and the core's (coreDb.ts's first migration).
 */
export const CHANGE_LOG_TABLES = `
  CREATE TABLE changeset (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    surface TEXT NOT NULL CHECK (surface IN ('cli', 'app')),
    action TEXT NOT NULL,                      -- what was done, in a few words
    description TEXT,                          -- the captain's words, when an agent passed them
    backup TEXT,                               -- the backup taken just before (the CLI's), by file name
    summary_json TEXT NOT NULL,                -- what it changed, for showing
    undoes INTEGER,                            -- the changeset this one undid
    undone_by INTEGER                          -- the changeset that undid this one
  );
  CREATE INDEX changeset_at ON changeset(at);
  CREATE TABLE change_row (
    id INTEGER PRIMARY KEY,
    changeset_id INTEGER NOT NULL REFERENCES changeset(id) ON DELETE CASCADE,
    tbl TEXT NOT NULL,                         -- the logged table
    row_key TEXT NOT NULL,                     -- the row's key, as a JSON array
    before_json TEXT,                          -- the row before; NULL when the changeset added it
    after_json TEXT                            -- the row after; NULL when the changeset deleted it
  );
  CREATE INDEX change_row_changeset ON change_row(changeset_id);
`;

/**
 * `specs` as `db` has them: each logged table it has with only the columns it has, so a database at an older schema
 * (a migration's test, opened at the version before a column came) logs, checks and puts back what it keeps; a table it
 * lacks stays as it is (an undo of a row in it is refused as gone).
 */
export function specsIn(db: Db, specs: Readonly<Record<string, TableSpec>>): Record<string, TableSpec> {
  return Object.fromEntries(Object.entries(specs).map(([table, spec]) => {
    const has = new Set((db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as { name: string }[]).map((row) => row.name));
    return [table, has.size === 0 ? spec : { ...spec, columns: spec.columns.filter((c) => has.has(c)), loose: spec.loose.filter((c) => has.has(c)) }];
  }));
}

/**
 * The TEMP triggers that log rows while a changeset is recorded (see the top of this file), made once per connection;
 * the logged tables it has, of `specs` (its owner's: sdk/server.ts's Changes over its database).
 */
export function installTriggers(db: Db, specs: Readonly<Record<string, TableSpec>>): ReadonlySet<string> {
  db.exec("CREATE TEMP TABLE IF NOT EXISTS change_context (changeset_id INTEGER NOT NULL)");
  const has = new Set((db.prepare("SELECT name FROM main.sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name).filter((name) => name in specs));
  for (const [table, spec] of Object.entries(specs).filter(([table]) => has.has(table))) {
    const columns = [...spec.key, ...spec.columns];
    const row = (which: "OLD" | "NEW") => `json_object(${columns.map((c) => `'${c}', ${which}.${c}`).join(", ")})`;
    const key = (which: "OLD" | "NEW") => `json_array(${spec.key.map((c) => `${which}.${c}`).join(", ")})`;
    const log = (rowKey: string, before: string, after: string, when = "") =>
      `INSERT INTO change_row (changeset_id, tbl, row_key, before_json, after_json)
       SELECT changeset_id, '${table}', ${rowKey}, ${before}, ${after} FROM temp.change_context${when ? ` WHERE ${when}` : ""};`;
    const bodies: Record<string, string> = {
      // An update that changes the key is the old row deleted and the new one added.
      UPDATE: `${log(key("OLD"), row("OLD"), `CASE WHEN ${key("OLD")} = ${key("NEW")} THEN ${row("NEW")} END`)}
        ${log(key("NEW"), "NULL", row("NEW"), `${key("OLD")} <> ${key("NEW")}`)}`,
    };
    if (!spec.updateOnly) {
      bodies.INSERT = log(key("NEW"), "NULL", row("NEW"));
      bodies.DELETE = log(key("OLD"), row("OLD"), "NULL");
    }
    for (const [event, body] of Object.entries(bodies)) {
      db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS change_log_${table}_${event.toLowerCase()} AFTER ${event} ON main.${table}
        WHEN EXISTS (SELECT 1 FROM temp.change_context) BEGIN ${body} END`);
    }
  }
  return has;
}
