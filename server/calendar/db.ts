// The calendar database: calendar.sqlite in the archive's folder, the core's own small index of what happened, which
// the modules push into (sink.ts; the core pushes none of its own) and the Events page's tables and calendar read (server/viewer/), rather than asking each
// module live (the captain: "it's not even a choice. It's more like the illusion of choice if we want speed and
// performance"). One file, read-only to the page, fast, and empty-safe when a module is off. It holds:
//
//   event         one row for each thing that happened (a moment: a call, a hangout, a workout, a habit done, an agent
//                 session, prompt or reply) or for a day's summary (whom you messaged, how many messages, how many
//                 with agents, how a day's rituals went), keyed on the module that pushed it and the source's own id, so a push again changes
//                 nothing; never content, and never a name: the people on it are the owning module's ids, named at read
//                 time through the module's hook (owners.ts); a moment told after the fact also keeps when it was
//                 told (told_at), and how its own time is known (time_basis: said, when he told it, or read from
//                 his own recorded data, with where it was read: time_source)
//   content_read  the trail of content reads (archive/contentLog.ts), the core's: every read of content through the
//                 CLI, the app's routes, the viewer, the agents' door (server/mcp/) and the server's own jobs, wherever
//                 the content lives
//   meta          what the pushers keep (push.ts): when each module's rows were last built from its store
//   event_where   where each entry happened, as the module that keeps places copies it (where.ts), by the entry's key
//   day_close     when each day closes where a night settled it (dayCloses.ts), derived like event
//   day_refile    each day whose close moved, by each close it had, until the server has had the modules re-file it (refile.ts)
//
// Its events are derived: the modules' own stores are the truth, and they can be rebuilt from them at any time (push.ts's
// rebuild, `npm run archive -- calendar rebuild`), which calendar.test.ts proves gives back what the pushes made. The
// trail is not: this file is the only place it is kept, so the NAS backup sends a checked copy of it. Opened
// beside the archive (archive/index.ts), in WAL mode, so the page's read-only connection never waits on a push.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrateSteps } from "../archive/db.ts";

export type CalendarDb = DatabaseSync;

/** The calendar's file, in the archive's folder. */
export const CALENDAR_FILE = "calendar.sqlite";

/** The shapes a row can have: a moment (a card at a time) or a day's summary (one row a day, with counts). */
export const SHAPES = ["moment", "day"] as const;

