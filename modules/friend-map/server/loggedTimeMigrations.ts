// Friend map's migrations (db.ts's MIGRATIONS lists them in their order) about what a logged call or hangout keeps
// beside its people and time, kept here so db.ts, on its size ratchet, need not grow.

import { dayKey, type Db } from "life-archive/sdk/server.ts";

/**
 * Involvement (InvolvedPerson in src/archive.ts): how involved each person at a hangout or on a call he logged was.
 * Moved here verbatim from db.ts; it has shipped, so it never changes.
 */
export const INVOLVEMENT_MIGRATION = `
  -- Involvement (InvolvedPerson in src/archive.ts): how involved each person at a hangout or on a call he logged was,
  -- from 0 to 100, a share of what its time counts for them (someone at 10 counts a tenth); the hangout or call keeps
  -- its whole length. 100 for everyone so far, and for every imported call, which keeps no column of it. The change
  -- log's rows of them get 100, so undoing an older changeset puts them back as they are now kept.
  ALTER TABLE catch_up_person ADD COLUMN involvement INTEGER NOT NULL DEFAULT 100 CHECK (involvement BETWEEN 0 AND 100);
  ALTER TABLE manual_call ADD COLUMN involvement INTEGER NOT NULL DEFAULT 100 CHECK (involvement BETWEEN 0 AND 100);
  UPDATE change_row SET
    before_json = json_set(before_json, '$.involvement', 100),
    after_json = json_set(after_json, '$.involvement', 100)
  WHERE tbl IN ('catch_up_person', 'manual_call');
  `;

/**
 * How a logged call's or hangout's time is known (the archive's one rule for anything logged: server/mcp/entryTime.ts,
 * start_here's "Times on anything you log").
 */
export const TIME_BASIS_MIGRATION = `
  -- How a logged call's or hangout's own time is known: user_stated, the time he said; message_received, none said, so
  -- when he told it (his message's arrival), marked so it is told apart from a stated one; NULL with no time, or for
  -- one logged before the archive kept how (not known). A call his words put earlier with no time ("called Mum this
  -- morning") is kept on its day with no time (untimed 1), at its date's midnight as a hangout with no time is, so
  -- its day, length and closeness stay as they are. The change log's rows of them get the same, so undoing an older
  -- changeset puts them back as they are now kept.
  ALTER TABLE manual_call ADD COLUMN time_basis TEXT CHECK (time_basis IS NULL OR time_basis IN ('user_stated', 'message_received'));
  ALTER TABLE manual_call ADD COLUMN untimed INTEGER NOT NULL DEFAULT 0 CHECK (untimed IN (0, 1));
  ALTER TABLE catch_up ADD COLUMN time_basis TEXT CHECK (time_basis IS NULL OR time_basis IN ('user_stated', 'message_received'));
  UPDATE change_row SET
    before_json = json_set(before_json, '$.time_basis', json('null'), '$.untimed', 0),
    after_json = json_set(after_json, '$.time_basis', json('null'), '$.untimed', 0)
  WHERE tbl = 'manual_call';
  UPDATE change_row SET
    before_json = json_set(before_json, '$.time_basis', json('null')),
    after_json = json_set(after_json, '$.time_basis', json('null'))
  WHERE tbl = 'catch_up';
  `;

/**
 * A time read from his own recorded data (data_recorded, since 3 December 2026: his location history, a device's
 * record), for a logged call or hangout as for anything logged, with where it was read beside it (time_source: which
 * data and which record), and only then. SQLite changes no CHECK in place, so the basis moves to a column whose CHECK
 * knows it, keeping each row's. The change log's rows of them get none, so undoing an older changeset puts them back as
 * they are now kept.
 */
export const RECORDED_TIME_MIGRATION = `
  ALTER TABLE manual_call ADD COLUMN time_basis_next TEXT CHECK (time_basis_next IS NULL OR time_basis_next IN ('user_stated', 'message_received', 'data_recorded'));
  UPDATE manual_call SET time_basis_next = time_basis;
  ALTER TABLE manual_call DROP COLUMN time_basis;
  ALTER TABLE manual_call RENAME COLUMN time_basis_next TO time_basis;
  ALTER TABLE manual_call ADD COLUMN time_source TEXT CHECK (CASE WHEN time_basis IS 'data_recorded' THEN length(trim(coalesce(time_source, ''))) > 0 ELSE time_source IS NULL END);
  ALTER TABLE catch_up ADD COLUMN time_basis_next TEXT CHECK (time_basis_next IS NULL OR time_basis_next IN ('user_stated', 'message_received', 'data_recorded'));
  UPDATE catch_up SET time_basis_next = time_basis;
  ALTER TABLE catch_up DROP COLUMN time_basis;
  ALTER TABLE catch_up RENAME COLUMN time_basis_next TO time_basis;
  ALTER TABLE catch_up ADD COLUMN time_source TEXT CHECK (CASE WHEN time_basis IS 'data_recorded' THEN length(trim(coalesce(time_source, ''))) > 0 ELSE time_source IS NULL END);
  UPDATE change_row SET
    before_json = json_set(before_json, '$.time_source', json('null')),
    after_json = json_set(after_json, '$.time_source', json('null'))
  WHERE tbl IN ('manual_call', 'catch_up');
  `;

/**
 * A logged call with no time keeps its day as text (`day`, YYYY-MM-DD), as a hangout with no time does, not only as its
 * date's midnight (`at`), which another time zone setting reads as another date (and which, in a zone whose clocks
 * skip midnight, is 01:00). Its day is the date its midnight is in, in the archive's zone as this runs; a call with a
 * time has none (NULL). The change log's rows of manual_call get the same, so undoing an older changeset puts a call
 * back with its day. (The CHECK cannot also hold an untimed call to a day as the column is added; manualCalls.ts writes
 * one with every untimed call, and check-data holds the two together.)
 */
export function untimedCallDayMigration(db: Db): void {
  db.exec("ALTER TABLE manual_call ADD COLUMN day TEXT CHECK (day IS NULL OR (untimed = 1 AND day GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'))");
  const untimed = db.prepare("SELECT id, at FROM manual_call WHERE untimed = 1").all() as Array<{ id: number; at: number }>;
  const setDay = db.prepare("UPDATE manual_call SET day = ? WHERE id = ?");
  for (const row of untimed) setDay.run(dayKey(row.at), row.id);
  const changes = db.prepare("SELECT id, before_json, after_json FROM change_row WHERE tbl = 'manual_call'").all() as Array<{ id: number; before_json: string | null; after_json: string | null }>;
  const withDay = (json: string | null): string | null => {
    if (json === null) return null;
    const row = JSON.parse(json) as Record<string, unknown>;
    return JSON.stringify({ ...row, day: Number(row.untimed ?? 0) === 1 && typeof row.at === "number" ? dayKey(row.at) : null });
  };
  const setChange = db.prepare("UPDATE change_row SET before_json = ?, after_json = ? WHERE id = ?");
  for (const change of changes) setChange.run(withDay(change.before_json), withDay(change.after_json), change.id);
}
