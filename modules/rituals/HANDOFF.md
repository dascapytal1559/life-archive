# Operating cookbook

LOCAL.md, wherever this cookbook names it, is the installation's own private notes, beside the store at its root, never in a checkout: `~/life-archive-data/modules/rituals/LOCAL.md` for the captain's (it was `~/Projects/rituals/LOCAL.md` until 7 November 2026, when the rituals repository was retired).

Rituals is a module of the life archive (`modules/rituals/` of its checkout; README.md beside this file says what the module is, and the life archive's `docs/modules.md` how a module is laid out). This cookbook is rituals' own, brought in with its code: every request below is sent to `bin/ritualctl` here as it always was. Run logging, reads and backup commands from this folder; the store they write is in the life archive's data folder (below), never beside the code. Commands here need an authorized Mac executor; they do not provide cloud access while the Mac is unavailable. No previous chat or agent workspace is required. The logging and date rules are in AGENTS.md beside this file.

Every `bin/` command runs TypeScript directly on Node.js 24 from the life archive's `node_modules` (its root's; `npm install` there, once). The wrappers choose the Node binary in this order (`bin/node.sh`): `RITUAL_NODE` in the environment (an explicit override, used as given), then the first line of the ignored per-installation file `config/node` beside the code (the absolute path of a Node.js 24 binary), then `node` on PATH only when it is version 24 or newer. Otherwise they print `{"ok": false, "error": "Rituals needs Node.js 24 or later…"}` and exit 1 without running anything, and a wrong version named explicitly is refused the same way. Where the store is (`data/ritual.sqlite3`, its backups, exports and snapshots, and `queue/`), they are told by `RITUAL_ROOT` in the environment, else the first line of the ignored per-installation file `config/root` (an absolute path), else the code's own folder (`src/root.ts`). In a life archive that is its data folder's `modules/rituals/`, where rituals' tabs read the store. Write both once per installation, so logging never depends on the caller's PATH or working folder:

```sh
mkdir -p config
printf '%s\n' /absolute/path/to/node > config/node       # a Node.js 24 binary, e.g. what `command -v node` prints where `node --version` is v24
printf '%s\n' ~/life-archive-data/modules/rituals > config/root   # the life archive's data folder's modules/rituals/
bin/ritualctl --queue-status                              # proves the resolution works
```

## First run (new installation only)

```sh
bin/ritualctl --init          # creates an empty data/ritual.sqlite3 under the store's root; refuses if one exists
bin/ritualctl <<'JSON'
{"op":"status"}
JSON
```

Never use `--init` to "fix" an installation whose database is missing: that is a recovery situation (see Backup, export and restore).

## Start a turn

```sh
cd /path/to/life-archive/modules/rituals
bin/ritual-agent status
bin/ritualctl --queue-status
bin/ritualctl <<'JSON'
{"op":"status"}
JSON
```

Then the current records relevant to the request. Normal logging requires no edit claim or commit. For a migration of the store (`--migrate`) use `bin/ritual-agent claim YOUR_UNIQUE_TASK_ID 'specific scope'` first; release that same ID after. A claim prevents cooperating agents taking the same edit role; it does not block ordinary CLI writes or uncooperative editors. Coordinate and hold reports for migrations. Never forcibly remove an active claim. Code changes land through the life archive's own flow, not here (see Code changes).

## Reads

Send one JSON object on stdin to bin/ritualctl:

```json
{"op":"habits"}
{"op":"rituals","from":"2026-10-01","to":"2026-10-03"}
{"op":"history","entity":"rituals","id":"2026-10-03"}
{"op":"ritual_status","from":"2026-09-01","to":"2026-10-03"}
{"op":"ritual_checklist","ritual":"evening","date":"2026-10-03"}
{"op":"ritual_attachments","ritual":"evening"}
{"op":"attachment_days","from":"2026-10-01","to":"2026-10-07"}
{"op":"attachment_days","from":"2026-10-01","to":"2026-10-07","ritual":"morning"}
{"op":"applicability_exceptions"}
{"op":"workouts","from":"2026-09-01","to":"2026-09-30","group_by":"week"}
{"op":"workouts","from":"2026-09-01","to":"2026-09-30","group_by":"month"}
{"op":"reminders","mode":"review"}
{"op":"reminders","mode":"due","as_of":"2026-10-05T08:00:00+11:00"}
{"op":"habit_events","from":"2026-10-01","to":"2026-10-31"}
{"op":"habit_events","from":"2026-10-01","to":"2026-10-31","habit":"fruit"}
{"op":"history","entity":"habit_events","id":"he_0123456789abcdef01234567"}
{"op":"weekly_targets"}
{"op":"weekly_target_entries","from":"2026-10-01","to":"2026-10-31"}
{"op":"weekly_target_entries","from":"2026-10-01","to":"2026-10-31","target_id":"wt_0123456789abcdef01234567"}
{"op":"weekly_progress"}
{"op":"weekly_progress","weeks":12,"as_of":"2026-10-19T01:00:00+11:00"}
```

`bin/ritualctl --help` prints every request by name with the weekly-target templates (JSON, like every answer).

Use actual requested dates/as_of; omit as_of for current-time behavior. Rituals/workouts/reminders/habit_events records return entity revision for corrections. `habit_events` lists each logical date's events with known times first (by time), then unknown ones; `habit` is optional (any habit's id from `habits`). `weekly_targets` lists every target with its revision (active first, then by position); `weekly_target_entries` lists entries by logical date with revisions; `weekly_progress` is the progress described under "Weekly targets" below. `attachment_days` lists every temporary item of every ritual (or of one `ritual`) on each date from `from` to `to` that it applied, by date then ritual: the same rows as a checklist's `attachments`, with `status`, `done_at`, `basis`, `check_id` and `revision`. Review includes stashed/outstanding reminders; due returns timed pending items whose time arrived. Neither sends a message or changes state. Status derives the 06:00 next-day closure in the store's time zone (README.md), including DST; raw null remains unchanged. The derived range is bounded to observed coverage. source/id retrieves original evidence privately.

## Read-only view for other local programs

`bin/ritual-view` takes no arguments (any argument is refused) and prints one JSON envelope for another program on this machine to show the rituals without touching the store:

```json
{"format":11,"habits":[...],"daily":{...},"events":[...],"weekly_targets":{...},"attachments":{...}}
```