/** Each entry moves the schema one version forward; never edit one that has shipped, add a new one. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE event (
    id INTEGER PRIMARY KEY,
    module TEXT NOT NULL,                      -- the module that pushed it and answers for it (owners.ts): friend-map, exercise, rituals, core (until migration 4)
    origin TEXT NOT NULL,                      -- where it comes from: a chat platform, claude-code, grok-bot, rituals, polar, friend-map
    native_id TEXT NOT NULL,                   -- the source's own id for it, the same every push
    shape TEXT NOT NULL CHECK (shape IN ('moment', 'day')),
    kind TEXT NOT NULL,                        -- call, hangout, llm_session, llm_prompt, llm_reply, workout, ritual_habit; messaged, messages, ritual_day
    subkind TEXT,                              -- a call's app, a session's way of running, a workout's sport family, a habit's basis
    at INTEGER NOT NULL,                       -- when, ms since the epoch; a day summary's: when its day begins
    at_end INTEGER CHECK (at_end >= at),       -- when it ended, for what lasts
    day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- a moment: the local date of at; a summary: its day (the calendar's own)
    self INTEGER NOT NULL CHECK (self IN (0, 1)),       -- the captain did it
    direction TEXT CHECK (direction IN ('in', 'out')),
    size INTEGER CHECK (size >= 0),            -- how big its content is, never the content
    has_content INTEGER NOT NULL CHECK (has_content IN (0, 1)),
    people TEXT NOT NULL CHECK (json_valid(people) AND json_type(people) = 'array'),      -- the owning module's person ids, for its hook
    facts TEXT NOT NULL CHECK (json_valid(facts) AND json_type(facts) = 'object'),        -- a moment's metadata its tab reads beyond these columns: never a word of content
    summary TEXT CHECK (summary IS NULL OR (json_valid(summary) AND json_type(summary) = 'object')),  -- a day summary's counts
    UNIQUE (module, origin, native_id)
  );
  CREATE INDEX event_kind_at ON event(kind, at);
  CREATE INDEX event_shape_day ON event(shape, day);
  CREATE INDEX event_module_kind ON event(module, kind);

  CREATE TABLE content_read (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,                       -- the first read, ms since the epoch
    last_at INTEGER NOT NULL,                  -- the last read added to it
    reads INTEGER NOT NULL DEFAULT 1 CHECK (reads >= 1),
    surface TEXT NOT NULL CHECK (surface IN ('cli', 'app', 'viewer')),
    reader TEXT,                               -- who, as $LIFE_ARCHIVE_READER named them; null when unnamed (the app's, the viewer's)
    what TEXT NOT NULL,                        -- the command or route: timeline, search, event-content, conversation, day or attachments
    scope_json TEXT NOT NULL,                  -- what it read: {"person":12}, {"conversation":41,"day":"2026-10-04"}, ...
    why TEXT                                   -- the captain's words for the job, when given
  );
  CREATE INDEX content_read_last_at ON content_read(last_at);

  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // The agents' door (server/mcp/): a read of content through it is the trail's too, its surface 'mcp' and its reader
  // the agent whose key asked. SQLite cannot widen a CHECK in place, so the table is made again, every row and id kept.
  `
  CREATE TABLE content_read_new (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    last_at INTEGER NOT NULL,
    reads INTEGER NOT NULL DEFAULT 1 CHECK (reads >= 1),
    surface TEXT NOT NULL CHECK (surface IN ('cli', 'app', 'viewer', 'mcp')),
    reader TEXT,                               -- who: $LIFE_ARCHIVE_READER on the CLI, the key's agent on the agents' door
    what TEXT NOT NULL,                        -- the command, route or agents' tool
    scope_json TEXT NOT NULL,
    why TEXT
  );
  INSERT INTO content_read_new (id, at, last_at, reads, surface, reader, what, scope_json, why)
    SELECT id, at, last_at, reads, surface, reader, what, scope_json, why FROM content_read;
  DROP TABLE content_read;
  ALTER TABLE content_read_new RENAME TO content_read;
  CREATE INDEX content_read_last_at ON content_read(last_at);
  `,
  // An agent's reply says whether it was written to the captain (its facts' to_captain: server/calendar/eventIndex.ts),
  // which the day summaries count: the calendar is built again once, as the server opens it, so every reply says.
  `
  DELETE FROM meta WHERE key = 'built';
  `,
  // The conversations with agents became a module's, the AI usage module's (modules/ai-usage): the rows the core pushed
  // for them (module 'core') are its now, in one step, each moment keeping its origin and the source's own id, and each
  // of the agents' day rows (kind agent_messages) taking the module's id for its origin as a module's day rows do, its
  // day still its id. A row the module had already pushed under the same key is kept, and the core's copy goes, so
  // nothing is counted twice. Its id, written here once, is history: what the core's rows became.
  `
  DELETE FROM event WHERE module = 'core' AND EXISTS (
    SELECT 1 FROM event mine WHERE mine.module = 'ai-usage' AND mine.native_id = event.native_id
      AND mine.origin = CASE WHEN event.kind = 'agent_messages' AND event.origin = 'core' THEN 'ai-usage' ELSE event.origin END);
  UPDATE event SET module = 'ai-usage', origin = CASE WHEN kind = 'agent_messages' AND origin = 'core' THEN 'ai-usage' ELSE origin END
    WHERE module = 'core';
  DELETE FROM meta WHERE key = 'agent_days';
  `,
  // A moment told after the fact (a logbook entry, a hangout or call logged by hand, a habit reported done) keeps when
  // it was told (told_at, ms since the epoch), beside its own time, which it has only when known: null for what a source
  // timestamps by itself. The modules' stores already keep it, so the calendar is built again once, as the server
  // opens it, and every such row takes it from its store; no event's own time changes.
  `
  ALTER TABLE event ADD COLUMN told_at INTEGER;
  DELETE FROM meta WHERE key = 'built';
  `,
  // The calendar keeps a built mark for each module (push.ts: built:<module id>) in place of one for the whole of it,
  // and the archive rebuilds a module's rows from its store whenever it loads with no mark. The one old mark goes, so
  // every module is rebuilt once as it next loads: nobody can tell now which modules were off or broken at the step
  // before's rebuild, whose rows were never given their told-at, as the one mark said them built. A later step that
  // needs every row made again deletes every module's mark: DELETE FROM meta WHERE key LIKE 'built:%'.
  `
  DELETE FROM meta WHERE key = 'built';
  `,
  // A told moment keeps how its own time is known (time_basis: user_stated, the time he said; message_received, none
  // said, so when he told it), so a time told is told apart from a stated one (server/mcp/entryTime.ts). The modules'
  // stores keep it, so every module's rows are built again once, as each next loads.
  `
  ALTER TABLE event ADD COLUMN time_basis TEXT CHECK (time_basis IN ('user_stated', 'message_received'));
  DELETE FROM meta WHERE key LIKE 'built:%';
  `,
  // The nights in bed became a module's own, the sleep module's (modules/sleep), with their times on the calendar: the
  // rows the health module pushed for them (kind sleep_time) are the sleep module's now, in one step, each keeping its
  // origin and the tracker's own id, and the health module's built mark is the sleep module's (those rows were all it
  // pushed, built from the same nights), so neither is built again for it. A row the sleep module had already pushed
  // under the same key is kept, and the health module's copy goes, so nothing is counted twice. Their ids, written here
  // once, are history: what the health module's rows became.
  `
  DELETE FROM event WHERE module = 'health' AND kind = 'sleep_time' AND EXISTS (
    SELECT 1 FROM event mine WHERE mine.module = 'sleep' AND mine.origin = event.origin AND mine.native_id = event.native_id);
  UPDATE event SET module = 'sleep' WHERE module = 'health' AND kind = 'sleep_time';
  INSERT INTO meta (key, value) SELECT 'built:sleep', value FROM meta WHERE key = 'built:health'
    ON CONFLICT (key) DO NOTHING;
  DELETE FROM meta WHERE key = 'built:health';
  `,
  // The sleep module's Woke row says how long he slept that night (its fact `slept`, for its title), which
  // the rows built before did not carry, so the module's rows are built again once, as it next loads.
  `
  DELETE FROM meta WHERE key = 'built:sleep';
  `,
  // The Woke entry's title changed ("Woke after 8.4hr sleep"), which the rows built before still carry in their old form,
  // so the sleep module's rows are built again once, as it next loads.
  `
  DELETE FROM meta WHERE key = 'built:sleep';
  `,
  // Hours hold no ".0" now ("Woke after 9hr sleep"), and the In bed entry says how long he had been awake ("In bed after
  // 14hr day": its facts `awake` and `nap`), which the rows built before do not carry, so the sleep module's rows are
  // built again once, as it next loads.
  `
  DELETE FROM meta WHERE key = 'built:sleep';
  `,
  // Each night is one row now (kind sleep_night: its sleep, from asleep to woke, its four times in its facts), drawn as
  // one event on the evening it began and the next morning, in place of a row for each of its four times (kind
  // sleep_time), so the sleep module's rows are built again once, as it next loads: the rebuild adds the nights and
  // forgets the times.
  `
  DELETE FROM meta WHERE key = 'built:sleep';
  `,
  // A night's row is at its first event now, In bed when it has one, where it was at its sleep's start, so a night in bed
  // before a day's end and asleep after it is read, counted and listed on the day it began: the sleep module's rows are
  // built again once, as it next loads.
  `
  DELETE FROM meta WHERE key = 'built:sleep';
  `,
  // A job of the archive's server that reads content for him (a module's work whose local models read a day's pictures
  // and his journal, say) keeps its reads in the trail as its own, its surface 'job' and its reader the job's name,
  // rather than as the viewer's. SQLite cannot widen a CHECK in place, so the table is made again, every
  // row and id kept.
  `
  CREATE TABLE content_read_new (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    last_at INTEGER NOT NULL,
    reads INTEGER NOT NULL DEFAULT 1 CHECK (reads >= 1),
    surface TEXT NOT NULL CHECK (surface IN ('cli', 'app', 'viewer', 'mcp', 'job')),
    reader TEXT,                               -- who: $LIFE_ARCHIVE_READER on the CLI, the key's agent on the agents' door, the job's name for a job
    what TEXT NOT NULL,                        -- the command, route, agents' tool or job's read
    scope_json TEXT NOT NULL,
    why TEXT
  );
  INSERT INTO content_read_new (id, at, last_at, reads, surface, reader, what, scope_json, why)
    SELECT id, at, last_at, reads, surface, reader, what, scope_json, why FROM content_read;
  DROP TABLE content_read;
  ALTER TABLE content_read_new RENAME TO content_read;
  CREATE INDEX content_read_last_at ON content_read(last_at);
  `,
  // Sessions he was out of bed less than two hours between are one night now, one row where each had its own: the sleep
  // module's rows are built again once, as it next loads.
  `
  DELETE FROM meta WHERE key = 'built:sleep';
  `,
  // A told moment's time may be read from his own recorded data (time_basis data_recorded: his location history, a
  // device's record), with where it was read beside it (time_source: which data and which record), and only then
  // (rows.ts's TIME_BASES). SQLite changes no CHECK in place, so the basis moves to a column whose CHECK knows it,
  // keeping each row's. No store keeps such a time yet, so nothing is built again.
  `
  ALTER TABLE event ADD COLUMN time_basis_next TEXT CHECK (time_basis_next IN ('user_stated', 'message_received', 'data_recorded'));
  UPDATE event SET time_basis_next = time_basis;
  ALTER TABLE event DROP COLUMN time_basis;
  ALTER TABLE event RENAME COLUMN time_basis_next TO time_basis;
  ALTER TABLE event ADD COLUMN time_source TEXT
    CHECK (CASE WHEN time_basis IS 'data_recorded' THEN length(trim(coalesce(time_source, ''))) > 0 ELSE time_source IS NULL END);
  `,
  // Where each entry happened, as the module that keeps places copies it (where.ts): keyed by the entry's key, not the
  // event's id, so a rebuild of the events keeps it; each place says which module copied it (by), which a reader asks is
  // on. Empty until he says where something was: nothing is filled in by itself.
  `
  CREATE TABLE event_where (
    module TEXT NOT NULL,                      -- the entry's key in event: its module, origin and the source's own id
    origin TEXT NOT NULL,
    native_id TEXT NOT NULL,
    by TEXT NOT NULL,                          -- the module that copied it here, its provider of places
    name TEXT NOT NULL CHECK (length(name) > 0),
    area TEXT,                                 -- its suburb or town
    lat REAL CHECK (lat BETWEEN -90 AND 90),   -- its pin; none for a place at someone else's home
    lon REAL CHECK (lon BETWEEN -180 AND 180),
    maps TEXT NOT NULL,                        -- the address that opens it in Google Maps
    CHECK ((lat IS NULL) = (lon IS NULL)),
    PRIMARY KEY (module, origin, native_id)
  ) WITHOUT ROWID;
  CREATE INDEX event_where_by ON event_where(by);
  `,
  // When each day closes, as a night settled it (dayCloses.ts): a day not here closes at its tentative 06:00. Worked
  // out from the modules' nights, so empty until they are next read; nothing is built again for it.
  `
  CREATE TABLE day_close (
    day TEXT PRIMARY KEY,                      -- the day that closes, YYYY-MM-DD
    at INTEGER NOT NULL,                       -- when it closes, ms: when the next day opens
    module TEXT NOT NULL,                      -- the night that settled it: its row's key in event
    origin TEXT NOT NULL,
    native_id TEXT NOT NULL
  ) WITHOUT ROWID;
  `,
  // Each day whose close moved, until the server has had every module that files by the days re-file what lies
  // between its old and new close (refile.ts): kept here, so a move made by a command's import is re-filed by the server
  // that runs next, and one a module failed on is tried again.
  `
  CREATE TABLE day_refile (
    day TEXT PRIMARY KEY,                      -- the day whose close moved, YYYY-MM-DD
    from_at INTEGER NOT NULL,                  -- where it closed when the modules last filed by it, ms
    to_at INTEGER NOT NULL,                    -- where it closes now, ms
    moved_at INTEGER NOT NULL                  -- when the move was seen, ms
  ) WITHOUT ROWID;
  `,
  // A day that closes again before every module has re-filed it is asked from each close it had (dayCloses.ts's
  // queueRefile), so it has a row for each: the day and where it closed are the key together. SQLite changes no key in
  // place, so the table is made again, every row kept.
  `
  CREATE TABLE day_refile_new (
    day TEXT NOT NULL,                         -- the day whose close moved, YYYY-MM-DD
    from_at INTEGER NOT NULL,                  -- a close it had that a module may have last filed by, ms
    to_at INTEGER NOT NULL,                    -- where it closes now, ms
    moved_at INTEGER NOT NULL,                 -- when its last move was seen, ms
    PRIMARY KEY (day, from_at)
  ) WITHOUT ROWID;
  INSERT INTO day_refile_new (day, from_at, to_at, moved_at) SELECT day, from_at, to_at, moved_at FROM day_refile;
  DROP TABLE day_refile;
  ALTER TABLE day_refile_new RENAME TO day_refile;
  `,
];

/** The schema version this code writes. */
export const CALENDAR_SCHEMA_VERSION = MIGRATIONS.length;

/** Opens (creating if need be) the calendar at `file` and brings its schema up to date. */
export function openCalendar(file: string): CalendarDb {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 10_000 });
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    migrateSteps(db, "the calendar", MIGRATIONS);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** The schema version of the calendar open in `db`. */
export function calendarVersion(db: CalendarDb): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

/** A value kept in the calendar's meta table, or null when it has never been set. */
export function getCalendarMeta(db: CalendarDb, key: string): string | null {
  return (db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
}

export function setCalendarMeta(db: CalendarDb, key: string, value: string): void {
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
}
