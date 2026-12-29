// The exercise module's own database, exercise.sqlite in modules/exercise/ of the archive's folder, which the core
// opens for it (sdk/server.ts's ModuleDatabase; server/modules/store.ts runs the migrations):
//
//   workout          one row for each copy a source keeps of an activity (the polar connector's, origin polar, keyed on
//                    Polar's exercise id; polar-export's, keyed export/<id>; Strava's or Garmin's export later): from its
//                    start to its end, its sport family, the bytes of its copy, and what the copy holds, never a heart
//                    rate or a coordinate: the sport in the source's word, how far, what recorded it, which sample
//                    streams it has (a JSON object: each stream's samples and how often, in seconds), and where the copy
//                    is (file, and the source's own recording beside it, raw_file), named relative to the archive's
//                    folder. The copies of one activity are kept apart, each as its source gave it; which are one
//                    activity, and which to show, is worked out over them (workouts.ts), never stored. Its id is an
//                    activity's address on the Fitness page.
//   deleted_workout  a tombstone for each copy the captain deleted from the Fitness page (deletedWorkouts.ts), so no
//                    source brings it back: the copy's source and id, its family and times, and when; nothing it held.
//   workout_correction  what the captain changed of a copy from the Workouts table (corrections.ts): its sport, start,
//                    end or distance, one row a field, kept beside the copy so an import of it again never overwrites
//                    it; the index reads every copy with its corrections over it.
//   workout_note     his note on a copy (each copy of an activity has the same): content, read only by its editor.
//   logged_activity  the workouts logged in Rituals that no other source has, as the watch last worked them out
//                    (loggedActivities.ts), for their calendar rows: each log's address, day, family, sport, stated
//                    minutes, time (its start and end), how it is known and when he told it, never his words. Kept only because the calendar's rebuild cannot work the activities out.
//   changeset, change_row     the change log his corrections and notes are made under (the core's changes.ts), so each
//                    can be undone exactly.
//   source, connector_state   the host's record of the module's connectors' runs (sdk/server.ts's CONNECTOR_TABLES).
//   meta             the core's, and the module's.

import type { DatabaseSync } from "node:sqlite";
import { CHANGE_LOG_TABLES, CONNECTOR_TABLES, type ModuleDatabase, type TableSpec } from "life-archive/sdk/server.ts";

/** The module's id, which names its folder in modules/ of both the checkout and the archive's folder, and its rows in the calendar. */
export const EXERCISE = "exercise";

/** The database's file, in modules/exercise/ of the archive's folder. */
export const EXERCISE_DB = "exercise.sqlite";

