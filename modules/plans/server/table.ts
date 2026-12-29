// The Plans table on the Events page's Tables (sdk/server.ts's `tabs`): each plan on the calendar (plans.ts's rows),
// when it ran and how long (times.ts: by his word, else his location, else as planned; none for an all-day one, its Day
// saying which), where those times came from, when it was planned for, what, where it says, its calendar,
// his answer, his word on it (words.ts: he went, or missed it, in his own words), where it stands (standing.ts:
// confirmed, unproven, missed, only planned), which sources support it, and the event it is part of, the same outing
// (parts.ts: a hangout he logged), said by its kind and time as the calendar has it now (never its people's names, which
// its own card says), whose row in the calendar it names by the calendar's own id (`partOf`, a row's id on the Events
// calendar), so the calendar draws the plan inside that event's card. Its Stands filter is what the
// Plans kind on the Events calendar (../calendarKind.ts) asks for, whose cards it opens: the confirmed and the
// unproven, unless his whole Google calendar is ticked in.

import { sourceTab, timeText, type SourceRow } from "life-archive/sdk/server.ts";
import { PLANS, PLANS_NAME } from "../wire.ts";
import { ANSWER_WORDS, STANDING_NAMES, wordCell } from "../calendarKind.ts";
import { PLAN_ROW_KIND } from "./plans.ts";
import { STANDINGS, SUPPORT_WORDS, type Support } from "./standing.ts";
import { asPlannedMark, TIME_SOURCES, timesFromWords, type TimeSource } from "./times.ts";

/** The sources that support a plan, in words ("His calendar, His location"). */
const sourcesWords = (sources: string): string => sources.split(",").filter((one) => one in SUPPORT_WORDS).map((one) => SUPPORT_WORDS[one as Support["source"]]).join(", ");

const timeSource = (value: unknown): TimeSource => ((TIME_SOURCES as readonly unknown[]).includes(value) ? (value as TimeSource) : "plan");

export const PLANS_TAB = sourceTab({
  kind: PLANS,
  label: PLANS_NAME,
  noun: ["plan", "plans"],
  module: PLANS,
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "day", label: "Day", kind: "text", width: 120, sortable: true },
    { key: "what", label: "What", kind: "text", width: 240 },
    { key: "where", label: "Where", kind: "text", width: 220 },
    { key: "length", label: "Length", kind: "duration", width: 100, numeric: true, sortable: true },
    { key: "times", label: "Times from", kind: "text", width: 170 },
    { key: "planned", label: "Planned", kind: "time", width: 175 },
    { key: "plannedLength", label: "Planned length", kind: "duration", width: 100, numeric: true },
    { key: "calendar", label: "Calendar", kind: "text", width: 140 },
    { key: "answer", label: "His answer", kind: "text", width: 110 },
    { key: "word", label: "His word", kind: "text", width: 260 },
    { key: "standing", label: "Stands", kind: "text", width: 120 },
    { key: "sources", label: "Sources", kind: "text", width: 220 },
    { key: "part", label: "Part of", kind: "text", width: 200 },
  ],
  sort: "when",
  undated: { when: "all_day = 1", day: "day" },
  splits: [],
  sorts: { when: "at", day: "at", length: "length" },
  source: `
    SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.day, (e.at_end - e.at) / 1000 AS length,
      e.facts ->> '$.allDay' AS all_day, e.facts ->> '$.title' AS what, e.facts ->> '$.location' AS place,
      e.facts ->> '$.plannedAt' AS planned_at, e.facts ->> '$.plannedEnd' AS planned_end, e.facts ->> '$.startFrom' AS start_from, e.facts ->> '$.endFrom' AS end_from,
      e.facts ->> '$.calendar' AS calendar, e.facts ->> '$.answer' AS answer, e.facts ->> '$.tentative' AS tentative,
      e.facts ->> '$.went' AS went, e.facts ->> '$.heard' AS heard, e.facts ->> '$.standing' AS standing, e.facts ->> '$.sources' AS sources,
      h.id AS part_of, h.kind AS part_kind, h.at AS part_at
    FROM event e
    -- The event it is part of is another module's row: the calendar's whole table, main.event, by its key, said as it is now.
    LEFT JOIN main.event h ON h.module = e.facts ->> '$.partModule' AND h.origin = e.facts ->> '$.partOrigin' AND h.native_id = e.facts ->> '$.partNativeId'
    WHERE e.kind = '${PLAN_ROW_KIND}'`,
  filters: [{ key: "standing", label: "Stands", kind: "choice", expr: "standing", name: (value) => STANDING_NAMES[value] ?? value, order: [...STANDINGS] }],
  measures: [{ key: "plans", label: "Plans", unit: "count", expr: "count(r.id)" }],
  row: (raw: SourceRow) => {
    const ran = { startFrom: timeSource(raw.start_from), endFrom: timeSource(raw.end_from) };
    const timed = Number(raw.all_day) !== 1;
    return {
      id: String(raw.id),
      cells: {
        when: timed ? raw.at : null,
        day: String(raw.day),
        what: String(raw.what ?? "") || "Untitled",
        where: raw.place ? String(raw.place) : null,
        length: Number(raw.length),
        times: timed ? timesFromWords(ran) : null,
        asPlanned: timed ? asPlannedMark(ran) : null,
        planned: !timed || raw.planned_at === null ? null : Number(raw.planned_at),
        plannedLength: raw.planned_at === null || raw.planned_end === null ? null : (Number(raw.planned_end) - Number(raw.planned_at)) / 1000,
        calendar: raw.calendar ? String(raw.calendar) : null,
        answer: ANSWER_WORDS[String(raw.answer) as keyof typeof ANSWER_WORDS] ?? String(raw.answer),
        tentative: Number(raw.tentative) === 1 ? "yes" : null,
        word: raw.heard ? wordCell(raw.went === null ? null : String(raw.went), String(raw.heard)) : null,
        standing: raw.standing ? (STANDING_NAMES[String(raw.standing)] ?? String(raw.standing)) : null,
        sources: raw.sources ? sourcesWords(String(raw.sources)) : null,
        // The event it is part of, by its kind and time, and its row by the calendar's own id: none when that event is gone from the calendar.
        part: raw.part_of === null || raw.part_of === undefined ? null : `the ${String(raw.part_kind)} at ${timeText(Number(raw.part_at))}`,
        partOf: raw.part_of === null || raw.part_of === undefined ? null : String(raw.part_of),
      },
    };
  },
});
