// The logbook's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   logbook_add     write  logs a one-off thing the owner did or that happened to him that no other module keeps (an
//                          appointment, a flight, a day out alone, something to remember about a day) or a coffee he
//                          had (`kind` coffee: the calendar's Coffee kind): what it was in a few words, a day, its time
//                          by the archive's one rule (start_here's "Times on anything you log": a time he said, else
//                          when he told it, marked as time told, else none when his words put it earlier), an end or a
//                          last day, his note; pushed to the calendar at once. Answers the entry's number and facts,
//                          never the note. Meals (`kind` meal: the calendar's Meals kind) are joined to his photos
//                          by the night's day reconcile (modules/reconcile/); what he tells an agent a meal was is
//                          logged at once (MEALS_FROM_HIS_WORDS): the reconcile's entry edited, else his meal logged
//                          for the reconcile to join its photos to. An agent changes an entry's kind when he asks.
//                          Symptoms he tells of (`kind` medical_reporting) are kept off the calendar, one entry for a
//                          report, his whole words its note and each time he told of an episode (SYMPTOMS_FROM_HIS_WORDS)
//   logbook_edit    write  changes an entry, keeping its number: only what is given, its kind among it; answers what changed (never the
//                          note's words) and the edit's number
//   logbook_undo    write  puts back what an edit changed as it was before it (itself an edit, so undone in turn)
//   logbook_remove  write  erases an entry for good, by its number, as the Events page's Delete does: its words, its
//                          edits and what the core's record of edits kept of it (a trace kept that it was, never its
//                          words): the undo of logbook_add. Answers its number, day and time, never what it was, so
//                          the erase writes no word of it into the agent's transcript
//   logbook_read    facts  an entry, or a day's entries, whole: their notes with them; or his medical reports, which a
//                          day's read leaves out, by their days and words (`kind`, `from`, `to`, `query`), so a session
//                          that never saw them finds them. The call log keeps that words were searched for, never them
//
// Every day they take and answer is the archive's (06:00 to 06:00), as start_here's "Times on anything you log" has it:
// a time before 06:00 beside a day is the small hours ending it, in what a tool answers as in what it is given, so what
// an agent reads it gives back as it is. The logbook keeps an entry as its date and clock time (placeEntry), so an
// answer reads its day back (calendarDayAt) and a day given is placed (calendarDateOf).
//
// The writes need `write:logbook`; logbook_read, like all of the logbook (open), is open to every key. What it was
// (`what`) is a label, like a calendar's title: the Events pages and calendar_day show it too; his note is kept in the
// logbook and answered by logbook_read alone. A medical report's label and symptoms are on neither the pages nor the
// calendar: these tools alone answer them. Each write goes through the logbook's writes (writes.ts), the Events
// page's Logbook table's too, so an entry is kept by the same rules whoever writes it.

import { calendarDateOf, calendarDayAt, Clock, defineTool, Effect, entryTimeFields, InvalidInputError, isoAt, placedOnDay, placeEntry, Schema, statedTime, ToolRefused, type ModuleAgents, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import { episodesOf } from "./episodes.ts";
import { changedWords, ENTRY_KINDS, EntryRefused, Logbook, MEDICAL, type Entry } from "./logbook.ts";
import { LogbookWrites, type EntryEdit } from "./writes.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * An edit as logbook_edit takes it (its `day` the archive's, 06:00 to 06:00, as logbook_add takes it) as the logbook
 * keeps it: one that gives a day or a time puts the entry's start on the date its time has on that archive day (the
 * next date for the small hours ending it), the day not given being the archive day the entry is on now, and the time
 * not given its own.
 */
function placedEdit(before: Entry, asked: EntryEdit): EntryEdit {
  if (asked.day === undefined && asked.time === undefined) return asked;
  const day = asked.day ?? calendarDayAt(before.day, before.time);
  const time = asked.time === undefined ? before.time : asked.time === "" ? null : asked.time;
  return { ...asked, day: time === null ? day : calendarDateOf(day, time) };
}

