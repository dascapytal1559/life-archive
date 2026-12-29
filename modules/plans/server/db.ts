// The plans module's own database, plans.sqlite in modules/plans/ of the archive's folder, which the core opens for it:
//
//   calendar   one row a calendar the connector reads: whose account, Google's id, its name, whether it is primary
//   plan       one row an event of those calendars, kept as a plan: what and where it says, when it is planned for,
//              his answer, how many others it names, and whether it was cancelled since (kept, marked, off the calendar)
//   place      the places taught by name (places.ts), so a plan's location can be found on his location history: by
//              him, or an agent on his word (plans_place_teach), never by a model's judgement
//   plan_word  his word on a plan (words.ts): whether he went, and when it began or ended for him, in his own words,
//              from his journal (the day reconcile's read of it) or from what he told an agent (the plans_word tool),
//              and the day it was of when Google has since moved the plan to another, which sets it aside
//   plan_check the rule's latest check of each plan (kept.ts): what his location and photographs said of it, which the
//              calendar's row of it shows (standing.ts); worked out afresh whenever a plan is checked
//   place_look each plan whose place was looked for by its words near where he was through it (spots.ts): its title and
//              location as they read then, a stamp of his words on it then, the words taken for its venue, the venue
//              found (or none), and the evidence, so it is asked once
//   place_search  what the map answered for some words over a coarse area (lookup.ts), so each is asked of it once
//   event_added   each event an agent added to his Google calendars (adding.ts): which calendar, the id the archive
//              chose for it, its title and times, which agent and when, whether Google said it was made (it is kept
//              before it is sent), and whether it was taken back or found gone
//   plan_recheck  each plan whose kept check is to be worked out again as the server starts (checks.ts's
//              recheckMarked): those whose check rested on a place since forgotten, or on a rule since changed
//   plan_part  each plan that is part of another event of his, the same outing (parts.ts): a hangout he logged, by its
//              key in the calendar, as the day reconcile found it, and why
//   source, connector_state   the host's record of the connector's runs

import { CONNECTOR_TABLES, type ModuleDatabase } from "life-archive/sdk/server.ts";
import { PLANS } from "../wire.ts";

export const PLANS_DB = `${PLANS}.sqlite`;

