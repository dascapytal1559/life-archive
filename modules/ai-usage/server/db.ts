// The AI usage module's own database, ai-usage.sqlite in modules/ai-usage/ of the archive's folder, which the core opens
// for it (sdk/server.ts's ModuleDatabase; server/modules/store.ts runs the migrations), and which its
// commands and nightly work outside the server open the same way (openAiUsage):
//
//   source, connector_state   its connectors' runs and cursors (llm-sessions, grok-bot), and the warehouse's passes
//   device, event,            the event index (events.ts): the conversations with agents and every LLM tool's
//   llm_session, llm_turn     sessions, prompts and replies, each event's detail in its typed table, never a word
//                             of their content (that stays in the session files, content.ts)
//   llm_tag, llm_file         the LLM warehouse's tags on sessions and turns, and its bookmarks (warehouse/)
//   llm_t3_prompt,            which prompt caused which work (warehouse/causes.ts)
//   llm_t3_turn, llm_cause
//   llm_t3_usage,             T3 Code's own usage records and its readings of the providers' limits
//   llm_t3_origin,            (warehouse/t3Usage.ts, t3Limits.ts), which the AI usage page reads
//   llm_t3_limit
//   llm_infinitary_usage,     Infinitary's own ledger of its model calls and its tasks' folders
//   llm_infinitary_place      (warehouse/infinitaryUsage.ts), which the AI usage page reads too
//   llm_infinitary_task,      its tasks, and the computer each of its accounts runs on (warehouse/infinitaryRecords.ts),
//   llm_infinitary_account,   which say how that page credits a call
//   llm_infinitary_computer
//   llm_infinitary_turn,      its first mate's turns: who started each and the tasks it named, never a word
//   llm_infinitary_turn_file  (warehouse/firstMateTurns.ts), and the session files they were read from
//   meta                      the core's, and the module's (the *_KEY names below)
//
// The first migration makes each table as the core's database (server/archive/coreDb.ts) had it after its eight
// migrations, column for column and in the same order, with every check and index: they were the core's until the
// module was made, on 18 November 2026. The module's own migrations since add to them (llm_t3_usage's call_id and work) and
// put right what they hold (Codex's turns' ids), never take a column away, so every one of the core's is still the module's.
//
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CONNECTOR_TABLES, CORE_FILE, moduleDatabaseFile, openModuleDatabase, readOnlyAddress, schemaVersion, type ModuleDatabase } from "life-archive/sdk/server.ts";
import { AI_USAGE, STAGING } from "./folders.ts";

/** The database's file, in modules/ai-usage/ of the archive's folder. */
export const AI_USAGE_DB = "ai-usage.sqlite";