- `format`: the envelope version, currently 12. Any change to the envelope's shape, including a change to the `daily` or `weekly_targets` projections inside it, bumps `format` in `src/view.ts` (`VIEW_FORMAT`) in the same commit, so a consumer can refuse a shape it does not know.
- `habits`: the daily ritual's habits in their order on the page, each `{"id","field","name","doing","measure","since","until","due_by","journal","position"}` (format 9; "The habit list" below).
- `daily`: exactly the body of the dashboard's `/api/dashboard` (`readDashboardData`): `generated_at`, `updated_display`, `timezone`, `count`, `rates` (each habit's, by its id), `workout_rate` (the share of closed days with a workout) and `rows`, with the 06:00 cutoff, applicability and check-in basis already derived.
- `events`: every habit event, as `{"id","date","habit","done_at","basis","time_source","received_at"}`: `date` is the logical ritual date, `habit` the habit's id (a key of a daily row's `cells`), `done_at` the instant in the store's time zone with its offset (`2026-10-16T21:00:00+11:00`) or null when unknown, `basis` `user_stated`, `message_received`, `data_recorded` or `unknown` (see "Habit times" below), `time_source` where a `data_recorded` time was read, else null (format 12), and `received_at` when he told it, in the same form, or null for an event from before the store kept it (format 10). Sorted by date, then known times in order, then unknown ones. No source text, audit or revisions. A store not yet migrated to version 7 gives `[]`, because no event exists before the migration; one not yet at version 8 gives `weekly_targets` with no weeks.
- `weekly_targets`: each weekly target's progress for the current week and the seven before it, newest week first (the same as `{"op":"weekly_progress"}`, stamped like the other parts):
  - top level: `generated_at`, `updated_display`, `timezone`, `active_date` (the current logical ritual date, 06:00 cutoff applied), `current_week` (its Monday) and `weeks`.
  - each week: `week_start` (Monday) and `week_end` (Sunday) of logical dates, `display` ("Oct 26 – Nov 1") and `full` ("Week of Monday 26 October – Sunday 1 November 2026"), `current` (true only for the week holding `active_date`, which is still open, so not met there means not yet), `met` (how many of its targets are met) and `targets`. A week with no target to show is left out, so a store without targets gives `weeks: []`.
  - each target, in display order (`position`, then name): `id`, `name`, `unit` (`count`, `km` or `minutes`), `noun` (a count's display noun or null), `minimum` (the one in force that week), `active`, `position`, `total`, `remaining` (what is still needed, 0 once met), `met` (total ≥ minimum), `fraction` (total / minimum, at most 1, for a bar), and display text: `total_text`, `minimum_text`, `remaining_text` and `progress_text` ("1 / 2 laps", "3.5 / 5 km", "3 h 20 min / 5 h"). Amounts are in the unit: a count's times, km, or whole minutes. A target shows from the week of its `start_date`; a retired one (`active` false) only in weeks that have its entries.
  - each entry, by date: `id`, `date` (the logical date it counts for), `display_date` ("Wed 28"), `amount`, `amount_text` ("1 h 30 min"), `note` (or null) and `logged_by` (who made the report). No source text, audit or revisions.
- `attachments`: every ritual's temporary items with their marks day by day, computed at the same instant as the other parts:
  - top level: `active_date` (the current logical ritual date, 06:00 cutoff applied) and `items`, by ritual, then start date. An item shows from the first day it applies, so one that has not started yet is left out; a finished one stays, with `active` false, because its days are history.
  - each item: `id`, `ritual` (`morning`, `noon`, `evening` or any other identity), `text`, `role` (`required_check` or `reminder_only`), `start_date`, `end_date` (null when ongoing), `weekday` (ISO 1–7 or null), `active` (its end date has not passed) and `days`.
  - each day, newest first, every logical date the item applied up to `active_date`: `date`, `display_date` and `full_date` (as in a daily row, because `daily.rows` stops at the last day with a report, so a morning's tick can come before its date has a row there), `status` (`done`, `not_done`, `unreported` or `reminder_only`), `text` (the mark: ✓ × · or empty), `label` (the same in words), and for a tick `done_at` (in the store's time zone with its offset, or null) and `basis` (`user_stated`, `message_received` or `unknown`); both are null on any other day. An old unanswered check stays `unreported`, never `not_done`: a closed day's silence is not an answer. No check ids, revisions, source text or audit. A store not yet migrated to version 4 gives no items; one not yet at version 11 gives its ticks `basis` `unknown`.
- `daily` and `weekly_targets` are computed at the same instant, so their `generated_at` match. Each part is its own read transaction, like the API routes.
- Format 2 only added `events`; `daily` and `weekly` are exactly what format 1 carried. A consumer written for format 1 moves to 2 by accepting `format` 2 and the `events` array (or ignoring it).
- Format 3 only added `weekly_targets`; everything else is exactly what format 2 carried. A consumer written for format 2 moves to 3 by accepting `format` 3 and reading `weekly_targets` (or ignoring it). The dashboard's `/api/targets` is the same progress without each entry's `note` and `logged_by`, plus each target's `entries_text` for the page.
- Format 4 only removed `weekly`, the weekly review answers (the store no longer keeps them, see schema version 9); everything else is exactly what format 3 carried. A consumer written for format 3 moves to 4 by accepting `format` 4 without `weekly`.
- Format 5 only added `attachments`; everything else is exactly what format 4 carried. A consumer written for format 4 moves to 5 by accepting `format` 5 and reading `attachments` (or ignoring it). A consumer that refuses a format it does not know must accept 5 before this one lands, because every `bin/` command runs the sources directly: the new format is live the moment they change.
- Format 6 only added `basis` to each cell of `daily`'s rows (`exception`, `source_report`, `explicit_report`, `missing_after_close` or `open_day`, so a `not_done` nobody answered can be told from a reported one); everything else is exactly what format 5 carried. A consumer written for format 5 moves to 6 by accepting `format` 6 and reading `basis` (or ignoring it). A consumer that refuses a format it does not know must accept 6 before this one lands.
- Format 7 only added a habit due by midnight: a key of every row's `cells` and of `rates`, a `habit` of `events`, a cell `basis` `not_started` (a day before the habit joined the ritual, `not_applicable`), and on each of its cells of a day it was asked a `deadline` (`at`, when it was due with its offset; `on_time`, true when its first known time is before `at`, false when at or after it, when it is `not_done`, answered or closed without a tick, or when the day is still open with no answer and `at` has passed, and null when not judged: a tick with no time, or the day still open before `at`; `done_at`, that first known time or null; `time_basis`, how it is known, `unknown` for a tick with no time, null when not done). Since format 9 any habit with a `due_by` time has it. Everything else is exactly what format 6 carried.
- Format 8 only added each workout's time to `daily`'s rows: every item of a row's `workouts.items` has `started_at` and `ended_at` (in the store's time zone with its offset, or null when not known) and `basis` (`user_stated`, `message_received` or `unknown`; a workout logged before schema version 13 reads `unknown` until a correction gives its time). Everything else is exactly what format 7 carried. A consumer written for format 7 moves to 8 by accepting `format` 8 and the three fields (or ignoring them).
- Format 9 added `habits`, the daily ritual's habits as a list each person sets (schema version 14), and a cell `basis` `ended` (a day after a habit was stopped, `not_applicable`). The cells, rates and events are keyed by each habit's id, as before. A consumer written for format 8 moves to 9 by accepting `format` 9 and reading `habits` (or ignoring it).
- Format 10 only added `received_at`, when he told it (see "Habit times"), to each event and to each item of a daily row's `workouts.items`, in the store's time zone with its offset, or null for one from before the store kept it. A consumer written for format 9 moves to 10 by accepting `format` 10 and reading `received_at` (or ignoring it).
- Format 11 only moved the workout days' rate out of `daily.rates` (its key `workout` there) to `daily.workout_rate`, so `rates` holds each habit's alone and a habit kept under the id `workout` (one added before the name was reserved) has its own rate there. Everything else is exactly what format 10 carried. A consumer written for format 10 moves to 11 by accepting `format` 11 and reading `daily.workout_rate` where it read `daily.rates.workout`.
- Format 12 only added a time read from his own recorded data (3 December 2026): a `basis` (of an event, a workout item, a temporary item's day, and a deadline's `time_basis`) may be `data_recorded`, and each event and each item of a daily row's `workouts.items` has `time_source`, where such a time was read (which data and which record), null for any other. Everything else is exactly what format 11 carried. A consumer written for format 11 moves to 12 by accepting `format` 12 and the new basis, and reading `time_source` (or ignoring it).

It reads only through the dashboard's `mode=ro` client: it never opens the store read-write, never changes its file mode and never regenerates `data/views/`, so it works on a read-only (0400) copy and leaves the store and snapshots untouched. A missing store is an error (`{"ok":false,"error":...}`, exit 1), never a new empty one. Consumers read through this command and never open `ritual.sqlite3`, copy records or reimplement the date rules themselves.

## Writes: templates, not real reports

Replace every example value with an established user report before production use. Every action needs stable request_id and source_text containing verbatim words, original message ID, receipt instant, occurrence qualification and disclosed date inference. Omitted fields remain intact. An ordinary completion report does not establish check-in; authorized journal defaults use the dedicated option below.

### The habit list

The daily ritual's habits are a list each person sets, kept as data in their own store (schema version 14, `src/habits.ts`), never in code: a new store from `--init` has none. Add a habit only on the owner's word ("keep a habit: ..."). Each has an `id` (fixed once made, made from its name unless given: "Cold shower" is `cold_shower`), a `field` (its key in a day's patch and record: its id, unless the store was moved from columns named otherwise, so `habit_add` refuses a `field` other than its id), a `name` (its row's), a `doing` (one doing of it, as the calendar says it; its name when null), a `measure` (`tick`, or `seconds` held), `since` (the first logical date it is asked; null for from the start; a new habit's default is today's logical date, so no earlier day becomes a miss), `until` (the last date it is asked, once stopped; null while asked), `due_by` (a clock time, "A habit's due-by time" below, or null), `journal` (a journal entry is a doing of it, "Journal timestamp as a default check-in"; at most one habit) and `position` (its place on the page). An id or field is lower-case letters, digits and `_`, starting with a letter, and a new habit's never one of the names a day or the dashboard keeps beside the habits (`date`, `checkins`, `notes`, `revision`, `activities`, `workout_count`, `has_ritual`, `workout`): a name that would make one gets `h_` before it ("Workout" is `h_workout`). A habit made before the last four were kept aside keeps its id and field, and is still changed, stopped and moved by them. Read them with `{"op":"habits"}` (each with its revision).

```json
{"op":"habit_add","record":{"name":"Glass of water","measure":"tick"},"request_id":"ORIGINAL_SETUP_ID:habit","source_text":"Exact words asking to keep the habit, source ID and receipt."}
{"op":"habit_add","record":{"id":"lights_out","name":"Lights out","measure":"tick","due_by":"00:00","since":"2027-02-01"},"request_id":"ORIGINAL_SETUP_ID:habit:2","source_text":"..."}
```

