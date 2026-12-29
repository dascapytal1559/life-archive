// The core's own database: core.sqlite in the archive's folder, what the life archive itself keeps beside its modules'
// databases. What it keeps for itself:
//
//   meta                      what the core keeps of itself (the time zone its days are in, as every store here holds one,
//                             the marks of the code that opened it, READY_MARKS_KEY and BASE_ALONE_KEY, and the live
//                             bridges' lock, connectors/liveLock.ts)
//   mcp_key, mcp_call         the agents' door (server/mcp/): each agent's key, hashed, with its grants, and every tool
//                             call an agent made, by whom and when (what the transcript warehouse tags agents' calls by)
//   table_edit                the record of the tables' edits (server/edits/): every change made to a row of a table
//                             through its owner, and every row of the captain's own added or deleted, each undoable;
//                             what a note said is never in it, and nothing of a row taken out for good but that each
//                             edit of it was (its `erased`)
//
// Its first migrations also made the tables its parts kept here before they were modules (the conversations with
// agents, until 18 November 2026, and the inspirations, until 8 November 2026, with their change log), which those
// modules took over into their own databases; the migration that drops them (OLD_TABLES) leaves a core with none of
// them, a new one included.
//
// The people, their chats, calls and hangouts are the friend map module's (modules/friend-map/, its archive.sqlite):
// nothing here names a person. An archive from before the friend map step, its tables still in archive.sqlite, is
// refused (index.ts's unmovedArchive).

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { TIME_ZONE } from "../../src/time.ts";
import { getMeta, migrateSteps, setMeta, type Db } from "./db.ts";

/** The core's database's file, in the archive's folder. */
export const CORE_FILE = "core.sqlite";

/**
 * Where the friend map step's move built the core's database, renamed CORE_FILE once the move was done: one still there
 * is a move interrupted, which this code does not finish (index.ts's unmovedArchive).
 */
export const CORE_PARTIAL = `${CORE_FILE}.partial`;

/** What moved an archive from before friend map was a module, which this code no longer has: said by each refusal of one. */
export const PRE_MODULE_MOVE = "this code no longer moves one: the life archive's code from before 25 November 2026 does, with the server stopped (its npm run archive -- migrate friend-map-module), and git keeps it";

/** The meta key that says code knowing the ready pages (src/pages.ts) has opened this database: one without it is older (pagesUpgrade.ts). */
export const READY_MARKS_KEY = "ready_marks";

/** The meta key that says code with nothing on by default (src/pages.ts: a new archive is the base alone) has opened this database: one without it is older (pagesUpgrade.ts). */
export const BASE_ALONE_KEY = "base_alone";

/**
 * The meta key that says code with AI usage and Folder history marked unfinished (their package.json's
 * `lifeArchive.mark`, no longer ready) has opened this database: one without it is older, and in an archive on every
 * ready page they were on (pagesUpgrade.ts's MARKED_DOWN).
 */
export const MARKED_DOWN_KEY = "marked_down_1";

/** The tables the core kept for its parts before they were modules, children first: dropped by its migration after the erased edit's. */
const OLD_TABLES: readonly string[] = [
  "llm_t3_usage", "llm_t3_origin", "llm_t3_limit", "llm_cause", "llm_t3_turn", "llm_t3_prompt", "llm_file", "llm_tag", "llm_turn", "llm_session", "event", "device",
  "source", "connector_state",
  "inspiration_item_tag", "inspiration_ai_tag", "inspiration_file", "inspiration_save", "inspiration_fetch", "inspiration_tag", "inspiration",
  "change_row", "changeset",
];

/**
 * The schema version whose migration drops OLD_TABLES. A core still holding rows in one of them is refused before that
 * migration runs (oldRowsRefusal): this code cannot tell whether a module took those rows over, and no longer moves them.
 */
const OLD_TABLES_DROPPED = 10;

/** What took the core's old tables' rows over into the modules, which this code no longer has: said by the refusal of a core that still holds them. */
const PRE_TAKE_OVER = "this code no longer takes them over: open it once with the life archive's code from before 25 November 2026, whose modules take their rows over as they load (and whose npm run archive -- migrate old-copies --apply then drops the copies left behind), and git keeps it";

