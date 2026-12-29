-- A version 13 store, frozen: the schema a store made by rituals at version 13 had (each habit a column of rituals, a
-- column added later appended to its table, and habit_events and applicability_exceptions checking their habit
-- against a fixed list), with made-up habits in place of its columns and made-up rows. Never regenerate it from the
-- current code: it is what the migration to version 14 is checked against.
-- Its habits: water, fruit, yoga and diary ticked, wall_sit held in seconds (its column wall_sit_seconds), and
-- lights_out ticked, its column added after the others.
CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE rituals(
 date TEXT PRIMARY KEY,
 checkins TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(checkins)),
 water INTEGER CHECK(water IN (0,1)),
 fruit INTEGER CHECK(fruit IN (0,1)),
 yoga INTEGER CHECK(yoga IN (0,1)),
 diary INTEGER CHECK(diary IN (0,1)),
 wall_sit_seconds INTEGER CHECK(wall_sit_seconds >= 0),
 notes TEXT
, lights_out INTEGER CHECK(lights_out IN (0,1)));
CREATE TABLE workouts(id TEXT PRIMARY KEY, date TEXT NOT NULL, type TEXT NOT NULL, details TEXT NOT NULL, title TEXT, started_at TEXT, ended_at TEXT, basis TEXT CHECK(basis IN ('user_stated','message_received','unknown')));
CREATE INDEX idx_workouts_date ON workouts(date);
CREATE INDEX idx_workouts_type_date ON workouts(type,date);
CREATE TABLE reminders(id TEXT PRIMARY KEY, text TEXT NOT NULL, due_at TEXT, status TEXT NOT NULL CHECK(status IN ('pending','delivered','done','cancelled')));
CREATE INDEX idx_reminders_status_due ON reminders(status,due_at);
CREATE TABLE source_documents(id TEXT PRIMARY KEY, path TEXT NOT NULL, sha256 TEXT NOT NULL, content TEXT NOT NULL);
CREATE TABLE legacy_checkpoints(id TEXT PRIMARY KEY, date TEXT NOT NULL, checkpoint TEXT NOT NULL CHECK(checkpoint IN ('midday','evening')), source_id TEXT NOT NULL REFERENCES source_documents(id), text TEXT NOT NULL);
CREATE INDEX idx_legacy_checkpoints_date ON legacy_checkpoints(date);
CREATE TABLE imports(id TEXT PRIMARY KEY, imported_at TEXT NOT NULL, manifest TEXT NOT NULL);
CREATE TABLE changes(id INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL, recorded_at TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, before_json TEXT, after_json TEXT, source_text TEXT NOT NULL, reason TEXT, response_json TEXT NOT NULL);
CREATE INDEX idx_changes_entity ON changes(entity,entity_id,id);
CREATE TABLE applicability_exceptions(
 id TEXT PRIMARY KEY,
 habit TEXT NOT NULL CHECK(habit IN ('water','fruit','yoga','diary','wall_sit','lights_out')),
 start_date TEXT,
 end_date TEXT NOT NULL,
 reason TEXT NOT NULL,
 CHECK(start_date IS NULL OR start_date <= end_date)
);
CREATE TABLE ritual_attachments(
 id TEXT PRIMARY KEY,
 ritual TEXT NOT NULL,
 text TEXT NOT NULL,
 start_date TEXT NOT NULL,
 end_date TEXT,
 role TEXT NOT NULL CHECK(role IN ('required_check','reminder_only')), weekday INTEGER CHECK(weekday BETWEEN 1 AND 7),
 CHECK(end_date IS NULL OR start_date<=end_date)
);
CREATE INDEX idx_ritual_attachments_dates ON ritual_attachments(ritual,start_date,end_date);
CREATE TABLE ritual_attachment_checks(
 id TEXT PRIMARY KEY,
 attachment_id TEXT NOT NULL REFERENCES ritual_attachments(id),
 date TEXT NOT NULL,
 done INTEGER CHECK(done IN (0,1)), done_at TEXT, basis TEXT CHECK(basis IN ('user_stated','message_received','unknown')),
 UNIQUE(attachment_id,date)
);
CREATE TABLE habit_events(
 id TEXT PRIMARY KEY,
 date TEXT NOT NULL REFERENCES rituals(date),
 habit TEXT NOT NULL CHECK(habit IN ('water','fruit','yoga','diary','wall_sit','lights_out')),
 done_at TEXT,
 basis TEXT NOT NULL CHECK(basis IN ('user_stated','message_received','unknown')),
 CHECK((done_at IS NULL) = (basis = 'unknown'))
);
CREATE INDEX idx_habit_events_date ON habit_events(date);
CREATE INDEX idx_habit_events_habit_done_at ON habit_events(habit,done_at);
CREATE TABLE weekly_targets(
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL CHECK(length(trim(name))>0),
 unit TEXT NOT NULL CHECK(unit IN ('count','km','minutes')),
 noun TEXT CHECK(noun IS NULL OR unit='count'),
 start_date TEXT NOT NULL CHECK(date(start_date) IS start_date),
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 position INTEGER NOT NULL CHECK(position>=0)
, minimums TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(minimums) AND json_type(minimums)='array'));
CREATE TABLE weekly_target_entries(
 id TEXT PRIMARY KEY,
 target_id TEXT NOT NULL REFERENCES weekly_targets(id),
 date TEXT NOT NULL CHECK(date(date) IS date),
 amount REAL NOT NULL CHECK(amount>0),
 note TEXT,
 logged_by TEXT NOT NULL CHECK(length(trim(logged_by))>0)
, done_at TEXT, basis TEXT CHECK(basis IN ('user_stated','message_received','unknown')));
CREATE INDEX idx_weekly_target_entries_date ON weekly_target_entries(date,target_id);
CREATE INDEX idx_weekly_target_entries_target_date ON weekly_target_entries(target_id,date);

