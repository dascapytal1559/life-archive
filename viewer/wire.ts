// What the viewer's page and its server say to each other (/life-archive/api/..., server/viewer/http.ts): each
// kind of event the viewer has a tab for, a page of its rows, its volume over time and the values its filters can
// take. One filter object drives the rows, the chart and the facets alike, written into the query string by
// filterParams and read back by the server with readFilters; a row's drawer asks for that row alone (RowDetail).
// Metadata only: no row carries a message's text, a note or any other content (docs/console.md's "The viewer"), but for the
// conversations a drawer opens when asked (CONTENT_API: each its module's, with its own shapes), each read kept in the
// trail of content reads.

import type { DayClose } from "../src/dayCloses.ts";
import type { EditField, OwnRows } from "./editWire.ts";

/** Where the archive's server serves the viewer, and the console with it. */
export const ARCHIVE_BASE = "/life-archive";

/** Where the static demo serves them (tools/demo/vite.ts): its site's root, so no address of the demo's names the archive. */
export const DEMO_BASE = "";

/**
 * How the viewer's routes start: the viewer's own path, where the console is too (console/address.ts). ARCHIVE_BASE
 * wherever the archive's server serves the page or runs this; in a page the demo's build made, the base it says
 * (import.meta.env.LIFE_ARCHIVE_BASE: DEMO_BASE), the server's code it runs in the page included.
 */
export const VIEWER_BASE: string = (import.meta.env?.LIFE_ARCHIVE_BASE as string | undefined) ?? ARCHIVE_BASE;
export const API_BASE = `${VIEWER_BASE}/api`;

/**
 * Where the modules' pages of their own are served (sdk/server.ts's `page`), each one step under it, at its own slug
 * (friend map's at /life-archive/pages/friend-map): a step no page of the console's may take (server/modules/claims.ts),
 * so a module's page and the console's pages, a step under VIEWER_BASE, never share an address.
 */
export const MODULE_PAGES = `${VIEWER_BASE}/pages`;

/**
 * Vite's own trees under VIEWER_BASE, which it answers from the console's Vite (vite.config.ts, its root viewer/ and its
 * base VIEWER_BASE/; server/vite.ts): its client and its modules by id (`@vite`, `@id`), any allowed file by its path
 * (`@fs`, where the modules' own pages' files are served, server/modulePages.ts), React's hot reload (`@react-refresh`),
 * the packages (`node_modules`), and each folder of viewer/ the page's code is served from by its path. Kept by hand:
 * server/archive/server.test.ts fails when viewer/ has a folder this does not name. No page of the console's may be
 * keyed as one of them (server/modules/installed.ts).
 */
export const VITE_TREES: readonly string[] = ["@vite", "@id", "@fs", "@react-refresh", "node_modules", "console", "demo", "maps", "modulesPage", "skin", "sources", "stopPage", "ui"];

/** Where the page asks what it is told as it opens. */
export const SETTINGS_API = `${API_BASE}/settings`;

/** Where the page asks which tables there are (KindsAnswer): the read API's own address beside the tables', which no table may be named for. */
export const KINDS_API = `${API_BASE}/kinds`;