/** Each entry moves the schema one version forward; never edit one that has shipped, add a new one. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE changeset (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      surface TEXT NOT NULL CHECK (surface IN ('cli', 'app')),
      action TEXT NOT NULL,                    -- what was done, in a few words ("tag an inspiration")
      description TEXT,                        -- the captain's words, when an agent passed them
      backup TEXT,                             -- the backup taken just before (the CLI's), by file name
      summary_json TEXT NOT NULL,              -- what it changed, for showing
      undoes INTEGER,                          -- the changeset this one undid
      undone_by INTEGER                        -- the changeset that undid this one
    );
  CREATE INDEX changeset_at ON changeset(at);
  CREATE TABLE change_row (
      id INTEGER PRIMARY KEY,
      changeset_id INTEGER NOT NULL REFERENCES changeset(id) ON DELETE CASCADE,
      tbl TEXT NOT NULL,                       -- inspiration, inspiration_tag, inspiration_item_tag
      row_key TEXT NOT NULL,                   -- the row's key, as a JSON array
      before_json TEXT,                        -- the row before; NULL when the changeset added it
      after_json TEXT                          -- the row after; NULL when the changeset deleted it
    );
  CREATE INDEX change_row_changeset ON change_row(changeset_id);
  CREATE TABLE connector_state (
      connector TEXT PRIMARY KEY,
      status TEXT NOT NULL CHECK (status IN ('idle', 'running', 'error')),
      last_run_at INTEGER,
      last_ok_at INTEGER,
      last_error TEXT,
      last_error_at INTEGER,
      failures INTEGER NOT NULL DEFAULT 0,       -- consecutive failed runs
      retry_after INTEGER,                       -- backoff: no automatic run before this time
      cursor_json TEXT
    );
  CREATE TABLE device (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,                  -- the connector's name for it, the same every import: computer:<host name>
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('computer', 'phone', 'other'))
    );
  CREATE TABLE event (
      id INTEGER PRIMARY KEY,
      origin TEXT NOT NULL,                      -- where it comes from: a chat platform, or claude-code
      native_id TEXT NOT NULL,                   -- the source's own id for it, the same every import
      kind TEXT NOT NULL,                        -- llm_session, llm_prompt, llm_reply (events.ts EVENT_KINDS)
      subkind TEXT,                              -- a session: how it was run; a reply: what started its turn
      at INTEGER NOT NULL,                       -- when, ms since the epoch
      at_end INTEGER CHECK (at_end >= at),       -- when it ended, for what lasts
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the local date of at
      self INTEGER NOT NULL CHECK (self IN (0, 1)),       -- the captain did it
      direction TEXT CHECK (direction IN ('in', 'out')),
      detail TEXT NOT NULL,                      -- the typed table its detail is in, and its row there
      detail_id INTEGER NOT NULL,
      device_id INTEGER REFERENCES device(id),
      size INTEGER CHECK (size >= 0),            -- how big its content is, never the content: characters of text, bytes of a file
      has_content INTEGER NOT NULL CHECK (has_content IN (0, 1)),
      first_source_id INTEGER NOT NULL REFERENCES source(id),
      last_source_id INTEGER NOT NULL REFERENCES source(id),
      UNIQUE (origin, native_id),
      UNIQUE (detail, detail_id)
    );
  CREATE INDEX event_day ON event(day, at);
  CREATE INDEX event_kind_time ON event(kind, at);
  CREATE TABLE inspiration (
      id INTEGER PRIMARY KEY,
      link TEXT UNIQUE,                          -- canonical; NULL for a kept file with no link
      platform TEXT NOT NULL CHECK (platform <> ''),
      form TEXT NOT NULL CHECK (form IN ('post', 'reel', 'video', 'short', 'tweet', 'article', 'image', 'other')),
      title TEXT,
      author TEXT,
      description TEXT,
      image_url TEXT,
      caption TEXT NOT NULL DEFAULT '',          -- his words for it, written as a note is
      hidden_at INTEGER,                         -- hidden from the page, as the tag archive hides a person
      created_at INTEGER NOT NULL,
      edited_at INTEGER,                         -- when he last changed its caption, tags or hidden
      preview_state TEXT NOT NULL DEFAULT 'pending' CHECK (preview_state IN ('pending', 'done', 'none', 'failed')),
      ai_state TEXT NOT NULL DEFAULT 'pending' CHECK (ai_state IN ('pending', 'done', 'failed')),
      ai_model TEXT,
      ai_at INTEGER,
      ai_error TEXT,
      ai_tries INTEGER NOT NULL DEFAULT 0,
      ai_retry_at INTEGER NOT NULL DEFAULT 0     -- not asked again before this, after a failed try
    , preview_tries INTEGER NOT NULL DEFAULT 0, preview_retry_at INTEGER NOT NULL DEFAULT 0, preview_note TEXT, probe_requested_at INTEGER, probe_result TEXT, probe_result_at INTEGER);
  CREATE INDEX inspiration_created ON inspiration(created_at);
  CREATE INDEX inspiration_queue ON inspiration(preview_state, ai_state);
  CREATE TABLE inspiration_ai_tag (
      inspiration_id INTEGER NOT NULL REFERENCES inspiration(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      rank INTEGER NOT NULL,
      PRIMARY KEY (inspiration_id, name)
    );
  CREATE INDEX inspiration_ai_tag_name ON inspiration_ai_tag(name);
  CREATE TABLE inspiration_fetch (
      id INTEGER PRIMARY KEY,
      platform TEXT NOT NULL,
      inspiration_id INTEGER REFERENCES inspiration(id) ON DELETE SET NULL,
      at INTEGER NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('found', 'empty', 'blocked', 'failed')),
      note TEXT,
      next_at INTEGER NOT NULL                   -- the platform's next fetch not before this
    );
  CREATE INDEX inspiration_fetch_at ON inspiration_fetch(platform, at);
  CREATE TABLE inspiration_file (
      id INTEGER PRIMARY KEY,
      inspiration_id INTEGER NOT NULL REFERENCES inspiration(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('item', 'preview')),
      path TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      UNIQUE (inspiration_id, sha256)
    );
  CREATE INDEX inspiration_file_sha ON inspiration_file(sha256);
  CREATE TABLE inspiration_item_tag (
      inspiration_id INTEGER NOT NULL REFERENCES inspiration(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES inspiration_tag(id),
      added_at INTEGER NOT NULL,
      PRIMARY KEY (inspiration_id, tag_id)
    );
  CREATE INDEX inspiration_item_tag_tag ON inspiration_item_tag(tag_id);
  CREATE TABLE inspiration_save (
      id INTEGER PRIMARY KEY,
      inspiration_id INTEGER NOT NULL REFERENCES inspiration(id) ON DELETE CASCADE,
      origin TEXT NOT NULL CHECK (origin <> ''),
      native_id TEXT,
      link TEXT,
      caption TEXT NOT NULL DEFAULT '',
      saved_at INTEGER,
      UNIQUE (origin, native_id)
    );
  CREATE INDEX inspiration_save_item ON inspiration_save(inspiration_id);
  CREATE TABLE inspiration_tag (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  CREATE TABLE llm_session (
      id INTEGER PRIMARY KEY,
      project TEXT NOT NULL,                     -- the folder it ran in
      file TEXT NOT NULL,                        -- the session file, where its content stays
      version TEXT,                              -- the tool's version, as the session last wrote it
      model TEXT                                 -- the model most of its replies came from
    );
  CREATE TABLE llm_turn (
      id INTEGER PRIMARY KEY,
      session_id INTEGER NOT NULL REFERENCES llm_session(id),
      role TEXT NOT NULL CHECK (role IN ('prompt', 'reply')),
      reply_to INTEGER REFERENCES llm_turn(id),  -- a reply's prompt; empty for a reply to a notification
      model TEXT,                                -- the model that wrote the reply, or answered the prompt
      images INTEGER NOT NULL DEFAULT 0,         -- pictures in a prompt
      tool_calls INTEGER NOT NULL DEFAULT 0,     -- tools a reply used on its way
      line INTEGER NOT NULL CHECK (line >= 1),   -- its first line in the session file
      byte_offset INTEGER NOT NULL,              -- where its lines are in the file
      byte_length INTEGER NOT NULL
    );
  CREATE INDEX llm_turn_session ON llm_turn(session_id, byte_offset);
  CREATE TABLE source (
      id INTEGER PRIMARY KEY,
      platform TEXT NOT NULL,
      connector TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('export', 'app-db', 'live')),
      label TEXT NOT NULL,                       -- the file or folder name
      content_sha256 TEXT,                       -- of an export file
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
      counts_json TEXT,
      error TEXT
    );
  `,
  // The agents' door (server/mcp/): each agent's key, kept as its hash alone, with what it may do; and every tool an
  // agent called, by whom and when, never what a content tool answered.
  `
  CREATE TABLE mcp_key (
      agent TEXT PRIMARY KEY CHECK (agent GLOB '[a-z0-9]*' AND agent NOT GLOB '*[^a-z0-9-]*' AND length(agent) <= 40),
      key_sha256 TEXT NOT NULL UNIQUE,           -- the key's SHA-256, hex; the key itself is printed once and kept nowhere
      grants_json TEXT NOT NULL CHECK (json_valid(grants_json) AND json_type(grants_json) = 'array'),  -- beyond facts: content, write, or either for one module (content:rituals)
      created_at INTEGER NOT NULL,
      last_used_at INTEGER
    );
  CREATE TABLE mcp_call (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,                       -- when the call came, ms since the epoch
      agent TEXT NOT NULL,                       -- the key's agent (kept when its key is removed)
      tool TEXT NOT NULL,
      module TEXT NOT NULL,                      -- whose tool: core, rituals, exercise
      access TEXT NOT NULL CHECK (access IN ('facts', 'content', 'write')),
      ok INTEGER NOT NULL CHECK (ok IN (0, 1)),
      error TEXT,                                -- why it failed, as the agent was told
      duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
      arguments_json TEXT NOT NULL CHECK (json_valid(arguments_json))  -- a facts tool's arguments whole; another's with every text as its length
    );
  CREATE INDEX mcp_call_at ON mcp_call(at);
  CREATE INDEX mcp_call_agent_at ON mcp_call(agent, at);
  `,
  // The LLM warehouse (server/llm/): every session of every LLM tool on this Mac in the index, their measures, the
  // facts the tag rules read, the tags, and the warehouse's bookmarks. Never a word of content.
  `
  ALTER TABLE llm_session ADD COLUMN input_tokens INTEGER;      -- the tokens its replies were given, new and cached
  ALTER TABLE llm_session ADD COLUMN output_tokens INTEGER;     -- the tokens its replies wrote
  ALTER TABLE llm_session ADD COLUMN cache_read_tokens INTEGER; -- of input_tokens, read from the provider's cache
  ALTER TABLE llm_session ADD COLUMN cache_write_tokens INTEGER;-- of input_tokens, written to it
  ALTER TABLE llm_session ADD COLUMN cost_usd REAL;             -- what the tool says it cost, in US dollars
  ALTER TABLE llm_session ADD COLUMN images INTEGER;            -- pictures in its prompts
  ALTER TABLE llm_session ADD COLUMN tool_calls INTEGER;        -- tools its replies used
  ALTER TABLE llm_session ADD COLUMN facts TEXT CHECK (facts IS NULL OR (json_valid(facts) AND json_type(facts) = 'object'));
  ALTER TABLE llm_turn ADD COLUMN input_tokens INTEGER;
  ALTER TABLE llm_turn ADD COLUMN output_tokens INTEGER;
  ALTER TABLE llm_turn ADD COLUMN cache_read_tokens INTEGER;
  ALTER TABLE llm_turn ADD COLUMN cache_write_tokens INTEGER;
  ALTER TABLE llm_turn ADD COLUMN facts TEXT CHECK (facts IS NULL OR (json_valid(facts) AND json_type(facts) = 'object'));
  CREATE TABLE llm_tag (
      id INTEGER PRIMARY KEY,
      target TEXT NOT NULL CHECK (target IN ('session', 'turn')),
      target_id INTEGER NOT NULL,                -- llm_session.id or llm_turn.id
      family TEXT NOT NULL,                      -- who, device, channel, tool, app, session, task, project
      value TEXT NOT NULL CHECK (value <> ''),
      rule TEXT NOT NULL,                        -- the rule that gave it (server/llm/rules.ts), or 'hand'
      guess INTEGER NOT NULL CHECK (guess IN (0, 1)),
      chosen INTEGER NOT NULL DEFAULT 0 CHECK (chosen IN (0, 1)),  -- the family's one value the views read
      note TEXT,                                 -- a hand tag: the captain's words for it
      at INTEGER NOT NULL,
      UNIQUE (target, target_id, family, value, rule)
    );
  CREATE INDEX llm_tag_target ON llm_tag(target, target_id, family);
  CREATE INDEX llm_tag_chosen ON llm_tag(family, value, target) WHERE chosen = 1;
  CREATE TABLE llm_file (
      path TEXT PRIMARY KEY,                     -- a session file the warehouse read, absolute
      origin TEXT NOT NULL,
      size INTEGER NOT NULL,
      mtime_ms REAL NOT NULL,
      session TEXT,                              -- the session read from it (its native id), or NULL
      outcome TEXT NOT NULL,                     -- indexed, measured (a connector's session) or why it was left out
      read_at INTEGER NOT NULL
    );
  `,
  // The record of the tables' edits (server/edits/log.ts): every change the captain made to a row of a table, through
  // its owner, with what it was and became (a note's never, which is content and stays with its owner; people by the
  // owner's ids, named as the record is read, so nothing here names a person), and the owner's own receipt for it,
  // what its undo is given.
  `
  CREATE TABLE table_edit (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      surface TEXT NOT NULL CHECK (surface IN ('app', 'cli')),
      who TEXT,                                  -- who, as $LIFE_ARCHIVE_READER named them on the CLI; null from the page
      kind TEXT NOT NULL,                        -- the table: workouts, calls, hangouts, habits, ritual-days
      module TEXT NOT NULL,                      -- the table's owner, which made the edit
      origin TEXT NOT NULL,                      -- the row, as the calendar keys it
      native_id TEXT NOT NULL,
      row_kind TEXT NOT NULL,                    -- the row's kind in the calendar: workout, call, hangout, ritual_habit, ritual_day
      field TEXT NOT NULL,                       -- the field, as the table's edits name it
      before_json TEXT NOT NULL CHECK (json_valid(before_json)),  -- what it was (viewer/editWire.ts's EditValue); null for a note's words
      after_json TEXT NOT NULL CHECK (json_valid(after_json)),    -- what it became
      receipt TEXT NOT NULL CHECK (json_valid(receipt)),  -- the owner's record of it (friend map's changeset), for its undo
      undoes INTEGER REFERENCES table_edit(id),
      undone_by INTEGER REFERENCES table_edit(id)
    );
  CREATE INDEX table_edit_row ON table_edit(kind, module, origin, native_id);
  `,
  // A launch brief's turn kept the task its text named; a worker's task is now firstmate's own records' alone
  // (server/llm/rules.ts), so what was taken from the text goes, and the next retag takes the tags from the records.
  `
  UPDATE llm_turn SET facts = json_remove(facts, '$.task') WHERE facts IS NOT NULL AND json_type(facts, '$.task') IS NOT NULL;
  `,
  // A row of the captain's own added to a table, or deleted from it (a hangout, a call he logged), is an edit of the
  // record too: its action says which, its field is empty, and before and after are the row's fields by key (a note's
  // words never), null on the side where there was no row.
  `
  ALTER TABLE table_edit ADD COLUMN action TEXT NOT NULL DEFAULT 'edit' CHECK (action IN ('edit', 'add', 'delete'));
  `,
  // Which prompt caused which work (server/llm/causes.ts): T3's prompts with where each came from and the warehouse
  // prompt each became, T3's provider turns with their usage status, and every recorded cause (T3's and the
  // orchestrator's), by native ids, kept after their source forgets them. Never a word of content.
  `
  CREATE TABLE llm_t3_prompt (
      message TEXT PRIMARY KEY,                  -- T3's id for a user-role message
      thread TEXT NOT NULL,
      run TEXT,                                  -- the run it belongs to
      at INTEGER NOT NULL,                       -- when T3 took it, ms since the epoch
      created_by TEXT,                           -- user or agent
      creation_source TEXT,                      -- web, mobile, mcp, provider, server
      surface TEXT,                              -- T3's device stamp (origin.surface, origin.deviceType), when it has one
      device_type TEXT,
      sender_thread TEXT,                        -- the thread that sent it, when T3 knows
      notification INTEGER NOT NULL CHECK (notification IN (0, 1)),
      scheduled INTEGER NOT NULL CHECK (scheduled IN (0, 1)),  -- sent by a scheduled task
      crew INTEGER NOT NULL CHECK (crew IN (0, 1)),            -- its thread works for another (crewOf)
      session TEXT,                              -- the provider session (its tool's own id) of the run it started, if it started one
      started_at INTEGER,                        -- when that run started
      turn TEXT,                                 -- the warehouse prompt it became: that session's llm_turn event's native_id
      match_method TEXT CHECK (match_method IN ('session-time')),
      confidence TEXT CHECK (confidence IN ('exact', 'inferred')),
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL                 -- the last import that found it in T3
    );
  CREATE INDEX llm_t3_prompt_session ON llm_t3_prompt(session, turn);
  CREATE TABLE llm_t3_turn (
      provider_turn TEXT PRIMARY KEY,            -- T3's id for one attempt of a run on its provider
      thread TEXT NOT NULL,
      run TEXT,
      attempt TEXT,
      prompt TEXT,                               -- its run's starting prompt (llm_t3_prompt.message)
      driver TEXT,
      session TEXT,                              -- the provider session (its tool's own id)
      native_turn TEXT,                          -- the provider's id for the turn as T3 holds it, and T3's strength for it
      native_strength TEXT,
      status TEXT,
      started_at INTEGER,
      completed_at INTEGER,
      usage_status TEXT NOT NULL,                -- T3's accounting of its tokens: complete, partial, unavailable, or absent
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL
    );
  CREATE INDEX llm_t3_turn_run ON llm_t3_turn(run);
  CREATE TABLE llm_cause (
      id INTEGER PRIMARY KEY,
      source TEXT NOT NULL,                      -- whose record says it: t3, or the orchestrator's (firstmate)
      effect TEXT NOT NULL CHECK (effect IN ('thread', 'message', 'delegation', 'task', 'steer', 'note')),
      effect_id TEXT NOT NULL,                   -- T3's thread, message or subagent id; the orchestrator's task, steer (<task>/<seq>) or note id
      effect_thread TEXT,                        -- the T3 thread the work runs in, when known
      cause_thread TEXT NOT NULL,                -- the prompt that caused it: its T3 thread, run and message
      cause_run TEXT,
      cause_message TEXT,
      method TEXT NOT NULL CHECK (method IN ('recorded', 'delegation')),
      confidence TEXT NOT NULL CHECK (confidence IN ('exact', 'inferred')),
      at INTEGER,                                -- when the work began, when known
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      UNIQUE (source, effect, effect_id)
    );
  CREATE INDEX llm_cause_message ON llm_cause(cause_message);
  CREATE INDEX llm_cause_thread ON llm_cause(effect_thread);
  `,
  // T3 Code's usage, as T3 hands it over (server/llm/t3Usage.ts, t3Limits.ts): its records, one a model call, deduplicated,
  // priced and labelled as its Usage page counts them, each night's export taking the place of the days it covers; and
  // every reading of a provider's limits T3 logged, one row a window, kept by the reading's time. Never a word of content.
  `
  CREATE TABLE llm_t3_usage (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,                       -- when the call was made, ms since the epoch
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the local date of at
      provider TEXT NOT NULL,                    -- T3's: claude, codex, grok, ...
      model TEXT,
      session TEXT NOT NULL,                     -- the provider session (its tool's own id; a subagent's is its parent's)
      input INTEGER NOT NULL,                    -- uncached input
      cache_read INTEGER NOT NULL,
      cache_write INTEGER NOT NULL,
      output INTEGER NOT NULL,
      cost_usd REAL,                             -- T3's price for it, null when T3 knows no price
      origin INTEGER REFERENCES llm_t3_origin(id),  -- where it came from, as T3 labelled it; null when T3 had no label
      final INTEGER NOT NULL CHECK (final IN (0, 1)),            -- T3 has closed its day: its label will not change
      imported_at INTEGER NOT NULL
    );
  CREATE INDEX llm_t3_usage_day ON llm_t3_usage(day, provider);
  CREATE TABLE llm_t3_origin (                   -- each origin label T3 gave, once (a few dozen label every record)
      id INTEGER PRIMARY KEY,
      label TEXT NOT NULL UNIQUE CHECK (json_valid(label)),  -- the whole label as T3 gave it, its keys sorted
      device TEXT,                               -- phone or computer
      started TEXT                               -- direct or orchestrated
    );
  CREATE TABLE llm_t3_limit (
      at INTEGER NOT NULL,                       -- when T3 read it, ms since the epoch
      provider TEXT NOT NULL,
      instance TEXT NOT NULL,                    -- the provider instance it was read for, or the limit source's label
      account TEXT NOT NULL,                     -- the account as T3 names it ('' when it named none)
      window TEXT NOT NULL,                      -- the window's id (five_hour, seven_day, primary, ...)
      kind TEXT,                                 -- session, weekly, ...
      label TEXT,
      used_percent REAL NOT NULL,
      resets_at INTEGER,
      window_minutes INTEGER,
      PRIMARY KEY (at, provider, instance, account, window)
    ) WITHOUT ROWID;
  CREATE INDEX llm_t3_limit_window ON llm_t3_limit(provider, instance, account, window, at);
  `,
  // A row its owner takes out for good (a logbook entry erased, a workout deleted from the Fitness page) keeps in the
  // record only that each edit of it was (server/edits/log.ts's erase): `erased` marks each such edit, its values
  // blanked, so the record says so and offers no Undo of it. A row is looked up by its key alone (the calendar's forget
  // names rows so), for which the index by table and key is no use.
  `
  ALTER TABLE table_edit ADD COLUMN erased INTEGER NOT NULL DEFAULT 0 CHECK (erased IN (0, 1));
  CREATE INDEX table_edit_key ON table_edit(module, origin, native_id);
  `,
  // The tables the core kept for its parts before they were modules, and the meta values kept with them, gone: the AI
  // usage and inspirations modules hold their rows in their own databases (SDK 2.0.0, 25 November 2026). A core whose
  // tables still hold rows never reaches it (oldRowsRefusal, OLD_TABLES_DROPPED).
  `
  ${OLD_TABLES.map((table) => `DROP TABLE IF EXISTS ${table};`).join("\n  ")}
  DELETE FROM meta WHERE key IN ('t3_usage_imported_at', 'old_copies_dropped');
  `,
];

/** The schema version this code writes. */
export const CORE_SCHEMA_VERSION = MIGRATIONS.length;

