// The sleep module's own database, sleep.sqlite in modules/sleep/ of the archive's folder, which the core opens for it
// (sdk/server.ts's ModuleDatabase; server/modules/store.ts runs the migrations):
//
//   sleep_night      one row for each night a sleep tracker recorded (the module's two connectors',
//                    origin eight-sleep, keyed on the tracker's own key for the session): the day it was kept with (the day he went to
//                    bed in, by a fixed 06:00 to 06:00; sleeps.ts reads its day by the calendar's closes), the session's start and end, when he went to bed, fell asleep, woke and
//                    got out of bed (each NULL when the night has none), its seconds in each stage, its score when the
//                    tracker gave one, what its vitals came to, and the night whole: its stages in order, its measured
//                    signals, its snoring and the base's elevation changes, as JSON. Which export it was last read
//                    from is `file`, relative to the archive's folder, or `connector` for a night the tracker's connector gave,
//                    which an export's copy replaces (nights.ts).
//   source, connector_state   the host's record of the module's connectors' runs (sdk/server.ts's CONNECTOR_TABLES).
//   meta             the core's.
//
// The nights were the health module's until the Sleep page was given a module of its own (30 November 2026), in
// modules/health/health.sqlite, which held nothing else: the same schema, so its file is this one, moved once
// (movedFromHealth, below) the first time this module opens its database.

import { existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { CONNECTOR_TABLES, moduleFolder, openModuleDatabase, type ModuleDatabase } from "life-archive/sdk/server.ts";

/** The database's file, in modules/sleep/ of the archive's folder. */
export const SLEEP_DB = "sleep.sqlite";

const MIGRATIONS: readonly string[] = [
  `
  ${CONNECTOR_TABLES}
  CREATE TABLE sleep_night (
    id INTEGER PRIMARY KEY,
    origin TEXT NOT NULL CHECK (origin <> ''),   -- the tracker: eight-sleep
    native_id TEXT NOT NULL CHECK (native_id <> ''),  -- the tracker's own key for the session, the same every export
    day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the rituals day of bed_at (else at)
    at INTEGER NOT NULL,                         -- the session's start and end, ms since the epoch
    at_end INTEGER NOT NULL CHECK (at_end >= at),
    bed_at INTEGER,                              -- when he went to bed, fell asleep, woke and got out of bed
    asleep_at INTEGER,
    woke_at INTEGER,
    up_at INTEGER,
    light_s INTEGER NOT NULL CHECK (light_s >= 0),  -- seconds in each stage, from going to bed to getting up
    deep_s INTEGER NOT NULL CHECK (deep_s >= 0),
    rem_s INTEGER NOT NULL CHECK (rem_s >= 0),
    awake_s INTEGER NOT NULL CHECK (awake_s >= 0),
    out_s INTEGER NOT NULL CHECK (out_s >= 0),      -- out of bed in the night
    score INTEGER CHECK (score IS NULL OR score BETWEEN 1 AND 100),
    hr_avg REAL,                                 -- beats a minute
    hr_min REAL,
    hr_max REAL,
    hrv REAL,                                    -- ms, the median of the tracker's own hrv signal (not RMSSD)
    rmssd REAL,                                  -- ms, the mean RMSSD: the night's HRV as usually given
    breathing_rate REAL,                         -- breaths a minute
    room_c REAL,                                 -- °C, the means
    bed_c REAL,
    toss_turns INTEGER,
    snoring_s INTEGER,
    stages TEXT NOT NULL CHECK (json_valid(stages) AND json_type(stages) = 'array'),
    series TEXT NOT NULL CHECK (json_valid(series) AND json_type(series) = 'object'),
    snoring TEXT NOT NULL CHECK (json_valid(snoring) AND json_type(snoring) = 'array'),
    elevation TEXT NOT NULL CHECK (json_valid(elevation) AND json_type(elevation) = 'array'),
    file TEXT NOT NULL,
    first_source_id INTEGER NOT NULL REFERENCES source(id),
    last_source_id INTEGER NOT NULL REFERENCES source(id),
    UNIQUE (origin, native_id)
  );
  CREATE INDEX sleep_night_day ON sleep_night(day);
  `,
  `
  ALTER TABLE sleep_night ADD COLUMN nightly_hr REAL;   -- the tracker's own one figure for the night, from its connector: beats a minute
  ALTER TABLE sleep_night ADD COLUMN nightly_hrv REAL;  -- the same for HRV, ms (not RMSSD, nor the hrv signal's median)
  `,
];

/** The database as its schema stands, which the core's runner brings up to date (what `open` below hands on to). */
const SCHEMA: ModuleDatabase = { file: SLEEP_DB, migrations: MIGRATIONS };

// SUNSET(sunset-la-sleep-page): when the data has moved. Remove healthNights, movedFromHealth and the database's `open`
// and `version` below (leaving `file` and `migrations`) once the captain's archive has opened this module once.
/** Where the health module kept the nights, in the archive's folder `folder`, before they were this module's. */
const healthNights = (folder: string): string => join(moduleFolder(folder, "health"), "health.sqlite");

/**
 * Moves the health module's database of nights, with its WAL and shared-memory files, to `file`, this module's, when
 * it is there and `file` is not: the same schema, read on as it stands. Nothing opens the old file any more (the health
 * module declares no database), so the move is three renames. With both there it moves nothing and throws, so the
 * module is broken, said so, until the owner decides which holds the nights.
 */
export function movedFromHealth(file: string, folder: string): void {
  const before = healthNights(folder);
  if (!existsSync(before)) return;
  if (existsSync(file)) throw new Error(`both ${before} (where the health module kept the nights) and ${file} are there: keep the one that holds the nights at ${file} and move the other away, then start again`);
  mkdirSync(dirname(file), { recursive: true });
  for (const suffix of ["-wal", "-shm"]) if (existsSync(before + suffix)) renameSync(before + suffix, file + suffix);
  renameSync(before, file);
}

/** The database as the module declares it (module.ts): its schema, opened after the nights' one-time move from health. */
export const SLEEP_DATABASE: ModuleDatabase = {
  file: SLEEP_DB,
  migrations: [],
  open: (file, folder) => {
    // A dry run's copy in memory moves nothing.
    if (file !== ":memory:") movedFromHealth(file, folder);
    return openModuleDatabase(file, SCHEMA).db;
  },
  version: MIGRATIONS.length,
};

/** How many nights the database holds. */
export const nightCount = (db: DatabaseSync): number => (db.prepare("SELECT count(*) AS n FROM sleep_night").get() as { n: number }).n;
