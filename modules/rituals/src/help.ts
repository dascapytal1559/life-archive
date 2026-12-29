// `bin/ritualctl --help`: every request by name and the weekly-target templates, for an agent to follow.
// HANDOFF.md stays the full contract; this is the index into it, printed as JSON like every other answer.
export const USAGE =
  "Usage: ritualctl [--help | --init | --migrate [--check] --habits FILE | --migrate-down | --enqueue | --replay | --queue-status | --queue-on-failure | --backfill-workout-times [--apply] | --repair-receipt-times [--apply] [--skip ID ...] [--through DATE]]";

const PROVENANCE =
  "Every write needs a stable request_id (the original message ID plus a suffix) and source_text with the verbatim words, source ID and 'Received at <offset instant>'. An identical retry replays; the same request_id with different content is refused.";

export const HELP = {
  usage: USAGE,
  how: "Send one JSON object on stdin and read one JSON acknowledgement on stdout. HANDOFF.md has every field and rule; read AGENTS.md first.",
  provenance: PROVENANCE,
  reads: {
    status: '{"op":"status"}',
    habits:
      '{"op":"habits"}: the daily ritual\'s habits, in their order, each with its revision: id, field (its key in a day\'s patch), name, doing, measure (tick or seconds), since, until, due_by, journal',
    rituals: '{"op":"rituals","from":"YYYY-MM-DD","to":"YYYY-MM-DD"}',
    ritual_status: '{"op":"ritual_status","from":"YYYY-MM-DD","to":"YYYY-MM-DD"} (optional as_of)',
    ritual_checklist:
      '{"op":"ritual_checklist","date":"YYYY-MM-DD"} (optional ritual, as_of): omit ritual for the whole logical day\'s rituals and open_items (use this for a completion reply or "what is left"); pass ritual for one ritual alone',
    ritual_attachments: '{"op":"ritual_attachments","ritual":"evening"}',
    attachment_days:
      '{"op":"attachment_days","from":"YYYY-MM-DD","to":"YYYY-MM-DD"} (optional ritual): each temporary item\'s mark and time on every date it applied',
    applicability_exceptions: '{"op":"applicability_exceptions"}',
    workouts: '{"op":"workouts","from":"YYYY-MM-DD","to":"YYYY-MM-DD"} (optional type, group_by week|month)',
    habit_events: '{"op":"habit_events","from":"YYYY-MM-DD","to":"YYYY-MM-DD"} (optional habit)',
    weekly_targets:
      '{"op":"weekly_targets"}: every target with its revision, its dated minimums and the minimum in force this week',
    weekly_target_entries:
      '{"op":"weekly_target_entries","from":"YYYY-MM-DD","to":"YYYY-MM-DD"} (optional target_id): entries with revisions',
    weekly_progress:
      '{"op":"weekly_progress"} (optional weeks, default 8; as_of): each week\'s total, its own minimum, met and entries, newest week first',
    reminders: '{"op":"reminders","mode":"due|review|all"} (optional as_of)',
    history: '{"op":"history","entity":"ENTITY","id":"ID"}: the audit of one record',
    source: '{"op":"source","id":"ID"}',
    backup: '{"op":"backup"}',
    export: '{"op":"export","save":true}',
  },
  writes: {
    ritual_put:
      "A daily ritual report: date, patch, optional events and journal_entry_at (HANDOFF.md Writes). The patch takes checkins, notes and each habit's field ({\"op\":\"habits\"} lists them): true/false/null for a tick, whole seconds held for a seconds habit. Every habit newly ticked done needs its entry in events, a seconds habit too (seconds above 0 is done; they say how long, not when): {habit, done_at, basis, and time_source with a data_recorded time}: done_at with basis user_stated when he states or clearly implies the time (\"at 9\"; \"just now\" is the instant source_text gives as 'Received at'); when his message states no time (\"did my stretches\"), done_at is that message's receipt, the same 'Received at' instant, with basis message_received; done_at null with basis unknown only when his words put it earlier than his message without saying when (\"this morning\", \"yesterday\"), or not even the receipt is known: it stays on its day with no time. When he asks for the time to be read from his own recorded data (his location history, a device's record), basis data_recorded with time_source naming the data and record it was read from, the record by the id its tool gives it (\"location history: recorder trip trip-from-<visit id>, 18:05 to 18:50\", a trip as location_history_range answers it); only such a time has a time_source. The store also keeps when he told it (received_at, from 'Received at'). A habit with a due_by time done after it (until 06:00) is still done, logged true with its time on the evening's date; never log it false for being late. A day before a habit's since or after its until takes no answer for it. journal_entry_at also records the journal habit's event at that instant once it is done.",
    habit_add:
      'Add a habit to the daily ritual, on the owner\'s word: record {name, measure tick|seconds, optional id (made from the name), doing, since (default today), due_by "HH:MM", journal, position}. {"op":"habit_add","record":{"name":"Glass of water","measure":"tick"},"request_id":"MSG_ID:habit","source_text":"..."}',
    habit_remove:
      "Delete a habit added by mistake: id, expected_revision (from habits), reason. Only one with nothing recorded; to stop asking a habit, correct its until instead.",
    workout_add:
      'record {date, type, details, optional title, started_at, ended_at, basis, and time_source with a data_recorded time}: when it was done, in its own fields, never only in details. started_at (and ended_at when he gave it, else leave the duration in details) as offset-bearing instants with basis user_stated when he states or clearly implies the time (\"just finished\": ended_at is the receipt instant); with no time stated, ended_at is his message\'s receipt (the \'Received at\' instant), started_at null, basis message_received; started_at null, ended_at null, basis unknown only when his words put it earlier than his message without saying when, or not even the receipt is known. When he asks for the time to be read from his own recorded data (his location history, say), basis data_recorded with time_source naming the data and record it was read from, by its id (a ride\'s trip as location_history_range answers it, not the two visits it lies between). The store also keeps when he told it (received_at). Example: {"op":"workout_add","record":{"date":"YYYY-MM-DD","type":"walk","details":"2 hours","started_at":"YYYY-MM-DDT19:30:00+11:00","ended_at":"YYYY-MM-DDT21:30:00+11:00","basis":"user_stated"},"request_id":"MSG_ID:workout","source_text":"..."}',
    reminder_add: "record {text, due_at or null}.",
    reminder_mark: "id, status, expected_revision, reason.",
    exception_add: "record {habit, start_date, end_date, reason}.",
    attachment_add: "record {ritual, text, start_date, end_date, role, optional weekday}.",
    attachment_check:
      "attachment_id, date, done. Ticking done true needs done_at and basis, as a habit's event does: basis user_stated for a stated or clearly implied time; with none stated, done_at the message's receipt ('Received at') with basis message_received; done_at null with basis unknown only when his words put it earlier or not even the receipt is known; basis data_recorded with time_source when he asks for the time to be read from his own recorded data.",
    attachment_remove:
      "Delete a temporary item for good, with its checks: id, expected_revision (its revision in ritual_attachments), reason. Only on the owner's word; to stop asking it, correct its end_date instead.",
    habit_event_remove: "id, expected_revision, reason.",
    target_add: "Add a weekly target (below).",
    target_log: "Log an entry against a weekly target (below), with when it was done (done_at and basis, and time_source with a data_recorded time, as a habit event's).",
    target_entry_remove: "Undo an entry: id, expected_revision, reason (below).",
    correct:
      "entity, id, patch, expected_revision (the record's current revision, from the read named in `corrections`), reason: edit a recorded value. `corrections` below names every entity it takes, with an example each.",
  },
  corrections: {
    about:
      "Each entity a correct takes: where its id and revision come from, what its patch may change, and one example. A ritual day's correct takes events as ritual_put does: a habit it newly ticks done needs its time there, and the time is saved with it.",
    rituals:
      'A ritual day; id is its date, revision from {"op":"rituals",...}. Any habit\'s field, checkins or notes. {"op":"correct","entity":"rituals","id":"YYYY-MM-DD","patch":{"HABIT_FIELD":true},"events":[{"habit":"HABIT_ID","done_at":"YYYY-MM-DDT21:40:00+11:00","basis":"user_stated"}],"expected_revision":123,"reason":"He did it","request_id":"MSG_ID:correct","source_text":"..."}',
    habits:
      'A habit; id from habits. name, doing, position, since, until (a date stops asking it from the day after, the earliest the day before the current logical date while today has no answer; null asks it again from today, the days it was stopped kept not asked), due_by, journal; never id, field or measure. {"op":"correct","entity":"habits","id":"HABIT_ID","patch":{"until":"YYYY-MM-DD"},"expected_revision":123,"reason":"He stopped it","request_id":"MSG_ID:habit","source_text":"..."}',
    habit_events:
      'One doing of a habit; id he_... from habit_events. Only done_at, basis and time_source (a time moved without its time_source keeps none). {"op":"correct","entity":"habit_events","id":"he_...","patch":{"done_at":"YYYY-MM-DDT21:00:00+11:00","basis":"user_stated"},"expected_revision":123,"reason":"He said when","request_id":"MSG_ID:event","source_text":"..."}',
    workouts:
      'A workout; id w_... from workouts. Any field but id: type, details, title, date, started_at, ended_at, basis, time_source (a time moved without its time_source keeps none). {"op":"correct","entity":"workouts","id":"w_...","patch":{"started_at":"YYYY-MM-DDT23:15:00+11:00","ended_at":"YYYY-MM-DDT01:35:00+11:00","basis":"user_stated"},"expected_revision":123,"reason":"Its time in its own fields","request_id":"MSG_ID:workout-time","source_text":"..."}',
    ritual_attachment_checks:
      'A temporary item\'s answer on a date; id is check_id from ritual_checklist or attachment_days. Only done, done_at, basis and time_source (a time moved without its time_source keeps none). {"op":"correct","entity":"ritual_attachment_checks","id":"CHECK_ID","patch":{"done":true,"done_at":"YYYY-MM-DDT07:30:00+11:00","basis":"user_stated"},"expected_revision":123,"reason":"He did it","request_id":"MSG_ID:check","source_text":"..."}',
    ritual_attachments:
      'A temporary item; id from ritual_attachments. Only text, an end_date from the day before the current logical date on (that one stops asking it today, while today has no answer), or postponing an open start_date. {"op":"correct","entity":"ritual_attachments","id":"ITEM_ID","patch":{"end_date":"YYYY-MM-DD"},"expected_revision":123,"reason":"He asked to stop it","request_id":"MSG_ID:item","source_text":"..."}',
    weekly_target_entries:
      'An entry; id wte_... from weekly_target_entries. Only amount, note, date, done_at, basis and time_source (a time moved without its time_source keeps none). {"op":"correct","entity":"weekly_target_entries","id":"wte_...","patch":{"amount":"1h"},"expected_revision":123,"reason":"He corrected it","request_id":"MSG_ID:entry","source_text":"..."}',
    weekly_targets:
      'A target; id wt_... from weekly_targets. name, noun, minimum (optional effective_week), start_date, position, active; never unit. {"op":"correct","entity":"weekly_targets","id":"wt_...","patch":{"minimum":3},"expected_revision":45,"reason":"He raised it","request_id":"MSG_ID:target","source_text":"..."}',
    reminders:
      'A reminder; id r_... from reminders. text or due_at (a snooze); its status goes through reminder_mark. {"op":"correct","entity":"reminders","id":"r_...","patch":{"due_at":"YYYY-MM-DDT08:00:00+11:00"},"expected_revision":123,"reason":"Snoozed","request_id":"MSG_ID:reminder","source_text":"..."}',
    applicability_exceptions:
      'A span a habit was not asked; id ae_... from applicability_exceptions. start_date, end_date, reason. {"op":"correct","entity":"applicability_exceptions","id":"ae_...","patch":{"end_date":"YYYY-MM-DD"},"expected_revision":123,"reason":"Home a day early","request_id":"MSG_ID:exception","source_text":"..."}',
  },
  weekly_targets: {
    about:
      "A weekly target has a name, a unit, a weekly minimum, a start_date, an active flag and a display position. Its entries each count for a logical ritual date (00:00-05:59 belongs to the day before, like daily rituals); a week runs Monday to Sunday, and each week is judged against the minimum in force for it. Progress is derived, never written.",
    units: {
      count:
        'Whole times; amount defaults to 1. Optional noun for display: noun "laps" shows "1 / 2 laps". Minimum is a whole number.',
      km: 'A distance in km: 5, 4.2 or "4.2km" (at most three decimals).',
      minutes: 'A duration, stored in whole minutes: 90, "45m", "1h30m", "1h 30m" or "1.5h". Shown as "3 h 20 min / 5 h".',
    },
    add: '{"op":"target_add","record":{"name":"Example target","unit":"minutes","minimum":"5h","start_date":"YYYY-MM-DD"},"request_id":"MSG_ID:target","source_text":"..."} (optional id, noun for count, position; active defaults to true)',
    log: '{"op":"target_log","record":{"target_id":"wt_...","date":"YYYY-MM-DD","amount":"45m","note":"optional words","logged_by":"who made the report","done_at":"YYYY-MM-DDT18:30:00+11:00","basis":"user_stated"},"request_id":"MSG_ID:target-log","source_text":"..."}',
    list: '{"op":"weekly_target_entries","from":"YYYY-MM-DD","to":"YYYY-MM-DD","target_id":"wt_..."} gives each entry\'s id and revision.',
    undo: '{"op":"target_entry_remove","id":"wte_...","expected_revision":123,"reason":"Logged twice","request_id":"MSG_ID:target-undo","source_text":"..."}',
    edit_entry:
      '{"op":"correct","entity":"weekly_target_entries","id":"wte_...","patch":{"amount":"1h"},"expected_revision":123,"reason":"...","request_id":"...","source_text":"..."} (amount, note and date can change)',
    edit_target:
      '{"op":"correct","entity":"weekly_targets","id":"wt_...","patch":{"minimum":3},"effective_week":"YYYY-MM-DD","expected_revision":45,"reason":"...","request_id":"...","source_text":"..."} (name, noun, minimum, start_date, position, active; never unit; effective_week is optional and only with minimum)',
    retire: 'correct with patch {"active":false}; {"active":true} brings it back.',
    rules:
      "The date is the logical date the entry counts for, decided from the report like ritual_put's date and disclosed in source_text; it cannot be before the target's first week or after the current logical date. A changed minimum is in force from the current week, or from effective_week (any date, read as its Monday: next Monday's date for 'starting next week'); earlier weeks keep the minimum they had. Retired targets take no new entries and show only in weeks that have their entries.",
  },
};