/** Each moves the schema one version forward; never edit one that has shipped, add one. */
const MIGRATIONS: readonly string[] = [
  // The tables as the core's database had them (server/archive/coreDb.ts, after its eight migrations).
  `
  ${CONNECTOR_TABLES}
  CREATE TABLE device (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,                  -- the connector's name for it, the same every import: computer:<host name>
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('computer', 'phone', 'other'))
    );
  CREATE TABLE event (
      id INTEGER PRIMARY KEY,
      origin TEXT NOT NULL,                      -- where it comes from: claude-code, grok-bot, codex, grok-cli, pi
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
  CREATE TABLE llm_session (
      id INTEGER PRIMARY KEY,
      project TEXT NOT NULL,                     -- the folder it ran in
      file TEXT NOT NULL,                        -- the session file, where its content stays (folders.ts)
      version TEXT,                              -- the tool's version, as the session last wrote it
      model TEXT,                                -- the model most of its replies came from
      input_tokens INTEGER,                      -- the tokens its replies were given, new and cached
      output_tokens INTEGER,                     -- the tokens its replies wrote
      cache_read_tokens INTEGER,                 -- of input_tokens, read from the provider's cache
      cache_write_tokens INTEGER,                -- of input_tokens, written to it
      cost_usd REAL,                             -- what the tool says it cost, in US dollars
      images INTEGER,                            -- pictures in its prompts
      tool_calls INTEGER,                        -- tools its replies used
      facts TEXT CHECK (facts IS NULL OR (json_valid(facts) AND json_type(facts) = 'object'))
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
      byte_length INTEGER NOT NULL,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_write_tokens INTEGER,
      facts TEXT CHECK (facts IS NULL OR (json_valid(facts) AND json_type(facts) = 'object'))
    );
  CREATE INDEX llm_turn_session ON llm_turn(session_id, byte_offset);
  CREATE TABLE llm_tag (
      id INTEGER PRIMARY KEY,
      target TEXT NOT NULL CHECK (target IN ('session', 'turn')),
      target_id INTEGER NOT NULL,                -- llm_session.id or llm_turn.id
      family TEXT NOT NULL,                      -- who, device, channel, tool, app, session, task, project
      value TEXT NOT NULL CHECK (value <> ''),
      rule TEXT NOT NULL,                        -- the rule that gave it (warehouse/rules.ts), or 'hand'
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
  // T3's id for each model call (its export's `callId`: for Claude the API's message and request id), the same in every
  // export whichever copy of the transcript T3 read the call from, so a call T3 moves to another session or time is
  // filed once (warehouse/t3Usage.ts). NULL where T3 gave none: a record filed before it did, or a provider that names none.
  `
  ALTER TABLE llm_t3_usage ADD COLUMN call_id TEXT;
  CREATE UNIQUE INDEX llm_t3_usage_call ON llm_t3_usage(provider, call_id) WHERE call_id IS NOT NULL;
  `,
  // A T3 prompt paired with the warehouse's exactly, by T3's id for the provider turn its run was (the prompt's reply's
  // last entry): match_method 'native-turn', confidence 'exact' (warehouse/causes.ts). SQLite changes a check only by
  // making the table again, so it is made again, column for column and row for row, its index with it.
  `
  CREATE TABLE llm_t3_prompt_new (
      message TEXT PRIMARY KEY,
      thread TEXT NOT NULL,
      run TEXT,
      at INTEGER NOT NULL,
      created_by TEXT,
      creation_source TEXT,
      surface TEXT,
      device_type TEXT,
      sender_thread TEXT,
      notification INTEGER NOT NULL CHECK (notification IN (0, 1)),
      scheduled INTEGER NOT NULL CHECK (scheduled IN (0, 1)),
      crew INTEGER NOT NULL CHECK (crew IN (0, 1)),
      session TEXT,
      started_at INTEGER,
      turn TEXT,
      match_method TEXT CHECK (match_method IN ('session-time', 'native-turn')),
      confidence TEXT CHECK (confidence IN ('exact', 'inferred')),
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL
    );
  INSERT INTO llm_t3_prompt_new SELECT message, thread, run, at, created_by, creation_source, surface, device_type, sender_thread, notification, scheduled, crew,
    session, started_at, turn, match_method, confidence, first_seen, last_seen FROM llm_t3_prompt;
  DROP TABLE llm_t3_prompt;
  ALTER TABLE llm_t3_prompt_new RENAME TO llm_t3_prompt;
  CREATE INDEX llm_t3_prompt_session ON llm_t3_prompt(session, turn);
  `,
  // The kind of work T3 counts each model call to (its export's `group`: the name of one of the groups its settings
  // name, Settings → Providers → Kinds of work), NULL for none, and the member of it that placed the call (its
  // export's `member`: a project's id, or `folder:` and a folder entry), NULL for none, so the AI usage page breaks
  // usage down by kind of work and opens each into its projects and folders as T3's does (warehouse/t3Usage.ts;
  // warehouse/t3Work.ts keeps the groups themselves). llm_t3_member keeps each member's name as T3 last named it.
  `
  ALTER TABLE llm_t3_usage ADD COLUMN work TEXT;
  ALTER TABLE llm_t3_usage ADD COLUMN member TEXT;
  CREATE TABLE llm_t3_member (
    work TEXT NOT NULL,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (work, key)
  ) WITHOUT ROWID;
  `,
  // Infinitary's own ledger of its model calls, a row each (warehouse/infinitaryUsage.ts), which the AI usage page
  // counts Infinitary's usage by from the ledger's first row, and the folder each of its tasks' working copies belongs
  // to, which places its earlier sessions. Keyed by time and Infinitary's row number, which starts again in a new
  // database of its own.
  `
  CREATE TABLE llm_infinitary_usage (
      at INTEGER NOT NULL,                       -- when the call was made, ms since the epoch
      id INTEGER NOT NULL,                       -- the row's number in Infinitary's ledger
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the local date of at
      task TEXT NOT NULL,                        -- Infinitary's task, or 'firstmate'
      provider TEXT,                             -- Infinitary's: anthropic-claude, openai-codex, xai, ...
      model TEXT,
      input INTEGER NOT NULL,                    -- uncached input
      cache_read INTEGER NOT NULL,
      cache_write INTEGER NOT NULL,
      output INTEGER NOT NULL,
      cost_usd REAL,                             -- Infinitary's price for it, null when it has none
      folder TEXT,                               -- the task's repository folder
      repo TEXT,                                 -- and its name there
      t3 INTEGER NOT NULL DEFAULT 0 CHECK (t3 IN (0, 1)),  -- T3 has a record of this call, so T3's counts
      PRIMARY KEY (at, id)
    ) WITHOUT ROWID;
  CREATE INDEX llm_infinitary_usage_day ON llm_infinitary_usage(day);
  CREATE TABLE llm_infinitary_place (
      dir TEXT PRIMARY KEY,                      -- a task's working copy
      folder TEXT NOT NULL,                      -- its repository's folder
      repo TEXT
    ) WITHOUT ROWID;
  `,
  // What the captain sent to the AI, one way, from the apps' own records instead of the sessions' prompts
  // (warehouse/humanSent.ts): Infinitary's asks, card replies and card clicks, and T3's user messages.
  `
  CREATE TABLE llm_human_sent (
      source TEXT NOT NULL CHECK (source IN ('infinitary', 't3')),
      kind TEXT NOT NULL CHECK (kind IN ('ask', 'card-reply', 'card-note', 't3-prompt', 'click')),
      id TEXT NOT NULL,                          -- the record's own id in its source
      at INTEGER NOT NULL,                       -- when he sent or pressed it, ms since the epoch
      typed INTEGER NOT NULL CHECK (typed IN (0, 1)),  -- 1 words he wrote, 0 a button he pressed
      detail TEXT,                               -- a click's button
      PRIMARY KEY (source, kind, id)
    ) WITHOUT ROWID;
  CREATE INDEX llm_human_sent_at ON llm_human_sent(at);
  `,
  // A Codex prompt known by a number every session has (`item-1`), under its session's id as the reader now gives it
  // (warehouse/codex.ts's promptIdOf). The first session to use one held it, and the others' prompts were left out, so
  // Codex's bookmarks go: the next pass reads its files again and adds them. The rows are renamed here, not left to
  // that pass to take out and add, so each keeps its event, its tags and the captain's own among them.
  `
  UPDATE event SET native_id = (SELECT s.native_id FROM llm_turn t JOIN event s ON s.detail = 'llm_session' AND s.detail_id = t.session_id WHERE t.id = event.detail_id) || ':' || native_id
    WHERE origin = 'codex' AND detail = 'llm_turn' AND native_id GLOB 'item-[0-9]*';
  UPDATE llm_t3_prompt SET turn = session || ':' || turn WHERE turn GLOB 'item-[0-9]*';
  DELETE FROM llm_file WHERE origin = 'codex';
  `,
  // A Codex session gone on with in a further rollout, whose turns are now known by that rollout's own id
  // (warehouse/codex.ts's rolloutIdOf): by the session's, a reply was filed over the one on the same line of another of
  // its rollouts. The index does not say which rollout a turn came from, so the next pass reads all of such a session's
  // again: it takes out the turns under their old ids and adds them under their own, the one filed over among them.
  `
  DELETE FROM llm_file WHERE origin = 'codex'
    AND session IN (SELECT session FROM llm_file WHERE origin = 'codex' AND path GLOB '*/rollout-*_*.jsonl*');
  `,
  // One stale bookmark per split session makes the next ordinary pass combine its files. Keep the paths linked:
  // the conversation and word readers need all of them even before that pass starts.
  `
  CREATE INDEX llm_file_session ON llm_file(origin, session);
  UPDATE llm_file SET mtime_ms = -1 WHERE path IN (
    SELECT max(path) FROM llm_file WHERE outcome = 'indexed' AND session IS NOT NULL
    GROUP BY origin, session HAVING count(*) > 1
  );
  `,
  // What says how a call of Infinitary's is credited (usage.ts): the account it ran on, and that account's computer; its
  // task, by key and folder, and whether a schedule made it; and, for the first mate's own calls, which name no session,
  // its turns by time. Kept apart from the calls, so a computer renamed or a task moved is right for every call.
  `
  ALTER TABLE llm_infinitary_usage ADD COLUMN account TEXT;  -- Infinitary's own id for the account, never its label
  CREATE TABLE llm_infinitary_account (
      account TEXT PRIMARY KEY,
      computer TEXT NOT NULL                     -- the computer it last ran a session on (llm_infinitary_computer)
    ) WITHOUT ROWID;
  CREATE TABLE llm_infinitary_computer (
      id TEXT PRIMARY KEY,                       -- Infinitary's id for it, 'local' for the one its first mate lives on
      name TEXT NOT NULL
    ) WITHOUT ROWID;
  CREATE TABLE llm_infinitary_task (
      id TEXT PRIMARY KEY,
      key TEXT,                                  -- as its first mate and its owner name it: GAR-1
      folder TEXT,                               -- its repository's folder
      repo TEXT,                                 -- and its name there
      scheduled INTEGER NOT NULL CHECK (scheduled IN (0, 1))  -- 1: made by one of Infinitary's schedules
    ) WITHOUT ROWID;
  CREATE TABLE llm_infinitary_turn (
      id TEXT PRIMARY KEY,                       -- its first line's id in the session file
      at INTEGER NOT NULL,                       -- when it began, ms since the epoch
      end_at INTEGER NOT NULL,                   -- its last line's time
      captain INTEGER NOT NULL CHECK (captain IN (0, 1)),  -- 1: the owner's message started it
      tasks TEXT NOT NULL                        -- the ids of the tasks it names, a JSON array
    ) WITHOUT ROWID;
  CREATE INDEX llm_infinitary_turn_at ON llm_infinitary_turn(at);
  CREATE TABLE llm_infinitary_turn_file (
      path TEXT PRIMARY KEY,
      size INTEGER NOT NULL,
      mtime_ms REAL NOT NULL
    ) WITHOUT ROWID;
  `,
  // Forked subagents' files, in which the reader found no turn (warehouse/claude.ts): their bookmarks go, so the next
  // pass reads them again.
  `
  DELETE FROM llm_file WHERE origin = 'claude-code' AND outcome = 'sessions with no turn, left out' AND path GLOB '*/subagents/agent-*';
  `,
];

/** The meta key holding T3's kinds of work as its settings last named them (warehouse/t3Work.ts's T3WorkSettings, JSON). */
export const WORK_SETTINGS_KEY = "t3_work_settings";

/** The meta key holding what T3's kinds of work were when its usage was last filed whole under them (warehouse/t3Pass.ts). */
export const WORK_FILED_KEY = "t3_work_filed";

/** The meta key holding where Infinitary keeps its data and when its ledger was last filed (warehouse/infinitaryUsage.ts). */
export const INFINITARY_FILED_KEY = "infinitary_usage_filed";

/** Infinitary's id for the computer its first mate lives on, in llm_infinitary_computer. */
export const INFINITARY_HOME = "local";

/** The meta key holding when what the captain sent was last filed (warehouse/humanSent.ts). */
export const HUMAN_SENT_FILED_KEY = "human_sent_filed";

/** The meta key holding T3's chart annotations as its file last had them (warehouse/t3Annotations.ts, JSON). */
export const ANNOTATIONS_KEY = "t3_usage_annotations";

/** The meta key holding when T3's usage was last filed (ms): which days the next filing takes again, and what the AI usage page says of the last. */
export const USAGE_IMPORTED_KEY = "t3_usage_imported_at";

/** The database as the module declares it (module.ts). */
export const AI_USAGE_DATABASE: ModuleDatabase = { file: AI_USAGE_DB, migrations: MIGRATIONS };

/** The module's database in the archive's folder `folder`. */
export const aiUsageFile = (folder: string): string => moduleDatabaseFile(folder, AI_USAGE, AI_USAGE_DATABASE);

/** Opens the module's database at `file` as the core opens it (server/modules/store.ts): made if need be, its schema brought up to date. */
export function openAiUsage(file: string): DatabaseSync {
  return openModuleDatabase(file, AI_USAGE_DATABASE).db;
}

/** What a pass outside the server opens: the module's database, and its file, beside which the pass holds its lock. */
export interface PassDatabase {
  readonly db: DatabaseSync;
  readonly file: string;
}

/**
 * The module's database for a pass outside the server (the warehouse's, T3's filing): a trial's own `trialFile`
 * (`npm run module -- ai-usage --core <file>`), else the archive's in `dataDir`; an archive's folder with no core's
 * database is no archive, and is refused.
 */
export function openForPass(dataDir: string, trialFile?: string): PassDatabase {
  if (trialFile !== undefined) return { db: openAiUsage(trialFile), file: trialFile };
  if (!existsSync(join(dataDir, CORE_FILE))) throw new Error(`there is no archive in ${dataDir} (no ${CORE_FILE})`);
  const file = aiUsageFile(dataDir);
  return { db: openAiUsage(file), file };
}

/**
 * The module's database for a dry run, which writes nothing, its schema included: the database read-only when it is
 * there and up to date, else, with none there, a new copy in memory (made as a first open would make it), so a dry run
 * says what the first pass would do. One there but behind this code's schema is refused, as the server's core refuses
 * it a dry run (server/modules/store.ts): a new copy would not read its rows.
 */
export function openForDryRun(dataDir: string, trialFile?: string): DatabaseSync {
  if (trialFile === undefined && !existsSync(join(dataDir, CORE_FILE))) throw new Error(`there is no archive in ${dataDir} (no ${CORE_FILE})`);
  const file = trialFile ?? aiUsageFile(dataDir);
  if (!existsSync(file)) return openAiUsage(":memory:");
  const read = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  const version = schemaVersion(read);
  if (version === MIGRATIONS.length) return read;
  read.close();
  if (version > MIGRATIONS.length) throw new Error(`${file} is at schema version ${version}, newer than this code knows (${MIGRATIONS.length})`);
  throw new Error(`${file} is at schema version ${version}, behind this code's ${MIGRATIONS.length}, and a dry run brings nothing up to date, so it cannot say what is in it: the server's next start (or npm run module -- ai-usage t3) brings it up to date, then run this again`);
}

/** Where a pass over the database at `file` holds its lock `pass` (the warehouse's): in the staging/ beside it (folders.ts). */
export const passLock = (file: string, pass: string): string => join(dirname(file), STAGING, pass);