INSERT INTO schema_migrations VALUES
 (1,'2026-08-20T09:00:00.000000Z'),(2,'2026-08-20T09:00:00.000000Z'),(3,'2026-08-20T09:00:00.000000Z'),
 (4,'2026-08-20T09:00:00.000000Z'),(5,'2026-08-20T09:00:00.000000Z'),(6,'2026-08-20T09:00:00.000000Z'),
 (7,'2026-08-20T09:00:00.000000Z'),(8,'2026-08-20T09:00:00.000000Z'),(9,'2026-08-20T09:00:00.000000Z'),
 (10,'2026-08-20T09:00:00.000000Z'),(11,'2026-08-20T09:00:00.000000Z'),(12,'2026-08-20T09:00:00.000000Z'),
 (13,'2026-11-01T09:00:00.000000Z');
INSERT INTO rituals(date,checkins,water,fruit,yoga,diary,wall_sit_seconds,notes,lights_out) VALUES
 ('2026-11-09','["2026-11-09T10:30:00Z"]',1,0,NULL,1,60,NULL,NULL),
 ('2026-11-10','[]',1,1,1,NULL,0,'Made-up note.',NULL),
 ('2026-11-12','[]',0,NULL,NULL,NULL,NULL,NULL,NULL),
 ('2026-11-13','["2026-11-13T09:45:00Z"]',1,NULL,NULL,1,75,NULL,1);
INSERT INTO habit_events(id,date,habit,done_at,basis) VALUES
 ('he_fixture13water000000000001','2026-11-13','water','2026-11-13T10:00:00Z','user_stated'),
 ('he_fixture13wallsit0000000001','2026-11-13','wall_sit',NULL,'unknown'),
 ('he_fixture13lightsout00000001','2026-11-13','lights_out','2026-11-13T13:20:00Z','user_stated');
INSERT INTO applicability_exceptions(id,habit,start_date,end_date,reason) VALUES
 ('ae_fixture13yoga0000000000001','yoga','2026-11-12','2026-11-12','Made-up: away');
INSERT INTO workouts(id,date,type,details,title,started_at,ended_at,basis) VALUES
 ('fixture13-workout-1','2026-11-10','walk','Fictional walk, 20 minutes.','Walk','2026-11-10T07:00:00Z','2026-11-10T07:20:00Z','user_stated');
INSERT INTO changes(id,request_id,request_hash,recorded_at,action,entity,entity_id,before_json,after_json,source_text,reason,response_json) VALUES
 (1,'fixture13:2026-11-13','0000000000000000000000000000000000000000000000000000000000000001','2026-11-13T13:30:00.000000Z','ritual_put','rituals','2026-11-13',NULL,
  '{"checkins":["2026-11-13T09:45:00Z"],"date":"2026-11-13","diary":true,"fruit":null,"lights_out":true,"notes":null,"wall_sit_seconds":75,"water":true,"yoga":null}',
  'Made-up report.',NULL,'{}'),
 (2,'fixture13:exception','0000000000000000000000000000000000000000000000000000000000000002','2026-11-13T13:31:00.000000Z','exception_add','applicability_exceptions','ae_fixture13yoga0000000000001',NULL,
  '{"end_date":"2026-11-12","habit":"yoga","id":"ae_fixture13yoga0000000000001","reason":"Made-up: away","start_date":"2026-11-12"}',
  'Made-up report.',NULL,'{}');