/** What the page is told of its archive as it opens (server/viewer/pageSettings.ts). */
export interface PageSettings {
  timeZone: string;
  locale: string;
  /** The language the maps' place names are drawn in (settings.json's `mapLanguage`, "en" unless said). */
  mapLanguage: string;
  /** Each installed module's switch (server/modules/loader.ts): true for one on, false for one switched off or broken; a module the server did not name is off. */
  modules: Readonly<Record<string, boolean>>;
  /**
   * What each module on is called, by its id, where its package.json states a name ("AI usage"): what the page calls a
   * module that has no page of its own to take a name from (Events' Tables' headings). None from a server older than the page.
   */
  moduleNames?: Readonly<Record<string, string>>;
  /**
   * Each installed module's pages in the menu, by its id, on or switched off, as its package.json states them
   * (server/modules/installed.ts's manifestOf): where the rail places them (console/registry.ts's railOrder), and where a
   * module whose page half did not load says so (moduleStandIn). A module that says it has no page has an empty list;
   * one whose manifest says nothing of its pages (a private module's) is left out, and its page is found from its
   * viewer.tsx alone. None from a server older than the page, which then places the modules' pages in the modules' order.
   */
  menuPages?: Readonly<Record<string, readonly MenuPage[]>>;
  /** What each module on tells its page, by its id (sdk/server.ts's `viewerSettings`; sdk/viewer.ts's moduleSettings): none for a module that tells it nothing. */
  moduleSettings: Readonly<Record<string, unknown>>;
  /**
   * Set when the server was started without modules (`npm run modules -- core-only on`, server/manager/coreOnly.ts):
   * since when it was asked for (an ISO instant) and why, when that was said. Every installed module's switch in
   * `modules` is then false, so no page half is loaded, and the rail holds the core's own pages. Null, or none from a
   * server older than the page, for a start with modules.
   */
  coreOnly?: { readonly since: string; readonly why: string | null } | null;
  /**
   * The ids of the modules on, in the order the server granted their claims (server/modules/claims.ts's claimOrder:
   * those in the checkout first, then those kept beside it). The page judges the
   * modules' page halves in the same order (console/registry.ts), so a module that claims what one before it
   * holds loses on the page as it does on the server. None from a server older than the page, which then judges them
   * in the ids' order.
   */
  claimOrder?: readonly string[];
  /**
   * Where the Events calendar's days part as the page opens: each day's close a night settled away from its tentative
   * 06:00 (src/dayCloses.ts's movedCloses), oldest first; every other day closes at 06:00. None from a server older
   * than the page, whose days all part at 06:00.
   */
  dayCloses?: readonly DayClose[];
}

/**
 * A page a module puts in the menu, as its package.json's `lifeArchive.pages` says it: its key (its aspect's, its
 * address's first step) and, when it says, where it would like to sit, as a view's `order` means (the smaller first, a
 * page with none after every page with one, ties in the modules' order).
 */
export interface MenuPage {
  readonly key: string;
  readonly order?: number;
}

/** Where the modules' routes answer: MODULES_API/<id> and under it (server/modules/loader.ts). */
export const MODULES_API = `${API_BASE}/m`;

/** The module `id`'s routes: where its page asks. */
export const moduleApi = (id: string): string => `${MODULES_API}/${id}`;
/** The conversation a drawer opens (each its module's mount: friend map's chat, modules/friend-map/server/chat.ts, and the AI usage module's session, modules/ai-usage/server/http.ts): the only routes of the viewer's that read content. */
export const CONTENT_API = `${API_BASE}/content`;

/** A bucket of the chart: a local day, a week from Monday, a calendar month or a year. */
export const GRAINS = ["day", "week", "month", "year"] as const;
export type Grain = (typeof GRAINS)[number];

/**
 * How a column's cells are written: the page draws each kind its own way (viewer/format.ts). A `count` is a whole
 * number (none or 0 is a dash); a `link` is a value that narrows the view to the rows with it (a message's chat); an
 * `image` is the address of a picture the archive keeps itself (a film's poster, a book's cover), drawn small in the row
 * and larger in its drawer, never one on another site; a `page` opens a page outside the archive (an audiobook on its
 * owner's own server) in a tab of its own.
 */
export type ColumnKind = "time" | "people" | "text" | "duration" | "count" | "link" | "image" | "page";

export interface ColumnSpec {
  key: string;
  label: string;
  kind: ColumnKind;
  /** Its width on a wide screen, in pixels. */
  width: number;
  /** Right-aligned, as numbers are. */
  numeric?: boolean;
  /** The table can be sorted by it. */
  sortable?: boolean;
}

/**
 * A filter: one or more of a few values (`choice`, such as the app), or one person (`person`). Every tab can also be
 * narrowed to a time range (Filters' from and to), which the chart sets.
 */
export interface FilterSpec {
  key: string;
  label: string;
  kind: "choice" | "person";
  /** Its menu has a search box, with these words in it: for a long list (people, chats). */
  find?: string;
}