const MIGRATIONS: readonly string[] = [
  `
  ${CONNECTOR_TABLES}
  CREATE TABLE workout (
    id INTEGER PRIMARY KEY,
    origin TEXT NOT NULL,                      -- the source: polar (Strava's or Garmin's export would be more)
    native_id TEXT NOT NULL,                   -- the source's own id for the copy, the same every import
    family TEXT NOT NULL CHECK (family IN ('run', 'walk', 'ride', 'swim', 'other')),
    at INTEGER NOT NULL,                       -- when it started, ms since the epoch
    at_end INTEGER NOT NULL CHECK (at_end >= at),
    day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the local date of at
    size INTEGER NOT NULL CHECK (size >= 0),   -- the bytes of its copy
    sport TEXT NOT NULL CHECK (sport <> ''),
    distance_m REAL CHECK (distance_m >= 0),
    recorder TEXT,
    streams TEXT NOT NULL CHECK (json_valid(streams) AND json_type(streams) = 'object'),
    file TEXT NOT NULL,
    raw_file TEXT,
    first_source_id INTEGER NOT NULL REFERENCES source(id),
    last_source_id INTEGER NOT NULL REFERENCES source(id),
    UNIQUE (origin, native_id)
  );
  CREATE INDEX workout_at ON workout(at);

  CREATE TABLE deleted_workout (
    origin TEXT NOT NULL CHECK (origin <> ''),
    native_id TEXT NOT NULL CHECK (native_id <> ''),
    family TEXT NOT NULL,
    at INTEGER NOT NULL,
    at_end INTEGER NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (origin, native_id)
  );
  CREATE INDEX deleted_workout_at ON deleted_workout(at);
  `,
  // The captain's corrections (corrections.ts): what he changed of a copy from the Workouts table, kept beside the copy
  // so an import of it again never overwrites them, and his note on it; and the change log they are made under, so
  // each can be undone (the core's changes.ts, over this database).
  `
  ${CHANGE_LOG_TABLES}
  CREATE TABLE workout_correction (
    origin TEXT NOT NULL,                      -- the copy, as workout keys it
    native_id TEXT NOT NULL,
    field TEXT NOT NULL CHECK (field IN ('sport', 'at', 'at_end', 'distance_m')),
    value,                                     -- what he says it is: the sport in its source's word, an instant (ms), metres, or NULL for none
    set_at INTEGER NOT NULL,
    PRIMARY KEY (origin, native_id, field)
  );
  CREATE TABLE workout_note (
    origin TEXT NOT NULL,                      -- the copy, as workout keys it: each copy of an activity has the same note
    native_id TEXT NOT NULL,
    note TEXT NOT NULL CHECK (note <> ''),     -- his words on it: content, which only its editor reads, through the trail
    set_at INTEGER NOT NULL,
    PRIMARY KEY (origin, native_id)
  );
  `,
  // The workouts logged in Rituals that are activities of their own, as of the watch's last look (loggedActivities.ts),
  // for the calendar's rows: worked out, never his words.
  `
  CREATE TABLE logged_activity (
    id TEXT PRIMARY KEY CHECK (id <> ''),      -- the log's address, rituals-<day>-<place in the day>
    day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    family TEXT NOT NULL CHECK (family IN ('run', 'walk', 'ride', 'swim', 'other')),
    sport TEXT NOT NULL CHECK (sport <> ''),   -- in the Fitness page's word: Cycling, Gym push
    minutes REAL CHECK (minutes > 0)           -- what it states; NULL when it states none
  );
  `,
  // When a workout logged in Rituals alone was done, now that Rituals keeps a workout's time: its start and end (ms),
  // NULL when not known, so its calendar row is at its time rather than at its day's midnight.
  `
  ALTER TABLE logged_activity ADD COLUMN at INTEGER;
  ALTER TABLE logged_activity ADD COLUMN at_end INTEGER CHECK (at_end IS NULL OR at_end >= at);
  `,
  // When he told Rituals of it (ms; NULL for one from before Rituals kept it), its calendar row's told-at. The watch's
  // next look finds the kept logs changed and pushes them whole with it.
  `
  ALTER TABLE logged_activity ADD COLUMN told_at INTEGER;
  `,
  // How its time is known when it has one (the calendar row's timeBasis): said, or when he told it. The watch's next
  // look finds the kept logs changed and pushes them whole with it.
  `
  ALTER TABLE logged_activity ADD COLUMN time_basis TEXT CHECK (time_basis IS NULL OR time_basis IN ('user_stated', 'message_received'));
  `,
  // A time read from his own recorded data (data_recorded, since 3 December 2026: his location history, a device's
  // record), with where it was read beside it (time_source), and only then. SQLite changes no CHECK in place, so the
  // basis moves to a column whose CHECK knows it, keeping each log's; the watch's next look pushes them whole with it.
  `
  ALTER TABLE logged_activity ADD COLUMN time_basis_next TEXT CHECK (time_basis_next IS NULL OR time_basis_next IN ('user_stated', 'message_received', 'data_recorded'));
  UPDATE logged_activity SET time_basis_next = time_basis;
  ALTER TABLE logged_activity DROP COLUMN time_basis;
  ALTER TABLE logged_activity RENAME COLUMN time_basis_next TO time_basis;
  ALTER TABLE logged_activity ADD COLUMN time_source TEXT
    CHECK (CASE WHEN time_basis IS 'data_recorded' THEN length(trim(coalesce(time_source, ''))) > 0 ELSE time_source IS NULL END);
  `,
  // The walks and rides he confirmed from his location history's trips (tripWorkouts.ts, since 3 December 2026): each a
  // workout of his own, keyed on the trip's id, its time the trip's, read from his recorded data (time_source says
  // where), with when he confirmed it.
  `
  CREATE TABLE trip_workout (
    trip TEXT PRIMARY KEY CHECK (length(trim(trip)) > 0),   -- the location history's id for it, trip-from-<visit id>
    family TEXT NOT NULL CHECK (family IN ('walk', 'ride')),
    at INTEGER NOT NULL,
    at_end INTEGER NOT NULL CHECK (at_end > at),
    distance_m INTEGER NOT NULL CHECK (distance_m >= 0),   -- along the recorder's fixes
    time_source TEXT NOT NULL CHECK (length(trim(time_source)) > 0),
    confirmed_at INTEGER NOT NULL
  );
  `,
  // Walks write themselves (since 13 December 2026): each says whether he said it was one, as every one kept until now
  // was, with its stops (tripWorkouts.ts), when it was kept, and no distance where his phone kept too few locations.
  `
  ALTER TABLE trip_workout RENAME TO trip_workout_before;
  CREATE TABLE trip_workout (
    trip TEXT PRIMARY KEY CHECK (length(trim(trip)) > 0),   -- the location history's record: walk-from-… or trip-from-…
    family TEXT NOT NULL CHECK (family IN ('walk', 'ride')),
    at INTEGER NOT NULL,
    at_end INTEGER NOT NULL CHECK (at_end > at),
    distance_m INTEGER CHECK (distance_m >= 0),   -- along the recorder's fixes; null when not known
    stops TEXT NOT NULL CHECK (json_valid(stops)),   -- [{from, to, named}], ms, named Home, Work or null
    said INTEGER NOT NULL CHECK (said IN (0, 1)),
    time_source TEXT NOT NULL CHECK (length(trim(time_source)) > 0),
    kept_at INTEGER NOT NULL
  );
  INSERT INTO trip_workout SELECT trip, family, at, at_end, distance_m, '[]', 1, time_source, confirmed_at FROM trip_workout_before;
  DROP TABLE trip_workout_before;
  `,
  // When he said each was one (since 14 December 2026), its told-at, in place of whether he did: null for one his phone
  // alone tells. One kept until now has when it was last kept: when he confirmed it for one the 13-December code never
  // rewrote, and only an approximation of that for one it rewrote.
  `
  ALTER TABLE trip_workout ADD COLUMN said_at INTEGER;
  UPDATE trip_workout SET said_at = kept_at WHERE said = 1;
  ALTER TABLE trip_workout DROP COLUMN said;
  `,
];

/** The tables the module's change log logs (the core's Changes, over this database): his corrections and notes. */
export const EXERCISE_CHANGE_TABLES: Record<string, TableSpec> = {
  workout_correction: { key: ["origin", "native_id", "field"], columns: ["value", "set_at"], loose: ["set_at"] },
  workout_note: { key: ["origin", "native_id"], columns: ["note", "set_at"], loose: ["set_at"] },
};

/** The database as the module declares it (module.ts). */
export const EXERCISE_DATABASE: ModuleDatabase = { file: EXERCISE_DB, migrations: MIGRATIONS };

/** What the database holds, for `npm run module -- exercise status`. */
export function counts(db: DatabaseSync): { workouts: number; deleted: number; sources: number; states: number } {
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { workouts: count("workout"), deleted: count("deleted_workout"), sources: count("source"), states: count("connector_state") };
}