/**
 * His words win over what the archive made of a meal (the captain, 5 December 2026, of a dinner titled from his photos
 * as ceviche, which he had told Albert was red emperor: "I do want things like this corrected"). The night's day
 * reconcile (modules/reconcile/) joins his photos to his meals and logs the lunches and dinners of photos alone; what he tells an
 * agent a meal was is logged at once, at the time he told it when he gives none, and the reconcile joins its photos to
 * it and times it by the first, over the agent's time (his "yes" of 5 December 2026; his word of 6 December 2026: "It can
 * kind of just create a dinner at that time and then later the reconcile process will correct the dinner time if there
 * is a photo that gives a better time"). An agent never looks at his photos to time it: they are looked at on his Mac.
 */
export const MEALS_FROM_HIS_WORDS =
  "The night's day reconcile joins his photos to his meals, times each meal by its first photo (over a time an agent gave it, even on his word; never over his own edit on the Events page), and logs a lunch or a dinner of photos alone, no other kind (titled by what his Mac's own models saw, with a \"?\": \"Dinner: ceviche?\"). A meal in the small hours is the evening before's: logbook_read of that day lists it. When he tells you of a meal, log it at once, his words winning: read the day (logbook_read), and if an entry of kind meal is there for that meal, logbook_edit its `what` to the meal and his dish (\"Dinner: red emperor\") with his words as its note and as `why`; else logbook_add it, kind meal, `what` the meal and his dish, his words as its note, at its time by start_here's \"Times on anything you log\" (no time said: the time he told it, as time told); the reconcile moves it to its first photo's time overnight. Never look at his photos to time it, and never attach a photo to a meal: the reconcile links them. Otherwise do not log his meals yourself.";

/** Where the archive's days part, as his medical reports' days are told to an agent. */
const DAY_CLOSES = "from one close to the next: 06:00, or where that morning's sleep closed it";

/**
 * His symptoms, as any agent files them (his ask of 28 December 2026: "for medical reporting we don't show on calendar,
 * but with that tag you can at least query medical recordings from a new session"). His words and no more: what an agent
 * concludes of them would read, to a later session, as something he said.
 */
export const SYMPTOMS_FROM_HIS_WORDS =
  `When he tells you of a symptom or how his body felt or feels (a headache, a sore knee, dizziness, a rash), file it at once with logbook_add, kind ${MEDICAL}: one entry for one report, however many times it tells of. \`what\` is a plain label of what he felt ("Headaches"); \`day\` is the archive's day he told you on (${DAY_CLOSES}), with \`told\` and no \`time\`; \`note\` is his whole words on it, verbatim, nothing tidied, added or left out; \`episodes\` is each time he told of, in the order he told them. Never write a diagnosis, a cause or advice into any of it, nor a day or time he did not give. It is never on the calendar. Never file a symptom as another kind of entry or with reconcile_hold. A number he measured (a temperature, his blood pressure) goes to health_measurement_add as well, and a visit to a doctor or dentist is a plain entry of its own.`;

const SYMPTOMS_READ = `Read his reports with logbook_read, kind ${MEDICAL}: alone for all of them, with \`from\` and \`to\` for days, with \`query\` for symptoms`;

const EPISODES = Schema.Array(Schema.Struct({
  symptoms: Schema.Array(Schema.String.check(Schema.isMinLength(1))).annotate({ description: "What he felt, each in a plain word or two, as he named it (\"headache\", \"sore neck\"); never a diagnosis or a cause." }),
  when: Schema.optionalKey(Schema.String.annotate({ description: "When it was, copied exactly from his words in the note (\"some time in October\"); left out when he did not say. Refused when the note does not hold it." })),
  day: Schema.optionalKey(Schema.String.check(Schema.isPattern(DAY)).annotate({ description: `Its day, YYYY-MM-DD, the archive's (${DAY_CLOSES}), only when his words give the day ("yesterday", "on Monday"); left out when they are vague ("about a week ago").` })),
  time: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^([01]?\d|2[0-3]):[0-5]\d$/)).annotate({ description: "Its time, 24-hour HH:MM, only when he gave a clock time; left out for \"before lunch\" or \"in the evening\"." })),
})).annotate({ description: `For kind ${MEDICAL} alone, which needs it: each time he told of, in the order he told them. An edit gives them all again, in place of those it had.` });