/** What the chart can count in each bucket: how many rows, or a sum (minutes on calls, say). */
export interface MeasureSpec {
  key: string;
  label: string;
  /** How a value of it is written: a count of rows, minutes (shown as hours and minutes), or characters of text. */
  unit: "count" | "minutes" | "characters";
  /** One and many of what it counts, where that is not the table's rows: a table of nights and naps whose chart counts nights. The table's own noun when left out. */
  noun?: [string, string];
}

/** A tab: one table (a kind of event, or People), as /life-archive/api/kinds lists it. */
export interface KindSpec {
  kind: string;
  label: string;
  /** One row and many, as the header counts them: ["call", "calls"]. */
  noun: [string, string];
  columns: ColumnSpec[];
  filters: FilterSpec[];
  measures: MeasureSpec[];
  /** The column the table is sorted by at first, newest first. */
  sort: string;
  /** Which way it is sorted at first, when not newest first (the tags, in their order: "asc"). */
  direction?: SortDirection;
  /** The choice filters the chart can split its bars by, each value a part of the bar. */
  splits: string[];
  /** The words in its search box, for a tab whose rows can be searched by name (Filters' search); none without one. */
  search?: string;
  /** The module whose table it is (its id: "exercise"); none for the core's. */
  module?: string;
  /**
   * The fields its owner lets be edited (viewer/editWire.ts): the same wherever the table is drawn, a drawer opened
   * from the Calendar's or the table's own; none for a table that is only read.
   */
  edits?: EditField[];
  /**
   * For a table whose rows are partly the captain's own records (hangouts, calls he logged): what Add asks, and which
   * rows can be deleted (viewer/editWire.ts's OwnRows); none for a table whose rows only come from imports.
   */
  own?: OwnRows;
}

export interface KindsAnswer {
  kinds: KindSpec[];
}

/** The people a row names: their ids (names in RowsAnswer.people), and how many more were there unnamed. */
export interface PeopleCell {
  ids: number[];
  others: number;
}

/** A value of the filter `filter` (a chat, say), named `label`: picking it narrows the view to the rows with it. */
export interface LinkCell {
  filter: string;
  value: string;
  label: string;
}

/** A page outside the archive (a `page` column's cell): its address, http or https, and the words that open it ("Listen"). */
export interface PageCell {
  url: string;
  label: string;
}

/** A cell: a value, the people a row names (or, in a people column, words for who it is: "You"), a link, or a page. */
export type Cell = string | number | null | PeopleCell | LinkCell | PageCell;

export interface Row {
  /** Stable for the life of the row (a call's own key), for React and the open row. */
  id: string;
  cells: Record<string, Cell>;
  /** When it was, ms, for a row of an event (a hangout's when may be its date alone), so the Calendar can place it and a link to it open its day in its table. */
  at?: number;
  /** The columns the captain has corrected (server/edits/), which the table marks "edited". */
  edited?: string[];
}

/**
 * Narrows a tab: a time range [from, to) in ms since the epoch, the values chosen of each choice filter, one person,
 * and words a row's name holds (a tab with a search box: People).
 */
export interface Filters {
  from: number | null;
  to: number | null;
  choices: Record<string, string[]>;
  person: number | null;
  search: string | null;
}

export const NO_FILTERS: Filters = { from: null, to: null, choices: {}, person: null, search: null };

/** The longest search the server reads. */
export const MOST_SEARCH = 100;

export type SortDirection = "asc" | "desc";

export interface RowsAnswer {
  /** How many rows the filters leave, all pages together. */
  total: number;
  offset: number;
  rows: Row[];
  /** The name of everyone the page's rows name. */
  people: Record<number, string>;
  /**
   * Where the next page begins, for a tab that pages by its rows' order rather than by counting (Messages): passed
   * back as `after` with the next offset, it is found at once however deep. Null for a tab that counts, or the last page.
   */
  next: string | null;
}

export interface Bucket {
  /** When it begins, ms; it ends where the next begins (the last at VolumeAnswer.end). */
  start: number;
  /** Its local date, YYYY-MM-DD, the day it begins. */
  day: string;
  value: number;
  /** Split, each part's value, in VolumeAnswer.series' order (adding up to value). */
  parts?: number[];
}

