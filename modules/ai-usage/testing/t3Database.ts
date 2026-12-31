// A made-up T3 Code database for the AI usage module's tests: the tables and columns the module reads of T3's state
// (warehouse/context.ts for the tag rules, warehouse/causes.ts for the work's causes), filled by the test, never the
// real T3's.

import { DatabaseSync } from "node:sqlite";

/** Puts one row in T3's table `orchestration_v2_projection_<table>`, objects as JSON. */
export type T3Insert = (table: string, row: Record<string, unknown>) => void;

/** A T3 database at `file` with the tables and columns the module reads, filled from `fill`. */
export function t3Database(file: string, fill: (insert: T3Insert) => void): void {
  const t3 = new DatabaseSync(file);
  t3.exec(`
    CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT PRIMARY KEY, deleted_at TEXT, payload_json TEXT NOT NULL);
    CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id TEXT PRIMARY KEY, thread_id TEXT, driver TEXT, payload_json TEXT NOT NULL);
    CREATE TABLE orchestration_v2_projection_runs (run_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, provider_thread_id TEXT, requested_at TEXT NOT NULL, payload_json TEXT NOT NULL);
    CREATE TABLE orchestration_v2_projection_messages (message_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, run_id TEXT, role TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);
    CREATE TABLE orchestration_v2_projection_run_attempts (attempt_id TEXT PRIMARY KEY, run_id TEXT NOT NULL);
    CREATE TABLE orchestration_v2_projection_provider_turns (provider_turn_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, provider_thread_id TEXT NOT NULL, run_attempt_id TEXT, status TEXT NOT NULL, started_at TEXT, completed_at TEXT, payload_json TEXT NOT NULL);
    CREATE TABLE orchestration_v2_projection_subagents (subagent_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, run_id TEXT, child_thread_id TEXT, origin TEXT NOT NULL, started_at TEXT);
    CREATE TABLE projection_projects (project_id TEXT PRIMARY KEY, title TEXT NOT NULL, deleted_at TEXT);
  `);
  fill((table, row) => {
    const values = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "object" && v !== null ? JSON.stringify(v) : v]));
    const keys = Object.keys(values);
    t3.prepare(`INSERT INTO orchestration_v2_projection_${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...(Object.values(values) as Array<string | number | null>));
  });
  t3.close();
}