Change one with `correct` (entity `habits`): its name, doing, position, due-by time or journal mark; `until` stops asking it from the day after (its days so far stay, with their answers; a day after it reads `not_applicable`, basis `ended`, and takes no answer), so a new `until` is the day before today's logical date or later, never an earlier one (the day before stops asking it today, and is refused once today has its answer), and `until: null` (or a later `until`) asks it again from today, the finished days it was stopped kept not asked by an applicability exception the change adds, so they never turn into misses; `since` can move, but never past a recorded answer or time. Its `id`, `field` and `measure` are fixed, because its answers are kept by them: stop it and add a new one. `habit_remove` (id, expected_revision, reason) deletes a habit for good only when nothing is recorded of it (no answer, time or exception): a habit added by mistake. Every change is audited (`history`, entity `habits`). An import bundle may bring the habits its days answer (`habits`, as `habit_add` takes them): each the store has not is added, checked as `habit_add` checks it, and one it has (by its id, or the id its name makes) must agree with it on every key the bundle gives.

### Temporary items attached to a ritual

Use an explicit ritual identity (`evening` names the existing daily core ritual), logical date and inclusive configured start/end. Other identities can carry their own attached items without using evening core/check-ins. End null means ongoing only when explicitly requested. Role `required_check` needs a dated explicit answer; `reminder_only` belongs in the ritual/review message but has no tick. There is no permanent dashboard column or effect on core completion percentages.

Optional `weekday` restricts the attachment to one ISO weekday (Monday 1 through Sunday 7); omitted/null retains the existing daily date-range behavior. A Sunday weekly check uses `ritual:"evening", weekday:7`, its authorized start date and end null when no end was given. It appears only on applicable logical Sundays, including an after-midnight continuation of that Sunday. Each answer uses that Sunday's logical date; the reviewed week is the Monday-to-Sunday week ending there. Never infer an answer from food/activity mentions. Recurrence changes require a new definition so prior scope/answers are not rewritten.

Fictional setup and answer (replace with the authorized scope and actual report):

```json
{"op":"attachment_add","record":{"id":"fictional-temporary-check","ritual":"evening","text":"Fictional temporary check","start_date":"2027-02-01","end_date":"2027-02-07","role":"required_check"},"request_id":"ORIGINAL_SETUP_ID:attachment","source_text":"Exact authorized setup, source ID and qualified receipt; no answer inferred."}
{"op":"attachment_check","attachment_id":"fictional-temporary-check","date":"2027-02-03","done":true,"done_at":null,"basis":"unknown","request_id":"ORIGINAL_REPORT_ID:attachment:2027-02-03","source_text":"Exact answer, source ID, original receipt and disclosed logical date; actual occurrence unknown."}
```

`done` is true/false/null; absence/null remains unreported even after expiry. It never becomes a check-in or another habit. Same request ID/payload replays safely; changed payload with the same ID fails. A later changed nonnull answer uses `correct`, entity `ritual_attachment_checks`, id `check_id` from the checklist, current attachment-check revision, reason and fresh source/action ID. Only `done`, `done_at` and `basis` can change; preserve identity/date and history. Taking a tick back clears its time, which its audit keeps. Do not infer earlier dates from a latest answer.

