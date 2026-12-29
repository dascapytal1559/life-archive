// The plans module's tools at the archive's MCP door (docs/agents.md):
//
//   plans_to_confirm     facts  the plans on his calendars over some days, each checked against his location history
//                               and his photographs (corroborate.ts): likely, his phone elsewhere, or still a plan, with
//                               the evidence named and one line saying both, and when it ran (times.ts: his word, else
//                               his location, else the plan's own times, said as such); what the morning briefing's
//                               "Events to confirm" proposes from
//   plans_places         facts  the places taught by name, which a plan's words are found by
//   plans_place_teach    write  teaches a place by name, with its coordinates: every plan that names it is found from then on
//   plans_place_remove   write  forgets one, for good (an erase: tool.ts's ERASING_TOOL)
//   plans_word           write  keeps his word on a plan, as he told the agent: whether he went, when it began or ended
//                               for him, his words verbatim (words.ts); it wins over what the other sources say
//   plans_word_remove    write  takes a word an agent kept back, erasing it for good
//   plans_calendars      facts  his Google calendars an event can be added to (adding.ts), asked of Google
//   plans_event_add      write  adds an event to one of them, inviting no one: a plan, never a thing that happened
//   plans_event_remove   write  takes back an event plans_event_add added, and nothing else
//
// His journal's word on his plans is read by the day reconcile (modules/reconcile/), kept here through the module's
// service (dayPlans.ts), and shows in plans_to_confirm the same way.
//
// A plan is never logged as something that happened here: an agent proposes a likely one to him, and logs it (a
// hangout, an entry) only on his word, through the tool that logs that kind of thing.

import { addDays, calendarDayOf, calendarDayStart, Clock, defineTool, Effect, isDay, isoAt, Schema, ToolRefused, type AgentTool, type ModuleAgents, type ModuleCalendar, wallClockNear } from "life-archive/sdk/server.ts";
import { addEvent, removeEvent, writableCalendars, type Adding } from "./adding.ts";
import { checkAndKeep, recheckNaming, type HeardCheck } from "./checks.ts";
import { LEAST_NEAR_MS, MIN_NEAR_MS, MOST_UNKNOWN_MS, SLACK_MS, type Checked } from "./corroborate.ts";
import { MAX_PLAN_MS } from "./days.ts";
import { forgetPlace, NAMED_RADIUS_M, TAUGHT_RADIUS_M, taughtPlaces, teachPlace } from "./places.ts";
import { planNumbered, rowsOf, type PlanRows } from "./plans.ts";
import { forgetWord, keepWord, sourceWords, unkeepable, wordNumbered, type Word } from "./words.ts";

/** The most days one call checks. */
export const MOST_DAYS = 31;

/** His word on a plan as an agent reads it: its number, whether he went, the times he gave, his words, and where and when he said them. */
const wordTold = (word: Word) => ({
  word: word.id,
  went: word.went,
  ...(word.start === null ? {} : { start: isoAt(word.start) }),
  ...(word.end === null ? {} : { end: isoAt(word.end) }),
  words: word.words,
  from: sourceWords(word),
  said: isoAt(word.saidAt),
});

/** A plan as an agent reads it, checked, with his word on it and when it ran (times.ts), the plan's own times apart. */
const told = ({ plan, place, verdict, why, evidence, line, word, ran }: HeardCheck) => ({
  plan: plan.id,
  title: plan.title,
  location: plan.location,
  start: isoAt(ran.start),
  end: isoAt(ran.end),
  timesFrom: { start: ran.startFrom, end: ran.endFrom },
  planned: { start: isoAt(plan.start), end: isoAt(plan.end) },
  allDay: plan.allDay !== null,
  calendar: plan.calendarName,
  answer: plan.answer,
  others: plan.others,
  verdict,
  why,
  place: place ? { label: place.label, from: place.from, radiusM: place.radiusM, how: place.how } : null,
  evidence: evidence.map((one) => ({ source: one.source, from: isoAt(one.from), to: isoAt(one.to), ...(one.count === null ? {} : { count: one.count }), words: one.words })),
  his: word === null ? null : wordTold(word),
  line,
});

const Day = (what: string) => Schema.String.annotate({ description: `${what}: a day, YYYY-MM-DD (the archive's day, 06:00 to 06:00).` });

