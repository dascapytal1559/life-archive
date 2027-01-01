// calendar_day, the core's tool for what happened on a day (coreTools.ts): what the Events calendar's day shows
// (viewer/console/calendar/), read the way it reads it, from the calendar alone (server/viewer/), by the same
// declarations of its kinds (viewer/console/calendar/kinds.ts: each loaded module's `calendar`, in their `order`; the
// core declares none): the day's rows (calendarDays.ts), each kind saying what it holds under its own keys, in the
// kinds' order (each kind's `say`, of its own module's rows alone: a module's own words, such as friend map's how many
// messages and whom the owner messaged and how much), and the rows of each kind of card's table over the day (a module's: friend map's calls and
// hangouts, exercise's workouts, the agents' sessions, which the page reads for no card, its cards never drawn), each
// row as its table's columns say it, with the people it names by name. A day runs as the calendar's do (from
// 06:00 to 06:00 until its night settles it: src/calendarDay.ts), and a card with no time (a hangout he gave no time), kept at its date's midnight,
// is on its date's day, and one over several days on each of its dates, as the calendar places it (its kind's
// `cards.of`, then countedOn). Facts alone: the viewer's tables carry no content. Its description says what a day holds
// in the kinds' own phrases (kind.ts's `says` and `listedAs`), so it promises only what the modules that are on bring.

import { Clock, Effect, Schema } from "effect";
import { calendarDayOf, calendarDayStart, DAY_RUNS, EVENTS_DAY_BEGINS } from "../../src/calendarDay.ts";
import { addDays, isDay, isoAt } from "../../src/time.ts";
import { countedOn, kindFilters, readFrom } from "../../viewer/console/calendar/calendar.ts";
import type { CalendarKind } from "../../viewer/console/calendar/kind.ts";
import { lengthText } from "../../viewer/format.ts";
import type { Cell, Filters, LinkCell, PageCell, Row } from "../../viewer/wire.ts";
import { UnavailableError } from "../errors.ts";
import { WhereCopy, type EntryWhere } from "../calendar/where.ts";
import { calendarDays } from "../viewer/calendarDays.ts";
import { ViewerDb } from "../viewer/connection.ts";
import { keyOf } from "../calendar/rows.ts";
import type { Reads, Tab } from "../viewer/tab.ts";
import { rowsOf } from "../viewer/tabs.ts";
import { defineTool, ToolRefused } from "./tool.ts";

/** What a kind's table is asked for on the day: every row its menu's ticks could show (every tick on: all calls). */
const everyTick = (kind: CalendarKind): ReadonlySet<string> => new Set(kind.options?.ticks.map((tick) => tick.key) ?? []);

/** The most rows of one table a day answers; a day with more says so. */
const MOST_ROWS = 200;

/** The most rows of one table read for a day, before those on another day (the small hours' undated ones) are left out. */
const MOST_READ = 500;

const isPeople = (cell: Cell): cell is { ids: number[]; others: number } => typeof cell === "object" && cell !== null && "ids" in cell;
const isLink = (cell: Cell): cell is LinkCell | PageCell => typeof cell === "object" && cell !== null && "label" in cell;

/** A cell as an agent reads it: a time in the archive's zone, a length in words, the people by name, a link or a page by its label. */
function cellText(cell: Cell, kind: string, people: Record<number, string>): unknown {
  if (cell === null) return null;
  if (isPeople(cell)) return { names: cell.ids.map((id) => people[id] ?? `Person ${id}`), others: cell.others };
  if (isLink(cell)) return cell.label;
  if (kind === "time" && typeof cell === "number") return isoAt(cell);
  if (kind === "duration" && typeof cell === "number") return lengthText(cell);
  return cell;
}

/** A row's key in the calendar as an agent gives it back to a tool that takes an entry (one that attaches something to it). */
interface EntryAnswer {
  module: string;
  origin: string;
  native_id: string;
}

/** Where an entry happened, as an agent reads it: the calendar's copy (where.ts) of the place its provider keeps. */
const whereAnswer = (where: EntryWhere) => ({ name: where.name, ...(where.area === null ? {} : { area: where.area }), maps: where.maps });