/** What kind of entry it is, as the tools take it. */
const KIND_DESCRIPTION =
  `What kind of entry it is: entry, a plain one (the default for a new one), shown under Logbook on the Events calendar; coffee, a coffee he had, shown under Coffee with a cup; meal, a meal he had (breakfast, brunch, lunch, dinner or a snack, its label naming which: "Dinner", "Lunch: noodle soup"), shown under Meals with a plate, fork and knife; ${MEDICAL}, symptoms he told of, never shown on the calendar. ${MEALS_FROM_HIS_WORDS} ${SYMPTOMS_FROM_HIS_WORDS} Change an entry's kind (to meal or from it) when he asks.`;

/**
 * An entry as the tools answer it: its facts (its kind, but for a plain one), its day the archive's (the small hours
 * after an evening that evening's day, as the tools take a day), whether it has a note, never the note, and how many
 * episodes a medical report has.
 */
const entryFacts = (entry: Entry) => ({
  entry: entry.id,
  ...(entry.kind === "entry" ? {} : { kind: entry.kind }),
  what: entry.what,
  day: calendarDayAt(entry.day, entry.time),
  time: entry.time,
  // A time none said, so when he told it: marked, so it is told apart from a stated one; one read from his recorded
  // data says where.
  ...(entry.time !== null && entry.timeBasis === "message_received" ? { timeTold: true } : {}),
  ...(entry.time !== null && entry.timeSource !== null ? { timeSource: entry.timeSource } : {}),
  ...(entry.endDay === null ? {} : entry.endTime === null ? { until: entry.endDay } : { end: `${entry.endDay} ${entry.endTime}` }),
  note: entry.note !== "",
  ...(entry.kind === MEDICAL ? { episodes: episodesOf(entry.episodes).length } : {}),
});

/** An entry whole: its note, and for a medical report its episodes and when he told it. */
const entryWhole = (entry: Entry) => ({
  ...entryFacts(entry),
  ...(entry.kind === MEDICAL ? { told: isoAt(entry.loggedAt), episodes: episodesOf(entry.episodes) } : {}),
  note: entry.note === "" ? null : entry.note,
  loggedBy: entry.loggedBy,
});

/**
 * `work`, which throws EntryRefused (or, placing a time, InvalidInputError) for what was asked wrong, with that as a
 * refusal the agent is told after `nothing`.
 */
const refusing = <T>(work: () => T, nothing = "nothing logged"): Effect.Effect<T, ToolRefused> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(work());
    } catch (error) {
      if (error instanceof EntryRefused || error instanceof InvalidInputError) return Effect.fail(new ToolRefused({ message: `${nothing}: ${error.message}` }));
      throw error;
    }
  });