const RULE = [
  `A plan is checked once it has ended, when he did not decline it, and its place is found: a place taught by name (plans_place_teach) that its location names as whole words (else its title does), else its location's first part as the location history names a place (home, work, or a place Google named a visit; within ${NAMED_RADIUS_M} m), else the venue the day reconcile looked up by the words its title, location or his words name, near where he was (a venue of that name in the open places list kept on his Mac, else on a map, never a suburb, or a place named so where he was; \`place.how\` says what was found).`,
  `Its window is its time widened by ${SLACK_MS / 60_000} minutes each side. His location agrees when his iPhone's recorder or Google's Timeline has him within the place's radius in the window for at least ${MIN_NEAR_MS / 60_000} minutes (or half the plan, when it is shorter, but never less than ${LEAST_NEAR_MS / 60_000}); his photographs agree when one of his own was taken there in the window.`,
  `A plan all day or longer than ${MAX_PLAN_MS / 3600_000} hours is checked over the whole of its days, and is listed on each of them: likely when one photograph of his, or ${MIN_NEAR_MS / 60_000} minutes of his phone, was in its place on any of them. Its place may be an area (a town, a park), never one that holds his home; it is never \`elsewhere\`.`,
  `\`likely\`: either agrees, each named in \`evidence\`. \`elsewhere\`: neither, and his location history has him somewhere else through the whole plan (no more than ${MOST_UNKNOWN_MS / 60_000} minutes of it unrecorded at a time), never near the place in the window. \`plan\`: neither, saying \`why\` (not ended, declined, no place known by its words, no record over it, records over only part of it, near only briefly).`,
  "His own word wins over all of that: `went` when he said he went (in his journal, or to an agent, plans_word), `missed` when he said he did not, the other sources' evidence still given; `his` is his word (whether he went, the times he gave, his words, where and when he said them), the latest he said.",
  "The calendar's times are only the plan: `start` and `end` are when it ran, each end the times he gave first, else when his location had him arriving at and leaving its place (the earliest and latest his iPhone's recorder or Google's Timeline had him there, within its window), else the plan's own; `timesFrom` says which for each end (`word`, `location` or `plan`, or `start` for an end none of them gives at or after its start: the end not known, a moment at its start), and `planned` holds the calendar's times. His photographs never time a plan, and a plan he missed keeps the plan's times.",
].join(" ");

/** When he said it, as an agent gives it. */
const SAID_DESCRIPTION = "When he said it: the offset-bearing time his message arrived (\"2026-12-05T09:12:00+11:00\"); now when left out.";

/** When an event begins or ends, as plans_event_add takes it. */
const EVENT_TIME = "a day, YYYY-MM-DD, for an event all day; else a time, YYYY-MM-DDTHH:MM in his time zone (\"2026-12-10T15:30\"), or with its offset (\"2026-12-10T15:30:00+11:00\")";

/**
 * The module's tools, over its plans as rows (`rows`: its database), his word on a plan pushed into `calendar` as it is
 * kept, and each plan whose check says something new (a check, a place taught or forgotten); events added to his
 * calendars through `adding`.
 */
