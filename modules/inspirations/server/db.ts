// The inspirations module's own database, inspirations.sqlite in modules/inspirations/ of the archive's folder, which
// the core opens for it (sdk/server.ts's ModuleDatabase; server/modules/store.ts runs the migrations):
//
//   inspiration, inspiration_save, inspiration_file, inspiration_tag, inspiration_item_tag, inspiration_ai_tag,
//   inspiration_fetch    the captain's inspirations (store.ts): each thing he keeps, every save of it, its kept files
//                        (files.ts), his tags and the AI's, and the paced platforms' fetches, as the core's database
//                        held them until 8 November 2026, column for column (a kept file's role may also be
//                        `seen` since the second migration)
//   inspiration_seen, inspiration_agent_note, inspiration_agent_tag
//                        what an agent saw of an item on the visits' host, its description and the words it
//                        suggests (seen.ts), the module's own, never the core's (a video's sound as heard, `heard`,
//                        since the fourth migration)
//   changeset, change_row     their change log (the core's changes.ts, given their tables: changeLog.ts), so every edit
//                        of his can be undone
//   meta                 the core's
//   inspiration_description, inspiration_vector, inspiration_map, inspiration_cluster, inspiration_point
//                        the map's (mapStore.ts, the third migration): the AI's descriptions, the vectors of either
//                        set, each set's clusters and points
//
import { CHANGE_LOG_TABLES, type ModuleDatabase } from "life-archive/sdk/server.ts";

/** The database's file, in modules/inspirations/ of the archive's folder. */
export const INSPIRATIONS_DB = "inspirations.sqlite";