/** A part of the chart's split bars: a value of the filter it is split by. */
export interface Series {
  value: string;
  label: string;
  /**
   * Its place among the filter's values as the tab orders them, whichever are shown, so a value keeps its colour
   * whatever the filters leave (the page colours the first eight and folds the rest into Other).
   */
  slot: number;
}

export interface VolumeAnswer {
  grain: Grain;
  measure: string;
  /** The filter the bars are split by, or null for whole bars. */
  split: string | null;
  /** Split, its parts, in the tab's order of the filter's values; empty for whole bars. */
  series: Series[];
  buckets: Bucket[];
  /** Where the last bucket ends, ms. */
  end: number;
  /**
   * Every bucket's value added up; or, for a measure whose buckets do not add up (People's active people: someone
   * active every week is one person, not fifty), how many over the whole chart.
   */
  total: number;
  /** For such a measure, split: each part's own total over the whole chart, in `series`' order. */
  seriesTotals?: number[];
}

export interface FacetValue {
  value: string;
  label: string;
  /** How many rows have it, under every other filter. */
  count: number;
}

export interface FacetsAnswer {
  facets: Record<string, FacetValue[]>;
}

/** Something the drawer says of a row that the table has no column for, written as a column of `kind` is. */
export interface DetailField {
  label: string;
  kind: ColumnKind;
  value: Cell;
  /** Its key, for a field its table's owner lets be edited (KindSpec's `edits`: a workout's Ended). */
  key?: string;
}

/** Another tab, narrowed to what a row is about ("Their messages"): the drawer's way across. */
export interface ViewLink {
  label: string;
  kind: string;
  filters: Filters;
}

/**
 * One row, for its drawer (/life-archive/api/:kind/row?id=): the row as the table draws it, what else is known of it,
 * and the other tabs narrowed to it. Metadata only, as every answer is: never its text.
 */
export interface RowDetail {
  row: Row;
  more: DetailField[];
  /** The name of everyone the row and its fields name. */
  people: Record<number, string>;
  views: ViewLink[];
  /** Pages of the console beyond the tables the row opens (a person's panel in Friend Map). */
  places?: PlaceLink[];
  /** For a row with content behind it (a message, an LLM event), the id the content routes (CONTENT_API) take; the row's own when left out. */
  content?: number;
  /** For a row with content of its module's own (a logbook entry's note), read only when asked: the drawer's words for it and where it is read. */
  read?: ContentLink;
  /**
   * For a row of the calendar, its key there (the module that pushed it, its origin and the source's own id), which
   * stays the row's however the calendar is built again: what a module that keeps something of a row by its key (a
   * photo attached to it) draws beside its fields by (viewer/alongside.tsx). None for a row off the calendar.
   */
  calendarKey?: EntryKey;
}

/** A row's key in the calendar (server/calendar/rows.ts's RowKey): the module that pushed it, its origin and the source's own id for it. */
export interface EntryKey {
  module: string;
  origin: string;
  nativeId: string;
}

/**
 * A row's content of its module's own, read only when the captain asks for it in the row's drawer: the button's words
 * ("Show the note") and the module's route (an absolute path) that answers it as ContentText, keeping each read in the
 * trail of content reads.
 */
export interface ContentLink {
  label: string;
  url: string;
}

/** Content read as plain text (a logbook entry's note): what it is of, a line under that, and its words. */
export interface ContentText {
  title: string;
  subtitle: string;
  text: string;
}

/** A page of the console a row opens: its aspect's slug (`place`: "friend-map") and what its address asks (?person=7). */
export interface PlaceLink {
  label: string;
  place: string;
  query: Record<string, string>;
}

/** Where the page asks for the calendar's day summaries (server/viewer/http.ts): CALENDAR_DAYS_API?from=&to= */
export const CALENDAR_DAYS_API = `${API_BASE}/calendar/days`;

/**
 * One day row of the calendar (server/calendar/rows.ts's CalendarRow of shape `day`), as its owner pushed it: a day's
 * total of some kind of its owner's (a module's: friend map's `messages`, a day's messages). The core reads every such
 * row the same way and knows no kind: the calendar's kind that declares it, its owner's, reads its summary
 * (viewer/console/calendar/), in a shape that is its owner's own.
 */