const MIGRATIONS: readonly string[] = [
  `
  ${CONNECTOR_TABLES}
  CREATE TABLE calendar (
    account TEXT NOT NULL CHECK (account <> ''),
    id TEXT NOT NULL CHECK (id <> ''),
    name TEXT NOT NULL,
    is_primary INTEGER NOT NULL CHECK (is_primary IN (0, 1)),
    PRIMARY KEY (account, id)
  );

  CREATE TABLE plan (
    id INTEGER PRIMARY KEY,
    account TEXT NOT NULL CHECK (account <> ''),
    calendar TEXT NOT NULL CHECK (calendar <> ''),
    google_id TEXT NOT NULL CHECK (google_id <> ''),
    status TEXT NOT NULL CHECK (status IN ('confirmed', 'tentative')),
    title TEXT NOT NULL,
    location TEXT NOT NULL,
    start_at INTEGER NOT NULL,                 -- ms since the epoch
    end_at INTEGER NOT NULL CHECK (end_at >= start_at),
    start_day TEXT,                            -- an all-day one's first day, and the day after its last; null both when timed
    end_day TEXT,
    answer TEXT NOT NULL CHECK (answer IN ('own', 'accepted', 'tentative', 'declined', 'not-answered')),
    others INTEGER NOT NULL CHECK (others >= 0),
    recurring INTEGER NOT NULL CHECK (recurring IN (0, 1)),
    from_gmail INTEGER NOT NULL CHECK (from_gmail IN (0, 1)),
    free INTEGER NOT NULL CHECK (free IN (0, 1)),
    updated_at INTEGER NOT NULL,
    gone INTEGER NOT NULL DEFAULT 0 CHECK (gone IN (0, 1)),  -- cancelled or deleted in Google Calendar
    first_source_id INTEGER NOT NULL REFERENCES source(id),
    CHECK ((start_day IS NULL) = (end_day IS NULL)),
    UNIQUE (account, calendar, google_id)
  );
  CREATE INDEX plan_start ON plan(start_at);

  CREATE TABLE place (
    name TEXT PRIMARY KEY CHECK (name <> '' AND name = lower(trim(name))),
    label TEXT NOT NULL CHECK (label <> ''),
    lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
    radius_m INTEGER NOT NULL CHECK (radius_m BETWEEN 10 AND 20000),
    taught_at INTEGER NOT NULL,
    taught_by TEXT NOT NULL CHECK (taught_by <> '')
  );
  `,
  // His word on a plan (words.ts): whether he went, when it began or ended for him, in his own words, from his journal
  // or from what he told an agent; and which journal days were read for it.
  `
  CREATE TABLE plan_word (
    id INTEGER PRIMARY KEY,
    plan_id INTEGER NOT NULL REFERENCES plan(id),
    went TEXT CHECK (went IN ('yes', 'no')),   -- null: he said neither
    start_at INTEGER,                          -- when it began for him, ms; null when he did not say
    end_at INTEGER,                            -- when it ended for him, ms; null when he did not say
    words TEXT NOT NULL CHECK (words <> ''),   -- his words, verbatim
    source TEXT NOT NULL CHECK (source IN ('journal', 'agent')),
    journal_day TEXT,                          -- the journal's day it was read from
    said_at INTEGER NOT NULL,                  -- when he said it: his message's arrival, or when the journal was written
    kept_by TEXT NOT NULL CHECK (kept_by <> ''),
    kept_at INTEGER NOT NULL,
    CHECK ((source = 'journal') = (journal_day IS NOT NULL)),
    CHECK (went IS NOT NULL OR start_at IS NOT NULL OR end_at IS NOT NULL),
    CHECK (start_at IS NULL OR end_at IS NULL OR end_at >= start_at)
  );
  CREATE INDEX plan_word_plan ON plan_word(plan_id, said_at);
  CREATE INDEX plan_word_journal ON plan_word(journal_day) WHERE journal_day IS NOT NULL;

  CREATE TABLE journal_read (
    day TEXT PRIMARY KEY,                      -- the journal's day, YYYY-MM-DD
    written_at INTEGER NOT NULL,               -- when its file was last written, as read
    read_at INTEGER NOT NULL,
    plans INTEGER NOT NULL CHECK (plans >= 0), -- how many plans it was read for
    words INTEGER NOT NULL CHECK (words >= 0)  -- how many words on them it kept
  );
  `,
  // His journal is read for his word on his plans by the day reconcile now (modules/reconcile/), which keeps its own
  // record of what it read (5 December 2026): the days the module read itself go.
  `
  DROP TABLE journal_read;
  `,
  // A plan is confirmed on the calendar by two sources (the captain, 5 December 2026): the rule's latest check of each
  // plan kept, so the calendar's row shows what agreed (kept.ts, standing.ts); and each plan whose place was looked for
  // where he was through it, so it is asked once (spots.ts).
  `
  CREATE TABLE plan_check (
    plan_id INTEGER PRIMARY KEY REFERENCES plan(id),
    rule TEXT NOT NULL CHECK (rule IN ('likely', 'elsewhere', 'plan')),
    why TEXT,                                  -- why it is still a plan or elsewhere; null when likely
    place TEXT,                                -- the place's label it was found at; null for none
    evidence TEXT NOT NULL,                    -- JSON: [{source, from, to, count, words}], what agreed
    checked_at INTEGER NOT NULL
  );

  CREATE TABLE place_look (
    plan_id INTEGER PRIMARY KEY REFERENCES plan(id),
    location TEXT NOT NULL,                    -- the plan's location as it was when looked for
    venue TEXT NOT NULL,                       -- the words of it that name its one place; '' for none
    lat REAL,                                  -- the spot found to be that place; null for none
    lng REAL,
    why TEXT NOT NULL,
    looked_by TEXT NOT NULL CHECK (looked_by <> ''),
    looked_at INTEGER NOT NULL,
    CHECK ((lat IS NULL) = (lng IS NULL))
  );
  `,
  // What its rows on the calendar were last made with (rows.ts): the shape of a row and the day plans are shown
  // unproven from, so rows made before either changed are made again as the server starts.
  `
  CREATE TABLE rows_made (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    stamp TEXT NOT NULL,
    made_at INTEGER NOT NULL
  );
  `,
  // A plan's place is looked up by its words on a map near where he was, for that plan alone (the captain, 6 December
  // 2026: "We're not teaching places, we're more setting up a system that can dynamically check places"; spots.ts,
  // venues.ts, lookup.ts), in place of a place the archive's AI judged from the coordinates of where he was and taught
  // by name, which taught suburbs as one 250 m place (the 6 December review's finding 11). The places the day reconcile
  // taught so go; every plan is looked for again, by the lookup; the checks kept stand until each is checked again.
  `
  DELETE FROM place WHERE taught_by = 'reconcile';
  DROP TABLE place_look;
  CREATE TABLE place_look (
    plan_id INTEGER PRIMARY KEY REFERENCES plan(id),
    title TEXT NOT NULL,                       -- the plan's title and location as they were when looked for
    location TEXT NOT NULL,
    words TEXT NOT NULL,                       -- the words of it looked up for its venue; '' for none
    label TEXT,                                -- the venue found, where it is and how near counts; null for none
    lat REAL,
    lng REAL,
    radius_m INTEGER,
    how TEXT NOT NULL,                         -- the evidence: how the venue was found, or why none was
    looked_by TEXT NOT NULL CHECK (looked_by <> ''),
    looked_at INTEGER NOT NULL,
    CHECK ((label IS NULL) = (lat IS NULL) AND (lat IS NULL) = (lng IS NULL) AND (lng IS NULL) = (radius_m IS NULL))
  );

  CREATE TABLE place_search (
    words TEXT NOT NULL CHECK (words <> ''),   -- trimmed, one space between, lower case
    area TEXT NOT NULL,                        -- the coarse area's key (its grid cell, "-37.9,144.9")
    found TEXT NOT NULL,                       -- JSON: the places the map answered
    searched_at INTEGER NOT NULL,
    PRIMARY KEY (words, area)
  );
  `,
  // The events agents added to his calendars (adding.ts; the captain, 6 December 2026: "adding calendar events. yes,
  // Albert should be able to do that"): only one kept here is taken back by an agent, so nothing else on his calendars
  // is deleted.
  `
  CREATE TABLE event_added (
    id INTEGER PRIMARY KEY,
    account TEXT NOT NULL CHECK (account <> ''),
    calendar TEXT NOT NULL CHECK (calendar <> ''),
    google_id TEXT NOT NULL CHECK (google_id <> ''),
    title TEXT NOT NULL CHECK (title <> ''),
    start_at INTEGER NOT NULL,                 -- ms; an all-day one's first day's start
    end_at INTEGER NOT NULL CHECK (end_at > start_at),  -- ms; an all-day one's the day after its last
    all_day INTEGER NOT NULL CHECK (all_day IN (0, 1)),
    added_by TEXT NOT NULL CHECK (added_by <> ''),
    added_at INTEGER NOT NULL,
    removed TEXT CHECK (removed IN ('taken-back', 'not-there')),  -- not there: he deleted it himself since
    removed_by TEXT,
    removed_at INTEGER,
    CHECK ((removed IS NULL) = (removed_at IS NULL) AND (removed IS NULL) = (removed_by IS NULL)),
    UNIQUE (account, calendar, google_id)
  );
  `,
  // A plan that is the same outing as another event of his, a hangout he logged, is part of it (the captain, 6 December
  // 2026: "the hangout event is correct and the Google Calendar event should be folded in to that"; parts.ts): the
  // event by its key in the calendar, what it is in a few words, and why, as the day reconcile found it.
  `
  CREATE TABLE plan_part (
    plan_id INTEGER PRIMARY KEY REFERENCES plan(id),
    module TEXT NOT NULL CHECK (module <> ''),     -- the event's key in the calendar
    origin TEXT NOT NULL CHECK (origin <> ''),
    native_id TEXT NOT NULL CHECK (native_id <> ''),
    what TEXT NOT NULL CHECK (what <> ''),         -- the event in a few words: "the hangout at 6:21 pm"
    why TEXT NOT NULL CHECK (why <> ''),           -- why it is the same outing, in words
    kept_by TEXT NOT NULL CHECK (kept_by <> ''),
    kept_at INTEGER NOT NULL
  );
  `,
  // An event is kept before it is sent, by the id the archive chose for it, and marked made once Google says so: one
  // whose answer was lost is kept all the same, so it can still be taken back (adding.ts).
  `
  ALTER TABLE event_added ADD COLUMN made INTEGER NOT NULL DEFAULT 1 CHECK (made IN (0, 1));
  `,
  // A look that found no venue stands only while his words on the plan are those it read (spots.ts, checks.ts's
  // lookStands): their stamp (words.ts's wordsStamp; '' for none), so words kept after it are looked up.
  `
  ALTER TABLE place_look ADD COLUMN said TEXT NOT NULL DEFAULT '';
  `,
  // The checks worked out from the places the day reconcile taught by name, which a migration above forgot (suburbs
  // taught as one 250 m place, the 6 December review's finding 11), are dropped, and their plans checked again (the
  // captain, 7 December 2026: "ur call"): every kept check whose place is neither a place taught now nor the venue its
  // plan's words were looked up as. A place the location history names (home, work, a place Google named a visit) is
  // among them, as nothing kept here tells it apart, and is found again as its plan is checked. Each plan is marked in
  // plan_recheck, which the module's work checks again as the server starts (checks.ts's recheckMarked).
  `
  CREATE TABLE plan_recheck (
    plan_id INTEGER PRIMARY KEY REFERENCES plan(id)
  );
  INSERT INTO plan_recheck (plan_id)
    SELECT plan_id FROM plan_check AS c WHERE c.place IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM place WHERE lower(place.label) = lower(c.place))
      AND NOT EXISTS (SELECT 1 FROM place_look AS l WHERE l.plan_id = c.plan_id AND l.label = c.place);
  DELETE FROM plan_check WHERE plan_id IN (SELECT plan_id FROM plan_recheck);
  `,
  // Every kept check that confirmed a plan is checked again once (the captain, 8 December 2026: "ur call", on the
  // review's finding that plans confirmed before his time at home or at work was cut, homes.ts, were never checked
  // again, so one confirmed by an evening in still showed Confirmed): marked in plan_recheck, which the module's work
  // checks again as the server starts (checks.ts's recheckMarked); each stays as kept until then.
  `
  INSERT OR IGNORE INTO plan_recheck (plan_id) SELECT plan_id FROM plan_check WHERE rule = 'likely';
  `,
  // And every kept check that left a plan a plan or said his phone was elsewhere, which the narrower cut (only the
  // moments nearer his home or work than the plan's place, homes.ts's homeTimeAt) can change: an evening, or a
  // photograph, at a friend's place a block from home, once cut as his time at home, now confirms the plan there. Marked
  // the same way, checked again once as the server starts.
  `
  INSERT OR IGNORE INTO plan_recheck (plan_id) SELECT plan_id FROM plan_check WHERE rule IN ('plan', 'elsewhere');
  `,
  // A plan that lasts days (all day, or a trip) may be placed in an area, by the box it fills (venues.ts's areaAround),
  // and a venue is looked for in the open places list first (spots.ts; 21 December 2026): a look that found none is
  // kept with the rules it was made by (checks.ts's LOOK_RULES) and a stamp of where he was (spots.ts's spotsStamp), so
  // one made by older rules, or before a source came late with somewhere else he was, is made again.
  `
  ALTER TABLE place_look ADD COLUMN rules INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE place_look ADD COLUMN spots TEXT NOT NULL DEFAULT '';
  ALTER TABLE place_look ADD COLUMN south REAL;
  ALTER TABLE place_look ADD COLUMN north REAL;
  ALTER TABLE place_look ADD COLUMN west REAL;
  ALTER TABLE place_look ADD COLUMN east REAL;
  `,
  // His word is of the day the plan was on when he said it (words.ts's `moved`; the captain, 9 December 2026): the day a
  // word was of once Google moved its plan to another, which sets it aside; null while the plan has not moved since.
  `
  ALTER TABLE plan_word ADD COLUMN about_day TEXT;
  `,
  // A plan is elsewhere only when his location history covers the whole of it (corroborate.ts's MOST_UNKNOWN_MS): every
  // plan kept as elsewhere is checked again once, as the server starts (checks.ts's recheckMarked).
  `
  INSERT OR IGNORE INTO plan_recheck (plan_id) SELECT plan_id FROM plan_check WHERE rule = 'elsewhere';
  `,
];

export const PLANS_DATABASE: ModuleDatabase = { file: PLANS_DB, migrations: MIGRATIONS };