A tick carries its time by the rules of "Habit times" below, with no separate event: `done_at` and `basis` sit on the check itself. An `attachment_check` or `correct` that newly ticks `done:true` is refused unless the request says when (`user_stated`, a stated or clearly implied time; `message_received`, the message's receipt when his words state none; `data_recorded` with its `time_source`, read from his own recorded data when he asks), or, only when his words put it earlier than his message without saying when or no receipt is known, says it has none with `"done_at":null,"basis":"unknown"`, and the refusal says how. `done_at` must fall inside the logical date and must not be in the future. A `false` or null answer has no time. Restating a tick keeps its time; a different time is a `correct`, as is giving a time to an `unknown` tick or to one made before schema version 11, which read as `unknown`. A morning review stated at 05:30 belongs to the previous logical date under the 06:00 rule, so it is refused on the new date. Requests already acknowledged still replay by their request ID; one prepared and queued before this rule and never sent is refused on replay, which stops, so add the time and send it again with a new request ID.

A ritual other than `evening` has no habits of its own: its checklist is only its attachments, and `full_completion.complete` is true once they are ticked. A daily morning check uses `ritual:"morning"`, end null when it was asked for every day, and is read with `{"op":"ritual_checklist","ritual":"morning","date":"YYYY-MM-DD"}`. Fictional setup and a tick with its stated time:

```json
{"op":"attachment_add","record":{"id":"fictional-morning-check","ritual":"morning","text":"Fictional morning check","start_date":"2027-02-01","end_date":null,"role":"required_check"},"request_id":"ORIGINAL_SETUP_ID:morning","source_text":"Exact authorized setup, source ID and qualified receipt; no answer inferred."}
{"op":"attachment_check","attachment_id":"fictional-morning-check","date":"2027-02-03","done":true,"done_at":"2027-02-03T07:30:00+11:00","basis":"user_stated","request_id":"ORIGINAL_REPORT_ID:morning:2027-02-03","source_text":"Exact words, source ID, Received at OFFSET_BEARING_INSTANT; 7:30 resolved to local time on ritual date 2027-02-03."}
```

The store records the tick and when; it does not judge whether that was early enough, and it schedules nothing. A morning prompt belongs to the assistant that relays the owner's messages.

Definitions are audited and can use guarded `correct` for text, an end-date adjustment from the day before the current logical ritual date on, or an explicit postponement of an unanswered open/future start. A start can only move later when its existing start is not before the current logical ritual date, and it must not exclude any recorded check (including null answers). Preserve the same ID and original setup/correction history; this removes current applicability without creating an answer. Earlier starts and closed historical scope cannot change. Ritual identity/role/weekday cannot rewrite scope; create a new definition for a new phase. End-date corrections cannot remove historical applicability, reactivate an expired scope or exclude recorded answers: the earliest end is the day before the current logical ritual date, which stops asking it today while today has no answer. A stop made today can be taken back the same day while today has no answer; an item that ended on the day before as planned stays ended. Expiry never extends itself. Do not extend/recreate a finished contract without a new explicit request.

To stop asking an item, end it (above): its past days stay. Deleting one for good is a separate request, made only when the owner asks for the item to be deleted: `attachment_remove` takes the item and every check of it out of the store, so it no longer shows on any day. Its audit keeps it: the removal's row (`history`, entity `ritual_attachments`) holds the definition and its checks as they were, and the checks' own audit rows stay. Fictional request, after reading the item's revision with `ritual_attachments`:

```json
{"op":"attachment_remove","id":"fictional-temporary-check","expected_revision":123,"reason":"Owner asked to delete the ended item","request_id":"ORIGINAL_MESSAGE_ID:attachment-remove","source_text":"Exact words, source ID and receipt."}
```

Always query `ritual_checklist` before a ritual invitation or completion reply. Its `attachments` contain applicable required checks and reminder-only items, with response requirements, exact state and check revision. Use `full_completion.complete` for the whole ritual; `remaining_core` and `remaining_attached` explain partial completion. `ritual_status` adds the same attachment/full-completion fields to each returned logical day and active period, leaving core `completion`/`by_habit` unchanged. Raw `rituals` records and core dashboard percentages alone do not establish full ritual completion.

Queries use the supplied logical date rather than wall-clock expiry: a late historical answer is accepted inside that contract's range, and an old unanswered check remains readable after the contract ends. Outside the range the attachment is absent. This does not authorize fresh expired nudges; parent owns scheduling and delivery. A query/invitation is not a report.

The existing `--enqueue`, `--replay` and unavailable-Mac contract apply to both attachment writes. Preserve exact prepared payload/ID, original receipt and logical date; replay stops on conflicts. Queue setup before its dependent answer. Don't claim a database save while merely queued, create an empty replacement store, or infer delivery from a query.

Partial habit report (ticking a habit needs its `events` entry too, see "Habit times"; a habit measured in seconds too, reported as its seconds with its event). The examples name made-up habits (water, fruit, yoga, wall_sit in seconds, diary, lights_out): use the ids and fields `{"op":"habits"}` lists.
```json
{"op":"ritual_put","date":"2026-10-03","patch":{"diary":true},"events":[{"habit":"diary","done_at":null,"basis":"unknown"}],"request_id":"ORIGINAL_MESSAGE_ID:ritual","source_text":"Verbatim words. Source ID ORIGINAL_MESSAGE_ID. Received at OFFSET_BEARING_INSTANT. Assigned ritual date from stated/contextual intent; actual completion time unknown."}
```

Explicit check-in with only receipt instant available:
```json
{"op":"ritual_put","date":"2026-10-03","patch":{"checkins":["2026-10-03T12:00:00Z"]},"request_id":"ORIGINAL_MESSAGE_ID:checkin","source_text":"Checking in [replace with exact words]. Source ID ORIGINAL_MESSAGE_ID. Received at 2026-10-03T12:00:00Z. This is message receipt time; exact physical check-in instant unknown. Ritual date 2026-10-03 [replace with established interpretation]."}
```

Patch fields: checkins array of offset-bearing instants; each habit's field (from `habits`) true/false/null for a tick, a nonnegative whole number of seconds/null for a habit measured in seconds, and only on a logical date the habit is asked (from its `since`, through its `until`); notes text/null. checkins merges without discarding existing timestamps. A changed existing nonnull habit requires correction, not another put.

### Habit times (events)

The daily tick stays what the dashboard shows. Underneath it, each reported doing of a habit can be a habit event: its logical date, habit (its id), `done_at` and `basis`. Add them as top-level `events` on the same `ritual_put` that reports the habit. This is required, so a time is never left out by accident: a `ritual_put` or a ritual day's `correct` whose patch newly ticks any habit done (a tick true, or a habit measured in seconds above 0: the seconds say how long it was held, not when) is refused unless the request carries that habit's event, and the refusal says how. Give the time, or say it is unknown with an explicit `{"habit":"…","done_at":null,"basis":"unknown"}`. Restating a habit the day already has ticked needs none, nor does a `false` or 0 seconds. A `correct` of a ritual day takes `events` exactly as `ritual_put` does and saves them with the tick in the same transaction; `events` on a correct of any other entity is refused, never dropped. A tick recorded before this rule may have no event: give it one as below. Requests already acknowledged still replay by their request ID as they were saved; one prepared and queued before this rule and never sent is refused on replay, which stops, so add the event and send it again with a new request ID.

- `user_stated`: the user said or clearly implied when ("had a glass of water at 9"; "just had fruit" is the message's receipt, the instant source_text gives as `Received at …`). Resolve it to an offset-bearing instant in the store's time zone, on the logical date, and disclose that resolution in source_text.
- `message_received`: the words state no time ("had fruit", "did my stretches"), so the doing is placed when he told it: `done_at` is the message's receipt, the same instant source_text gives as `Received at …`; the store refuses anything else.
- `data_recorded`: he asks for the time to be read from his own recorded data, not said and not when he told it ("log my ride from my location pins"): `done_at` is the time read there, and `time_source` names the data and the record it was read from, the record by the id its tool gives it ("location history: recorder trip trip-from-<visit id>, 18:05 to 18:50": a ride's trip as the archive's `location_history_range` answers it, not the two visits it lies between), so whoever shows the time can say where it came from and find the record again. Only such a time has a `time_source`, and the store refuses one without it; a `correct` that moves the time without a `time_source` leaves none, so a time still read from his data names where again. The store widens each of the four tables that keep a time to take it as it opens (`src/recordedTime.ts`): every row and its basis kept, so it needs no reviewed migration or version.
- `unknown`: his words put it earlier than his message without saying when ("did yoga this morning", "did yoga yesterday"), or not even the message's receipt is known (an import with no time); `done_at` is null (or omitted), and it stays on its day with no time. Never fill it with a scheduled ping's, an invitation's, a processing or a write time.

Every event, workout, temporary item's check and weekly target entry also keeps when it was told, `received_at`, beside its own time (the captain: "The event time might be the same as message time, but message time gets stored anyway"): the receipt source_text gives as `Received at …` (the latest, when it names several), else when the store wrote it. The store sets it when the record is made and a correction keeps it; a request cannot set it, and a correct that puts back a change's events (`restores`, below) gives each the `received_at` the store's own audit kept of it. Records from before 18 November 2026 have none. The store adds the column to each of those four tables as it opens: it moves no data, so it needs no reviewed migration or version.

From 18 November 2026 until its fix was running, the store kept a `message_received` time as no time (`done_at` null, basis `unknown`, the receipt only its `received_at`), and the guide said to send a report with no stated time as `unknown`. `bin/ritualctl --repair-receipt-times` lists each record saved so (a habit event, workout, item check or weekly target entry of a ritual date from 18 November 2026 through `--through <date>`, the day it runs unless given, a record of any other day never listed: basis `unknown`, no time, a `received_at` that is one of the `Received at …` receipts named by the change that made it (its report, or a `correct` that created it), and no later correction of its time), with the receipt it would get and its report's source_text, so a record whose words put it earlier than its message (which stays untimed) can be left out with `--skip <id>`; `bin/ritualctl --repair-receipt-times --apply` takes a backup of the store, checks it, and gives each that receipt as its time (`message_received`; a workout's `ended_at`) through `correct`, one audited change each, its `received_at` and everything else left as it is. It prints the window it used. A record a `correct` changed after it was made (corrected to no time, or a check ticked done by a correction) is listed under `needs_review` with that correction's source_text, never repaired by it: his word or the loss, for whoever runs it to judge, and a `correct` by hand places one that was the loss. One whose receipt is outside its ritual day is left as it is. End the window on the day the fix was running from: after it, a record of that shape is one his words put earlier.

`done_at` must fall inside its logical date (06:00 that day to 06:00 the next, in the store's time zone, so after-midnight continuations up to 05:59 fit the evening before, and anything from 06:00 belongs to the new day) and must not be in the future. Where the life archive has settled a day's close at that morning's sleep (README.md's "When a morning's sleep moves a day's close"), the date runs from the previous day's close to its own instead; while the next morning's sleep is not yet in, a doing on it is taken up to 12:00 the next day. An event sets the habit's tick (true) in the same transaction, so the patch may leave the habit out; a day already recorded as not done for that habit needs `correct` first. A habit measured in seconds keeps its seconds on the day: its event needs the seconds reported (in the same patch or earlier), because a bare completion has no duration. Several events per habit per day are fine (two pieces of fruit at different times are two events). A restatement of an already-recorded doing is not a new event. An applicability exception refuses an event just as it refuses the tick.

Fictional report with a stated time, a "just now" and one with no time stated (placed at the message's receipt):
```json
{"op":"ritual_put","date":"2026-10-03","patch":{"yoga":true},"events":[{"habit":"water","done_at":"2026-10-03T21:00:00+10:00","basis":"user_stated"},{"habit":"fruit","done_at":"2026-10-03T21:40:00+10:00","basis":"user_stated"},{"habit":"yoga","done_at":"2026-10-03T21:40:00+10:00","basis":"message_received"}],"request_id":"ORIGINAL_MESSAGE_ID:ritual","source_text":"Water at 9, just had fruit, did yoga [replace with exact words]. Source ID ORIGINAL_MESSAGE_ID. Received at 2026-10-03T21:40:00+10:00. Water at 9 resolved to 21:00 on ritual date 2026-10-03; just had fruit: this message's receipt; yoga time not stated, so this message's receipt."}
```

The acknowledgement adds `events`: each event's `id` (`he_…`, derived from the request ID and its position, so a retry names the same events) and `revision`. Each event is its own audited record (`history` with entity `habit_events`), carrying the report's source_text. Same request ID and payload replays; a changed payload with the same ID is refused, as for every write.

A past day's time stated later (migrated history has ticks and no times): a fresh report on that logical date with its own request ID, `patch:{}` and the event; the tick it sets is already there and stays.
```json
{"op":"ritual_put","date":"2026-09-30","patch":{},"events":[{"habit":"fruit","done_at":"2026-09-30T19:00:00+10:00","basis":"user_stated"}],"request_id":"LATER_MESSAGE_ID:ritual:2026-09-30","source_text":"Exact later words giving the time. Source ID LATER_MESSAGE_ID. Received at OFFSET_BEARING_INSTANT. Time applies to ritual date 2026-09-30 as the user stated."}
```
If that day already has an unknown-time event for the doing, give it the time with `correct` instead (only `done_at` and `basis` can change; the habit and date are its identity):
```json
{"op":"correct","entity":"habit_events","id":"he_0123456789abcdef01234567","patch":{"done_at":"2026-09-30T19:00:00+10:00","basis":"user_stated"},"expected_revision":123,"reason":"User later said when","request_id":"LATER_MESSAGE_ID:event","source_text":"Exact words, source ID and receipt; how the time was resolved."}
```
A mistaken event (a restatement saved as a second dose, say) is removed with the same guard; its audit keeps what it was:
```json
{"op":"habit_event_remove","id":"he_0123456789abcdef01234567","expected_revision":123,"reason":"Duplicate of an earlier report","request_id":"NEW_MESSAGE_ID:event-remove","source_text":"Exact words, source ID and receipt."}
```
A tick cannot be taken back while that day's events of the habit remain: remove them first, then `correct` the ritual. Removing the last event leaves the tick, which may rest on a report without a time. Offline queueing and replay work as for every write.

### A habit's due-by time

A habit with a `due_by` clock time ("The habit list" below) is judged against it on the dashboard (`src/deadlines.ts`): the time is within its logical day, 06:00 to 06:00, so "22:00" is that evening and "00:00" the midnight after its date. Done before it is on time (green), at or after it late (red, still done for completion, since the day closes at 06:00), a closed day without it red, the open day without it red too once the time has passed (before then it is still going), and a tick with no time is done without a verdict. The store records only the tick and when: log the time given ("lights out at 11:40": `user_stated`, 23:40 on the logical date; "lights out now": `message_received`). A doing after midnight still belongs to the evening before, until 06:00, and is done: log it `true` with its time, and the dashboard shows it late. Never log it `false` for being late; `false` means it was not done that evening, and a not-done habit has no row on the calendar.

```json
{"op":"ritual_put","date":"2027-02-03","patch":{},"events":[{"habit":"lights_out","done_at":"2027-02-03T23:40:00+11:00","basis":"user_stated"}],"request_id":"ORIGINAL_MESSAGE_ID:lights-out","source_text":"Exact words [replace]. Source ID ORIGINAL_MESSAGE_ID. Received at OFFSET_BEARING_INSTANT. 11:40 resolved to 23:40 on ritual date 2027-02-03."}
```

### Journal timestamp as a default check-in

Read LOCAL.md before using this opt-in feature: it defines whether journal-default check-in is authorized, its effective time and any specifically authorized historical exception. A bare tick of the journal habit, file creation, import, scheduled ping or photo is not a journal entry timestamp. Never backfill past entries merely because this option exists.

For an eligible first journal report, add top-level `journal_entry_at` to the original idempotent `ritual_put` request. Supply the offset-bearing timestamp from the original journal report/source; when it is a message receipt, label it explicitly in source_text and retain the original words, source ID and date interpretation. Exact physical arrival or completion remains unknown unless separately established. Keep the logical ritual date separate from that instant, including after-midnight continuations and DST. Never substitute current processing/write time or filesystem timestamps.

Fictional combined journal completion/default example (replace all values):
```json
{"op":"ritual_put","date":"2026-10-08","patch":{"diary":true},"journal_entry_at":"2026-10-09T01:15:00+11:00","request_id":"ORIGINAL_JOURNAL_MESSAGE_ID:ritual","source_text":"Exact original journal words. Original source ID ORIGINAL_JOURNAL_MESSAGE_ID. Received at 2026-10-09T01:15:00+11:00. Authorized first-journal default check-in uses this original message receipt; actual physical arrival/completion instant unknown. Logical ritual date 2026-10-08 is the disclosed prior-evening interpretation."}
```

The store validates the instant and applies it only when checkins is empty after merging any explicit checkins patch, within the same write transaction. In the same transaction it also records that instant as the day's event of the journal habit (the one `habits` marks `journal`; none, no event) ("Habit times"), unless the request carries its own event of that habit or the day already has one: `message_received` when source_text names the same instant as "Received at …", otherwise `user_stated`. It does so only when that habit is done after the request (a tick in the patch, or earlier), because the instant alone never marks it complete; an instant outside its logical date is refused, as for any event. Existing check-ins therefore win, and retries or later journal reports cannot shift the first default. The journal option can accompany `patch:{}` when only a default is being recorded; it does not itself mark the habit complete or change other habits. For later continuations, preserve the source and append the journal; omit this option and avoid a new database write unless there is a separate reported change. An explicitly corrected check-in remains intact.

In a life archive the journal habit is ticked this way by the archive itself as each day's journal is filed (the module's README, "The journal habit"): the first evening entry's `journal-source-v1` record supplies the instant (`data_recorded`, its `time_source` naming the source and its start), under the request ID `archive-journal-tick-<source id>:ritual` (`:ritual-2` and on when a corrected sleep gives the day back an entry whose tick was taken back). When a corrected sleep makes that entry the next day's morning note, the archive takes back the tick and the default check-in it gave, through `correct`; a check-in given any other way stays. An assistant that files a journal there checks that the tick was made rather than writing it, and writes it only where the archive could not (the server's log says why).

Use stable original source/action IDs and preserve exact prepared payloads in the offline queue. On reconnect replay in source order; do not create a new ID or recompute a timestamp for a lost acknowledgement. Do not add this option to previously acknowledged or queued requests with the same ID: changed payloads are rejected. A separately authorized retrospective application needs a fresh authorization/action ID linking the original journal evidence. Changing an existing recorded check-in still uses `correct` with current expected_revision, fresh source and reason; defaulting is not an override.

Correction after reading current entity revision (replace 123):
```json
{"op":"correct","entity":"rituals","id":"2026-10-03","patch":{"diary":false},"expected_revision":123,"reason":"User corrected the original report","request_id":"NEW_CORRECTION_MESSAGE_ID:ritual","source_text":"Exact correction words, ID and receipt time; original intent/date qualification."}
```

On stale revision, read/reconcile the original correction intent before preparing a new guarded action. Don't remove the guard or reuse an ID with changed content. Identity fields cannot change; date reassignment needs an explicit supported multi-record plan, preserving original evidence.

#### What `correct` takes

`entity` is one of these, each with its `id` and its current revision read as named (`bin/ritualctl --help` and `rituals_help` print the same list as `corrections`, which a test holds to the store's entities). Fictional examples; replace every value.

- `rituals`: a ritual day, `id` its date, revision from `rituals`. Any habit's field, `checkins` or `notes`; a habit newly ticked done takes its `events` (above), unless the correct puts back what the day had before one of its changes (an undo): `restores` names that change's revision (`history`, entity `rituals`), every value of the patch must be the one it had before that change, and a habit it ticks again needs no event, as it is no new report. The `events` such a correct sends are the doings that change removed, put back as first recorded: each keeps its `done_at` and `basis` as given (a `message_received` one too, its receipt in source_text), and has only `habit`, `done_at` and `basis`: the store gives it the `received_at` its audit kept of the doing of that habit, time and basis removed from the day before that change, or null for one from before the store kept it, or when no doing so removed matches.
  `{"op":"correct","entity":"rituals","id":"2027-02-03","patch":{"lights_out":true},"events":[{"habit":"lights_out","done_at":"2027-02-04T00:40:00+11:00","basis":"user_stated"}],"expected_revision":123,"reason":"Lights out after all, after midnight","request_id":"MSG_ID:correct","source_text":"..."}`
- `habits`: a habit, `id` from `habits`. `name`, `doing`, `position`, `since`, `until`, `due_by`, `journal`; never `id`, `field` or `measure` ("The habit list" below).
  `{"op":"correct","entity":"habits","id":"lights_out","patch":{"until":"2027-02-28"},"expected_revision":123,"reason":"Stopped asking it","request_id":"MSG_ID:habit","source_text":"..."}`
- `habit_events`: one doing, `id` `he_…` from `habit_events`. Only `done_at`, `basis` and `time_source` (a time moved without its `time_source` keeps none).
  `{"op":"correct","entity":"habit_events","id":"he_0123456789abcdef01234567","patch":{"done_at":"2027-02-03T21:00:00+11:00","basis":"user_stated"},"expected_revision":123,"reason":"He said when","request_id":"MSG_ID:event","source_text":"..."}`
- `workouts`: a workout, `id` `w_…` from `workouts`. Any field but `id`: `type`, `details`, `title`, `date`, `started_at`, `ended_at`, `basis`, `time_source`.
  `{"op":"correct","entity":"workouts","id":"w_0123456789abcdef01234567","patch":{"started_at":"2027-02-03T23:15:00+11:00","ended_at":"2027-02-04T01:35:00+11:00","basis":"user_stated"},"expected_revision":123,"reason":"Its time in its own fields","request_id":"MSG_ID:workout-time","source_text":"..."}`
- `ritual_attachment_checks`: a temporary item's answer on a date, `id` the `check_id` from `ritual_checklist` or `attachment_days`. Only `done`, `done_at`, `basis` and `time_source`.
  `{"op":"correct","entity":"ritual_attachment_checks","id":"CHECK_ID","patch":{"done":true,"done_at":"2027-02-03T07:30:00+11:00","basis":"user_stated"},"expected_revision":123,"reason":"He did it","request_id":"MSG_ID:check","source_text":"..."}`
- `ritual_attachments`: a temporary item, `id` from `ritual_attachments`. Only `text`, an `end_date` from the day before today's logical date on (that one stops asking it today, while today has no answer), or postponing an open `start_date` (Temporary items, above).
  `{"op":"correct","entity":"ritual_attachments","id":"fictional-temporary-check","patch":{"end_date":"2027-02-10"},"expected_revision":123,"reason":"He asked to stop it","request_id":"MSG_ID:item","source_text":"..."}`
- `weekly_target_entries`: an entry, `id` `wte_…` from `weekly_target_entries`. Only `amount`, `note`, `date`, `done_at`, `basis` and `time_source`.
  `{"op":"correct","entity":"weekly_target_entries","id":"wte_0123456789abcdef01234567","patch":{"amount":"1h"},"expected_revision":123,"reason":"He corrected it","request_id":"MSG_ID:entry","source_text":"..."}`
- `weekly_targets`: a target, `id` `wt_…` from `weekly_targets`. `name`, `noun`, `minimum` (with an optional `effective_week`), `start_date`, `position`, `active`; never `unit` (Weekly targets, below).
  `{"op":"correct","entity":"weekly_targets","id":"wt_0123456789abcdef01234567","patch":{"minimum":3},"expected_revision":45,"reason":"He raised it","request_id":"MSG_ID:target","source_text":"..."}`
- `reminders`: a reminder, `id` `r_…` from `reminders`. `text` or `due_at` (a snooze); its status goes through `reminder_mark`.
  `{"op":"correct","entity":"reminders","id":"r_0123456789abcdef01234567","patch":{"due_at":"2027-02-04T08:00:00+11:00"},"expected_revision":123,"reason":"Snoozed","request_id":"MSG_ID:reminder","source_text":"..."}`
- `applicability_exceptions`: a span a habit was not asked, `id` `ae_…` from `applicability_exceptions`. `start_date`, `end_date`, `reason`.
  `{"op":"correct","entity":"applicability_exceptions","id":"ae_0123456789abcdef01234567","patch":{"end_date":"2027-02-05"},"expected_revision":123,"reason":"Home a day early","request_id":"MSG_ID:exception","source_text":"..."}`

Workout, with when it was done (a walk past midnight still on the evening's date, its end the next morning):
```json
{"op":"workout_add","record":{"date":"2026-10-03","type":"walk","details":"Verbatim words; the duration once, zones as a split","started_at":"2026-10-03T23:15:00+10:00","ended_at":"2026-10-04T01:35:00+10:00","basis":"user_stated"},"request_id":"ORIGINAL_MESSAGE_ID:workout:1","source_text":"Original words, source ID, Received at OFFSET_BEARING_INSTANT; 11:15pm to 1:35am resolved on ritual date 2026-10-03"}
{"op":"workout_add","record":{"date":"2026-10-03","type":"bike","details":"20 minutes, zone 2","ended_at":"2026-10-03T18:26:00+10:00","basis":"user_stated"},"request_id":"ORIGINAL_MESSAGE_ID:workout:2","source_text":"Just finished a 20 minute ride [exact words]. Source ID ORIGINAL_MESSAGE_ID. Received at 2026-10-03T18:26:00+10:00; its end is this message's receipt."}
```

A workout's time is in its own fields, never only in `details`: `started_at` (and `ended_at` when he gave it; otherwise the duration in `details` says how long) as offset-bearing instants, with `basis` as a habit event's: `user_stated` (his stated or clearly implied time, resolved on the logical date and disclosed in source_text; "just finished": `ended_at` is the receipt, the same instant source_text gives as `Received at …`, or `started_at` when he says he is starting now), `message_received` when his message states no time (`ended_at` is its receipt, the same instant source_text gives as `Received at …`, `started_at` null), `data_recorded` with its `time_source` when he asks for the time to be read from his own recorded data, or `"started_at":null,"ended_at":null,"basis":"unknown"` only when his words put it earlier than his message without saying when, or not even the receipt is known. The store also keeps when he told it (`received_at`). A `workout_add` without `basis` is refused, and says how. The start (or, with none, the end) must fall inside the logical date and not in the future; an end must come after its start, within a day. The Fitness page starts the workout at its time and the calendar places it there, to its end; one with no time stays on its day alone. A workout logged before schema version 13 has no time (`basis` null) until a `correct` gives one.

Workouts have no duration/distance/split/sets columns; `type` is the category (normalised lower-case; indexed with date, so `{"op":"workouts","from":...,"to":...,"type":"gym push"}` is an index read) and optional `title` is a glanceable label: pass `title` explicitly, or omit it and it is derived (`gym <x>` → "Gym X", `bike` + one stated duration → "Bike N min", `run` + one stated distance → "Run Xk"), else null. Fill a missing title on an old row with `correct` (patch `{"title":...}`, fresh request_id, expected_revision, reason). Multiple workouts/day have separate IDs.

The life archive's Fitness page reads two things out of `details` (`modules/rituals/server/workouts.ts`), and counts every logged workout's zone 2 minutes toward its own weekly zone 2 target by itself (`zone2WeeklyMinutes` in the archive's `modules/exercise/exercise.json`), so write them plainly when he gives them. Rituals keeps no zone 2 target (the one it had was retired, `active` false, and never took an entry): when he reports a ride or run, log the workout alone with its zone split, never a `target_log` for zone 2, and point him to the Fitness page's Zone 2 count for the week's total:
- the duration once, as minutes or hours ("20 minutes", "1h 30m"); the start and end go in `started_at` and `ended_at`, and any other time as a clock time ("ended about 18:24"), never as a second duration ("2 minutes before the message" makes the duration unreadable, and only a title such as "Bike 15 min" saves it);
- heart-rate zones as a split of shares adding up to 100% ("Zones: 10% zone 1, 80% zone 2, 10% zone 3"), or "zone 2" alone when all of it was. Give the final split only; when he revised it, put his earlier estimate in `source_text`, not `details`, or at least not as a second split. The page counts the duration times the zone 2 share (20 minutes at 80% is 16).

Reminder:
```json
{"op":"reminder_add","record":{"text":"Exact task","due_at":"2026-10-05T08:00:00+11:00"},"request_id":"ORIGINAL_MESSAGE_ID:reminder:1","source_text":"Exact timing words, source ID, receipt and resolved local timing"}
```

Omit/null due_at for stashed. States pending/delivered/done/cancelled: delivery isn't completion. `reminder_mark` needs id,status,expected_revision,reason,request_id,source_text. Snooze is `correct` on reminders/due_at. Don't invent a date or replace explicit early timing with noon review. Applicability: exception_add record={habit,start_date,end_date,reason}, optional id, same provenance. Bounds inclusive; null start covers earlier dates. Overlap/positive-report conflicts require review. Corrections use entity=applicability_exceptions.

### Weekly targets

A weekly target is a minimum to reach each Monday-to-Sunday week: a name, a unit, the weekly minimum, the `start_date` it counts from, an `active` flag and a display `position`. The store keeps the minimum's dated history, `minimums`: each `{"week_start","minimum"}` is in force from that Monday until the next one, the first from the target's first week (the week of its `start_date`). Each week is judged against the minimum in force for it, so changing the minimum never re-judges the weeks before the change. Its entries live in their own log, like daily rituals: each records the target, the `amount`, the logical `date` it counts for, an optional `note` and `logged_by`, the person or assistant who made the report. Progress (each week's total against the minimum, whether it is met, and the entries behind it) is derived on every read, never written; read it with `{"op":"weekly_progress"}`.

Units, and how an amount or minimum may be written:
- `count`: whole times; an entry's `amount` defaults to 1. An optional `noun` names what is counted for display (`"noun":"laps"` shows "1 / 2 laps").
- `km`: a distance in km, `5`, `4.2` or `"4.2km"`, at most three decimals.
- `minutes`: a duration, stored in whole minutes: `90`, `"45m"`, `"1h30m"`, `"1h 30m"` or `"1.5h"`. A stated time that is not whole minutes ("1.33h") is refused, never rounded. It reads "3 h 20 min / 5 h".

The date is the logical ritual date the entry counts for: decide it from the report as for `ritual_put` (00:00–05:59 belongs to the previous evening) and disclose that in source_text. It cannot be before the Monday of the target's start week, or after the current logical date. Setting up a target is a request like any other; its name and entries are data in the store, never in tracked files. Fictional templates (replace every value):

```json
{"op":"target_add","record":{"name":"Fictional laps","unit":"count","noun":"laps","minimum":2,"start_date":"2027-02-01"},"request_id":"ORIGINAL_SETUP_ID:target","source_text":"Exact setup words, source ID and receipt; the minimum and unit as the user gave them."}
{"op":"target_add","record":{"name":"Fictional easy minutes","unit":"minutes","minimum":"5h","start_date":"2027-02-01"},"request_id":"ORIGINAL_SETUP_ID:target:2","source_text":"..."}
{"op":"target_log","record":{"target_id":"wt_0123456789abcdef01234567","date":"2027-02-03","amount":"1h30m","note":"Fictional ride","logged_by":"example-assistant","done_at":"2027-02-03T18:30:00+11:00","basis":"user_stated"},"request_id":"ORIGINAL_REPORT_ID:target-log","source_text":"Exact words, source ID, Received at OFFSET_BEARING_INSTANT; logical date 2027-02-03 as reported."}
{"op":"target_log","record":{"target_id":"wt_89abcdef0123456789abcdef","date":"2027-02-03","logged_by":"example-assistant","done_at":null,"basis":"unknown"},"request_id":"ORIGINAL_REPORT_ID:target-log:2","source_text":"..."}
```

`target_add` gives the target id (`wt_…` from the request ID unless `id` is supplied), `active` true and the next `position` unless given; the acknowledgement's record shows the minimum in its unit (`"5h"` is stored as 300) as the first entry of `minimums`. `weekly_targets` lists each target's `minimums` and, beside them, `minimum`: the one in force this week. `target_log` gives the entry id (`wte_…`). An entry carries its time as a habit event does (`done_at` and `basis`, the same rules; `"done_at":null,"basis":"unknown"` only when none is known), and a `target_log` without `basis` is refused; an entry logged before schema version 13 has neither until a `correct` gives them. Same request ID and payload replays; a changed payload with the same ID is refused. Log only what was reported: a journal mention is a report only when the assistant reads it as one and cites it; nothing is filled in from workouts or other apps.

Undo, edit and retire, each after reading the current revision (`weekly_target_entries` or `weekly_targets`):
```json
{"op":"target_entry_remove","id":"wte_0123456789abcdef01234567","expected_revision":123,"reason":"Logged twice","request_id":"NEW_MESSAGE_ID:target-undo","source_text":"Exact words, source ID and receipt."}
{"op":"correct","entity":"weekly_target_entries","id":"wte_0123456789abcdef01234567","patch":{"amount":"1h","date":"2027-02-04"},"expected_revision":124,"reason":"User corrected the duration and day","request_id":"NEW_MESSAGE_ID:target-entry","source_text":"..."}
{"op":"correct","entity":"weekly_targets","id":"wt_0123456789abcdef01234567","patch":{"minimum":"6h"},"expected_revision":45,"reason":"User raised the target","request_id":"NEW_MESSAGE_ID:target","source_text":"..."}
{"op":"correct","entity":"weekly_targets","id":"wt_0123456789abcdef01234567","patch":{"minimum":3},"effective_week":"2027-02-08","expected_revision":46,"reason":"User raised the target from next week","request_id":"NEW_MESSAGE_ID:target-next","source_text":"..."}
{"op":"correct","entity":"weekly_targets","id":"wt_0123456789abcdef01234567","patch":{"active":false},"expected_revision":46,"reason":"User dropped the target","request_id":"NEW_MESSAGE_ID:target-retire","source_text":"..."}
```
An entry's `amount`, `note` and `date` can change; its target and `logged_by` cannot (remove it and log a new one). A removed entry stays readable in its audit (`history`, entity `weekly_target_entries`). A target's `name`, `noun`, `minimum`, `start_date`, `position` and `active` can change; its `unit` cannot, because its entries are in that unit (retire it and add a new one). A start date cannot move past a logged entry's week. A changed minimum is in force from the current week by default, or from `effective_week`, any date read as its Monday ("starting next week" is next Monday's date); the weeks before it keep the minimum they had, and a change already set for a later week is replaced. A target not started yet takes the change from its first week; an `effective_week` before the first week is refused, and `effective_week` goes only with a `minimum` patch. `minimums` is never patched directly. An `effective_week` in the past re-judges the weeks from it on, so use it only when the user says the minimum was wrong from then. A start-date correction moves the history's first entry to the new first week (a later start keeps the minimum in force then). A retired target takes no new entries (correct it to `active:true` first) and shows only in weeks that have its entries. Offline queueing and replay work as for every write.

## Journal contract

Every assistant that saves journals follows this, whichever provider or app it runs in, so switching providers loses nothing. LOCAL.md names this installation's journal folder, its provider slugs and its journal policies (such as the default check-in above). The contract is prospective: files saved before it stay exactly as they are, and are never renamed, rewritten or "upgraded".

Layout inside the journal folder, where `<date>` is the logical ritual date (in the store's time zone; an after-midnight continuation belongs to the previous evening until that day's 06:00 close, disclosed in `date_basis`):

- `<date>.md`: the lightly cleaned, editable daily entry in the user's own voice, without invented thoughts. Each section ends with a comment citing the sources it came from, e.g. `<!-- sources: EXAMPLE_MSG_1, voice-0000aaaa-1111-2222-3333-444455556666 -->`. Appending never duplicates a source already cited.
- `raw/<date>/<source_id>.<ext>`: **verbatim only**, the exact words as typed, dictated or transcribed. Never a paraphrase, summary or "relayed narrative". If an assistant only has a paraphrase (for example what a separate call agent passed on), it may keep it as `raw/<date>/<source_id>.relayed.md`, which says it is not verbatim, and it still gets the verbatim source.
- `raw/<date>/<source_id>.source.json`: one sidecar per source, in the schema below.
- `assets/<date>/`: photos and audio as original bytes.

`source_id` is stable, unique and safe as a file name (letters, digits, `.`, `_`, `-`): the provider's own message ID when it exposes one, `voice-<call uuid>` for a voice call, otherwise `<provider>-<UTC receipt as YYYYMMDDTHHMMSSZ>`. Retrying a source never duplicates it.

Sidecar (`journal-source-v1`). Every key is always present; anything unknown is `null`, never guessed. Fictional example:

```json
{
  "schema": "journal-source-v1",
  "source_id": "EXAMPLE_MSG_1",
  "provider": "example-bot",
  "provider_ref": {"message_id": "EXAMPLE_MSG_1"},
  "channel": "dictation",
  "verbatim": true,
  "sent_at": "2026-10-09T01:14:58+11:00",
  "received_at": "2026-10-09T01:15:00+11:00",
  "time_basis": "sent_at from the app's message record; received_at is the assistant's receipt",
  "logical_ritual_date": "2026-10-08",
  "date_basis": "After-midnight continuation of the 2026-10-08 evening, before the 06:00 close",
  "continuation_of": null,
  "raw_file": "EXAMPLE_MSG_1.md",
  "raw_sha256": "sha256 of raw_file's bytes",
  "related_files": [],
  "cleanup_sha256": null,
  "ambiguous_transcriptions": null,
  "reactions": null,
  "request_ids": ["EXAMPLE_MSG_1:ritual"]
}
```

- `provider`: a lowercase slug for the assistant or importer (`example-bot`, `apple-journal`). `provider_ref`: that provider's own IDs, as an object.
- `channel`: `text`, `dictation`, `voice-call`, `paste` or `import`. `verbatim`: true for raw files; false only for a `.relayed.md`.
- `sent_at` / `received_at`: offset-bearing instants of when the words were produced and when the assistant got them (for a call, its start and end); `time_basis` says where each came from and its precision. Never filesystem or processing time.
- `continuation_of`: the earlier `source_id` this continues, or null. `related_files`: other files of the same source in the folder (a transcript rendering, a relayed note).
- `cleanup_sha256`: hash of the daily section made from this source, when there is one. `ambiguous_transcriptions`: a list of words the transcriber may have misheard, or null. `request_ids`: the `bin/ritualctl` request IDs this source produced.
- `reactions`: the user's own reactions in this source, filled in as its daily section is written, so a taste profile can be drawn from the sidecars alone: null until then, `[]` when there are none. Each is `quote` (their words copied exactly from that section, so a search of `<date>.md` finds them), `about` (the project, page, thing or person it is about, named in a few words; null when the source does not say) and `kind` (`like`, `dislike` or `decision`), e.g. `[{"quote":"that cover is lovely","about":"the Example Press paperback","kind":"like"}]`. Keep it short: only what they plainly liked, disliked or decided, never a mood read into the words, and never another speaker's words. It goes in the sidecar alone; the daily entry does not change for it.
- The raw file is never edited after saving. The writer may fill `cleanup_sha256`, `ambiguous_transcriptions`, `reactions` and `request_ids` in the sidecar later.

Voice calls keep the full turn-by-turn transcript, both speakers with timestamps, as `raw/<date>/voice-<id>.transcript.json` (the app's call record unchanged, plus the streamed partials joined into utterances) and a readable `voice-<id>.transcript.md`, with `voice-<id>.source.json`. Relayed call notes are optional extras named `.relayed.md`. Write the daily entry from the transcript, using the user's words and citing `voice-<id>`.

Nothing copies a call from a chat app's local cache into that layout any more (the life archive's journal module had a job that did, `local.life-archive-voice-calls`, until 27 November 2026). If a call's transcript is missing from `raw/<date>/`, ask the user to open the call's card in the app and paste its full transcript, then save the paste verbatim as `voice-<id>.transcript.md` with `channel` `paste`, where `<id>` is the call's ID if the app shows one, otherwise `<provider>-<UTC call end as YYYYMMDDTHHMMSSZ>`.

Files are mode 0600 and folders 0700 (`umask 077`). Journal text stays in the journal folder and the store's own records: never in tracked files or progress notes. The store write is unchanged: the journal habit's tick and any default check-in are a `ritual_put` as described above, and its request ID goes into `request_ids`.

## Offline queue and lost acknowledgements

Parent holds unreachable-Mac inputs durably with message_id,received_at,original_text,interpretation,delivery_state=held_for_mac and prepared_requests. This envelope is not a CLI request. Do not invent correction revisions offline. On reconnect deliver exact prepared JSON to `bin/ritualctl --enqueue`, then `bin/ritualctl --replay` in original order. --queue-status lists outstanding IDs.

Enqueue means queued_on_mac/database_confirmed=false; replay confirms application. Receipts and original requests remain in queue/sent. Lost acknowledgement: retry identical ID/payload, which returns existing revision. Same ID/different payload is rejected. Replay stops at conflict and retains it and later inputs. Resolve original intent with current record; never discard pending inputs to make the queue appear clear. --queue-on-failure handles local storage failures while the Mac executor runs, not a powered-off Mac. Reads report unavailability, not fabricated emptiness.

## Code changes

Rituals' code is the life archive's (`modules/rituals/`): a change is made on a branch of the life archive's repository, as its `AGENTS.md` says, tested with `npm test` and `npm run typecheck` at the root (which run `tests/*.test.ts` here with the rest, on `tests/fixtures/`; a local evidence folder can still be used with `RITUAL_FIXTURE_DIR=/path/to/evidence`), and landed through its flow. Keep the conventions for Effect code (`src/`): every operation an `Effect`, the tagged errors in `src/errors.ts`, resources scoped, SQLite through `@effect/sql-sqlite-node` with `disableWAL: true` (the store's journal mode stays `delete`), each of those packages imported by the part used (`@effect/platform-node/NodeServices`, `@effect/sql-sqlite-node/SqliteClient`), never its index, which loads parts needing packages Rituals does not list (the index of `@effect/platform-node` needs `redis`, which only npm's lifting to the life archive's root provided, so Rituals added by itself would not load), and `pack`, `sha`, `instantZ`, `isoformatUtc` and `fixed1` byte-compatible with the Python store, never "improved". The shape of `bin/ritual-view`'s envelope (`src/view.ts`, `VIEW_FORMAT`) is what rituals' tabs read, pinned as types in `../wire.ts`: a change to it fails the life archive's typecheck until the wire follows.

## The dashboard's code

`src/dashboard.ts` (the shared matrix, the weekly targets page, the static snapshots) and `src/dashboardWeb.ts` (the live projections, which `src/view.ts` reads) derive everything rituals' tabs show; `src/dashboardTheme.ts` is the old page's theme. The dashboard server, the native menu-bar app and the browser checks were retired on 2 November 2026 and stayed in rituals' repository: the life archive's Habits page, its Daily and Weekly tabs, shows the same habits and targets (`modules/rituals/viewer/`). `bin/ritual-dashboard` still regenerates the local HTML snapshots under `data/views/`, as every write does; nothing serves them. A returned dashboard.updated=false/record_saved=true means the save succeeded: fix the view only.

## Schema migrations

A schema change that moves or removes data is never applied implicitly. When new code needs a newer schema, every request except status, backup and export fails with "needs the reviewed migration" until it is applied, and status shows `"migration_required": true`; `bin/ritual-view` and the life archive's tabs say the store needs it. This release moves only version 13 to 14; a store at an earlier version is moved to 13 by the release before this one first, and an export older than 14 is restored with the release it came from.

Version 14 makes the daily ritual's habits a list in the store ("The habit list"): before it, each habit was a column of `rituals`. The step knows no habit: a version 13 store's habits are its columns of `rituals` other than `date`, `checkins` and `notes`, and the owner's definitions file, kept with their store and never in a checkout, names each column's habit:

```json
{"habits":[
 {"column":"COLUMN","id":"HABIT_ID","name":"Its name","doing":null,"measure":"tick","since":null,"due_by":null,"journal":false},
 {"column":"OTHER_seconds","id":"OTHER","name":"Another","doing":null,"measure":"seconds","since":"YYYY-MM-DD","due_by":"00:00","journal":false}
]}
```

in the order they are shown, every column once and no other, each habit's measure, the first day it was asked (`since`, null for from the start; no answer or time may come before it) and any due-by time. Try it on a copy first, then apply it, in a maintenance window with incoming reports held and the edit claim taken:

```sh
bin/ritualctl <<'JSON'
{"op":"export","save":true}
JSON
bin/ritualctl --migrate --check --habits /path/to/habits.json   # on a copy in a temporary folder: never the store
bin/ritualctl --migrate --habits /path/to/habits.json
```

`--check` copies the store to a temporary folder, moves the copy, compares every day's record (each column read as its habit's answer) and every other table before and after, then moves the copy back to 13 and compares it with the store, and prints counts and the dates or tables that differ (none, or it fails), never a word. `--migrate` takes its own consistent backup first (path and sha256 in the result), applies the move in one transaction, regenerates the snapshots and is a no-op once applied: each answer becomes a row of `habit_answers` (a null stays no row), the columns are dropped, the definitions become `habits`, and `habit_events` and `applicability_exceptions` check their habit against the list. It writes no audit row, so every revision and request hash stays; a day still reads as one record with each habit under its field, so requests, acknowledgements and audit rows keep their shape. It refuses on a frozen backup copy.

`bin/ritualctl --migrate-down` moves a version 14 store back to 13, after its own backup, while its list is as the move left it (no change to it audited, no habit stopped): each habit's column comes back by its field, filled from its answers. After any change to the list, restore the backup the move took instead, with writers stopped.

The workouts logged before version 13 whose words state when they were done get that time once, through rituals' own `correct`:

```sh
bin/ritualctl --backfill-workout-times           # lists what it would give each untimed workout, and which it leaves untimed and why
bin/ritualctl --backfill-workout-times --apply   # gives it: one audited, revision-guarded correct each
```

The records saved with no time from 18 November 2026 though their report had a receipt ("Habit times") get that receipt as their time once, through rituals' own `correct`:

```sh
bin/ritualctl --repair-receipt-times                         # lists each one it would place at its receipt, with its report's source_text, each a correction changed to review, and each it leaves as it is and why
bin/ritualctl --repair-receipt-times --apply                 # takes a backup and checks it, then gives each its receipt: one audited, revision-guarded correct each
bin/ritualctl --repair-receipt-times --apply --skip he_...   # the same, leaving out each record named (one whose words put it earlier than its message: it stays untimed)
bin/ritualctl --repair-receipt-times --through 2026-11-20    # looks at the days from 18 November 2026 through that one (the day it runs unless given)
```

## Backup, export and restore

Each write automatically creates a consistent backup before applying it. Explicit commands:
```sh
bin/ritualctl <<'JSON'
{"op":"backup"}
JSON
bin/ritualctl <<'JSON'
{"op":"export","save":true}
JSON
```

Full exports include private source/audit records: retain locally with existing private modes, never put in UI/public logs/repos. Export without save returns snapshot JSON on stdout, so redirect privately rather than printing it into a transcript. Verify an export by restoring it to a new empty temporary Store through the supported API and comparing returned data_sha256. See tests/agent-handover.test.ts for a complete isolated roundtrip. Restore accepts only an empty store; don't run restore against production or replace the live DB ad hoc. Production recovery requires an explicit plan, current backup/export, stopped writers/service and preservation of the displaced DB/queue. This handbook does not authorize deleting originals or applying a destructive restore.

Each write's automatic backup goes to `data/backups/` under the store's root (never pruned here); the life archive's NAS backup sends a checked copy of the store each night and leaves those backups out (its README, "The NAS copy").

## End a turn

Release your edit claim if you took one. The next agent queries live state instead of relying on stale notes. Never claim simultaneous code edits are safe: only sequential workflow and existing transaction/idempotency/revision/replay guards are validated.
