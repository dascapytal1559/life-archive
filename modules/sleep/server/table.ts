// The Sleep table, the module's (sdk/server.ts's `tabs`), among the tables the Events page's Tables lists, and the
// Sleep kind's cards on the calendar (../calendarKind.ts): every night a sleep tracker recorded (the calendar's
// sleep_night rows, this module's, calendar.ts), one row each: when it began (in bed), the night it is (the rituals day
// he went to bed in), its four times, how long he slept (which the calendar's sleep says: "Sleep 8.4hr") and how long
// he had been awake before he lay down ("14hr day", "5hr" after a nap; its In bed says it: "In bed after 14hr day"),
// and, in no column, the night's gaps, which its cards draw as his getting up and going back to bed.
// Read only: the times are the tracker's, and an import brings them.

import { dateText, dayStart, sourceTab, type SourceRow } from "life-archive/sdk/server.ts";
import { awakeText, SLEEP_CALENDAR, SLEEP_TIME_WORDS } from "../calendarKind.ts";
import { SLEEP } from "../wire.ts";
import { SLEEP_NIGHT_KIND } from "./calendar.ts";

/** A fact's number, else null. */
const numberOf = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export const SLEEP_TAB = sourceTab({
  kind: SLEEP_CALENDAR.kind,
  label: "Sleep",
  noun: ["night or nap", "nights and naps"],
  module: SLEEP,
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "night", label: "Night of", kind: "text", width: 130, sortable: true },
    { key: "bed", label: SLEEP_TIME_WORDS.bed, kind: "time", width: 175 },
    { key: "asleep", label: SLEEP_TIME_WORDS.asleep, kind: "time", width: 175 },
    { key: "woke", label: SLEEP_TIME_WORDS.woke, kind: "time", width: 175 },
    { key: "up", label: SLEEP_TIME_WORDS.up, kind: "time", width: 175 },
    { key: "slept", label: "Slept", kind: "duration", width: 110, numeric: true },
    { key: "awake", label: "Awake before", kind: "text", width: 120 },
  ],
  sort: "when",
  sorts: { when: "at", night: "night" },
  splits: [],
  filters: [],
  source: `
    SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.facts ->> '$.night' AS night,
      e.facts ->> '$.bed' AS bed, e.facts ->> '$.asleep' AS asleep, e.facts ->> '$.woke' AS woke, e.facts ->> '$.up' AS up,
      e.facts ->> '$.slept' AS slept, e.facts ->> '$.awake' AS awake, e.facts ->> '$.nap' AS nap, e.facts ->> '$.gaps' AS gaps
    FROM event e
    WHERE e.kind = '${SLEEP_NIGHT_KIND}'`,
  measures: [{ key: "nights", label: "Nights", unit: "count", noun: ["night", "nights"], expr: "count(r.id) - count(r.nap)" }],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    cells: {
      when: raw.at,
      night: raw.night === null ? null : dateText(dayStart(String(raw.night))),
      bed: numberOf(raw.bed),
      asleep: numberOf(raw.asleep),
      woke: numberOf(raw.woke),
      up: numberOf(raw.up),
      slept: numberOf(raw.slept),
      awake: awakeText(numberOf(raw.awake), raw.nap !== null),
      gaps: raw.gaps === null || raw.gaps === undefined ? null : String(raw.gaps),
    },
  }),
});
