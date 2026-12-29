// The Events calendar's address (CalendarView.tsx keeps its state there, so a reload, the back button or a link opens
// the same view): ?view=, day=, show=, the ticks of a kind's chip's menu under the kind's key (calls=unknown), hidden=
// and open=, each left out at its default. Pure, so calendar.test.ts holds it; the kinds it reads are the calendar's
// list (kinds.ts), never named here.

import type { CalendarKind } from "./kind.ts";

/**
 * Which calendar is shown: the day moment by moment (day.ts), the week's cards (on a phone, the week's days in a row
 * and the day picked under them: PhoneWeek.tsx), the month's days at a glance, or the year's days shaded (year.ts).
 */
export type CalendarMode = "day" | "week" | "month" | "year";

/** A desk's views. */
export const CALENDAR_MODES: readonly CalendarMode[] = ["day", "week", "month", "year"];

/**
 * A phone's views: no day of its own, its week showing the day picked under the week's days (the captain: "lets ditch
 * the mobile day view. i want to combine day and week view").
 */
export const PHONE_MODES: readonly CalendarMode[] = ["week", "month", "year"];

/** The view an address that names none opens, on a desk and on a phone alike, and the one opened in place of a view the screen has not (the day, on a phone). */
export const DEFAULT_MODE: CalendarMode = "week";

/** What the address names besides the kinds, so no kind's menu may be kept under one of these. */
export const ADDRESS_WORDS: readonly string[] = ["view", "day", "show", "hidden", "open"];

/**
 * The calendar's address: the day, the week, the month or the year (the week when left out), the day picked (today when left out), the kinds on (all when left out), each kind's ticks in its
 * chip's menu (none when left out), whether the hidden people are shown (not when left out), and the card open.
 * It names no person: a person's name or face opens them where their module says (Friend Map's, their panel there:
 * "we don't really need a filtering by person on calendar just yet"), so an old address's person= is left unread.
 */
export interface CalendarState {
  mode: CalendarMode;
  /** The day picked, YYYY-MM-DD: the day shown, or the day whose week, month or year is shown. */
  day: string;
  /** The keys of the kinds on, in the kinds' order. */
  kinds: string[];
  /**
   * The ticks on in each kind's chip's menu, by its key, in the menu's order; a kind with none on left out. Kept under
   * the kind's key (the Calls chip's `calls=unknown`, `calls=missed`; neither by default).
   */
  ticked: Record<string, string[]>;
  /** Whether the lists of people show those their owner hides (`hidden=show`): left out by default. */
  showHidden: boolean;
  /** The card open in the drawer: its row's tab and id ("calls:123"), or null. */
  open: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The state the query `search` says, for `today` (the day an address that names none opens: CalendarView.tsx's
 * opensOn), of the calendar's kinds `kinds`, on a screen whose views are `modes` (a desk's unless said; a phone's has no
 * day): what it cannot read is left at the default, and a view the screen has not opens the week, the day it names kept
 * (a desk's link to a day opens, on a phone, its week with that day picked).
 */
export function readCalendarState(search: string, today: string, kinds: readonly CalendarKind[], modes: readonly CalendarMode[] = CALENDAR_MODES): CalendarState {
  const params = new URLSearchParams(search);
  const day = params.get("day");
  const all = kinds.map((k) => k.kind);
  const asked = params.getAll("show").filter((kind) => all.includes(kind));
  const view = params.get("view");
  const mode = modes.find((m) => m === view) ?? DEFAULT_MODE;
  const ticked: Record<string, string[]> = {};
  for (const kind of kinds) {
    if (!kind.options) continue;
    const on = params.getAll(kind.kind);
    const keys = kind.options.ticks.map((tick) => tick.key).filter((key) => on.includes(key));
    if (keys.length > 0) ticked[kind.kind] = keys;
  }
  const showHidden = params.get("hidden") === "show";
  return {
    mode,
    day: day !== null && DAY.test(day) && !Number.isNaN(Date.parse(day)) ? day : today,
    kinds: asked.length === 0 ? all : all.filter((kind) => asked.includes(kind)),
    ticked,
    showHidden,
    open: params.get("open") || null,
  };
}

/** The address of `state` at `path`, leaving out what is the default: the week, today, every kind on, no tick, nothing open. */
export function calendarAddress(state: CalendarState, path: string, today: string, kinds: readonly CalendarKind[]): string {
  const params = new URLSearchParams();
  if (state.mode !== DEFAULT_MODE) params.set("view", state.mode);
  if (state.day !== today) params.set("day", state.day);
  if (state.kinds.length !== kinds.length) for (const { kind } of kinds) if (state.kinds.includes(kind)) params.append("show", kind);
  for (const kind of kinds) for (const tick of kind.options?.ticks ?? []) if (state.ticked[kind.kind]?.includes(tick.key)) params.append(kind.kind, tick.key);
  if (state.showHidden) params.set("hidden", "show");
  if (state.open !== null) params.set("open", state.open);
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}`;
}

/** The card an address's `open` names: its tab and its row's id there, a tab of one of `kinds` with cards. */
export function openOf(open: string, kinds: readonly CalendarKind[]): { kind: string; id: string } | null {
  const colon = open.indexOf(":");
  const kind = open.slice(0, colon);
  const id = open.slice(colon + 1);
  return colon > 0 && id && kinds.some((k) => k.kind === kind && k.cards) ? { kind, id } : null;
}

/** The ticks on in `kind`'s chip's menu, of `state`. */
export const tickedOf = (state: Pick<CalendarState, "ticked">, kind: string): ReadonlySet<string> => new Set(state.ticked[kind] ?? []);
