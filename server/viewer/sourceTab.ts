// A tab whose rows are one SELECT over its module's own rows of the calendar (its source; server/calendar/db.ts's event
// table, another module's rows of the same kind never among them), or over its own
// module's database for rows the calendar does not hold (`over`: the LLM warehouse's tables, the AI usage module's),
// small enough to be filtered, counted and paged as a whole each time: Calls, Hangouts, LLM, Workouts and Rituals, and
// Prompts, Agent sessions and LLM tags. Each filter is a
// SQL expression over the source's columns, its values always bound as parameters; each measure an aggregate over a
// bucket's rows; each sortable column an expression to order by. The people a row names are the owning module's ids,
// named by its owner (server/calendar/owners.ts), and a row's drawer is its source row, drawn as the table draws it,
// with what the owner adds (what else it knows of the row, and the other tabs narrowed to it).

import type { SQLInputValue } from "node:sqlite";
import { ownerOf } from "../calendar/owners.ts";
import type { TimeBasis } from "../calendar/rows.ts";
import { NotFoundError, UnavailableError } from "../errors.ts";
import { EVENTS_DAY_BEGINS } from "../../src/calendarDay.ts";
import { MORNING_ENDS } from "../../src/dayCloses.ts";
import { MIDNIGHT } from "../../src/time.ts";
import type { DetailField, FacetValue, Filters, KindSpec, Row, RowDetail, RowsAnswer, VolumeAnswer } from "../../viewer/wire.ts";
import { chartBuckets, edgesJson, MOST_FACET_VALUES, peopleOf, volumeAnswer, type Page, type Reads, type Tab, type VolumeAsk } from "./tab.ts";

/** How a told moment's own time is known (server/calendar/rows.ts's timeBasis), as its drawer says it. */
export const TIME_BASIS_WORDS: Record<TimeBasis, string> = { user_stated: "As said", message_received: "Time told (none said)", data_recorded: "From recorded data" };

/** How a told moment's own time is known, as its drawer says it: a time read from his recorded data names where (its time_source). */
export const timeBasisText = (basis: TimeBasis, source: string | null): string =>
  basis === "data_recorded" && source !== null ? `${TIME_BASIS_WORDS[basis]}: ${source}` : TIME_BASIS_WORDS[basis];

/**
 * A drawer's lines, before what its owner adds, for a moment told after the fact (server/calendar/rows.ts's toldAt and timeBasis): "Told",
 * when it was, and "Its time", how its own time is known (said, when he told it, or read from his recorded data and where), read from the
 * calendar for every module's rows alike; none for a row a source timestamped, or one off the calendar.
 */
function toldOf(reads: Reads, module: string | null, raw: SourceRow): DetailField[] {
  if (module === null) return [];
  const told = reads.calendar
    .prepare("SELECT told_at, time_basis, time_source FROM event WHERE module = ? AND origin = ? AND native_id = ?")
    .get(module, String(raw.origin), String(raw.native_id)) as { told_at: number | null; time_basis: TimeBasis | null; time_source: string | null } | undefined;
  if (told === undefined) return [];
  return [
    ...(told.told_at === null ? [] : [{ label: "Told", kind: "time" as const, value: told.told_at }]),
    ...(told.time_basis === null ? [] : [{ label: "Its time", kind: "text" as const, value: timeBasisText(told.time_basis, told.time_source) }]),
  ];
}

/** A day, ms: more than any day's beginning is from its midnight. */
const DAY_MS = 86_400_000;

/** A source row as SQLite gives it. */
export type SourceRow = Record<string, string | number | null>;

/** A filter of one or more values: `expr` (over the source's columns) is one of them. */
export interface ChoiceFilter {
  key: string;
  label: string;
  kind: "choice";
  expr: string;
  /** What a value is called on the page. */
  name: (value: string) => string;
  /** What a value is called, over the source's columns, for values whose name the calendar holds (a session's); its menu then uses it over `name`. */
  labelExpr?: string;
  /** Its values in the order a chart split by it stacks and colours them (others after, the biggest first). */
  order?: readonly string[];
}

/** A filter for one person: `ids` (over the source's columns) is a JSON array of the person ids a row names. */
export interface PersonFilter {
  key: string;
  label: string;
  kind: "person";
  ids: string;
  find?: string;
}

export interface Measure {
  key: string;
  label: string;
  unit: "count" | "minutes" | "characters";
  /** One and many of what it counts, where that is not the table's rows: a table of nights and naps whose chart counts nights. The table's own noun when left out. */
  noun?: [string, string];
  /**
   * An aggregate over the bucket's rows, each as `r`: count(r.id), say. A tally of time with one person weighs each
   * row by `r.person_weight`: how involved the person the chart is filtered to was in it, from 0 to 1 (1 for every row
   * when no person is chosen, or when the tab keeps no involvement), so a total over everyone stays whole.
   */
  expr: string;
}