/** Each moves the schema one version forward; never edit one that has shipped, add one. */
const MIGRATIONS: readonly string[] = [
  // The tables as the core's database had them (server/archive/coreDb.ts's first migration), and the change log's.
  `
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
      ai_retry_at INTEGER NOT NULL DEFAULT 0,    -- not asked again before this, after a failed try
      preview_tries INTEGER NOT NULL DEFAULT 0,
      preview_retry_at INTEGER NOT NULL DEFAULT 0,
      preview_note TEXT,                         -- what a paced preview's last try said
      probe_requested_at INTEGER,                -- old items only: when firstmate was told his words ask for a probe (nothing sets it any more)
      probe_result TEXT,                         -- old items only: the probe's result's link
      probe_result_at INTEGER
    );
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
      path TEXT NOT NULL,                        -- from the module's folder: files/<ab>/<sha256>.<ext> (files.ts)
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
  ${CHANGE_LOG_TABLES}
  `,
  // What an agent saw of an item through the Cua Space (seen.ts): a kept file may now be one of its pictures or a
  // frame of its video (role 'seen'), which SQLite's CHECK takes only by building the table again; the post's own
  // words and its audio's transcript; and the agent's description and the words it suggests, apart from his.
  `
  CREATE TABLE inspiration_file_next (
      id INTEGER PRIMARY KEY,
      inspiration_id INTEGER NOT NULL REFERENCES inspiration(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('item', 'preview', 'seen')),
      path TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      UNIQUE (inspiration_id, sha256)
    );
  INSERT INTO inspiration_file_next (id, inspiration_id, role, path, mime, bytes, sha256, added_at)
    SELECT id, inspiration_id, role, path, mime, bytes, sha256, added_at FROM inspiration_file;
  DROP TABLE inspiration_file;
  ALTER TABLE inspiration_file_next RENAME TO inspiration_file;
  CREATE INDEX inspiration_file_sha ON inspiration_file(sha256);
  CREATE TABLE inspiration_seen (
      inspiration_id INTEGER PRIMARY KEY REFERENCES inspiration(id) ON DELETE CASCADE,
      at INTEGER NOT NULL,
      agent TEXT NOT NULL,                       -- whose key asked for it
      opened TEXT NOT NULL,                      -- the address the Space's browser opened
      kind TEXT NOT NULL CHECK (kind IN ('picture', 'pictures', 'video', 'page')),
      author TEXT,
      sound TEXT,                                -- its sound as the page names it ("Original audio", a song)
      text TEXT,                                 -- the post's own words, as its page showed them
      transcript TEXT,                           -- its audio, transcribed on this Mac
      transcript_engine TEXT,
      note TEXT                                  -- what it could not get, in a line
    );
  CREATE TABLE inspiration_agent_note (
      inspiration_id INTEGER PRIMARY KEY REFERENCES inspiration(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      agent TEXT NOT NULL,
      at INTEGER NOT NULL
    );
  CREATE TABLE inspiration_agent_tag (
      inspiration_id INTEGER NOT NULL REFERENCES inspiration(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      rank INTEGER NOT NULL,
      PRIMARY KEY (inspiration_id, name)
    );
  CREATE INDEX inspiration_agent_tag_name ON inspiration_agent_tag(name);
  `,
  // The map (mapStore.ts): the AI's description of each item, the vectors of every item of either set (his, and the
  // made-up set's, which lives in fixtures/madeUpMap.ts, never in inspiration), and each set's latest clusters and points.
  `
  CREATE TABLE inspiration_description (
      inspiration_id INTEGER PRIMARY KEY REFERENCES inspiration(id) ON DELETE CASCADE,
      state TEXT NOT NULL CHECK (state IN ('done', 'failed', 'none')),
      text TEXT,                                 -- the AI's words: what it shows, its mood, colour, motion and feel
      basis TEXT NOT NULL,                       -- what it was written from (its title, words and picture), hashed
      model TEXT,
      at INTEGER NOT NULL,
      error TEXT,
      tries INTEGER NOT NULL DEFAULT 0,
      retry_at INTEGER NOT NULL DEFAULT 0
    );
  CREATE TABLE inspiration_vector (
      set_key TEXT NOT NULL CHECK (set_key IN ('real', 'made-up')),
      item INTEGER NOT NULL,                     -- the inspiration's id, or the made-up item's number
      model TEXT NOT NULL,
      basis TEXT NOT NULL,                       -- its words as embedded, hashed (mapText.ts)
      vector BLOB NOT NULL,                      -- float32, length 1
      at INTEGER NOT NULL,
      PRIMARY KEY (set_key, item)
    );
  CREATE TABLE inspiration_map (
      set_key TEXT PRIMARY KEY CHECK (set_key IN ('real', 'made-up')),
      basis TEXT NOT NULL,                       -- the vectors it was made from, hashed
      model TEXT NOT NULL,
      method TEXT NOT NULL,
      k INTEGER NOT NULL,
      items INTEGER NOT NULL,
      named_by TEXT NOT NULL,                    -- the AI model that named its clusters, or 'their tags'
      made_at INTEGER NOT NULL,
      asked_at INTEGER                           -- asked to be made again (the page's or the command's)
    );
  CREATE TABLE inspiration_cluster (
      set_key TEXT NOT NULL REFERENCES inspiration_map(set_key) ON DELETE CASCADE,
      n INTEGER NOT NULL,
      name TEXT NOT NULL,
      blurb TEXT NOT NULL,
      centroid BLOB NOT NULL,
      PRIMARY KEY (set_key, n)
    );
  CREATE TABLE inspiration_point (
      set_key TEXT NOT NULL REFERENCES inspiration_map(set_key) ON DELETE CASCADE,
      item INTEGER NOT NULL,
      cluster INTEGER NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      PRIMARY KEY (set_key, item)
    );
  `,
  // What a fetched video's sound is like, heard on this Mac (visits/listen.ts): its music or other sounds, described.
  `
  ALTER TABLE inspiration_seen ADD COLUMN heard TEXT;          -- its sound described: instruments, tempo, mood, texture
  ALTER TABLE inspiration_seen ADD COLUMN heard_engine TEXT;
  `,
  // What a fetch could not get, part by part (visits/parts.ts): a JSON list of {part, why, cause}; NULL for a fetch kept
  // before it was (its note alone says). A transcript made with no words (nothing to hear) keeps its engine; a fetch
  // kept before, whose note said only that, had it (the fetch's transcriber has only ever been Nemotron) and lacked nothing.
  `
  ALTER TABLE inspiration_seen ADD COLUMN missing TEXT;
  UPDATE inspiration_seen SET note = NULL, missing = '[]', transcript_engine = coalesce(transcript_engine, 'NVIDIA Nemotron 3.5 Transcribe, on this Mac')
    WHERE transcript IS NULL AND note = 'no transcript: its sound has no words the transcriber heard (music or other sounds only)';
  `,
];

/** The database as the module declares it (module.ts). */
export const INSPIRATIONS_DATABASE: ModuleDatabase = { file: INSPIRATIONS_DB, migrations: MIGRATIONS };