export function plansAgents(rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, adding: Adding): ModuleAgents {
  const { db } = rows;
  const tools: AgentTool[] = [
    defineTool({
      name: "plans_to_confirm",
      title: "Plans on his calendar, checked against where he was",
      description: [
        `The plans on the owner's Google calendars on the archive days from \`from\` to \`to\` (both YYYY-MM-DD, at most ${MOST_DAYS} days; yesterday when neither is given), oldest first, each checked against his location history and his photographs.`,
        "Calendar items alone are not enough: he does not go to everything on his calendar, so a plan is never something that happened on its own word.",
        RULE,
        "Each with `plan` (its number), `title`, `location` (as written in the calendar), `start` and `end` (when it ran, as said above), `timesFrom`, `planned`, `allDay`, `calendar`, `answer` (own, accepted, tentative, not-answered), `others` (how many others it names), `verdict`, `why`, `place` (the place it was found at, and how), `evidence`, `his` (his word on it, or null), and `line`, the plan and what agrees in one line (\"calendar: Coffee in Cremorne 3:30 pm–5:30 pm; phone: Cremorne 3:33 pm–5:19 pm\").",
        "What it finds is kept as each plan's check, which the plan's standing on his archive's calendar (confirmed by two sources, unproven, missed) is read from.",
        "Propose each `likely` one to him to confirm, saying its `line`; never propose one he said he missed, and one he said he went to needs no confirming of whether he went. One with no place known by its words may be found by teaching a place with plans_place_teach, when you know its coordinates. Log one as something that happened (a hangout, an entry) only on his word, at its `start` and `end`; where `timesFrom` says `plan` for an end, that end is only the calendar's, and where it says `start`, the end is not known at all, so ask him when it ran rather than log the calendar's time or a moment as what happened.",
      ].join(" "),
      access: "facts",
      input: {
        from: Schema.optionalKey(Day("The first day")),
        to: Schema.optionalKey(Day("The last day (from's day when left out)")),
      },
      run: (input) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const first = input.from ?? input.to ?? addDays(calendarDayOf(now), -1);
          const last = input.to ?? first;
          if (!isDay(first) || !isDay(last)) return yield* new ToolRefused({ message: "from and to are days, YYYY-MM-DD" });
          if (last < first) return yield* new ToolRefused({ message: `to (${last}) is before from (${first})` });
          if (addDays(first, MOST_DAYS - 1) < last) return yield* new ToolRefused({ message: `at most ${MOST_DAYS} days: ask for them in parts` });
          const checked = yield* checkAndKeep(rows, calendar, calendarDayStart(first), calendarDayStart(addDays(last, 1)));
          const count = (verdict: Checked["verdict"]) => checked.filter((one) => one.verdict === verdict).length;
          return { from: first, to: last, went: count("went"), missed: count("missed"), likely: count("likely"), elsewhere: count("elsewhere"), plans: checked.map(told) };
        }),
      scope: (input) => ({ from: input.from, to: input.to }),
    }),
    defineTool({
      name: "plans_places",
      title: "Places taught by name",
      description: "Every place taught by name (plans_place_teach), which a plan's location or title is found by: its `label`, coordinates, `radiusM`, when and by whom it was taught.",
      access: "facts",
      input: {},
      run: () => Effect.sync(() => ({ places: taughtPlaces(db).map((place) => ({ ...place, taughtAt: isoAt(place.taughtAt) })) })),
      scope: () => ({}),
    }),
    defineTool({
      name: "plans_place_teach",
      title: "Teach a place by name",
      description: [
        "Teaches the archive where a place a plan names is, by its name and coordinates, so every plan whose location (or title) names it, as whole words in any case, is found there from then on, and every plan before naming it is checked again. For a place he names himself: a plan no taught name places is looked up by its words near where he was by the day reconcile, with nothing taught.",
        `Give the place's \`label\` as plans name it ("Cremorne", "Market Hall"), its \`lat\` and \`lng\`, and \`radiusM\`, how near counts (${TAUGHT_RADIUS_M} m unless said: a building ${TAUGHT_RADIUS_M} or less, a suburb a kilometre or more). A label taught before is taught again. Where a location names several taught places, the longest name wins (a street before its suburb).`,
        "Teach only coordinates you know to be that place's; for a friend's home, only on his word. Answers what was taught, and the undo.",
      ].join(" "),
      access: "write",
      input: {
        label: Schema.String.annotate({ description: "The place's name as plans name it." }),
        lat: Schema.Number.check(Schema.isBetween({ minimum: -90, maximum: 90 })),
        lng: Schema.Number.check(Schema.isBetween({ minimum: -180, maximum: 180 })),
        radiusM: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 10, maximum: 20_000 }))),
      },
      // The call log keeps no place's name or coordinates, as the location history's keeps none.
      scope: () => ({ op: "plans_place_teach" }),
      run: (input, call) =>
        Effect.gen(function* () {
          if (!input.label.trim()) return yield* new ToolRefused({ message: "label is the place's name" });
          const before = taughtPlaces(db).find((place) => place.label.toLowerCase() === input.label.trim().toLowerCase()) ?? null;
          const now = yield* Clock.currentTimeMillis;
          const taught = teachPlace(db, input, call.agent, now);
          const checked = yield* recheckNaming(rows, calendar, taught.label);
          return {
            checked,
            taught: { ...taught, taughtAt: isoAt(taught.taughtAt) },
            undo: before
              ? `plans_place_teach with label ${JSON.stringify(before.label)}, lat ${before.lat}, lng ${before.lng} and radiusM ${before.radiusM}`
              : `plans_place_remove with label ${JSON.stringify(taught.label)}`,
          };
        }),
    }),
    defineTool({
      name: "plans_place_remove",
      title: "Forget a place taught by name",
      description: "Forgets a place taught by name (plans_places lists them), for good: plans that named it are no longer found there, and are checked again. Answers whether there was one.",
      access: "write",
      input: { label: Schema.String.annotate({ description: "The place's name, as it was taught (any case)." }) },
      scope: () => ({ op: "plans_place_remove" }),
      run: ({ label }) =>
        Effect.gen(function* () {
          const forgotten = forgetPlace(db, label);
          if (forgotten) yield* recheckNaming(rows, calendar, label.trim());
          return { forgotten };
        }),
    }),
    defineTool({
      name: "plans_word",
      title: "Keep his word on a plan",
      description: [
        "Keeps what the owner told you of a plan on his calendar (plans_to_confirm gives each plan's number): whether he went (`went`: yes or no; \"I didn't make it\", \"slept through it\", \"it was called off\" are no), and when it began or ended for him (`start`, `end`, 24-hour HH:MM, a start taken on whichever date puts it nearest the plan's start, an end nearest the plan's end), whichever he said, with his words verbatim (`words`).",
        "His word wins over what his location history and photographs say: plans_to_confirm then says `went` or `missed`, and the Events calendar shows it on the plan; the times he gave are when it ran, there and in plans_to_confirm's `start` and `end`, before his location's. The latest he said of a plan is his word on it; his journal's, which the archive's day reconcile reads once it is filed, counts by when it was written.",
        "Keep only what he said outright; a plan is never logged here as a thing that happened (a hangout, an entry), which stays its own tool's, on his word. Answers the word's number and the undo.",
      ].join(" "),
      access: "write",
      input: {
        plan: Schema.Number.annotate({ description: "The plan's number, as plans_to_confirm gives it." }),
        went: Schema.optionalKey(Schema.Literals(["yes", "no"]).annotate({ description: "Whether he went: yes, or no (he missed it, did not make it, it was called off); left out when he said neither." })),
        start: Schema.optionalKey(Schema.String.annotate({ description: "When it began for him, 24-hour HH:MM, only when he said." })),
        end: Schema.optionalKey(Schema.String.annotate({ description: "When it ended for him, 24-hour HH:MM, only when he said." })),
        words: Schema.String.annotate({ description: "His words, verbatim." }),
        said: Schema.optionalKey(Schema.String.annotate({ description: SAID_DESCRIPTION })),
      },
      // The call log keeps the plan's number and what was said of it, never his words.
      scope: (input) => ({ op: "plans_word", plan: input.plan, ...(input.went === undefined ? {} : { went: input.went }), ...(input.start === undefined ? {} : { start: true }), ...(input.end === undefined ? {} : { end: true }) }),
      run: (input, call) =>
        Effect.gen(function* () {
          const plan = planNumbered(db, input.plan);
          if (plan === null || plan.gone) return yield* new ToolRefused({ message: `there is no plan ${input.plan} on his calendar: plans_to_confirm gives each plan's number` });
          // A time he gave, the one nearest `near` (the plan's start for a start, its end for an end); undefined for one that is no time.
          const at = (time: string | undefined, near: number): number | null | undefined =>
            time === undefined || time === "" ? null : /^([01]?\d|2[0-3]):[0-5]\d$/.test(time) ? wallClockNear(near, time) : undefined;
          const start = at(input.start, plan.start);
          const end = at(input.end, plan.end);
          if (start === undefined) return yield* new ToolRefused({ message: "start is a time, 24-hour HH:MM" });
          if (end === undefined) return yield* new ToolRefused({ message: "end is a time, 24-hour HH:MM" });
          const now = yield* Clock.currentTimeMillis;
          const saidAt = input.said === undefined ? now : Date.parse(input.said);
          if (Number.isNaN(saidAt)) return yield* new ToolRefused({ message: "said is an offset-bearing time, such as 2026-12-05T09:12:00+11:00" });
          const word = { planId: plan.id, went: input.went ?? null, start, end, words: input.words.trim(), source: "agent" as const, journalDay: null, saidAt, keptBy: call.agent, keptAt: now };
          const not = unkeepable(word);
          if (not !== null) return yield* new ToolRefused({ message: `nothing kept: ${not}` });
          const kept = keepWord(db, word);
          calendar.push(rowsOf(rows, [plan.id]));
          return { plan: plan.id, title: plan.title, kept: wordTold(kept), undo: `plans_word_remove with word ${kept.id}` };
        }),
    }),
    defineTool({
      name: "plans_word_remove",
      title: "Take back his word on a plan",
      description: "Takes back a word an agent kept on a plan (plans_word), by its number, erasing it for good: the word he said before it, if any, is his word on the plan again. His journal's words are not taken back here: they follow his journal, which the day reconcile reads again whenever it is written. Answers the plan and whether there was one.",
      access: "write",
      input: { word: Schema.Number.annotate({ description: "The word's number, as plans_word answered it." }) },
      scope: ({ word }) => ({ op: "plans_word_remove", word }),
      run: ({ word: id }) =>
        Effect.gen(function* () {
          const word = wordNumbered(db, id);
          if (word === null) return yield* new ToolRefused({ message: `there is no word ${id} on a plan` });
          if (word.source === "journal") return yield* new ToolRefused({ message: `word ${id} is his journal's (of ${word.journalDay}): change the journal, and the day reconcile reads it again` });
          forgetWord(db, id);
          calendar.push(rowsOf(rows, [word.planId]));
          return { forgotten: id, plan: word.planId };
        }),
    }),
    defineTool({
      name: "plans_calendars",
      title: "His calendars an event can be added to",
      description: "The owner's Google calendars an event can be added to (plans_event_add), asked of Google: each one's `account`, its id (`calendar`), `name`, whether it is the account's `primary`, whether he `owned` it (only one he owns is read back as plans; another he may only change the events of) and whether the archive's sign-in `adds` events to it; and each account signed in to whose calendars could not be read now, with why (`unread`, left out when none).",
      access: "facts",
      input: {},
      run: () => Effect.map(writableCalendars(adding), ({ calendars, unread }) => ({ calendars, ...(unread.length > 0 ? { unread } : {}) })),
      scope: () => ({}),
    }),
    defineTool({
      name: "plans_event_add",
      title: "Add an event to his calendar",
      description: [
        "Adds an event to one of the owner's Google calendars, through the archive's own sign-in to it, inviting no one and telling no one: `calendar` (its name or id, as plans_calendars lists them), `title`, `start` and `end`, and his `place` and `notes` when he gave them.",
        "All day: `start` its first day and `end` its last (the same day unless said). Else `start` and `end` are times, in his time zone unless an offset is given.",
        "It is a plan on his calendar, as any event there: it comes back in plans_to_confirm like the rest, never as a thing that happened. Add only what he asked for. Answers the event's number, its times, `link` (its page in Google Calendar) and the undo (plans_event_remove).",
      ].join(" "),
      access: "write",
      input: {
        calendar: Schema.String.annotate({ description: "The calendar, by its name or id (plans_calendars lists them)." }),
        title: Schema.String.annotate({ description: "What it is, as its title." }),
        start: Schema.String.annotate({ description: `When it begins: ${EVENT_TIME}.` }),
        end: Schema.optionalKey(Schema.String.annotate({ description: "When it ends: an all-day event's last day (its first unless given), else a time as its start is." })),
        place: Schema.optionalKey(Schema.String.annotate({ description: "Where it is, as he said it." })),
        notes: Schema.optionalKey(Schema.String.annotate({ description: "His notes on it, as its description." })),
      },
      // The call log keeps when it is and whether it is all day, never its title, place or notes.
      scope: (input) => ({ op: "plans_event_add", start: input.start, ...(input.end === undefined ? {} : { end: input.end }), place: input.place !== undefined, notes: input.notes !== undefined }),
      run: (input, call) => Effect.flatMap(Clock.currentTimeMillis, (now) => addEvent(db, adding, input, call.agent, now)),
    }),
    defineTool({
      name: "plans_event_remove",
      title: "Take back an event added",
      description: "Deletes an event plans_event_add added, by the number it answered, from his Google calendar for good, telling no one: the undo of plans_event_add. Only an event the archive added is taken back; one he deleted himself since is said so. Answers whether it was taken back.",
      access: "write",
      input: { event: Schema.Number.annotate({ description: "The event's number, as plans_event_add answered it." }) },
      scope: ({ event }) => ({ op: "plans_event_remove", event }),
      run: ({ event }, call) => Effect.flatMap(Clock.currentTimeMillis, (now) => removeEvent(db, adding, event, call.agent, now)),
    }),
  ];
  return {
    about:
      "The plans on his Google calendars, kept as plans, never as things that happened: he does not go to everything on his calendar. `plans_to_confirm` checks each against his location history and his photographs and says which are likely to have happened, the evidence named, for him to confirm, and what he said of each, which wins; `plans_word` keeps what he tells you of one (he went, he missed it, when it ran for him); `plans_place_teach` teaches a place a plan names by its coordinates. `plans_event_add` adds an event he asks for to one of his calendars (`plans_calendars` lists them), through the archive's own sign-in to Google, inviting no one; `plans_event_remove` takes back one it added, and nothing else.",
    tools,
  };
}