/** Opens (creating if need be) the core's database at `file` and brings its schema up to date; it holds its days' zone as the archive did. */
export function openCore(file: string): Db {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 10_000, enableForeignKeyConstraints: false });
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    migrateSteps(db, "the core's database", MIGRATIONS, (version) => {
      const refusal = version === OLD_TABLES_DROPPED ? oldRowsRefusal(db) : null;
      if (refusal) throw new Error(refusal);
    });
    db.exec("PRAGMA foreign_keys = ON");
    holdTimeZone(db);
    for (const key of [READY_MARKS_KEY, BASE_ALONE_KEY, MARKED_DOWN_KEY]) if (getMeta(db, key) === null) setMeta(db, key, "1");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Why a core whose OLD_TABLES still hold rows cannot be opened, naming each table with rows; null when none does. */
function oldRowsRefusal(db: Db): string | null {
  const present = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name));
  const held = OLD_TABLES.filter((table) => present.has(table) && db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined);
  if (held.length === 0) return null;
  return `the core's database still holds rows in the tables its parts kept before they were modules (${held.join(", ")}), which this code would drop: ${PRE_TAKE_OVER}`;
}

/** The core's days (an event's day) are in one zone, kept from its first open; another refuses to open it, as the archive's did. */
function holdTimeZone(db: Db): void {
  const kept = getMeta(db, "time_zone");
  if (kept === null) return setMeta(db, "time_zone", TIME_ZONE);
  if (kept === TIME_ZONE) return;
  throw new Error(`the core's days are in ${kept}, but its settings say ${TIME_ZONE}: put "timeZone": "${kept}" back in settings.json, as nothing can move an archive to another zone yet`);
}
