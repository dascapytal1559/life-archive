// The day reconcile's own database, reconcile.sqlite in modules/reconcile/ of the archive's folder, which the core opens
// for it:
//
//   run       each day's latest run: when, how long, what it saw (a fingerprint of its inputs), which journals it read,
//             whether it looked at his photos, how many questions it asked the archive's AI, its counts, and why it did
//             not finish; how many times in a row it failed, and when a later look found nothing changed
//   source    one piece of evidence behind an event of his it touched: the event by its key in the calendar and its
//             kind; where the evidence came from (a photo, his photographs as the plans module counted them at a plan,
//             his journal, his words to an agent, his location history, a device's record, his sleep), a reference to it
//             by id (a photo's id in Photos, and only a photo's under `photo`; a journal's day; a plan's), and what it settles (what it was, when, where, or only that it is attached). A photo attached to an
//             event is a row of this table (`source` photo, `role` attached), kept until it leaves his library or he
//             takes it out; every other row is the latest run's word on its day, made again each run
//   made      the events it made itself: a meal his journal told of, or one from his photos alone, which goes again
//             once every photo of it has gone
//   held      his holding list: what he told an agent of his day, in his words exactly, with when he said it, the event it
//             is about where he named one, its day and its time by the archive's one rule (the SDK's placeEntry). Open
//             while no event holds it; placed once a run, or his word, gave it one: the row then names the event, and is
//             the words that event's sources show (heldStore.ts), so marking it placed and keeping his words with the
//             event are one write. One he takes off the list is deleted, its words overwritten
//   held_request  each change to the list an agent asked for, by the id the agent gave it, so one asked twice is made once;
//             a hash of what was asked, never his words
//   kept_out  the photos he took out of an event of a kind, which no run attaches to an event of that kind again
//   conflict  what it asks him: his word on whether or what disagreeing with the data (a meal of photos at a meal he
//             described that they do not match; a plan he says he went to that his location has him away from), with
//             the evidence on each side and his answer once given
//   setting   its own switches: whether the nightly job runs (off until he switches it on)
//
// It holds no picture, and of what the models said of one only a dish of photos of food, in a meal's or a conflict's title
// (personal), never in a note.

import { type ModuleDatabase } from "life-archive/sdk/server.ts";
import { RECONCILE } from "../wire.ts";

export const RECONCILE_DB = `${RECONCILE}.sqlite`;

const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE run (
    day TEXT PRIMARY KEY CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    at INTEGER NOT NULL,
    seconds REAL NOT NULL,
    fingerprint TEXT NOT NULL,
    journals TEXT NOT NULL CHECK (journals IN ('none', 'day', 'next', 'both')),
    pictures INTEGER NOT NULL CHECK (pictures IN (0, 1)),
    calls INTEGER NOT NULL,
    counts TEXT NOT NULL,
    error TEXT,
    failures INTEGER NOT NULL DEFAULT 0,
    checked_at INTEGER
  );
  CREATE TABLE source (
    id INTEGER PRIMARY KEY,
    module TEXT NOT NULL, origin TEXT NOT NULL, native_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('meal', 'exercise', 'plan', 'hangout', 'call')),
    day TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('photo', 'journal', 'words', 'location', 'device', 'sleep', 'plan')),
    ref TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('identity', 'time', 'place', 'attached')),
    taken INTEGER,
    how TEXT NOT NULL,
    words TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL,
    UNIQUE (module, origin, native_id, source, ref, role)
  );
  CREATE INDEX source_day ON source(day);
  CREATE INDEX source_event ON source(module, origin, native_id);
  CREATE INDEX source_ref ON source(source, ref);
  CREATE TABLE made (
    module TEXT NOT NULL, origin TEXT NOT NULL, native_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    day TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('journal', 'photos')),
    at INTEGER NOT NULL,
    PRIMARY KEY (module, origin, native_id)
  );
  CREATE TABLE kept_out (
    uuid TEXT NOT NULL,
    kind TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (uuid, kind)
  );
  CREATE TABLE conflict (
    id INTEGER PRIMARY KEY,
    day TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('meal', 'plan')),
    told TEXT NOT NULL,
    event_module TEXT, event_origin TEXT, event_native_id TEXT,
    photos TEXT NOT NULL,
    meal TEXT NOT NULL,
    title TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '',
    answer TEXT CHECK (answer IN ('one', 'two', 'went', 'missed')),
    answer_words TEXT,
    at INTEGER NOT NULL
  );
  CREATE INDEX conflict_day ON conflict(day);
  CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  // His photographs counted at a plan are a source of their own, `photos`, so a `photo` source's ref is always a photo's id.
  `
  CREATE TABLE source_next (
    id INTEGER PRIMARY KEY,
    module TEXT NOT NULL, origin TEXT NOT NULL, native_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('meal', 'exercise', 'plan', 'hangout', 'call')),
    day TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('photo', 'photos', 'journal', 'words', 'location', 'device', 'sleep')),
    ref TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('identity', 'time', 'place', 'attached')),
    taken INTEGER,
    how TEXT NOT NULL,
    words TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL,
    UNIQUE (module, origin, native_id, source, ref, role)
  );
  INSERT INTO source_next (id, module, origin, native_id, kind, day, source, ref, role, taken, how, words, at)
    SELECT id, module, origin, native_id, kind, day, CASE WHEN source = 'photo' AND kind = 'plan' AND role = 'identity' THEN 'photos' ELSE source END,
           ref, role, taken, how, words, at
    FROM source;
  DROP TABLE source;
  ALTER TABLE source_next RENAME TO source;
  CREATE INDEX source_day ON source(day);
  CREATE INDEX source_event ON source(module, origin, native_id);
  CREATE INDEX source_ref ON source(source, ref);
  `,
  // His holding list (12 December 2026). An item's number is never given again once it is taken off (AUTOINCREMENT), so a
  // request asked again never names another's words.
  `
  CREATE TABLE held (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    words TEXT NOT NULL CHECK (words <> ''),
    about TEXT NOT NULL DEFAULT '',
    day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    time TEXT CHECK (time GLOB '[0-9][0-9]:[0-9][0-9]'),
    time_basis TEXT CHECK (time_basis IN ('user_stated', 'message_received')),
    told_at INTEGER NOT NULL,
    held_by TEXT NOT NULL,
    changed_at INTEGER NOT NULL,
    looked_at INTEGER,
    event_gone INTEGER NOT NULL DEFAULT 0 CHECK (event_gone IN (0, 1)),
    module TEXT, origin TEXT, native_id TEXT,
    how TEXT CHECK (how IN ('joined', 'made', 'said')),
    placed_at INTEGER,
    CHECK ((time IS NULL) = (time_basis IS NULL)),
    CHECK ((module IS NULL) = (origin IS NULL) AND (module IS NULL) = (native_id IS NULL) AND (module IS NULL) = (how IS NULL) AND (module IS NULL) = (placed_at IS NULL))
  );
  CREATE INDEX held_day ON held(day);
  CREATE INDEX held_event ON held(module, origin, native_id);
  CREATE TABLE held_request (
    request_id TEXT PRIMARY KEY,
    item INTEGER NOT NULL,
    asked TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  `,
  // What was missing when the photo models were not on this machine, so a run left his photos unlooked at.
  `ALTER TABLE run ADD COLUMN unlooked TEXT;`,
];

export const RECONCILE_DATABASE: ModuleDatabase = {
  file: RECONCILE_DB,
  migrations: MIGRATIONS,
};