export interface DayRow {
  /** The module that pushed it and answers for it. */
  module: string;
  kind: string;
  /** Its owner's ids of the people it names (whom he messaged: one a row), named in the answer's `people` under its module. */
  people: number[];
  /** Its counts, as its owner keeps them: plain values, never content. */
  summary: Record<string, unknown>;
}

/** One day of the calendar's summaries: every day row of every module that is on, in the order the calendar keeps them (by module, then kind). */
export interface DaySummary {
  day: string;
  rows: DayRow[];
}

/**
 * The calendar's day summaries over [from, to), a day each (days with no row left out), with the names of everyone
 * their rows name and who of them their owner hides, each by the module that owns the people (its own ids).
 */
export interface CalendarDaysAnswer {
  days: DaySummary[];
  /** The names of the people the days' rows name, by module, then by its id for them; one its owner does not know is "Person <id>". */
  people: Record<string, Record<number, string>>;
  /**
   * Of everyone on the days (the people its day rows name, and everyone on its moments over them), those a module's
   * own views hide unless asked (friend map's: archived, or tagged with a tag its Hide starts on), by module: the
   * calendar's lists of people leave them out until its switch shows them. A module that hides nobody is left out.
   */
  hidden: Record<string, number[]>;
  /**
   * Where the days part over them: the closes a night settled away from 06:00 of the days from the day before `from`
   * to before `to` (so each day's opening too), as PageSettings' `dayCloses`; the page takes them in place of the ones
   * it knew there. None from a server older than the page.
   */
  closes?: DayClose[];
}

/** At most this many values may be chosen of one filter. */
export const MOST_CHOICES = 30;

/** The query string for `filters`, as the server reads it back (readFilters): from, to, person, q (the search) and each choice filter's values. */
export function filterParams(filters: Filters, params = new URLSearchParams()): URLSearchParams {
  if (filters.from !== null) params.set("from", String(filters.from));
  if (filters.to !== null) params.set("to", String(filters.to));
  if (filters.person !== null) params.set("person", String(filters.person));
  if (filters.search !== null) params.set("q", filters.search);
  for (const [key, values] of Object.entries(filters.choices).sort(([a], [b]) => a.localeCompare(b))) {
    for (const value of values) params.append(key, value);
  }
  return params;
}

/**
 * The filters in `params` (filterParams'), for a tab whose choice filters are `choiceKeys`; throws a message for the
 * 400 the server answers with anything it cannot read. Unknown parameters are left for the route (offset, sort).
 */
export function readFilters(params: URLSearchParams, choiceKeys: readonly string[]): Filters {
  const time = (key: string) => {
    const text = params.get(key);
    if (text === null) return null;
    const ms = Number(text);
    // A Date holds ±8.64e15 ms (some 270,000 years either way); past that a time has no date to bucket by.
    if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(ms) || Math.abs(ms) > 8.64e15) throw new Error(`${key} is a time in milliseconds, not ${JSON.stringify(text)}`);
    return ms;
  };
  const from = time("from");
  const to = time("to");
  if (from !== null && to !== null && to <= from) throw new Error("to must be after from");
  const personText = params.get("person");
  const person = personText === null ? null : Number(personText);
  if (person !== null && (!/^\d+$/.test(personText!) || !Number.isSafeInteger(person))) throw new Error(`person is a person's id, not ${JSON.stringify(personText)}`);
  const choices: Record<string, string[]> = {};
  for (const key of choiceKeys) {
    const values = [...new Set(params.getAll(key))];
    if (values.length > MOST_CHOICES) throw new Error(`at most ${MOST_CHOICES} values of ${key}`);
    if (values.length > 0) choices[key] = values;
  }
  const search = params.get("q")?.trim() || null;
  if (search !== null && search.length > MOST_SEARCH) throw new Error(`a search is at most ${MOST_SEARCH} characters`);
  return { from, to, choices, person, search };
}

/** How many messages or turns a conversation's page holds: a page of any row's content read a page at a time (friend map's chat, the AI usage module's session). */
export const CONVERSATION_PAGE = 40;
