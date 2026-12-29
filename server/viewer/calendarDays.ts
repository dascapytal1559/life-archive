// The calendar's day summaries, for the Events calendar's page (viewer/wire.ts's CALENDAR_DAYS_API): over a range of
// days, every day row the calendar holds (shape `day`: one owner's total of some kind for one of the calendar's days,
// src/calendarDay.ts), each as its owner pushed it, with the names of the people they name and who of everyone on the
// days each owner hides, from the owners (server/calendar/owners.ts). The calendar's database is the contract: the core
// reads every day row the same way and knows no module and no kind; the page's kind that declares a row reads its
// summary (viewer/console/calendar/). Read from the calendar alone, leaving out the rows of every module switched off
// or broken (Reads' `off`): its rows stay in the calendar (push.ts), but it contributes nothing to what the page shows.

import { calendarDayStart } from "../../src/calendarDay.ts";
import { movedCloses, settledCloses } from "../../src/dayCloses.ts";
import { addDays, dayStart, isDay } from "../../src/time.ts";
import { ownerOf } from "../calendar/owners.ts";
import { InvalidInputError } from "../errors.ts";
import type { CalendarDaysAnswer, DayRow, DaySummary } from "../../viewer/wire.ts";
import type { Reads } from "./tab.ts";

/** The condition leaving out the rows of the modules in `off` (a JSON array of ids, the query's last bound value); written for the table `event`, or `e.` before it as the table is aliased. */
const LIVE = "module NOT IN (SELECT value FROM json_each(?))";

/** The range asked for, as the query string gives it: from (a day) to (the day after the last). */
export function readDaysAsk(params: URLSearchParams): { from: string; to: string } {
  const from = params.get("from");
  const to = params.get("to");
  if (from === null || !isDay(from)) throw new InvalidInputError(`from is a day, YYYY-MM-DD, not ${JSON.stringify(from)}`);
  if (to === null || !isDay(to)) throw new InvalidInputError(`to is a day, YYYY-MM-DD, not ${JSON.stringify(to)}`);
  if (to <= from) throw new InvalidInputError("to must be after from");
  return { from, to };
}

/**
 * The day rows of the days in [from, to), a day each (a day with none left out), each day's by module, then kind, then
 * as the calendar keeps them; the names of the people they name, by module; and who of everyone on the days each
 * module that hides people hides.
 */
export function calendarDays(reads: Reads, { from, to }: { from: string; to: string }): CalendarDaysAnswer {
  // Bound as a JSON array of module ids, to every query below: `module NOT IN (SELECT value FROM json_each(?))`.
  const off = JSON.stringify([...reads.off]);
  const stored = reads.calendar
    .prepare(`SELECT day, module, kind, people, summary FROM event WHERE shape = 'day' AND day >= ? AND day < ? AND ${LIVE} ORDER BY day, module, kind, id`)
    .all(from, to, off) as Array<{ day: string; module: string; kind: string; people: string; summary: string | null }>;
  const days: DaySummary[] = [];
  // The people the day rows name, by module.
  const named = new Map<string, Set<number>>();
  for (const raw of stored) {
    const row: DayRow = {
      module: raw.module,
      kind: raw.kind,
      people: JSON.parse(raw.people) as number[],
      summary: raw.summary === null ? {} : (JSON.parse(raw.summary) as DayRow["summary"]),
    };
    if (days.at(-1)?.day !== raw.day) days.push({ day: raw.day, rows: [] });
    days.at(-1)!.rows.push(row);
    if (row.people.length > 0) addAll(named, row.module, row.people);
  }
  const people: CalendarDaysAnswer["people"] = {};
  for (const [module, ids] of named) {
    const list = [...ids].sort((a, b) => a - b);
    const names = ownerOf(reads.owners, module).labelPeople(list);
    people[module] = Object.fromEntries(list.map((id) => [id, names[id] ?? `Person ${id}`]));
  }
  return { days, people, hidden: hiddenOn(reads, named, from, to, off), closes: movedCloses(settledCloses(addDays(from, -1), to)) };
}

/**
 * Of everyone on the days, by module (the people its day rows name, `named`, and everyone on its moments over the
 * calendar's days [from, to)), those its owner hides; for each module whose owner hides anyone, and only those it hides.
 */
function hiddenOn(reads: Reads, named: ReadonlyMap<string, ReadonlySet<number>>, from: string, to: string, off: string): CalendarDaysAnswer["hidden"] {
  const hiders = [...reads.owners].filter(([module, owner]) => owner.hiddenPeople && !reads.off.has(module)).map(([module]) => module);
  if (hiders.length === 0) return {};
  const everyone = new Map<string, Set<number>>();
  for (const [module, ids] of named) if (hiders.includes(module)) addAll(everyone, module, ids);
  // A moment kept as a date alone (a hangout with no time) is at its date's midnight, before its day's 06:00: read from the first date's midnight.
  for (const row of reads.calendar
    .prepare(
      `SELECT DISTINCT e.module AS module, p.value AS id FROM event e, json_each(e.people) p
       WHERE e.module IN (SELECT value FROM json_each(?)) AND e.shape = 'moment' AND e.at >= ? AND e.at < ? AND e.${LIVE}`,
    )
    .all(JSON.stringify(hiders), dayStart(from), calendarDayStart(to), off) as Array<{ module: string; id: number }>) addAll(everyone, row.module, [row.id]);
  const hidden: CalendarDaysAnswer["hidden"] = {};
  for (const [module, ids] of everyone) {
    const hides = ownerOf(reads.owners, module).hiddenPeople?.([...ids].sort((a, b) => a - b)) ?? [];
    if (hides.length > 0) hidden[module] = hides;
  }
  return hidden;
}

/** Adds `ids` to `module`'s set in `sets`, making it when it is not there yet. */
function addAll(sets: Map<string, Set<number>>, module: string, ids: Iterable<number>): void {
  const set = sets.get(module) ?? sets.set(module, new Set()).get(module)!;
  for (const id of ids) set.add(id);
}