/** The places of the rows `keys` (by the calendar's own ids) that a module of `providers` copied, by id. */
function wheresOf(reads: Reads, keys: ReadonlyMap<string, EntryAnswer>, providers: ReadonlySet<string>): Map<string, ReturnType<typeof whereAnswer>> {
  if (keys.size === 0 || providers.size === 0) return new Map();
  const ids = [...keys.keys()];
  const found = new WhereCopy(reads.calendar).at(ids.map((id) => ({ module: keys.get(id)!.module, origin: keys.get(id)!.origin, nativeId: keys.get(id)!.native_id })), providers);
  return new Map(ids.flatMap((id) => {
    const entry = keys.get(id)!;
    const where = found.get(keyOf({ module: entry.module, origin: entry.origin, nativeId: entry.native_id }));
    return where ? [[id, whereAnswer(where)] as const] : [];
  }));
}

/** The calendar's keys of the rows whose ids (the calendar's own, a table over the calendar's Row.id) are `ids`, by id. */
function entriesOf(reads: Reads, ids: readonly string[]): Map<string, EntryAnswer> {
  if (ids.length === 0) return new Map();
  const found = reads.calendar
    .prepare("SELECT id, module, origin, native_id FROM event WHERE id IN (SELECT value FROM json_each(?))")
    .all(JSON.stringify(ids.map(Number))) as Array<{ id: number; module: string; origin: string; native_id: string }>;
  return new Map(found.map((row) => [String(row.id), { module: row.module, origin: row.origin, native_id: row.native_id }]));
}

/** The keys a day's answer keeps for itself, which no kind's `say` may write over. */
const OWN_KEYS: ReadonlySet<string> = new Set(["day", "runs", "tables", "clashes"]);

/**
 * What happened on `day`, a calendar day, from what the viewer reads (`reads`), its tables (`tabs`) and the calendar's
 * kinds (`kinds`), each row with where it happened when a module of `providers` (those on) says (where.ts).
 */
export function dayAnswer(reads: Reads, tabs: readonly Tab[], kinds: readonly CalendarKind[], day: string, providers: ReadonlySet<string> = new Set()) {
  const from = calendarDayStart(day);
  const to = calendarDayStart(addDays(day, 1));
  const { days, people } = calendarDays(reads, { from: day, to: addDays(day, 1) });
  const rows = days[0]?.rows ?? [];
  const read = (tab: Tab, filters: Filters) => rowsOf(reads, tab, filters, { offset: 0, limit: MOST_READ, sort: "when", direction: "asc", after: null });
  /**
   * A table's rows on the day, how many, and the names of the people they name; when the table had more around the day
   * than MOST_READ, those were not read and so not placed on a day, and the answer says its count is of those read.
   */
  const answered = (tab: Tab, rows: { kept: Row[]; cut: boolean; people: Record<number, string> }) => {
    const shown = rows.kept.slice(0, MOST_ROWS);
    // A picture's address (a poster) says nothing to an agent reading a day.
    const columns = tab.spec.columns.filter((c) => c.kind !== "image");
    const keys = tab.readsOwn ? new Map<string, EntryAnswer>() : entriesOf(reads, shown.map((row) => row.id));
    const wheres = wheresOf(reads, keys, providers);
    return {
      table: tab.spec.label,
      count: rows.kept.length,
      ...(rows.kept.length > shown.length ? { shown: shown.length } : {}),
      ...(rows.cut ? { more: `more than ${MOST_READ} rows around the day: the count is of the first ${MOST_READ} read` } : {}),
      rows: shown.map((row): Record<string, unknown> => {
        const entry = keys.get(row.id);
        const where = wheres.get(row.id);
        return { ...Object.fromEntries(columns.map((c) => [c.label, cellText(row.cells[c.key] ?? null, c.kind, rows.people)])), ...(entry ? { entry } : {}), ...(where ? { where } : {}) };
      }),
    };
  };
  const cards = kinds.flatMap((kind) => {
    const tab = kind.cards ? tabs.find((t) => t.spec.kind === kind.kind) : undefined;
    if (!kind.cards || !tab) return [];
    // As the calendar reads a day (load.ts's loadSpan): a kind whose cards may have no time from the date's midnight,
    // where those are kept (one over several days from a month before, one overnight from the date before: readFrom),
    // then only the rows counted on this day (countedOn, by each row's first card): not a timed one of the small hours
    // before the day opened, which is the day before's, nor one with no time kept at the next date's midnight, nor a night begun
    // the evening before; an entry over several days on each of its dates.
    const answer = read(tab, kindFilters(kind, readFrom(kind, day, from), to, everyTick(kind)));
    const onDay = new Set(countedOn(kind.cards.of(answer.rows, {}), [day], EVENTS_DAY_BEGINS).map((event) => event.row.id));
    return [answered(tab, { kept: answer.rows.filter((row) => onDay.has(row.id)), cut: answer.total > answer.rows.length, people: answer.people })];
  });

  // Each kind's own words of the day's rows, in the kinds' order (friend map's messages and whom he messaged, the
  // agents' messages: each a module's kind, and none of them named here). A key the answer keeps for itself, or an
  // earlier kind said, is never written over: it is left out, and the answer's `clashes` says whose it was.
  const said: Record<string, unknown> = {};
  const saidBy = new Map<string, string>();
  const clashes: string[] = [];
  for (const kind of kinds) {
    for (const [key, value] of Object.entries(kind.say?.(rows, people) ?? {})) {
      const whose = OWN_KEYS.has(key) ? "the tool's own" : saidBy.has(key) ? `the ${saidBy.get(key)} kind's` : null;
      if (whose !== null) {
        clashes.push(`the ${kind.kind} kind's ${JSON.stringify(key)} was left out: that key is ${whose}`);
        continue;
      }
      said[key] = value;
      saidBy.set(key, kind.kind);
    }
  }
  return { day, runs: { from: isoAt(from), to: isoAt(to) }, ...said, tables: cards, ...(clashes.length > 0 ? { clashes } : {}) };
}

