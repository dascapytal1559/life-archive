// Infinitary's own ledger of its model calls, filed in the archive for the AI usage page (../usage.ts): T3 Code never
// reads Infinitary's accounts, and Infinitary's session files miss the calls that write none. Its database,
// firstmate.db (../infinitary.ts), is opened read-only: the calls from its published view, v_usage_v1 (never the
// account's label, which may be an email address), and what the view does not give: each call's account, by
// Infinitary's own id for it, and each task's repository folder, from its task records. Filed with them are the records
// that say how a call is credited (infinitaryRecords.ts) and, after them, the first mate's turns (firstMateTurns.ts).
// Every row it holds is filed again each pass and none is ever dropped, so what Infinitary prunes stays.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect, Data } from "effect";
import { calendarDayOf, dayKey, getMeta, readOnlyAddress, setMeta, transaction, type Db } from "life-archive/sdk/server.ts";
import { type FromNas, inTurn, NO_NAS, type Waiting } from "../awayFiles.ts";
import { INFINITARY_FILED_KEY, openForDryRun, openForPass } from "../db.ts";
import { infinitaryData } from "../infinitary.ts";
import { fileFirstMateTurns } from "./firstMateTurns.ts";
import { fileInfinitaryRecords, hasColumns, type InfinitaryRecords, readInfinitaryRecords } from "./infinitaryRecords.ts";

/** How Infinitary keeps what was last filed: where its data is (which tells its sessions' folders), when, and the calendar day of the last full pass. */
export interface InfinitaryFiled {
  data: string;
  filedAt: number;
  fullDay?: string;
}

export class InfinitaryUsageError extends Data.TaggedError("InfinitaryUsageError")<{ readonly message: string }> {}

export interface FiledLedger {
  /** The ledger's rows filed; null when there is no Infinitary here to read. */
  rows: number | null;
  /** Of them, the calls T3 has a record of too, which the page counts as T3's. */
  t3: number;
}

/** A T3 record with a ledger row's four token counts this close to it is the same call. */
export const SAME_CALL_MS = 10 * 60_000;

/** What was last recorded under INFINITARY_FILED_KEY, or null when absent or unreadable. */
export function readInfinitaryFiled(db: Db): InfinitaryFiled | null {
  const raw = getMeta(db, INFINITARY_FILED_KEY);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<InfinitaryFiled>;
    if (typeof parsed.data === "string" && typeof parsed.filedAt === "number") {
      return { data: parsed.data, filedAt: parsed.filedAt, ...(typeof parsed.fullDay === "string" ? { fullDay: parsed.fullDay } : {}) };
    }
  } catch { /* treat unreadable meta as unfiled */ }
  return null;
}

interface LedgerRow {
  at: number;
  id: number;
  task: string;
  provider: string | null;
  model: string | null;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  cost: number | null;
  folder: string | null;
  repo: string | null;
  account: string | null;
}

/**
 * Infinitary's ledger in its data folder `data` filed in `db` (with `dryRun`, only read). When `since` (ms since the
 * epoch) is given, only rows with `at >= since` and places for their tasks are read and upserted; when omitted, every
 * row is filed (the nightly full pass). Rows Infinitary prunes are never dropped from `db`.
 */
