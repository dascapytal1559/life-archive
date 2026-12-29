// The Walks and rides table (sdk/server.ts's `tabs`), the location history's: each walk his phone's motion shows and each
// trip he said he rode (walksAndRides.ts), with how it stands, one of the tables the Events page's Tables lists, and what
// the calendar's Walked? cards are read from (calendarKind.ts). Its rows are worked out as it is read, as the trips are,
// from the module's own database and the calendar (the workouts a device or Rituals logged, which none of them is made
// over): never stored. With the exercise module off it has no rows.
//
// The one field edited is how it stands (walksEdits.ts): a walk, a ride, or neither. A row is numbered by its record's id
// (walksAndRides.ts's recordNumber), since the core's edits find a row by a number. Facts only: times, lengths, stops,
// places by name, never a coordinate.

import type { DatabaseSync } from "node:sqlite";
import {
  calendarDayOf, chartBuckets, dayOf, InvalidInputError, MOST_FACET_VALUES, NotFoundError, only, timeText, UnavailableError, volumeAnswer,
  type DetailField, type EditField, type FacetValue, type Filters, type KindSpec, type Page, type Reads, type Row, type RowDetail, type RowsAnswer, type Tab,
  type VolumeAnswer, type VolumeAsk,
} from "life-archive/sdk/server.ts";
import type { TripFamily } from "../services.ts";
import { LOCATION_ASPECT, LOCATION_HISTORY } from "../wire.ts";
import type { NamedStop } from "./stopNames.ts";
import { EXERCISE_MODULE, firstWalking, loggedInCalendar, loggedSpan, recordNumber, recordNumbered, STANDINGS, walksAndRides, WORD_WORDS, WORDS, type Standing, type WalkOrRide, type Word } from "./walksAndRides.ts";

/** The table's key: its kind, and the calendar kind its cards are of. */
export const WALKS_AND_RIDES = "walks-and-rides";

const FAMILY_WORDS: Record<TripFamily, string> = { walk: "Walk", ride: "Ride" };
const STANDING_WORDS: Record<Standing, string> = { written: "On your calendar", asked: "Was it a walk?", neither: "Neither, by your word" };

/** What a walk or ride counts as, as the drawer edits it (walksEdits.ts): at a desk, as every table's fields are. */
export const COUNTS_FIELD: EditField = { key: "counts", label: "Counts as", input: "choice", choices: WORDS.map((value) => ({ value, label: WORD_WORDS[value] })) };

/** What `one` counts as now: his word or the phone's, and `asked` while neither tells. */
export const countsOf = (one: WalkOrRide): Word | "asked" => (one.standing === "written" ? one.family : one.standing);