/** The logbook's tools, over its database and the calendar the core lends it. */
export function logbookAgents({ db, calendar }: ModuleStore & ModuleLive): ModuleAgents {
  const logbook = new Logbook(db);
  const writes = new LogbookWrites(logbook, calendar);
  return {
    about:
      `The owner's logbook: one-off things he did or that happened to him, reported by hand, that no other part of the archive keeps (an appointment, a flight, a day out alone, a thing to remember about a day), the coffees he had (kind coffee), and the meals he had (kind meal), which the night's day reconcile logs from his photos and an agent logs when he tells of one; each on the Events calendar; and the symptoms he told of (kind ${MEDICAL}), kept off the calendar. ${SYMPTOMS_FROM_HIS_WORDS} ${SYMPTOMS_READ}. A call, a hangout, a habit, a workout, a journal entry, an inspiration or a measurement goes to its own module's tool, not here.`,
    tools: [
      defineTool({
        name: "logbook_add",
        title: "Log a one-off event or note",
        description:
          "Logs something the owner did or that happened to him that no other tool keeps (a call, hangout, habit, workout, journal entry, inspiration or health measurement each has its own), or, with `kind` coffee, a coffee he had (the calendar shows it under Coffee, with a cup): `what` it was in a few words, as a calendar would title it (\"Dentist\", \"Flew to Sydney\", \"Haircut\"), shown on the Events calendar; a `day` (today or before) and its time by start_here's \"Times on anything you log\" (`time`, `untimed`, `told`); when it ended (`end`: \"18:00\", the next day when not after the start, or \"2026-11-12 01:00\"; needs a `time` he gave) or, for something over several whole days, its last day (`until`); and his `note` on it, his words, kept but never shown on the calendar. Answers the entry's number (logbook_remove takes it out). Photos he sends of it are attached after, with entry_photos_attach, to its `entry` as calendar_day gives it, and a link he asks to keep with it (the video he watched, the page he read) with entry_links_attach, never put in its `note` or `what`. His meals (`kind` meal, under Meals) are logged by the archive's photo pass from the photos he takes: log one here only when he asks for that meal outright. Symptoms he tells you of (`kind` medical_reporting, with `episodes`) are filed here too, at once, and never shown on the calendar: `kind` says how.",
        access: "write",
        input: {
          kind: Schema.optionalKey(Schema.Literals(ENTRY_KINDS).annotate({ description: KIND_DESCRIPTION })),
          what: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "What it was, in a few words: a label, as a calendar titles an event. Keep private detail for the note." }),
          day: Schema.String.check(Schema.isPattern(DAY)).annotate({ description: "The day it happened (or began), YYYY-MM-DD, the archive's day in its time zone (06:00 to 06:00: one in the small hours is the evening before's; for a medical report as `kind` says); today or before." }),
          time: Schema.optionalKey(statedTime(/^([01]?\d|2[0-3]):[0-5]\d$/, "When it began")),
          ...entryTimeFields,
          end: Schema.optionalKey(Schema.String.annotate({ description: "When it ended: \"18:00\" (the next day when not after the start) or \"2026-11-12 01:00\". Needs a `time` he gave." })),
          until: Schema.optionalKey(Schema.String.check(Schema.isPattern(DAY)).annotate({ description: "For something over several whole days (a trip alone): its last day, YYYY-MM-DD." })),
          episodes: Schema.optionalKey(EPISODES),
          note: Schema.optionalKey(Schema.String.annotate({ description: "The owner's note on it, his words, if he gave one; for a medical report his whole words, verbatim. A link he asks to keep with it goes to entry_links_attach, not here." })),
          why: Schema.optionalKey(Schema.String.annotate({ description: "The owner's own words asking for it, kept with the entry." })),
        },
        scope: ({ kind, day, time, untimed, told, timeSource, end, until, episodes }, at) => ({
          op: "logbook_add",
          ...(kind === undefined ? {} : { kind }),
          ...placedOnDay({ day, time, untimed: untimed === true || (until !== undefined && time === undefined), told, ...(timeSource === undefined ? {} : { timeSource }) }, at),
          ...(end === undefined ? {} : { end: true }),
          ...(until === undefined ? {} : { until }),
          ...(episodes === undefined ? {} : { episodes: true }),
        }),
        run: (input, call) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const { why, untimed, told, timeSource, ...ask } = input;
            const entry = yield* refusing(() => {
              // The one rule: his time, else when he told it (marked so), else none on its day. Something over whole days
              // (until) has no time of its own.
              const wholeDays = ask.until !== undefined && ask.time === undefined;
              const placed = placeEntry({ day: ask.day, time: ask.time, untimed: untimed === true || wholeDays, told, ...(timeSource === undefined ? {} : { timeSource }) }, now);
              const { time: _asked, ...rest } = ask;
              return writes.add(
                { ...rest, day: placed.day, ...(placed.time === null ? {} : { time: placed.time }), timeBasis: placed.basis, timeSource: placed.timeSource, toldAt: placed.toldAt },
                { by: call.agent, why: why ?? null, now },
              );
            });
            return { logged: entryFacts(entry), undo: `logbook_remove with entry ${entry.id}` };
          }),
      }),
      defineTool({
        name: "logbook_edit",
        title: "Change a logbook entry",
        description:
          "Changes a logbook entry, by the number logbook_add answered, keeping that number: give only what changes, as logbook_add takes it (`kind`, `what`, `day`, `time`, `timeSource`, `end`, `until`, `note`, `episodes`); an empty string clears `time`, `end`, `until` or `note`. An entry moved with no end given keeps its length. Answers the entry's facts, what changed (never the note's words) and the edit's number (logbook_undo puts it back).",
        access: "write",
        input: {
          entry: Schema.Number.annotate({ description: "The entry's number." }),
          kind: Schema.optionalKey(Schema.Literals(ENTRY_KINDS).annotate({ description: KIND_DESCRIPTION })),
          what: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "What it was, in a few words." })),
          day: Schema.optionalKey(Schema.String.check(Schema.isPattern(DAY)).annotate({ description: "The day it happened (or began), YYYY-MM-DD, the archive's day (06:00 to 06:00: given with a time before 06:00, that time is the small hours ending it, as logbook_add takes it); today or before." })),
          time: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^(([01]?\d|2[0-3]):[0-5]\d)?$/)).annotate({ description: "When it began, 24-hour HH:MM, as he said it (a time given here is a time said, or with `timeSource` one read from his recorded data); \"\" for no time (clear its end too)." })),
          timeSource: entryTimeFields.timeSource,
          end: Schema.optionalKey(Schema.String.annotate({ description: "When it ended: \"18:00\" or \"2026-11-12 01:00\"; \"\" for no end. Replaces until." })),
          until: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^(\d{4}-\d{2}-\d{2})?$/)).annotate({ description: "Its last day, YYYY-MM-DD, for something over several whole days; \"\" for none. Replaces end." })),
          episodes: Schema.optionalKey(EPISODES),
          note: Schema.optionalKey(Schema.String.annotate({ description: "The owner's note on it, his words, in place of the note it had; \"\" for none." })),
          why: Schema.optionalKey(Schema.String.annotate({ description: "The owner's own words asking for it." })),
        },
        scope: ({ entry, kind, what, day, time, timeSource, end, until, note, episodes }) => ({
          op: "logbook_edit",
          entry,
          ...(kind === undefined ? {} : { kind }),
          ...(day === undefined ? {} : { day }),
          ...(time === undefined ? {} : { time }),
          ...(timeSource === undefined ? {} : { recorded: true }),
          ...(until === undefined ? {} : { until }),
          ...(what === undefined ? {} : { what: true }),
          ...(end === undefined ? {} : { end: true }),
          ...(note === undefined ? {} : { note: true }),
          ...(episodes === undefined ? {} : { episodes: true }),
        }),
        run: (input, call) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const { entry: id, why, ...asked } = input;
            const before = logbook.get(id);
            const ask = before === null ? asked : placedEdit(before, asked);
            const done = yield* refusing(() => writes.edit(id, ask, { by: call.agent, why: why ?? null, now }), "nothing changed");
            if (done === null) return yield* new ToolRefused({ message: `there is no logbook entry ${id}` });
            return { edited: entryFacts(done.entry), changed: changedWords(done.changed), edit: done.edit, undo: `logbook_undo with edit ${done.edit}` };
          }),
      }),
      defineTool({
        name: "logbook_undo",
        title: "Undo a logbook edit",
        description: "Puts back what an edit changed of a logbook entry as it was before it, by the number logbook_edit answered, leaving what later edits changed; refused while a later edit changed the same (undo that one first). The undo is an edit itself, with a number of its own that can be undone in turn. Answers the entry's facts as they are now.",
        access: "write",
        input: { edit: Schema.Number.annotate({ description: "The edit's number, as logbook_edit answered it." }) },
        scope: ({ edit }) => ({ op: "logbook_undo", edit }),
        run: ({ edit }, call) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const done = yield* refusing(() => writes.undo(edit, { by: call.agent, why: null, now }), "nothing undone");
            if (done === null) return yield* new ToolRefused({ message: `there is no logbook edit ${edit} (or its entry was removed)` });
            return { edited: entryFacts(done.entry), changed: changedWords(done.changed), edit: done.edit, undo: `logbook_undo with edit ${done.edit}` };
          }),
      }),
      defineTool({
        name: "logbook_read",
        title: "Read logbook entries with their notes",
        description:
          "Reads logbook entries whole, their notes (the owner's own words) included: one `entry` by its number, or every entry of a `day`, the archive's day (06:00 to 06:00: begun on it, the small hours after its evening among them, or running over it). Each answers its day as logbook_add takes one: a time before 06:00 is the small hours ending it. Or his medical reports, the symptoms he told of, which a `day` leaves out: `kind` medical_reporting alone for all of them, the last told first; with `from` and `to` (either alone too), those he told on those days or with an episode he put on one; with `query`, those whose label, words or symptoms hold any of its words. One he put no day on is found by its symptoms or the day he told it. Each comes whole: when he `told` it, its `note` (his exact words) and its `episodes` in the order he told them, null for what he did not say. Answer him from his words, with no diagnosis or cause of yours.",
        access: "facts",
        input: {
          entry: Schema.optionalKey(Schema.Number.annotate({ description: "The entry's number." })),
          day: Schema.optionalKey(Schema.String.check(Schema.isPattern(DAY)).annotate({ description: "A day, YYYY-MM-DD, the archive's day (06:00 to 06:00): its entries, the small hours after its evening among them, but not his medical reports." })),
          kind: Schema.optionalKey(Schema.Literals([MEDICAL]).annotate({ description: "His medical reports, in place of `entry` or `day`: the one kind read this way." })),
          from: Schema.optionalKey(Schema.String.check(Schema.isPattern(DAY)).annotate({ description: `With \`kind\`: the first day, YYYY-MM-DD, the archive's (${DAY_CLOSES}).` })),
          to: Schema.optionalKey(Schema.String.check(Schema.isPattern(DAY)).annotate({ description: `With \`kind\`: the last day, YYYY-MM-DD, the archive's (${DAY_CLOSES}).` })),
          query: Schema.optionalKey(Schema.Union([Schema.String, Schema.Array(Schema.String)]).annotate({ description: "With `kind`: a word or phrase, or several (any of them), found where a word begins, whatever its case (\"dizz\" finds dizzy). Give the ways he may have put it: [\"headache\", \"migraine\", \"head hurt\"]." })),
        },
        scope: ({ entry, day, kind, from, to, query }) => ({
          op: "logbook_read",
          ...(entry === undefined ? {} : { entry }),
          ...(day === undefined ? {} : { day }),
          ...(kind === undefined ? {} : { kind }),
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
          ...(query === undefined ? {} : { query: true }),
        }),
        run: ({ entry, day, kind, from, to, query }) =>
          Effect.gen(function* () {
            if ([entry, day, kind].filter((one) => one !== undefined).length !== 1) return yield* new ToolRefused({ message: `give an entry's number (entry), a day (day) or kind ${MEDICAL}, one of them` });
            if (kind === undefined && (from !== undefined || to !== undefined || query !== undefined)) return yield* new ToolRefused({ message: `from, to and query search his medical reports: give them with kind ${MEDICAL}` });
            if (from !== undefined && to !== undefined && to < from) return yield* new ToolRefused({ message: `to (${to}) is before from (${from})` });
            if (kind !== undefined) {
              const words = (typeof query === "string" ? [query] : (query ?? [])).map((word) => word.trim()).filter((word) => word !== "");
              const reports = logbook.find({ from: from ?? null, to: to ?? null, words });
              return { kind, found: reports.length, entries: reports.map(entryWhole) };
            }
            if (day !== undefined) return { day, entries: logbook.onDay(day).map(entryWhole) };
            const found = logbook.get(entry!);
            if (found === null) return yield* new ToolRefused({ message: `there is no logbook entry ${entry}` });
            return { entry: entryWhole(found) };
          }),
      }),
      defineTool({
        name: "logbook_remove",
        title: "Erase a logbook entry",
        description:
          "Erases a logbook entry for good, by the number logbook_add answered, as a Delete on the Events page does: what it was, its note, the words that asked for it, its edits and what the archive's record of edits kept of it; nothing puts it back. Nothing of it is left in the archive's databases but a trace that an entry was (its number, when it was, who logged it and when); backups made before still hold it, and what an agent already read of it stays in that agent's transcript. For an entry logged by mistake. Answers the entry's number, day and time, never what it was.",
        access: "write",
        input: { entry: Schema.Number.annotate({ description: "The entry's number." }) },
        scope: ({ entry }) => ({ op: "logbook_remove", entry }),
        run: ({ entry }) =>
          Effect.gen(function* () {
            const removed = writes.erase(entry, yield* Clock.currentTimeMillis);
            if (removed === null) return yield* new ToolRefused({ message: `there is no logbook entry ${entry}` });
            // Never its label: what a tool answers is kept in the agent's transcript, which the archive keeps too.
            return { erased: { entry: removed.id, day: calendarDayAt(removed.day, removed.time), time: removed.time } };
          }),
      }),
    ],
  };
}
