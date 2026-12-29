// The location history's database, modules/location-history/location-history.sqlite in the archive's folder: every
// export kept as it was read (one `snapshot` a file, by its SHA-256, with when it was imported and the import's source),
// and its records, each naming its snapshot: the visits, trips and stretches of path points Google inferred, with their
// times as the export wrote them (their own offsets kept) beside their instants, the place ids, names and addresses
// when given, the modes, the confidences, and every path point's minute offset as written. Nothing is merged on the
// way in and nothing of an older export is dropped: which export a day is read from is decided as it is read
// (timeline.ts), so a newer export that no longer reaches a day leaves it to the older one that does.
//
// The iPhone recorder's events are a source of their own beside the exports (recorder.ts; docs/recorder-contract.md):
// `recorder_device`, each device the owner issued a token for, kept only as the token's SHA-256 (cleared when it is
// revoked, the row kept for the events it delivered), and `recorder_event`, each point and visit once by its
// installation and its id, as the phone sent it (its times as written beside their instants), with the device that
// first delivered it, and a point's speed, course and altitude where known. A visit sent again by the same id fills in
// what was not known before. The phone's motion activity (`recorder_activity`), its step counter's intervals
// (`recorder_steps`) and its diary (`recorder_diary`: tracking, launches, sleeps and sends, no coordinate in any) are
// tables of their own, each event once by its installation and id as well (an id is one event's, across them all): never
// rows of `recorder_event`, whose every row is a place and whose next row ends an open visit, which none of these does.
// `recorder_told` is when `recorder check` last told of a device what it found (recorderCheck.ts).
//
// The Apple Health workouts the recorder reads (version 4 of the contract): `recorder_workout`, each once by HealthKit's
// UUID for it (whichever installation sent it, so a reinstall's sending them all again changes nothing), as the phone
// sent it last, with when the exercise module last took it as it is (healthWorkouts.ts); and
// `recorder_workout_deleted`, each deletion from Health the phone told of, by its installation and id like the other
// events, which also keeps a workout deleted from being stored again.
//
// `said` is his word on a walk or a trip (walksAndRides.ts): the one thing here that he says and no phone does.

import type { ModuleDatabase } from "life-archive/sdk/server.ts";
import { CONNECTOR_TABLES } from "life-archive/sdk/server.ts";
import { LOCATION_HISTORY } from "../wire.ts";