export interface SourceTabDef extends Omit<KindSpec, "filters" | "measures"> {
  /**
   * The module that owns its rows (server/calendar/owners.ts): it names the people they name, and adds to a row's
   * drawer. It is the id of the module that declares the table (the loader refuses one that names another), and a
   * source over the calendar reads that module's rows alone.
   */
  module: string;
  /**
   * One SELECT over the calendar's event table whose rows are the tab's: each with the row's `id`, `origin`,
   * `native_id` and `kind`, its time `at` (ms), and the columns `row` reads. `event` is the module's own rows of the
   * calendar's table (another module's rows of the same kind are not among them); a source meant to read another's
   * writes `main.event`.
   */
  source: string;
  filters: Array<ChoiceFilter | PersonFilter>;
  measures: Measure[];
  /**
   * Who was less than fully involved in a row: `expr`, SQL over the source's columns for a JSON object of person id to
   * involvement, from 0 to `whole` (a whole number above 0: what the owning module counts as fully involved), and a
   * person it leaves out at `whole`. Only the Measure's `r.person_weight` reads it.
   */
  involvement?: { expr: string; whole: number };
  /** What each sortable column sorts by, over the source's columns. */
  sorts: Record<string, string>;
  /** The row the page draws, from a row of the source. */
  row: (raw: SourceRow) => Row;
  /**
   * For rows kept as a date alone (their `at` that date's midnight): which they are (`when`, SQL over the source's
   * columns) and their date's column (`day`), so a chart whose days begin later than midnight (VolumeAsk's begins)
   * counts each on its own date, not on the day before.
   */
  undated?: { when: string; day: string };
  /**
   * The database its source is over: the calendar (the default), or its own module's (`module`'s, Reads' `modules`: the
   * LLM warehouse's tables, whose rows the calendar does not hold). Neither may hold content its source reads.
   */
  over?: "calendar" | "own";
  /** Where it sits among the tables (tab.ts's Tab.order); none to follow every table that has one. */
  order?: number;
}

interface Where {
  sql: string;
  params: SQLInputValue[];
}

/**
 * The tab `def` defines. One over its own module's database names its module, and reads that database as the viewer
 * opened it; a read while there is none (a module with no database, or not open) is refused, saying so.
 */
