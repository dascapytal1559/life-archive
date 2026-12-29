import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CORE_FILE, CORE_SCHEMA_VERSION, openCore } from "./coreDb.ts";

let folder: string;

/** Takes a core back to before the record's erased edits (version 8), as a test of an earlier migration needs. */
const undoErased = (raw: DatabaseSync) => raw.exec("DROP INDEX table_edit_key; ALTER TABLE table_edit DROP COLUMN erased;");

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-core-"));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("the core's migrations", () => {
  it("drop the tables its parts kept before they were modules, and their meta values, keeping its own", () => {
    const file = join(folder, CORE_FILE);
    openCore(file).close();
    // A core the version before (9), still holding some of those tables, empty, and the values kept with them.
    const raw = new DatabaseSync(file);
    raw.exec(`CREATE TABLE event (id INTEGER PRIMARY KEY, kind TEXT);
      CREATE TABLE llm_t3_usage (id INTEGER PRIMARY KEY); CREATE TABLE inspiration (id INTEGER PRIMARY KEY); CREATE TABLE changeset (id INTEGER PRIMARY KEY);
      INSERT INTO meta (key, value) VALUES ('t3_usage_imported_at', '1'), ('old_copies_dropped', '{}');
      PRAGMA user_version = 9`);
    raw.close();

    const db = openCore(file);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: CORE_SCHEMA_VERSION });
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>).map((t) => t.name);
    expect(tables).toEqual(["mcp_call", "mcp_key", "meta", "table_edit"]);
    expect(db.prepare("SELECT key FROM meta WHERE key IN ('t3_usage_imported_at', 'old_copies_dropped')").all()).toEqual([]);
    db.close();
  });

  it("refuse a core whose old tables still hold rows, naming each, and leave it as it was", () => {
    const file = join(folder, CORE_FILE);
    openCore(file).close();
    const raw = new DatabaseSync(file);
    raw.exec(`CREATE TABLE event (id INTEGER PRIMARY KEY, kind TEXT); INSERT INTO event (kind) VALUES ('llm_session');
      CREATE TABLE inspiration (id INTEGER PRIMARY KEY); INSERT INTO inspiration (id) VALUES (7);
      CREATE TABLE llm_t3_usage (id INTEGER PRIMARY KEY);
      PRAGMA user_version = 9`);
    raw.close();

    expect(() => openCore(file)).toThrow(/still holds rows in the tables its parts kept before they were modules \(event, inspiration\), which this code would drop: .*before 25 November 2026/);
    const after = new DatabaseSync(file, { readOnly: true });
    expect(after.prepare("PRAGMA user_version").get()).toEqual({ user_version: 9 });
    expect(after.prepare("SELECT count(*) AS n FROM event").get()).toEqual({ n: 1 });
    expect(after.prepare("SELECT count(*) AS n FROM inspiration").get()).toEqual({ n: 1 });
    after.close();
  });

  it("read every edit the record kept before rows could be added and deleted as an edit of a field", () => {
    const file = join(folder, CORE_FILE);
    openCore(file).close();
    // A core the version before (5), with an edit in its record, and before the record's erased edits, which came after.
    const raw = new DatabaseSync(file);
    undoErased(raw);
    raw.exec("ALTER TABLE table_edit DROP COLUMN action");
    raw.prepare(`INSERT INTO table_edit (id, at, surface, kind, module, origin, native_id, row_kind, field, before_json, after_json, receipt)
      VALUES (1, 0, 'app', 'hangouts', 'garden', 'garden', '7', 'hangout', 'hours', '2', '3', '{}')`).run();
    raw.exec("PRAGMA user_version = 5");
    raw.close();

    const db = openCore(file);
    expect({ ...db.prepare("SELECT id, action, field FROM table_edit").get() }).toEqual({ id: 1, action: "edit", field: "hours" });
    expect(() => db.prepare("UPDATE table_edit SET action = 'move' WHERE id = 1").run()).toThrow(/CHECK/);
    db.close();
  });

  it("keep every edit of a core from before the record's erased edits standing, none marked, and find a row's edits by its key alone", () => {
    const file = join(folder, CORE_FILE);
    openCore(file).close();
    const raw = new DatabaseSync(file);
    undoErased(raw);
    raw.prepare(`INSERT INTO table_edit (id, at, surface, kind, module, origin, native_id, row_kind, field, before_json, after_json, receipt)
      VALUES (1, 0, 'app', 'hangouts', 'garden', 'garden', '7', 'hangout', 'hours', '2', '3', '{}')`).run();
    raw.exec("PRAGMA user_version = 8");
    raw.close();

    const db = openCore(file);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: CORE_SCHEMA_VERSION });
    expect({ ...db.prepare("SELECT id, before_json, after_json, erased FROM table_edit").get() }).toEqual({ id: 1, before_json: "2", after_json: "3", erased: 0 });
    expect(() => db.prepare("UPDATE table_edit SET erased = 2 WHERE id = 1").run()).toThrow(/CHECK/);
    const plan = db.prepare("EXPLAIN QUERY PLAN SELECT before_json FROM table_edit WHERE module = 'garden' AND origin = 'garden' AND native_id = '7'").all() as Array<{ detail: string }>;
    expect(plan.map((step) => step.detail).join("; ")).toContain("USING INDEX table_edit_key");
    db.close();
  });
});
