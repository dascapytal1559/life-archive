// The trail of content reads (the privacy policy's sensitive tier, server/privacy/policy.ts): every read of message text,
// search or an attachment's file through the CLI's timeline, search and read-messages and the
// app's /api/archive/content/ routes, and of the text behind an event of the
// index (an LLM prompt, reply or session) through the CLI's event-content (the AI usage module's), and
// of a chat or an LLM session the viewer's drawer opens (friend map's and the AI usage module's routes),
// and of whatever an agent's content tool answers on the agents' door (server/mcp/),
// and of what a job of the archive's server has its local models read (a module's work: a day's pictures, his journal,
// a logged entry's note),
// is kept in content_read, with where it came from (cli, app, viewer, mcp or job), who read it
// (LIFE_ARCHIVE_READER, which agents set to name themselves; on the agents' door, the agent its key is for; a job's, the job;
// the app's page and the viewer are unnamed), what it
// read, and why, when the captain's words were given.
// `npm run archive -- content-log` shows it. The table is the core's, in the calendar's file (server/calendar/db.ts),
// since what is read may live in any module: the archive's own content_read table, which held it before, was copied
// into it once (archive/index.ts's copyTrail) and stays as it was.
//
// The same read again within FOLD_MS adds to its row rather than making
// another (a timeline read a page at a time, a chat's photos as they scroll
// in, a video seeking), so the trail says what was read, and how often,
// without a row per request. Nothing deletes from it.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CALENDAR_FILE } from "../calendar/db.ts";
import { readOnlyAddress, type Db } from "./db.ts";

/** The environment variable an agent names itself in, for the trail. */
export const READER_VARIABLE = "LIFE_ARCHIVE_READER";

/** A read the same as one this recent adds to its row. */
export const FOLD_MS = 10 * 60_000;

/** What was read: a person, a chat, a day of one, search words, and how. Keys with no value are left out. */
export type ReadScope = Record<string, string | number | boolean | undefined>;

export interface ContentRead {
  /** Where it came from: the CLI, the app's routes, the viewer, the agents' door, or a job of the archive's server (its reader the job's name). */
  surface: "cli" | "app" | "viewer" | "mcp" | "job";
  reader: string | null;
  /** The command, route or agents' tool: timeline, search, read-messages, event-content, conversation, day, attachments, rituals_read. */
  what: string;
  scope: ReadScope;
  why?: string | null;
}

/** One row of the trail. */
export interface ContentReadRow extends Omit<ContentRead, "scope"> {
  id: number;
  at: number;
  lastAt: number;
  reads: number;
  scope: Record<string, string | number | boolean>;
  why: string | null;
}

/** A row as the table holds it. */
interface TrailRow {
  id: number;
  at: number;
  last_at: number;
  reads: number;
  surface: ContentRead["surface"];
  reader: string | null;
  what: string;
  scope_json: string;
  why: string | null;
}
const ROW = "id, at, last_at, reads, surface, reader, what, scope_json, why";
const rowsOf = (rows: readonly TrailRow[]): ContentReadRow[] => rows.map(({ last_at, scope_json, ...row }) => ({ ...row, lastAt: last_at, scope: JSON.parse(scope_json) as ContentReadRow["scope"] }));

export class ContentLog {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /** Keeps a read in the trail: a new row, or one more on the same read's row from within FOLD_MS. */
  record({ surface, reader, what, scope, why = null }: ContentRead, now = Date.now()): void {
    const scopeJson = JSON.stringify(scope);
    const same = this.db
      .prepare(
        `SELECT id FROM content_read
         WHERE surface = ? AND reader IS ? AND what = ? AND scope_json = ? AND why IS ? AND last_at >= ?
         ORDER BY last_at DESC LIMIT 1`,
      )
      .get(surface, reader, what, scopeJson, why, now - FOLD_MS) as { id: number } | undefined;
    if (same) this.db.prepare("UPDATE content_read SET last_at = ?, reads = reads + 1 WHERE id = ?").run(now, same.id);
    else {
      this.db
        .prepare("INSERT INTO content_read (at, last_at, surface, reader, what, scope_json, why) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(now, now, surface, reader, what, scopeJson, why);
    }
  }

  /** The trail, the latest read first. */
  list({ limit = 50 }: { limit?: number } = {}): ContentReadRow[] {
    return rowsOf(this.db.prepare(`SELECT ${ROW} FROM content_read ORDER BY last_at DESC, id DESC LIMIT ?`).all(limit) as unknown as TrailRow[]);
  }
}

/**
 * Every row of the trail of the archive's folder `dataDir` that is a read of one of `what` (commands, routes or agents'
 * tools, by name, or each name `what` says yes to, of the names the trail holds), oldest first, read without opening the
 * archive; none in a folder with no calendar.
 */
export function contentReadsOf(dataDir: string, what: readonly string[] | ((what: string) => boolean)): ContentReadRow[] {
  const file = join(dataDir, CALENDAR_FILE);
  if (!existsSync(file)) return [];
  const db = new DatabaseSync(readOnlyAddress(file), { readOnly: true, timeout: 10_000 });
  try {
    const names = typeof what === "function" ? (db.prepare("SELECT DISTINCT what FROM content_read").all() as Array<{ what: string }>).map((row) => row.what).filter(what) : what;
    return rowsOf(db.prepare(`SELECT ${ROW} FROM content_read WHERE what IN (SELECT value FROM json_each(?)) ORDER BY at, id`).all(JSON.stringify(names)) as unknown as TrailRow[]);
  } finally {
    db.close();
  }
}

/** Who is reading, as an agent named itself in LIFE_ARCHIVE_READER; null when it did not. */
export function readerFromEnvironment(env: NodeJS.ProcessEnv = process.env): string | null {
  return env[READER_VARIABLE]?.trim() || null;
}