export function sourceTab(def: SourceTabDef): Tab {
  const own = def.over === "own";
  if (own && !def.module) throw new Error(`the ${def.kind} table reads its own module's database, so it names its module`);
  if (def.involvement && !(Number.isInteger(def.involvement.whole) && def.involvement.whole > 0)) {
    throw new Error(`the ${def.kind} table's involvement is out of a whole number above 0, not ${def.involvement.whole}`);
  }
  // A source over the calendar reads its own module's rows alone: `event` in it (and in each subquery of it) is a view of
  // the calendar's table holding only those (found by its index on module and kind, or for a page in time order on kind
  // and time), its module the first value bound, before the WHERE's that follows it in every statement (filtered). A
  // source that means to read another module's rows writes `main.event`, where a reviewer sees it. A source over its own
  // module's database is its own (the AI usage module's has a table `event` too). Bound by place, not by name: the
  // demo's SQLite in the page (sdk/demo.ts) takes values by name or by place, not both in one statement.
  const source: Where = own
    ? { sql: def.source, params: [] }
    : { sql: `WITH event AS (SELECT * FROM main.event WHERE module = ?) SELECT * FROM (${def.source})`, params: [def.module] };
  const dbOf = (reads: Reads) => {
    if (!own) return reads.calendar;
    const db = reads.modules.get(def.module);
    if (!db) throw new UnavailableError(`the ${def.kind} table reads the ${def.module} module's database, which the viewer has not open (the module declares none, or it is not on)`);
    return db;
  };
  const spec: KindSpec = {
    kind: def.kind,
    // Whose table it says it is: the loader holds it to the module that declares it (server/modules/loader.ts).
    module: def.module,
    label: def.label,
    noun: def.noun,
    columns: def.columns,
    filters: def.filters.map((f) => ({ key: f.key, label: f.label, kind: f.kind, ...(f.kind === "person" && f.find ? { find: f.find } : {}) })),
    measures: def.measures.map(({ key, label, unit, noun }) => ({ key, label, unit, ...(noun ? { noun } : {}) })),
    sort: def.sort,
    splits: def.splits,
    ...(def.edits ? { edits: def.edits } : {}),
    ...(def.own ? { own: def.own } : {}),
  };

  /** The WHERE clause `filters` make over the source (the filter keyed `except` left out, for its own facet). */
  const whereOf = (filters: Filters, except?: string): Where => {
    const parts: string[] = [];
    const params: SQLInputValue[] = [];
    if (filters.from !== null) {
      parts.push("at >= ?");
      params.push(filters.from);
    }
    if (filters.to !== null) {
      parts.push("at < ?");
      params.push(filters.to);
    }
    for (const filter of def.filters) {
      if (filter.key === except) continue;
      if (filter.kind === "choice") {
        const values = filters.choices[filter.key];
        if (!values?.length) continue;
        parts.push(`${filter.expr} IN (${values.map(() => "?").join(", ")})`);
        params.push(...values);
      } else if (filters.person !== null) {
        parts.push(`EXISTS (SELECT 1 FROM json_each(${filter.ids}) WHERE value = ?)`);
        params.push(filters.person);
      }
    }
    return { sql: parts.length > 0 ? `WHERE ${parts.join(" AND ")}` : "", params };
  };

  /** The source's rows `where` leaves, and the values that statement is bound to (the source's, then the WHERE's). */
  const filtered = (where: Where): Where => ({ sql: `SELECT * FROM (${source.sql}) ${where.sql}`, params: [...source.params, ...where.params] });

  const choice = (key: string) => def.filters.find((f): f is ChoiceFilter => f.kind === "choice" && f.key === key)!;

  /** The row the page draws of `raw`, with its time (the Calendar places it by it). */
  const rowOf = (raw: SourceRow): Row => ({ ...def.row(raw), at: Number(raw.at) });

  /** The names of the people `ids`, as the owning module gives them; one it does not name is called by their number. */
  const names = (reads: Reads, ids: number[]): Record<number, string> => {
    if (ids.length === 0) return {};
    const named = ownerOf(reads.owners, def.module).labelPeople(ids);
    return Object.fromEntries(ids.map((id) => [id, named[id] ?? `Person ${id}`]));
  };

  return {
    spec,
    ...(def.order === undefined ? {} : { order: def.order }),
    ...(own ? { readsOwn: true } : {}),

    rows(reads: Reads, filters: Filters, page: Page): RowsAnswer {
      const db = dbOf(reads);
      const left = filtered(whereOf(filters));
      const direction = page.direction === "asc" ? "ASC" : "DESC";
      const { total } = db.prepare(`SELECT count(*) AS total FROM (${left.sql})`).get(...left.params) as { total: number };
      const raws = db
        .prepare(`${left.sql} ORDER BY ${def.sorts[page.sort]} ${direction} NULLS LAST, id ${direction} LIMIT ? OFFSET ?`)
        .all(...left.params, page.limit, page.offset) as SourceRow[];
      const rows = raws.map(rowOf);
      return { total, offset: page.offset, rows, people: names(reads, peopleOf(rows)), next: null };
    },

    /**
     * The measure of the rows `filters` leave in each bucket, over the filters' time range, or from the first row to the
     * last; split, of each value of the split's filter. Counted in one statement: the buckets' edges joined to the rows.
     */
    volume(reads: Reads, filters: Filters, ask: VolumeAsk): VolumeAnswer {
      const db = dbOf(reads);
      const measure = def.measures.find((m) => m.key === ask.measure)!;
      const where = whereOf(filters);
      const all = filtered(where);
      const extent = db.prepare(`SELECT min(at) AS first, max(at) AS last FROM (${all.sql})`).get(...all.params) as { first: number | null; last: number | null };
      const chosen = chartBuckets(filters, extent, ask.grain, ask.begins);
      if (chosen === null) return volumeAnswer(ask, null, () => 0);
      const split = ask.split === null ? null : choice(ask.split);
      // Days that begin later than midnight count a dated row at its date's beginning, read from a day earlier so the
      // first date's rows (at its midnight, before the range) are among them; the buckets keep each to its own. The
      // Events calendar's days begin where a night settled them, which can be past 06:00, so its dated rows count at
      // their date's noon instead: always inside that date's day, as a night that closes it overlaps 00:00 to 12:00.
      const begins = ask.begins ?? MIDNIGHT;
      const undated = begins !== MIDNIGHT ? def.undated : undefined;
      const undatedAt = begins === EVENTS_DAY_BEGINS ? MORNING_ENDS : begins;
      const read = filtered(undated && filters.from !== null ? whereOf({ ...filters, from: filters.from - DAY_MS }) : where);
      const at = undated ? `CASE WHEN ${undated.when} THEN wall_clock(${undated.day}, ?) ELSE at END` : "at";
      // Each row's weight for the person chosen: their involvement in it as a share, else whole.
      const involvement = filters.person !== null ? def.involvement : undefined;
      const weighted = involvement !== undefined;
      const weight = weighted ? `coalesce((SELECT j.value FROM json_each(${involvement.expr}) AS j WHERE j.key = ?), ${involvement.whole}) / ${involvement.whole}.0` : "1.0";
      const rows = db
        // The rows worked out once (MATERIALIZED), not again for each bucket.
        .prepare(`WITH b AS (SELECT CAST(key AS INTEGER) AS i, value ->> 0 AS lo, value ->> 1 AS hi FROM json_each(?)),
          r AS MATERIALIZED (SELECT *, ${at} AS chart_at, ${weight} AS person_weight${split ? `, ${split.expr} AS split_value` : ""} FROM (${read.sql}))
          SELECT b.i AS i, ${split ? "CAST(r.split_value AS TEXT)" : "NULL"} AS k, ${measure.expr} AS value
          FROM b LEFT JOIN r ON r.chart_at >= b.lo AND r.chart_at < b.hi
          GROUP BY b.i, k ORDER BY b.i`)
        .all(edgesJson(chosen.edges), ...(undated ? [undatedAt] : []), ...(weighted ? [String(filters.person)] : []), ...read.params) as Array<{ i: number; k: string | null; value: number | null }>;
      if (!split) {
        const values = new Map(rows.map((row) => [row.i, row.value ?? 0]));
        return volumeAnswer(ask, chosen, (i) => values.get(i) ?? 0);
      }
      const parts = chosen.edges.map(() => new Map<string, number>());
      for (const row of rows) if (row.k !== null) parts[row.i].set(row.k, row.value ?? 0);
      return volumeAnswer(ask, chosen, (i) => parts[i], split.name, split.order);
    },

    /**
     * Each filter's values under every other filter, commonest first, with how many rows have each; a value chosen is
     * listed even with none, so the page can show it chosen.
     */
    facets(reads: Reads, filters: Filters): Record<string, FacetValue[]> {
      const db = dbOf(reads);
      const facets: Record<string, FacetValue[]> = {};
      for (const filter of def.filters) {
        const left = filtered(whereOf(filters, filter.key));
        if (filter.kind === "choice") {
          const rows = db
            .prepare(`SELECT ${filter.expr} AS value, ${filter.labelExpr ? `min(${filter.labelExpr})` : "NULL"} AS label, count(*) AS count FROM (${left.sql})
              GROUP BY 1 ORDER BY count DESC, value LIMIT ${MOST_FACET_VALUES}`)
            .all(...left.params) as Array<{ value: string | number | null; label: string | null; count: number }>;
          const values = rows.map((row) => ({ value: String(row.value), label: row.label ?? filter.name(String(row.value)), count: row.count }));
          for (const chosen of filters.choices[filter.key] ?? []) {
            if (values.some((v) => v.value === chosen)) continue;
            const its = filtered({ sql: `WHERE ${filter.expr} = ?`, params: [chosen] });
            const named = filter.labelExpr ? (db.prepare(`SELECT min(${filter.labelExpr}) AS label FROM (${its.sql})`).get(...its.params) as { label: string | null }).label : null;
            values.push({ value: chosen, label: named ?? filter.name(chosen), count: 0 });
          }
          facets[filter.key] = values;
        } else {
          const rows = db
            .prepare(`SELECT j.value AS value, count(*) AS count FROM (SELECT ${filter.ids} AS ids FROM (${left.sql})) s, json_each(s.ids) j
              GROUP BY j.value ORDER BY count DESC, j.value LIMIT ${MOST_FACET_VALUES}`)
            .all(...left.params) as Array<{ value: number; count: number }>;
          const ids = rows.map((row) => row.value);
          if (filters.person !== null && !ids.includes(filters.person)) {
            rows.push({ value: filters.person, count: 0 });
            ids.push(filters.person);
          }
          const named = names(reads, ids);
          facets[filter.key] = rows.map((row) => ({ value: String(row.value), label: named[row.value] ?? `Person ${row.value}`, count: row.count }));
        }
      }
      return facets;
    },

    detail(reads: Reads, id: string): RowDetail {
      const one = filtered({ sql: "WHERE id = ?", params: [id] });
      const raw = dbOf(reads).prepare(one.sql).get(...one.params) as SourceRow | undefined;
      if (!raw) throw new NotFoundError(`no ${def.noun[0]} ${JSON.stringify(id)}`);
      const row = rowOf(raw);
      const added = ownerOf(reads.owners, def.module).detail(String(raw.kind), String(raw.origin), String(raw.native_id));
      const more = [...toldOf(reads, own ? null : def.module, raw), ...(added?.more ?? [])];
      // A row of the calendar carries its key there, which what a module draws beside a row's fields goes by (a photo attached to it).
      const entry = own ? {} : { calendarKey: { module: def.module, origin: String(raw.origin), nativeId: String(raw.native_id) } };
      return { row, more, people: names(reads, peopleOf([row], more)), views: added?.views ?? [], ...(added?.content === undefined ? {} : { content: added.content }), ...(added?.read === undefined ? {} : { read: added.read }), ...entry };
    },
  };
}