export function fileInfinitaryUsage(db: Db, data: string, { dryRun = false, now = Date.now(), since }: { dryRun?: boolean; now?: number; since?: number } = {}): FiledLedger {
  const file = join(data, "firstmate.db");
  if (!existsSync(file)) return { rows: null, t3: 0 };
  const source = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  let rows: LedgerRow[];
  let places: Array<{ dir: string; folder: string; repo: string | null }> = [];
  let records: InfinitaryRecords;
  try {
    const hasAccount = hasColumns(source, "usage_events", "account_id");
    const baseSql = `SELECT u.at, u.id, u.task_id AS task, u.provider, u.model, coalesce(u.input, 0) AS input, coalesce(u.cache_read, 0) AS cacheRead,
         coalesce(u.cache_write, 0) AS cacheWrite, coalesce(u.output, 0) AS output, u.cost, t.repo_dir AS folder, r.name AS repo, ${hasAccount ? "e.account_id" : "NULL"} AS account
       FROM v_usage_v1 u LEFT JOIN task_records t ON t.id = u.task_id LEFT JOIN repos r ON r.id = t.repo_id${hasAccount ? " LEFT JOIN usage_events e ON e.id = u.id" : ""}`;
    rows = (since === undefined
      ? source.prepare(baseSql).all()
      : source.prepare(`${baseSql} WHERE u.at >= ?`).all(since)) as unknown as LedgerRow[];
    if (since === undefined) {
      places = source
        .prepare("SELECT t.worktree_dir AS dir, t.repo_dir AS folder, r.name AS repo FROM task_records t LEFT JOIN repos r ON r.id = t.repo_id WHERE t.worktree_dir IS NOT NULL AND t.repo_dir IS NOT NULL")
        .all() as unknown as Array<{ dir: string; folder: string; repo: string | null }>;
    } else if (rows.length > 0) {
      const taskIds = [...new Set(rows.map((r) => r.task))];
      for (let i = 0; i < taskIds.length; i += 500) {
        const chunk = taskIds.slice(i, i + 500);
        const placeholders = chunk.map(() => "?").join(", ");
        const batch = source
          .prepare(`SELECT t.worktree_dir AS dir, t.repo_dir AS folder, r.name AS repo FROM task_records t LEFT JOIN repos r ON r.id = t.repo_id WHERE t.id IN (${placeholders}) AND t.worktree_dir IS NOT NULL AND t.repo_dir IS NOT NULL`)
          .all(...chunk) as unknown as Array<{ dir: string; folder: string; repo: string | null }>;
        places.push(...batch);
      }
    }
    records = readInfinitaryRecords(source);
  } finally {
    source.close();
  }

  // The calls T3 records too (an Infinitary account on the terminal's own login writes where T3 reads), by their tokens.
  const tokensKey = (r: { input: number; cacheRead: number; cacheWrite: number; output: number }) => `${r.input} ${r.cacheRead} ${r.cacheWrite} ${r.output}`;
  const wanted = new Map<string, number[]>();
  for (const row of rows) if (row.output > 0 && row.input + row.cacheRead + row.cacheWrite > 0) wanted.set(tokensKey(row), []);
  if (wanted.size > 0) {
    const first = rows.reduce((least, row) => Math.min(least, row.at), now);
    for (const record of db.prepare("SELECT at, input, cache_read AS cacheRead, cache_write AS cacheWrite, output FROM llm_t3_usage WHERE day >= ?").iterate(dayKey(first - SAME_CALL_MS)) as Iterable<{ at: number; input: number; cacheRead: number; cacheWrite: number; output: number }>) {
      wanted.get(tokensKey(record))?.push(record.at);
    }
  }
  const inT3 = (row: LedgerRow) => (wanted.get(tokensKey(row)) ?? []).some((at) => Math.abs(at - row.at) <= SAME_CALL_MS);
  const result: FiledLedger = { rows: rows.length, t3: rows.filter(inT3).length };
  if (dryRun) return result;

  const priorFullDay = since === undefined ? calendarDayOf(now) : readInfinitaryFiled(db)?.fullDay;
  transaction(db, () => {
    if (rows.length > 0) {
      const insert = db.prepare(
        `INSERT INTO llm_infinitary_usage (at, id, day, task, provider, model, input, cache_read, cache_write, output, cost_usd, folder, repo, t3, account)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (at, id) DO UPDATE SET task = excluded.task, provider = excluded.provider, model = excluded.model, input = excluded.input,
           cache_read = excluded.cache_read, cache_write = excluded.cache_write, output = excluded.output, cost_usd = excluded.cost_usd,
           folder = coalesce(excluded.folder, folder), repo = coalesce(excluded.repo, repo), t3 = max(t3, excluded.t3), account = coalesce(excluded.account, account)`,
      );
      for (const r of rows) insert.run(r.at, r.id, dayKey(r.at), r.task, r.provider, r.model, r.input, r.cacheRead, r.cacheWrite, r.output, r.cost, r.folder, r.repo, inT3(r) ? 1 : 0, r.account);
    }
    if (places.length > 0) {
      const place = db.prepare("INSERT INTO llm_infinitary_place (dir, folder, repo) VALUES (?, ?, ?) ON CONFLICT (dir) DO UPDATE SET folder = excluded.folder, repo = excluded.repo");
      for (const p of places) place.run(p.dir, p.folder, p.repo);
    }
    fileInfinitaryRecords(db, records);
    setMeta(db, INFINITARY_FILED_KEY, JSON.stringify({ data, filedAt: now, ...(priorFullDay ? { fullDay: priorFullDay } : {}) } satisfies InfinitaryFiled));
  });
  return result;
}

/** What a filing did, in a line, counts only. */
export function ledgerLine({ rows, t3 }: FiledLedger, dryRun = false): string {
  if (rows === null) return "Infinitary's usage: no Infinitary here to read";
  return `Infinitary's usage: ${dryRun ? "would file" : "filed"} ${rows.toLocaleString("en")} calls from its ledger${t3 ? `, ${t3.toLocaleString("en")} of them T3's too` : ""}`;
}

/**
 * The night's filing on the module's database, opened for it and closed after. Session files of the first mate's not
 * read yet that are on the NAS alone, as after the database is made afresh, are brought back by `nas` a part at a time.
 */
export const infinitaryPass = ({ dataDir, coreFile, data = infinitaryData(), dryRun = false, nas = NO_NAS, log = () => {} }: { dataDir: string; coreFile?: string; data?: string; dryRun?: boolean; nas?: FromNas; log?: (line: string) => void }) => {
  const attempt = <A>(work: () => A) => Effect.try({ try: work, catch: (error) => new InfinitaryUsageError({ message: (error as Error).message }) });
  return Effect.acquireUseRelease(
    attempt(() => (dryRun ? openForDryRun(dataDir, coreFile) : openForPass(dataDir, coreFile).db)),
    (db) => Effect.gen(function* () {
      const filed = yield* attempt(() => fileInfinitaryUsage(db, data, { dryRun }));
      if (dryRun) return filed;
      const turns = () => attempt(() => {
        const waiting: Array<Waiting<string>> = [];
        fileFirstMateTurns(db, data, { dataDir, onNas: (one) => waiting.push(one) });
        return waiting;
      });
      const waiting = yield* turns();
      const stuck = yield* inTurn({
        dataDir, nas, waiting, log,
        // Every file here and not read yet is, so the part's; the others wait for theirs.
        work: (items) => turns().pipe(Effect.map((still) => still.filter(({ item }) => items.includes(item)))),
      });
      for (const { item, why } of stuck) log(`on the NAS alone, its turns not filed: ${item} (${why})`);
      return filed;
    }),
    (db) => Effect.sync(() => db.close()),
  );
};