export const LOCATION_DATABASE: ModuleDatabase = {
  file: `${LOCATION_HISTORY}.sqlite`,
  migrations: [
    CONNECTOR_TABLES,
    `CREATE TABLE snapshot (
      id INTEGER PRIMARY KEY,
      sha256 TEXT NOT NULL UNIQUE CHECK (length(sha256) = 64),
      source_id INTEGER NOT NULL REFERENCES source(id),
      imported_at INTEGER NOT NULL,
      first_at INTEGER NOT NULL,
      last_at INTEGER NOT NULL CHECK (last_at >= first_at),
      visits INTEGER NOT NULL,
      trips INTEGER NOT NULL,
      paths INTEGER NOT NULL,
      points INTEGER NOT NULL,
      skipped INTEGER NOT NULL
    );
    CREATE TABLE visit (
      id INTEGER PRIMARY KEY,
      snapshot_id INTEGER NOT NULL REFERENCES snapshot(id),
      start_at INTEGER NOT NULL,
      end_at INTEGER NOT NULL CHECK (end_at >= start_at),
      start_text TEXT NOT NULL,
      end_text TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      place_id TEXT,
      name TEXT,
      address TEXT,
      semantic TEXT,
      level INTEGER,
      probability REAL,
      place_probability REAL
    );
    CREATE INDEX visit_by_time ON visit (snapshot_id, start_at, end_at);
    CREATE TABLE trip (
      id INTEGER PRIMARY KEY,
      snapshot_id INTEGER NOT NULL REFERENCES snapshot(id),
      start_at INTEGER NOT NULL,
      end_at INTEGER NOT NULL CHECK (end_at >= start_at),
      start_text TEXT NOT NULL,
      end_text TEXT NOT NULL,
      from_lat REAL NOT NULL,
      from_lng REAL NOT NULL,
      to_lat REAL NOT NULL,
      to_lng REAL NOT NULL,
      meters REAL,
      mode TEXT,
      probability REAL,
      mode_probability REAL
    );
    CREATE INDEX trip_by_time ON trip (snapshot_id, start_at, end_at);
    CREATE TABLE path (
      id INTEGER PRIMARY KEY,
      snapshot_id INTEGER NOT NULL REFERENCES snapshot(id),
      start_at INTEGER NOT NULL,
      end_at INTEGER NOT NULL CHECK (end_at >= start_at),
      start_text TEXT NOT NULL,
      end_text TEXT NOT NULL
    );
    CREATE TABLE point (
      path_id INTEGER NOT NULL REFERENCES path(id),
      at INTEGER NOT NULL,
      minutes INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL
    );
    CREATE INDEX point_by_path ON point (path_id, at);`,
    "CREATE INDEX IF NOT EXISTS path_by_snapshot ON path (snapshot_id, start_at);",
    `CREATE TABLE recorder_device (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
      token_sha256 TEXT UNIQUE CHECK (token_sha256 IS NULL OR length(token_sha256) = 64),
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      revoked_at INTEGER,
      CHECK ((revoked_at IS NULL) = (token_sha256 IS NOT NULL))
    );
    CREATE UNIQUE INDEX recorder_device_live_name ON recorder_device (name) WHERE revoked_at IS NULL;
    CREATE TABLE recorder_event (
      installation TEXT NOT NULL,
      event_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('point', 'visit')),
      captured_at INTEGER NOT NULL,
      captured_text TEXT NOT NULL,
      lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
      lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
      accuracy_m REAL NOT NULL CHECK (accuracy_m >= 0),
      arrived_at INTEGER,
      arrived_text TEXT,
      departed_at INTEGER,
      departed_text TEXT,
      device_id INTEGER NOT NULL REFERENCES recorder_device(id),
      received_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (installation, event_id),
      CHECK (kind = 'visit' OR (arrived_at IS NULL AND departed_at IS NULL)),
      CHECK ((arrived_at IS NULL) = (arrived_text IS NULL) AND (departed_at IS NULL) = (departed_text IS NULL)),
      CHECK (arrived_at IS NULL OR departed_at IS NULL OR departed_at >= arrived_at)
    ) WITHOUT ROWID;
    CREATE INDEX recorder_event_by_time ON recorder_event (kind, captured_at);
    CREATE INDEX recorder_event_by_installation ON recorder_event (installation, coalesce(arrived_at, captured_at));`,
    // By when each event begins, as recorderDays.ts's beginsAt says it: the one expression, so its reads find this index.
    `DROP INDEX recorder_event_by_installation;
    CREATE INDEX recorder_event_by_installation ON recorder_event (installation, coalesce(arrived_at, min(captured_at, coalesce(departed_at, captured_at))));`,
    // The same by the device that delivered each event, so an open visit finds the next event of a reinstall (a new
    // installation under the same device name).
    "CREATE INDEX recorder_event_by_device ON recorder_event (device_id, coalesce(arrived_at, min(captured_at, coalesce(departed_at, captured_at))));",
    // The phone's motion activity, each change once, as sent: when it began (as written beside its instant), what it was
    // and how sure iOS was; read by device and time, as a trip's mode is (recorderTrips.ts).
    `CREATE TABLE recorder_activity (
      installation TEXT NOT NULL,
      event_id TEXT NOT NULL,
      captured_at INTEGER NOT NULL,
      captured_text TEXT NOT NULL,
      activity TEXT NOT NULL CHECK (activity IN ('walking', 'running', 'cycling', 'automotive', 'stationary', 'unknown')),
      confidence TEXT NOT NULL CHECK (confidence IN ('low', 'medium', 'high')),
      device_id INTEGER NOT NULL REFERENCES recorder_device(id),
      received_at INTEGER NOT NULL,
      PRIMARY KEY (installation, event_id)
    ) WITHOUT ROWID;
    CREATE INDEX recorder_activity_by_device ON recorder_activity (device_id, captured_at);`,
    // The walks and rides proposed from the recorder's trips that he dismissed (from 3 December 2026), by the trip's id,
    // with when: a dismissed trip stays dismissed. One he confirmed is the exercise module's to keep. The `said` table
    // took its place on 13 December 2026.
    `CREATE TABLE trip_dismissal (
      trip TEXT PRIMARY KEY CHECK (length(trim(trip)) > 0),
      dismissed_at INTEGER NOT NULL
    ) WITHOUT ROWID;`,
    // The recorder contract's version 3: what iOS said of a fix beside its place, every motion activity raised together
    // (JSON; null for a change kept before, whose `activity` is the first raised alone), the step counter and the
    // diary; the version each device last sent; and when the quiet check last told of one.
    `ALTER TABLE recorder_event ADD COLUMN speed_mps REAL;
    ALTER TABLE recorder_event ADD COLUMN speed_accuracy_mps REAL;
    ALTER TABLE recorder_event ADD COLUMN course_deg REAL;
    ALTER TABLE recorder_event ADD COLUMN course_accuracy_deg REAL;
    ALTER TABLE recorder_event ADD COLUMN altitude_m REAL;
    ALTER TABLE recorder_event ADD COLUMN altitude_accuracy_m REAL;
    ALTER TABLE recorder_activity ADD COLUMN activities TEXT;
    ALTER TABLE recorder_device ADD COLUMN last_version INTEGER;
    CREATE TABLE recorder_steps (
      installation TEXT NOT NULL,
      event_id TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      started_text TEXT NOT NULL,
      ended_at INTEGER NOT NULL CHECK (ended_at > started_at),
      ended_text TEXT NOT NULL,
      steps INTEGER NOT NULL CHECK (steps >= 0),
      distance_m REAL,
      pace_s_per_m REAL,
      floors_up INTEGER,
      floors_down INTEGER,
      device_id INTEGER NOT NULL REFERENCES recorder_device(id),
      received_at INTEGER NOT NULL,
      PRIMARY KEY (installation, event_id)
    ) WITHOUT ROWID;
    CREATE INDEX recorder_steps_by_time ON recorder_steps (started_at);
    CREATE TABLE recorder_diary (
      installation TEXT NOT NULL,
      event_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('tracking', 'launch', 'asleep', 'send')),
      at INTEGER NOT NULL,
      at_text TEXT NOT NULL,
      ended_at INTEGER,
      ended_text TEXT,
      accuracy TEXT CHECK (accuracy IN ('off', 'low', 'medium', 'high')),
      cause TEXT,
      on_screen INTEGER CHECK (on_screen IN (0, 1)),
      route TEXT CHECK (route IN ('direct', 'ios')),
      events INTEGER,
      status INTEGER,
      failure TEXT,
      device_id INTEGER NOT NULL REFERENCES recorder_device(id),
      received_at INTEGER NOT NULL,
      PRIMARY KEY (installation, event_id)
    ) WITHOUT ROWID;
    CREATE INDEX recorder_diary_by_time ON recorder_diary (at);
    CREATE TABLE recorder_told (
      device_id INTEGER NOT NULL REFERENCES recorder_device(id),
      rule TEXT NOT NULL CHECK (rule IN ('late', 'silent')),
      told_at INTEGER NOT NULL,
      PRIMARY KEY (device_id, rule)
    ) WITHOUT ROWID;`,
    // His word on his walks and rides (walksAndRides.ts, since 13 December 2026: walks write themselves, and a ride is
    // his word alone): by the record it was said of, with the span that record had then, its end null when it had none
    // yet. The walks he had dismissed stay so; the walks and rides he had confirmed were kept as his word by the exercise
    // module alone, and taken in from it until that carry was removed (21 December 2026).
    `CREATE TABLE said (
      record TEXT PRIMARY KEY CHECK (record LIKE 'walk-from-%' OR record LIKE 'trip-from-%'),
      word TEXT NOT NULL CHECK (word IN ('walk', 'ride', 'neither')),
      start_at INTEGER,
      end_at INTEGER CHECK (end_at > start_at),
      said_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    INSERT INTO said (record, word, said_at) SELECT trip, 'neither', dismissed_at FROM trip_dismissal WHERE trip LIKE 'walk-from-%';
    DROP TABLE trip_dismissal;`,
    // The names of the walks' stops (stopNames.ts): his word on one, with where it was when the phone kept a precise fix
    // of it, so a later stop there takes the name; and what the open places list names one, worked out again as the
    // walks are written.
    `CREATE TABLE stop_word (
      start_at INTEGER NOT NULL,
      end_at INTEGER NOT NULL CHECK (end_at > start_at),
      name TEXT CHECK (length(name) BETWEEN 1 AND 200),  -- null: his word that it was at no place with a name
      lat REAL,
      lng REAL,
      said_at INTEGER NOT NULL,
      PRIMARY KEY (start_at, end_at),
      CHECK ((lat IS NULL) = (lng IS NULL))
    ) WITHOUT ROWID;
    CREATE TABLE stop_place (
      start_at INTEGER NOT NULL,
      end_at INTEGER NOT NULL,
      name TEXT NOT NULL,
      PRIMARY KEY (start_at, end_at)
    ) WITHOUT ROWID;`,
    // A word he took back is kept as a null word: with no row, his word on another record that covers half of this one
    // would follow to it again. SQLite cannot drop a column's NOT NULL, so the table is made anew.
    `CREATE TABLE said_new (
      record TEXT PRIMARY KEY CHECK (record LIKE 'walk-from-%' OR record LIKE 'trip-from-%'),
      word TEXT CHECK (word IN ('walk', 'ride', 'neither')),
      start_at INTEGER,
      end_at INTEGER CHECK (end_at > start_at),
      said_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    INSERT INTO said_new (record, word, start_at, end_at, said_at) SELECT record, word, start_at, end_at, said_at FROM said;
    DROP TABLE said;
    ALTER TABLE said_new RENAME TO said;`,
    // The Apple Health workouts (version 4 of the recorder contract, 22 December 2026). Its small columns come before the
    // route, so the look for what the exercise module has not taken reads no route's pages; and it keeps its rowid, as a
    // table of rows this large should (SQLite's advice for WITHOUT ROWID is rows under a twentieth of a page).
    `CREATE TABLE recorder_workout (
      uuid TEXT PRIMARY KEY CHECK (uuid = lower(uuid)),
      installation TEXT NOT NULL,                -- the installation that sent it last
      device_id INTEGER NOT NULL REFERENCES recorder_device(id),
      received_at INTEGER NOT NULL,              -- when it was first sent
      updated_at INTEGER NOT NULL,               -- when what it says last changed
      revision INTEGER NOT NULL DEFAULT 1,       -- one more at each change of what it says
      offered_revision INTEGER,                  -- the revision the exercise module last took; null while it has not
      started_at INTEGER NOT NULL,
      started_text TEXT NOT NULL,
      ended_at INTEGER NOT NULL CHECK (ended_at > started_at),
      ended_text TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_bundle_id TEXT NOT NULL,
      distance_m REAL,
      energy_kcal REAL,
      events TEXT NOT NULL CHECK (json_valid(events)),           -- [{type, at, text}], by time
      route TEXT CHECK (route IS NULL OR json_valid(route))      -- [[seconds after the start, lat, lng, accuracy m]]; null with none
    );
    CREATE INDEX recorder_workout_by_time ON recorder_workout (started_at);
    CREATE TABLE recorder_workout_deleted (
      installation TEXT NOT NULL,
      event_id TEXT NOT NULL,
      workout TEXT NOT NULL CHECK (workout = lower(workout)),    -- the deleted workout's UUID
      captured_at INTEGER NOT NULL,
      captured_text TEXT NOT NULL,
      device_id INTEGER NOT NULL REFERENCES recorder_device(id),
      received_at INTEGER NOT NULL,
      withdrawn_at INTEGER,                      -- when the exercise module took its copy away; null while it has not
      PRIMARY KEY (installation, event_id)
    ) WITHOUT ROWID;
    CREATE INDEX recorder_workout_deleted_by_workout ON recorder_workout_deleted (workout);`,
  ],
};