const Day = Schema.String.annotate({ description: "A day, YYYY-MM-DD; today (the calendar's) when left out." });

/** "a", "a and b", "a, b and c": words listed in a sentence. */
export const listed = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/**
 * The tool's description, of the calendar's kinds `kinds` (the modules' that are on, in their order): what each says
 * of a day (its `says`), then each row of each kind with cards (its `listedAs`, else its `one`), so it names only what
 * the answer can hold. Each part is a phrase with commas of its own, so the last is set apart by ", and".
 */
export function dayToolDescription(kinds: readonly CalendarKind[]): string {
  const says = kinds.flatMap((kind) => (kind.says ? [kind.says] : []));
  const rows = kinds.flatMap((kind) => (kind.cards ? [kind.listedAs ?? kind.one] : []));
  const parts = [...says, ...(rows.length > 0 ? [`each ${listed(rows)}, with its time and the people in it by name`] : [])];
  const holds =
    parts.length === 0 ? "nothing yet, as no module that is on adds anything to the calendar" : parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
  return `One day of the calendar, ${DAY_RUNS}, in the archive's time zone, as the Events calendar shows it: ${holds}. Each row of a table carries its \`entry\` (its module, origin and native_id in the calendar), which a tool that attaches something to an entry (photos of it, say) takes as it is, and its \`where\` once he has said where it happened (its place's name, area and Google Maps link). Facts only: no message text.`;
}

/**
 * The tool, over the viewer's tables `tabs` (the modules' that are on: server/viewer/tabs.ts's tabsWith), the
 * calendar's kinds `kinds` (kinds.ts's calendarKinds: the loaded modules', in their order) and the modules on
 * (`providers`), whose places in the calendar's copy (where.ts) its rows say.
 */
export const calendarDayTool = (tabs: readonly Tab[], kinds: readonly CalendarKind[], providers: ReadonlySet<string> = new Set()) =>
  defineTool({
    name: "calendar_day",
    title: "What happened on a day",
    description: dayToolDescription(kinds),
    access: "facts",
    input: { day: Schema.optionalKey(Day) },
    run: ({ day }) =>
      Effect.gen(function* () {
        const asked = day ?? calendarDayOf(yield* Clock.currentTimeMillis);
        if (!isDay(asked)) return yield* new ToolRefused({ message: `day is a date, YYYY-MM-DD, not ${JSON.stringify(asked)}` });
        const reads = (yield* ViewerDb).reads();
        if (reads instanceof Error) return yield* new UnavailableError(`the archive is not available: ${reads.message}`);
        return dayAnswer(reads, tabs, kinds, asked, providers);
      }),
  });
