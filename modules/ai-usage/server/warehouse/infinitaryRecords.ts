// What Infinitary's database says of its tasks, its accounts and its computers, filed beside its ledger
// (infinitaryUsage.ts) so the AI usage page can credit a call (../usage.ts): a task's key, folder and whether a schedule
// made it, and the computer each account runs on, by the name Infinitary has for it. Every record is filed each pass and
// none is dropped. A database of an older Infinitary may lack any of these tables or columns: what it cannot say is left
// as it was.
//
// A task is a schedule's when Infinitary's own note of how it began names one of its automations, or when a schedule's
// run, which it keeps for 30 days, lists it and it was made after that run began. A task already waiting when a
// schedule started it was somebody else's.

import type { DatabaseSync } from "node:sqlite";
import type { Db } from "life-archive/sdk/server.ts";
import { INFINITARY_HOME } from "../db.ts";

export interface InfinitaryRecords {
  tasks: ReadonlyArray<{ id: string; key: string | null; folder: string | null; repo: string | null; scheduled: number }>;
  /** Each account's computer, by Infinitary's id for it. */
  accounts: ReadonlyArray<{ account: string; computer: string }>;
  computers: ReadonlyArray<{ id: string; name: string }>;
}

/** Whether `source` has the table or view `name` with every one of `columns`. */
export function hasColumns(source: DatabaseSync, name: string, ...columns: string[]): boolean {
  const found = new Set((source.prepare("SELECT name FROM pragma_table_info(?)").all(name) as Array<{ name: string }>).map((c) => c.name));
  return columns.every((column) => found.has(column));
}

/** Reads the records from Infinitary's open database. */
export function readInfinitaryRecords(source: DatabaseSync): InfinitaryRecords {
  const scheduled = new Set<string>();
  const take = (sql: string) => {
    for (const { id } of source.prepare(sql).all() as Array<{ id: string }>) scheduled.add(id);
  };
  if (hasColumns(source, "task_events", "task_id", "kind", "data_json")) {
    take("SELECT DISTINCT task_id AS id FROM task_events WHERE kind = 'note' AND json_valid(data_json) AND json_extract(data_json, '$.origin.kind') = 'automation'");
  }
  if (hasColumns(source, "schedule_runs", "tasks", "fired_at") && hasColumns(source, "task_records", "created_at")) {
    take(`SELECT DISTINCT t.id FROM schedule_runs r, json_each(CASE WHEN json_valid(r.tasks) THEN r.tasks ELSE '[]' END) named
          JOIN task_records t ON t.id = named.value WHERE t.created_at >= r.fired_at`);
  }
  const key = hasColumns(source, "task_records", "key") ? "t.key" : "NULL";
  const tasks = source.prepare(`SELECT t.id, ${key} AS key, t.repo_dir AS folder, r.name AS repo FROM task_records t LEFT JOIN repos r ON r.id = t.repo_id`).all() as unknown as Array<Omit<InfinitaryRecords["tasks"][number], "scheduled">>;

  // A bare column beside max() is that row's, so each is the latest.
  const latest = <T>(sql: string) => source.prepare(sql).all() as unknown as T[];
  const computers = new Map<string, string>();
  let accounts: InfinitaryRecords["accounts"] = [];
  if (hasColumns(source, "task_sessions", "account_id", "device_id", "computer", "last_at")) {
    accounts = latest<{ account: string; computer: string }>(
      "SELECT account_id AS account, device_id AS computer, max(last_at) AS last FROM task_sessions WHERE account_id IS NOT NULL AND device_id IS NOT NULL GROUP BY account_id",
    ).map(({ account, computer }) => ({ account, computer }));
    // The first mate's own computer has a phrase here instead of its name, which its readings below have.
    for (const { id, name } of latest<{ id: string; name: string }>(
      `SELECT device_id AS id, computer AS name, max(last_at) AS last FROM task_sessions WHERE device_id <> '${INFINITARY_HOME}' AND computer IS NOT NULL GROUP BY device_id`,
    )) computers.set(id, name);
  }
  if (hasColumns(source, "computer_readings", "computer_id", "computer_label", "minute")) {
    for (const { id, name } of latest<{ id: string; name: string }>("SELECT computer_id AS id, computer_label AS name, max(minute) AS last FROM computer_readings GROUP BY computer_id")) {
      computers.set(id === "" ? INFINITARY_HOME : id, name);
    }
  }
  return { tasks: tasks.map((task) => ({ ...task, scheduled: scheduled.has(task.id) ? 1 : 0 })), accounts, computers: [...computers].map(([id, name]) => ({ id, name })) };
}

/** Files the records in `db`, in the caller's transaction. */
export function fileInfinitaryRecords(db: Db, { tasks, accounts, computers }: InfinitaryRecords): void {
  const task = db.prepare(
    `INSERT INTO llm_infinitary_task (id, key, folder, repo, scheduled) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET key = coalesce(excluded.key, key), folder = coalesce(excluded.folder, folder), repo = coalesce(excluded.repo, repo), scheduled = max(scheduled, excluded.scheduled)`,
  );
  for (const t of tasks) task.run(t.id, t.key, t.folder, t.repo, t.scheduled);
  const account = db.prepare("INSERT INTO llm_infinitary_account (account, computer) VALUES (?, ?) ON CONFLICT (account) DO UPDATE SET computer = excluded.computer");
  for (const a of accounts) account.run(a.account, a.computer);
  const computer = db.prepare("INSERT INTO llm_infinitary_computer (id, name) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name");
  for (const c of computers) computer.run(c.id, c.name);
}
