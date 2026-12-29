// T3 Code's log of the providers' limits, filed in the archive (docs/events.md's "T3's usage and limits"). Providers
// only ever say how their limits stand now, so T3 appends every reading it gets to one file per UTC month,
// `<T3 home>/userdata/usage-limits/<YYYY-MM>.jsonl` (fork/README.md's "Limits history"); each night the archive reads
// every month's file and keeps each reading's windows in the module's `llm_t3_limit`, one row a window, by the reading's
// time, so reading a file again adds nothing. A line T3 is still writing (the last, cut short) is left for the next
// night. The account each reading names (an email) is kept too: it is the captain's own, personal, and says whose week
// it was.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { transaction, type Db } from "life-archive/sdk/server.ts";

/** One window of one reading, as the archive keeps it. */
export interface LimitRow {
  at: number;
  provider: string;
  instance: string;
  account: string;
  window: string;
  kind: string | null;
  label: string | null;
  usedPercent: number;
  resetsAt: number | null;
  windowMinutes: number | null;
}

/** The folder T3 keeps its limits log in, under its home (T3Command's `home`). */
export const limitsFolder = (home: string): string => join(home, "userdata", "usage-limits");

/** A month's file by its name. */
const MONTH_FILE = /^\d{4}-\d{2}\.jsonl$/;

/** A line of the log as rows, one a window; or why it is none. */
export function readLimitLine(line: string): LimitRow[] | string {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return "not JSON";
  }
  if (!raw || typeof raw !== "object") return "not an object";
  if (raw.v !== 1) return `version ${JSON.stringify(raw.v)}`;
  const at = typeof raw.at === "string" ? Date.parse(raw.at) : Number.NaN;
  if (!Number.isFinite(at)) return "no time";
  if (typeof raw.provider !== "string" || !raw.provider) return "no provider";
  const instance = typeof raw.instanceId === "string" ? raw.instanceId : typeof raw.source === "string" ? raw.source : null;
  if (!instance) return "no instance or source";
  if (!Array.isArray(raw.windows)) return "no windows";
  const account = typeof raw.account === "string" ? raw.account : "";
  const rows: LimitRow[] = [];
  for (const w of raw.windows as Array<Record<string, unknown>>) {
    if (!w || typeof w.id !== "string" || typeof w.usedPercent !== "number" || !Number.isFinite(w.usedPercent)) continue;
    const resetsAt = typeof w.resetsAt === "string" ? Date.parse(w.resetsAt) : Number.NaN;
    rows.push({
      at, provider: raw.provider, instance, account, window: w.id,
      kind: typeof w.kind === "string" ? w.kind : null,
      label: typeof w.label === "string" ? w.label : null,
      usedPercent: w.usedPercent,
      resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
      windowMinutes: typeof w.windowDurationMins === "number" && Number.isFinite(w.windowDurationMins) ? w.windowDurationMins : null,
    });
  }
  return rows;
}

export interface ReadLimits {
  files: number;
  readings: number;
  rows: LimitRow[];
  /** Lines that are no reading, by why. */
  problems: Record<string, number>;
}

/** Every month's file in `folder`, read: their readings' rows (none when there is no folder). */
export function readLimitsLog(folder: string): ReadLimits {
  const result: ReadLimits = { files: 0, readings: 0, rows: [], problems: {} };
  if (!existsSync(folder)) return result;
  for (const name of readdirSync(folder).filter((n) => MONTH_FILE.test(n)).sort()) {
    result.files++;
    const lines = readFileSync(join(folder, name), "utf8").split("\n");
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      const read = readLimitLine(line);
      if (typeof read === "string") {
        // The file's last line with no end yet is one T3 is still writing: the next night has it.
        if (i === lines.length - 1) continue;
        result.problems[read] = (result.problems[read] ?? 0) + 1;
        continue;
      }
      result.readings++;
      result.rows.push(...read);
    }
  }
  return result;
}

export interface FiledLimits {
  files: number;
  readings: number;
  /** Rows the archive did not have yet. */
  added: number;
  /** Rows it had: the same reading read again. */
  kept: number;
  problems: Record<string, number>;
}

/** Files the log in `folder`: each window of each reading the archive lacks (with `dryRun`, says how many it would). */
export function fileLimits(db: Db, folder: string, { dryRun = false } = {}): FiledLimits {
  const read = readLimitsLog(folder);
  const has = db.prepare("SELECT 1 FROM llm_t3_limit WHERE at = ? AND provider = ? AND instance = ? AND account = ? AND window = ?");
  const insert = db.prepare(
    `INSERT OR IGNORE INTO llm_t3_limit (at, provider, instance, account, window, kind, label, used_percent, resets_at, window_minutes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const added = dryRun
    ? new Set(read.rows.filter((r) => !has.get(r.at, r.provider, r.instance, r.account, r.window)).map((r) => JSON.stringify([r.at, r.provider, r.instance, r.account, r.window]))).size
    : transaction(db, () =>
        read.rows.reduce((n, r) => n + Number(insert.run(r.at, r.provider, r.instance, r.account, r.window, r.kind, r.label, r.usedPercent, r.resetsAt, r.windowMinutes).changes), 0),
      );
  return { files: read.files, readings: read.readings, added, kept: read.rows.length - added, problems: read.problems };
}
