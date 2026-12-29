// The Ritual days table, the module's (sdk/server.ts's `tabs`): one row for each day rituals shows (the calendar's
// ritual_day rows, this module's, pushed from its store: calendar.ts's dayRows, each summed up as ../wire.ts's
// RitualsDaySummary), with which of the day's items were done, not done and not reported yet, by name (a habit by its name on the owner's list, as the day's summary keeps it;
// a required check by its id: its words are the owner's own and stay in rituals), a seconds habit's time held, and how
// many of the day's items were done of those asked. The habits are each person's own list, so the table has no column per habit: a habit's day is
// ticked on the Daily tab, or set done or not from its row in the Rituals table (edits.ts).

import { dateText, sourceTab, type SourceRow } from "life-archive/sdk/server.ts";
import { RITUAL_DAY, type RitualsDaySummary } from "../wire.ts";
import { RITUALS } from "./view.ts";

/** What a habit's day can be set to. */
export const HABIT_CHOICES = [{ value: "done", label: "Done" }, { value: "not_done", label: "Not done" }];

const SOURCE = `
  SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.day, e.summary, e.facts,
    json_array_length(e.summary, '$.done') AS done,
    json_array_length(e.summary, '$.done') + json_array_length(e.summary, '$.notDone') + json_array_length(e.summary, '$.notYet') AS asked
  FROM event e WHERE e.kind = '${RITUAL_DAY}'`;

/** A day's items of one standing, by name ("Water, Wall sit 1:15"), or null for none. */
function listed(items: readonly string[], names: Readonly<Record<string, string>>, held: Readonly<Record<string, string>> = {}): string | null {
  if (items.length === 0) return null;
  return items.map((item) => `${names[item] ?? item}${held[item] ? ` ${held[item]}` : ""}`).join(", ");
}

export const DAYS_TAB = sourceTab({
  kind: "ritual-days",
  label: "Ritual days",
  noun: ["ritual day", "ritual days"],
  module: RITUALS,
  columns: [
    { key: "day", label: "Day", kind: "time", width: 130, sortable: true },
    { key: "done_items", label: "Done", kind: "text", width: 260 },
    { key: "not_done", label: "Not done", kind: "text", width: 200 },
    { key: "not_yet", label: "Not yet", kind: "text", width: 200 },
    { key: "done", label: "Count", kind: "text", width: 90, numeric: true, sortable: true },
  ],
  sort: "day",
  splits: [],
  sorts: { day: "at", done: "done" },
  source: SOURCE,
  undated: { when: "1", day: "day" },
  filters: [],
  measures: [
    { key: "done", label: "Items done", unit: "count", noun: ["item done", "items done"], expr: "coalesce(sum(r.done), 0)" },
    { key: "days", label: "Ritual days", unit: "count", expr: "count(r.id)" },
  ],
  row: (raw: SourceRow) => {
    const summary = JSON.parse(String(raw.summary)) as RitualsDaySummary;
    const names = summary.names ?? {};
    return {
      id: String(raw.id),
      cells: {
        day: dateText(Number(raw.at)),
        done_items: listed(summary.done, names, summary.held),
        not_done: listed(summary.notDone, names),
        not_yet: listed(summary.notYet, names),
        done: `${raw.done}/${raw.asked}`,
      },
    };
  },
});