/** How far, as people say it: "850 m", "2.1 km". */
export const distanceText = (meters: number): string => (meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`);

/** An instant to the nearest minute, so a stop's times and its length agree. */
const toMinute = (at: number): number => Math.round(at / 60_000) * 60_000;

/** A stop in words: "9:58 pm to 10:02 pm, 4 min", with where it was when that is known ("at Home"). */
export const stopText = ({ from, to, named }: Pick<NamedStop, "from" | "to" | "named">): string =>
  `${timeText(toMinute(from))} to ${timeText(toMinute(to))}, ${(toMinute(to) - toMinute(from)) / 60_000} min${named === null ? "" : ` at ${named}`}`;

/** What says `one` was a walk or a ride, in words. */
const knownFrom = (one: WalkOrRide): string => {
  if (one.standing === "asked") return "Your phone's motion alone: too few locations to say it took you anywhere";
  return one.word === null ? "Your phone's motion and its location" : "Your word";
};

const SPEC: KindSpec = {
  kind: WALKS_AND_RIDES,
  label: "Walks and rides",
  noun: ["walk or ride", "walks and rides"],
  module: LOCATION_HISTORY,
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "what", label: "What", kind: "text", width: 90 },
    { key: "standing", label: "How it stands", kind: "text", width: 170 },
    { key: "distance", label: "Distance", kind: "text", width: 100, numeric: true, sortable: true },
    { key: "length", label: "Length", kind: "duration", width: 100, numeric: true, sortable: true },
    { key: "stops", label: "Stops", kind: "count", width: 80, numeric: true, sortable: true },
    { key: "from", label: "From", kind: "text", width: 90 },
    { key: "to", label: "To", kind: "text", width: 90 },
  ],
  filters: [
    { key: "standing", label: "How it stands", kind: "choice" },
    { key: "what", label: "What", kind: "choice" },
  ],
  measures: [
    { key: "walks", label: "Walks and rides", unit: "count" },
    { key: "minutes", label: "Minutes", unit: "minutes" },
  ],
  sort: "when",
  splits: ["standing", "what"],
  edits: [COUNTS_FIELD],
};

/** Each choice filter's value of a walk or ride, and its values in their order. */
const CHOICES: Record<string, { of: (one: WalkOrRide) => string; order: readonly string[]; name: (value: string) => string }> = {
  standing: { of: (one) => one.standing, order: STANDINGS, name: (value) => STANDING_WORDS[value as Standing] ?? value },
  what: { of: (one) => one.family, order: ["walk", "ride"], name: (value) => FAMILY_WORDS[value as TripFamily] ?? value },
};

/** What each sortable column sorts by. */
const SORTS: Record<string, (one: WalkOrRide) => number> = {
  when: (one) => one.start,
  distance: (one) => one.meters ?? -1,
  length: (one) => one.end - one.start,
  stops: (one) => one.stops.length,
};

/** A walk or ride as the table draws it. */
export const walkRow = (one: WalkOrRide): Row => ({
  id: String(recordNumber(one.id)),
  at: one.start,
  cells: {
    when: one.start,
    what: FAMILY_WORDS[one.family],
    standing: STANDING_WORDS[one.standing],
    distance: one.meters === null ? null : distanceText(one.meters),
    length: Math.round((one.end - one.start) / 1000),
    stops: one.stops.length === 0 ? null : one.stops.length,
    from: one.fromNamed,
    to: one.toNamed,
  },
});

/** The module's own database, as the viewer opened it; null with the exercise module off (its database not open): there is nothing without it. */
function opened(reads: Reads): DatabaseSync | null {
  const db = reads.modules.get(LOCATION_HISTORY);
  if (!db) throw new UnavailableError("the Walks and rides table reads the location history's database, which the viewer has not open");
  return reads.modules.has(EXERCISE_MODULE) ? db : null;
}

/** Every walk and ride in the filters' time range (every one without), at `now`. */
function asked(reads: Reads, filters: Pick<Filters, "from" | "to">, now: number): WalkOrRide[] {
  const db = opened(reads);
  if (db === null) return [];
  const from = filters.from ?? firstWalking(db) ?? now;
  const to = filters.to ?? now + 1;
  return walksAndRides(db, now, from, to, loggedInCalendar(reads.calendar, loggedSpan(from, to)));
}

/** Those of `all` the filters' choices leave, the filter keyed `except` left out (for its own facet). */
const chosen = (all: readonly WalkOrRide[], filters: Filters, except?: string): WalkOrRide[] =>
  all.filter((one) => Object.entries(CHOICES).every(([key, choice]) => key === except || !filters.choices[key]?.length || filters.choices[key]!.includes(choice.of(one))));

/** The table, read at the clock `now` gives (the archive's own; a test's). */
export function walksTab(now: () => number = Date.now): Tab {
  return {
    spec: SPEC,
    readsOwn: true,

    rows(reads: Reads, filters: Filters, page: Page): RowsAnswer {
      const sort = SORTS[page.sort];
      if (!sort) throw new InvalidInputError(`the Walks and rides table sorts by ${Object.keys(SORTS).join(", ")}, not ${JSON.stringify(page.sort)}`);
      const sign = page.direction === "asc" ? 1 : -1;
      const left = chosen(asked(reads, filters, now()), filters).sort((a, b) => sign * (sort(a) - sort(b) || recordNumber(a.id) - recordNumber(b.id)));
      return { total: left.length, offset: page.offset, rows: left.slice(page.offset, page.offset + page.limit).map(walkRow), people: {}, next: null };
    },

    volume(reads: Reads, filters: Filters, ask: VolumeAsk): VolumeAnswer {
      const left = chosen(asked(reads, filters, now()), filters);
      const starts = left.map((one) => one.start);
      const extent = { first: starts.length > 0 ? Math.min(...starts) : null, last: starts.length > 0 ? Math.max(...starts) : null };
      const buckets = chartBuckets(filters, extent, ask.grain, ask.begins);
      if (buckets === null) return volumeAnswer(ask, null, () => 0);
      const measure = ask.measure === "minutes" ? (one: WalkOrRide) => (one.end - one.start) / 60_000 : () => 1;
      const split = ask.split === null ? null : CHOICES[ask.split];
      const values = buckets.edges.map(() => new Map<string, number>());
      for (const one of left) {
        const i = buckets.edges.findIndex((edge) => one.start >= edge.start && one.start < edge.end);
        if (i < 0) continue;
        const key = split ? split.of(one) : "";
        values[i].set(key, (values[i].get(key) ?? 0) + measure(one));
      }
      if (!split) return volumeAnswer(ask, buckets, (i) => values[i].get("") ?? 0);
      return volumeAnswer(ask, buckets, (i) => values[i], split.name, split.order);
    },

    facets(reads: Reads, filters: Filters): Record<string, FacetValue[]> {
      const all = asked(reads, filters, now());
      return Object.fromEntries(
        Object.entries(CHOICES).map(([key, choice]) => {
          const counts = new Map<string, number>();
          for (const one of chosen(all, filters, key)) counts.set(choice.of(one), (counts.get(choice.of(one)) ?? 0) + 1);
          for (const value of filters.choices[key] ?? []) if (!counts.has(value)) counts.set(value, 0);
          const values = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MOST_FACET_VALUES);
          return [key, values.map(([value, count]) => ({ value, label: choice.name(value), count }))];
        }),
      );
    },

    detail(reads: Reads, id: string): RowDetail {
      const db = opened(reads);
      const one = db && recordNumbered(db, now(), id, (span) => loggedInCalendar(reads.calendar, span));
      if (!one) throw new NotFoundError(`no walk or ride ${JSON.stringify(id)}`);
      const more: DetailField[] = [
        { label: "Ended", kind: "time", value: one.end },
        ...one.stops.map((stop, n): DetailField => ({ label: one.stops.length === 1 ? "Stop" : `Stop ${n + 1}`, kind: "text", value: stopText(stop) })),
        { label: "Known from", kind: "text", value: knownFrom(one) },
        { label: "Points", kind: "count", value: one.points },
        // Its record's id, which the workout written from it names as where its time was read.
        { label: "Record", kind: "text", value: one.id },
      ];
      return {
        row: walkRow(one),
        more,
        people: {},
        views: [{ label: "Workouts that day", kind: "workouts", filters: only(dayOf(one.start)) }],
        places: [{ label: "The day on the Location page", place: LOCATION_ASPECT, query: { day: calendarDayOf(one.start) } }],
      };
    },
  };
}
