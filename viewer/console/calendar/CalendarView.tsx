// The Calendar view (calendar.ts has its arithmetic, dates.ts its days, state.ts its address): the archive's events of
// a day moment by moment, of a week as cards on a calendar, of a month at a glance or of a year shaded, under the
// console's Events aspect beside the table, in the design language of the reference the captain pointed at (a
// calendar dashboard: "take on this kind of design language"), in the console's tokens so it sits in both its looks.
// It names no kind: what it shows is the calendar's kinds (kindViews.ts: each loaded module's; the core has none), each
// a declaration saying how its table's rows become cards, where they are drawn, what it counts of the calendar's day
// rows, and its row over the week's lanes (kind.ts, kindView.ts).
// Across the top what is shown (the day, the month, the year), with Day, Week, Month and Year, Today, previous and
// next, and no line under it ("we don't need the subtitle"); under it a toggle a kind to show or hide it in every
// view, a kind with a menu of ticks split into its toggle and its menu (the Calls chip's which calls). In every view
// each toggle on carries its kind's count over what the view shows (the day, the week, the month's own days, the
// year), the line under it in its title (the captain: "we can just combine the count. Into the filter chips"; they
// were a row of KPIs over the view). Each view uses the whole width ("day should just become its own thing").
// Its days run from 06:00 to 06:00 (src/calendarDay.ts's EVENTS_DAY_BEGINS: "let's make today end at 6 a.m. every day"), each
// close tentative until that morning's night settles it ("it's a tentative 6 a.m. until a sleep tells us otherwise":
// src/dayCloses.ts): every range it reads, every chart by day it asks for (begins=06:00), Today and each day's cards
// follow the closes the page was told (PageSettings' dayCloses, then each read of days').
// The day (?view=day, DayView.tsx, day.ts; a desk's: a phone's is under its week, below): the calendar's building block, its
// summaries in the chips and the day event by event under them (DayList.tsx); previous and next step a day.
// The week (WeekList.tsx: each day's events one by one as the day lists them, no hours; "Explore if weekly calendar could
// also look like day calendar with the events event by event layout", and, the calendar looking back, "we don't actually
// need the grid"): a day a column (its date over its weekday, today underlined; a day's head opens its day), under
// the heads a row for each kind on that has one (whom he messaged, the agents: a summary a day, never at a time: "show
// Hangouts and Calls as events in a day in their appropriate time as opposed to messages and agents where we're just
// showing a summary"), stacked in the kinds' order, then each day's cards drawn as moments one by one in its lane, a
// ritual one short line as the day draws it ("show the rituals event as events in the times timeline rather than
// hiding it. Just like Day view"). A click on a card opens its row's drawer (viewer/RowDrawer.tsx), as the table's does, with a link to
// the row in its own table on Events' Tables (its day, its drawer open). A row is edited in that drawer as in its
// table's, the same fields with the same editor (the captain: "The most ideal case is that I can edit events right
// here from the calendar"), and the span is read again after each edit, so its card shows it at once. The day adds a
// row of the captain's own to a table whose rows are partly his (+ Hangout, + Call: AddRow.tsx with the day's date),
// and beside it the panel a kind brings (kindView.ts's dayPanel: friend map's People, opening that day's chat with
// someone). The lists of people leave out whom their owner hides, until hidden=show. A span is read from the calendar
// (server/calendar/): each kind's table's own route (/life-archive/api/:kind/rows over the days, every page, as its declaration asks) and the calendar's day
// rows (/life-archive/api/calendar/days); the address carries the view, the day, the kinds, each kind's menu's ticks
// and the card open (state.ts). A person's name or face, wherever the calendar shows one, opens them where their
// module says (kindViews.ts's personLinkOf: a card's people are its kind's module's, a day row's its module's; friend
// map's open their panel there), and Back returns here; a module that says nothing leaves their names plain words. The
// calendar narrows to nobody ("we don't really need a filtering by person on calendar just yet"). Keyboard: ← and →
// a day, week, month or year, ↑ and ↓ a moment on the day, T today, D, W, M and Y the views, Enter on a card opens it,
// Esc closes; a key a control has used is not the calendar's too (the seam's pageKey). Its controls are the seam's, each one
// Tab stop with the arrows inside it: the views a segmented control, the kind chips a toolbar of toggle buttons (a
// menu's caret a menu of tick items among them), the day's moments, the week, the month and the year each a set
// of stops. A view opened from inside the calendar (a view chosen, a key, a day's head, a month, a day stepped to) takes
// the focus onto its picked item when the focus was in the view it replaces or on nothing (takeFocus: its contract with
// MonthGrid and YearGrid), and leaves it where it is on the bar.
// On a phone (PhoneWeek.tsx) there is no Day: Week, Month and Year, the week being its days a box each in a row, a day
// picked among them, and under them that day's events as the week draws a day (the captain: "lets ditch the mobile day
// view. i want to combine day and week view ... Use timeline from week view its better"). Previous and next step a week,
// a box picks a day in it, Today picks today; the title says the day picked and the chips count it, as the day's did. A
// day opened from the month opens its week with it picked, and so does an address naming the day (a desk's link). The
// panel a kind brings beside the day is no section under it there but a chip among the kinds' (Kinds.tsx's PanelChip:
// friend map's People, "condense them to like a people icon and show them up the top in the icon summaries, similar to
// like messages and other icons"), its count on the day picked, opening the panel under the chips; a summary's "open the
// day" (the faces' "+3") opens it too, the day being open already.
// The month (?view=month): a day a cell, Monday first, whole weeks from the week of its 1st to the week of its last,
// each of its days tinted by the total of the kind that shades (his messages: a quarter of the month's busiest a
// step), and along its foot one line of counts, an icon and a number each, each kind on that it has; on a phone a dot
// for each kind of card it has. A day's cell opens its day; the week's number at a row's left opens its week.
// The year (?view=year, YearGrid.tsx; "The calendar view also needs a yearly view"): twelve small months, each day
// shaded by how much happened (year.ts's measure), over the year's totals; read as the charts by day of each kind that
// declares one, one answer a kind, and the day rows for each kind with a total. A month opens the month ("year where we
// can only select month"); its days show their counts on hovering, and open nothing.
// Waiting (docs/skins.md's "Waiting"; the captain: "good designs give immediate feedback ... if it's gonna take longer
// than an instant, then we should serve them in intermediary state"): a press that asks for another read (an arrow, a
// key, Today, a view chosen, a day's head, a kind's ticks, Back) moves the bar to what it asked for at once (the title,
// the view chosen, the address: `want`), while the view drawn and its chips stay as they were (`drawn`, `held`), the
// view not to be pressed (inert) and the chips' toggles doing nothing, their counts kept so no chip changes width
// twice. Past an instant (../../ui/slow.ts) the view and the chips are faint, counts and all (out of date, and said to
// be by being disabled: "we're just accepting information is out of date but we've disabled it"), and the control
// pressed at work (`pressed`, ../../ui/atWork.ts); a read answered within it shows none of that. The new view comes in one step. The
// first read, with nothing to hold, draws its view empty and busy and its chips with no count; the read again after an
// edit in the drawer is the same view's, and changes nothing until it comes.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, zonePlace } from "../../../src/time.ts";
import { useEditInPlace } from "../../CellEdit.tsx";
import { countText } from "../../format.ts";
import { RowDrawer } from "../../RowDrawer.tsx";
import { kindsOnce } from "../../api.ts";
import { type DayRow, type KindSpec, type ViewLink } from "../../wire.ts";
import type { EditDone } from "../../editWire.ts";
import { DEMO_OPENS_ON } from "../../workspace.ts";
import { linkAddress, rowAddress, TABLES_HOME } from "../EventsSection.tsx";
import { Segmented, type Segment } from "../../ui/segmented.tsx";
import { Stop, useStops } from "../../ui/stops.tsx";
import { Toolbar } from "../../ui/toolbar.tsx";
import { Strip } from "../../ui/strip.tsx";
import { pageKey } from "../../ui/pageKey.ts";
import { useSlow } from "../../ui/slow.ts";
import { Icon, type IconDrawing, type IconName } from "../icons.tsx";
import { hidesMoments, isFutureDay, spanTally, weekOf } from "./day.ts";
import { DayView } from "./DayView.tsx";
import { KindChip, OptionsKind, PanelChip } from "./Kinds.tsx";
import { loadSpan, loadYear, MOST_PAGES, PAGE, type Span, type Ticked } from "./load.ts";
import { useNarrow } from "./narrow.ts";
import { AddRow } from "../../AddRow.tsx";
import { planYear, stepYear, yearDays, yearMonths, yearTally, type YearCounts } from "./year.ts";
import { headStop, WeekList, type WeekRow } from "./WeekList.tsx";
import { PhoneWeek } from "./PhoneWeek.tsx";
import { YearGrid } from "./YearGrid.tsx";
import { CALENDAR_PATH, cardsForDays, cardsOfKinds, countedOn, eventOf, glancesOf, kindsServed, rowOf, type CalendarEvent, type Count, type Tally } from "./calendar.ts";
import { calendarDayOf, calendarDayStart, dayNumber, EVENTS_DAY_BEGINS, longDateText, monthGrid, monthStart, monthText, shownDays, stepMonth, weekdayText, zoneText } from "./dates.ts";
import { eventIcon } from "./kind.ts";
import type { CalendarKindView, DayPanelAt } from "./kindView.ts";
import { calendarAddress, CALENDAR_MODES, DEFAULT_MODE, openOf, PHONE_MODES, readCalendarState, tickedOf, type CalendarMode, type CalendarState } from "./state.ts";
import "./calendar.tokens.css";
import "./calendar.css";
// After the calendar's sheets, as month.css was imported here before it moved with the month: a sheet loads where its
// component is first imported, and of two rules of equal weight the later sheet's wins. A kind's own sheet is its
// module's, loaded with its page half before them all, and holds by its own weight (kindViews.ts).
import { MonthGrid } from "./MonthGrid.tsx";
import { calendarKindViews, cardPersonLink, personLinkOf } from "./kindViews.ts";
import { Button } from "../../ui/button.tsx";

/** The day an address that names none opens: today, or in the static demo the end of its newest whole week, since its made-up days stop when it was built. */
const opensOn = (): string => DEMO_OPENS_ON ?? calendarDayOf(Date.now());

/** The views of a screen (a desk's Day, Week, Month and Year; a phone's no Day), each with its key in its tooltip and as its shortcut. */
const segmentsOf = (modes: readonly CalendarMode[]): readonly Segment[] =>
  modes.map((m) => ({
    key: m,
    label: m[0].toUpperCase() + m.slice(1),
    title: `The ${m} (${m[0].toUpperCase()})`,
    shortcut: m[0].toUpperCase(),
  }));
const DESK_SEGMENTS = segmentsOf(CALENDAR_MODES);
const PHONE_SEGMENTS = segmentsOf(PHONE_MODES);

/** The views' group's name: "Day, week, month or year", or a phone's "Week, month or year". */
const modesText = (modes: readonly CalendarMode[]): string => {
  const words = modes.map((m, i) => (i === 0 ? m[0].toUpperCase() + m.slice(1) : m));
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
};

/** Nobody hidden, no rows, no cards, no names: a span's while it is read. */
const NONE: Readonly<Record<string, never>> = {};
const NO_ROWS: readonly DayRow[] = [];
const NO_EVENTS: readonly CalendarEvent[] = [];

/** The control a press that asks for another view came from, at work while the view it asked for is slow to come: an arrow, Today, the views (the segment of the view asked for), or a kind's menu of ticks. */
type Pressed = "prev" | "next" | "today" | "view" | `ticks:${string}`;

/**
 * What a state of the calendar is on this screen: its view (one the screen has not, a phone's day, shown as the week),
 * whether that is a phone's week, the days read as cards (the day alone, the week's, or the month's grid; the year reads
 * its charts alone), their range, the days its chips count (the day, a phone's week's day picked too, the week, or the
 * month's own days, not the grid's of the months beside it), and the year it reads.
 */
interface Frame {
  mode: CalendarMode;
  phoneWeek: boolean;
  days: readonly string[];
  from: number;
  to: number;
  counted: readonly string[];
  year: string | null;
}

/** A state's frame, its days the same arrays while its view and its week's Monday (or its day) are, so what reads them reads nothing again for a day picked in its week (a phone's box). */
function useFrame(state: CalendarState, modes: readonly CalendarMode[], narrow: boolean): Frame {
  const mode: CalendarMode = modes.includes(state.mode) ? state.mode : DEFAULT_MODE;
  const phoneWeek = narrow && mode === "week";
  const anchor = mode === "week" ? shownDays(state.day)[0] : state.day;
  const days = useMemo(() => (mode === "month" ? monthGrid(anchor) : mode === "day" || mode === "year" ? [anchor] : shownDays(anchor)), [mode, anchor]);
  const counted = useMemo(() => (mode === "month" ? days.filter((day) => day.startsWith(state.day.slice(0, 7))) : phoneWeek ? [state.day] : days), [mode, days, state.day, phoneWeek]);
  const from = calendarDayStart(days[0]);
  const to = calendarDayStart(addDays(days[days.length - 1], 1));
  return { mode, phoneWeek, days, from, to, counted, year: mode === "year" ? state.day.slice(0, 4) : null };
}

export function CalendarView() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const today = calendarDayOf(now);
  // The calendar's kinds: each loaded module's, read once as the view opens.
  const [kinds] = useState<readonly CalendarKindView[]>(calendarKindViews);
  const narrow = useNarrow();
  // The screen's views: a phone has no day (its week shows the day picked).
  const modes = narrow ? PHONE_MODES : CALENDAR_MODES;
  const modesRef = useRef(modes);
  modesRef.current = modes;

  // The view shown is the address's; each change is a new address, so back and forward step through them.
  const [state, setStateRaw] = useState<CalendarState>(() => readCalendarState(location.search, opensOn(), kinds, modes));
  const setState = useCallback(
    (next: CalendarState, replace = false) => {
      const address = calendarAddress(next, CALENDAR_PATH, opensOn(), kinds);
      if (address !== location.pathname + location.search) history[replace ? "replaceState" : "pushState"](null, "", address);
      setStateRaw(next);
    },
    [kinds],
  );
  // A view opened from inside the calendar takes the focus (onto its picked item) when the focus was in the view it
  // replaces, or on nothing; on the bar (the views, Today, the arrows, the chips) it stays where it is. Asked for as the
  // view is asked for, it is taken as that view is drawn (`drawn`, below).
  const [takeFocus, setTakeFocus] = useState(0);
  /** The control the last press that asked for another view came from: at work while that view is slow to come. */
  const [pressed, setPressed] = useState<Pressed | null>(null);
  useEffect(() => {
    // Back and forward are the browser's: the view they open leaves the focus where it is, and is no control's.
    const back = () => {
      setTakeFocus(0);
      setPressed(null);
      setStateRaw(readCalendarState(location.search, opensOn(), kinds, modesRef.current));
    };
    addEventListener("popstate", back);
    // The address it opened at, written as the view writes it.
    setState(readCalendarState(location.search, opensOn(), kinds, modesRef.current), true);
    return () => removeEventListener("popstate", back);
  }, [setState, kinds]);

  // The view asked for: what the bar shows (the view chosen, the title, Today) and what is read. A view the screen has
  // not (the day, on a window narrowed to a phone's) is shown as the week, the day kept, and the address says so in its
  // place.
  const want = useFrame(state, modes, narrow);
  useEffect(() => {
    if (want.mode !== state.mode) setState({ ...state, mode: want.mode }, true);
  }, [want.mode, state, setState]);

  // Kept by its value, so the address read again (Back) does not read the span again for the same ticks.
  const tickedKey = JSON.stringify(state.ticked);
  const ticked = useMemo((): Ticked => JSON.parse(tickedKey) as Ticked, [tickedKey]);
  const [span, setSpan] = useState<Span | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The server's tabs, asked for at once: the kinds of card the calendar shows are those with a tab (a module's tab goes
  // with its module: no Workouts chip, and no workouts asked for, with exercise off), and the drawer's columns and filters.
  const [specs, setSpecs] = useState<KindSpec[] | null>(null);
  useEffect(() => {
    kindsOnce().then(setSpecs, (e: Error) => setError(e.message));
  }, []);
  const served = useMemo(() => (specs ? kindsServed(kinds, specs.map((k) => k.kind)) : null), [kinds, specs]);
  const kindOf = useMemo(() => new Map(kinds.map((kind) => [kind.kind, kind])), [kinds]);
  // A card drawn inside another (a plan that was a hangout: calendar.ts's foldParts) with its kind's icon.
  const partIcon = (kind: string): IconName | IconDrawing => kindOf.get(kind)?.icon ?? "events";
  /** The panel beside the day: the first kind shown (on or off) that brings one. */
  const panelKind = (served ?? kinds).find((kind) => kind.dayPanel);
  const panel = panelKind ? { kind: panelKind.kind, panel: panelKind.dayPanel! } : null;

  /** Bumped by an edit made in a card's drawer, so the span is read again and the card shows it. */
  const [edits, setEdits] = useState(0);
  useEffect(() => {
    if (want.mode === "year" || served === null) return;
    const abort = new AbortController();
    setError(null);
    loadSpan(want.mode, want.days, want.from, want.to, ticked, served, abort.signal).then(
      (got) => {
        if (!abort.signal.aborted) setSpan(got);
      },
      (e: Error) => {
        if (!abort.signal.aborted) setError(e.message);
      },
    );
    return () => abort.abort();
  }, [want.mode, want.days, want.from, want.to, ticked, served, edits]);

  // The year: each kind's count by day, read again for another year.
  const [yearRead, setYearRead] = useState<{ year: string; ticked: Ticked; counts: YearCounts } | null>(null);
  useEffect(() => {
    const year = want.year;
    if (year === null || served === null) return;
    const abort = new AbortController();
    setError(null);
    loadYear(year, ticked, served, abort.signal).then(
      (counts) => {
        if (!abort.signal.aborted) setYearRead({ year, ticked, counts });
      },
      (e: Error) => {
        if (!abort.signal.aborted) setError(e.message);
      },
    );
    return () => abort.abort();
  }, [want.year, ticked, served]);

  /** Whether what the view asked for is read: its span, or its year. */
  const ready =
    want.year !== null
      ? yearRead !== null && yearRead.year === want.year && yearRead.ticked === ticked
      : span !== null && span.mode === want.mode && span.from === want.from && span.to === want.to && span.ticked === ticked;
  // The view drawn: the one asked for once it is read; until then the last one drawn, held as it was (its days, its
  // cards, its chips' counts) and not to be pressed, so nothing empties and nothing out of date is shown as current, and
  // the new one comes in one step (the captain, 6 December 2026: "If we just disable it while we're loading new data,
  // and then when new data is ready, draw the new data"). Its focus asked for comes with it.
  const [drawn, setDrawn] = useState<{ state: CalendarState; takeFocus: number } | null>(null);
  if (ready && (drawn?.state !== state || drawn.takeFocus !== takeFocus)) setDrawn({ state, takeFocus });
  /** An older view drawn while the one asked for is read (none on a screen that no longer has its view). */
  const held = !ready && drawn !== null && modes.includes(drawn.state.mode);
  const shownState = held ? drawn.state : state;
  const shownFocus = held ? drawn.takeFocus : takeFocus;
  const view = useFrame(shownState, modes, narrow);
  /** The first read, with no view drawn before it: the view is drawn empty while it is read. */
  const loading = !ready && !held;
  /** The held view has waited longer than an instant: it and its chips are faint, the control pressed at work. */
  const slow = useSlow(held);
  /** Whether the control `control` is at work: the view it asked for is slow to come, and its read has not failed. */
  const atWork = (control: Pressed) => slow && error === null && pressed === control;

  /** The kinds on in the view drawn, of those served (all of them while the tabs are asked for): the address may name one the server has no tab for. */
  const kindsOn = useMemo(() => (served ?? kinds).filter((kind) => shownState.kinds.includes(kind.kind)), [shownState.kinds, served, kinds]);
  /** The span drawn (the view's, an older view's while another is read): none while the first is read, nor for the year. */
  const drawnSpan = loading || view.mode === "year" ? null : span;
  const yearPlan = useMemo(() => (view.year !== null && !loading && yearRead !== null ? planYear(yearRead.counts, yearDays(`${yearRead.year}-01-01`), kindsOn) : null), [view.year, loading, yearRead, kindsOn]);
  const people = drawnSpan?.people ?? {};

  /** The cards on the grid: of the kinds on, a part of another drawn inside it (calendar.ts's cardsOfKinds). */
  const cards = useMemo(() => (drawnSpan ? cardsOfKinds(drawnSpan.events, kindsOn) : NO_EVENTS), [drawnSpan, kindsOn]);
  /** The cards as the counts read them: of the kinds on, each on its own, so one drawn inside another (a plan that was a hangout) counts as its own kind still. */
  const countedCards = useMemo(() => (drawnSpan ? drawnSpan.events.filter((event) => kindsOn.some((kind) => kind.kind === event.kind)) : NO_EVENTS), [drawnSpan, kindsOn]);
  /** The week's cards drawn as moments, each day's one by one in its lane, and each day's cards of a kind with a row of its own over the lanes. */
  const week = useMemo(() => (view.mode === "week" ? weekOf(cards, view.days, EVENTS_DAY_BEGINS, kindsOn) : null), [view.mode, cards, view.days, kindsOn]);
  /** A day's rows in the calendar: none while the first span is read. */
  const rowsOn = (day: string): readonly DayRow[] => drawnSpan?.rows[day] ?? NO_ROWS;

  // A step in the same view (← →, Today) takes the focus only from inside: from nothing, the focus taken would hold the
  // view's own arrows, and ← → would step no more.
  const body = useRef<HTMLDivElement>(null);
  const move = (next: CalendarState, from: Pressed, fromNothing = true) => {
    const active = document.activeElement;
    const nothing = active === null || active === document.body;
    const owed = held && takeFocus > drawn.takeFocus;
    const inside = (nothing && (fromNothing || owed)) || (!nothing && (body.current?.contains(active) ?? false));
    setTakeFocus((asked) => (inside ? asked + 1 : 0));
    setPressed(from);
    setState(next);
  };
  const go = (day: string, from: Pressed) => move({ ...state, day, open: null }, from, false);
  const step = (by: number) =>
    go(
      want.mode === "year"
        ? stepYear(state.day, by, calendarDayOf(Date.now()))
        : want.mode === "month"
          ? stepMonth(state.day, by, calendarDayOf(Date.now()))
          : addDays(state.day, want.mode === "week" ? 7 * by : by),
      by < 0 ? "prev" : "next",
    );
  const toToday = () => go(calendarDayOf(Date.now()), "today");
  const onToday = state.day === today;
  /** A view chosen (a phone's D is its week, which shows the day). */
  const toMode = (asked: CalendarMode) => {
    const next = modes.includes(asked) ? asked : DEFAULT_MODE;
    if (next !== want.mode) move({ ...state, mode: next, open: null }, "view");
  };
  /** A day on the week or the month: its own view; on a phone, its week with it picked. */
  const openDay = (day: string) => move({ ...state, mode: narrow ? DEFAULT_MODE : "day", day, open: null }, "view");
  /** A day picked on the phone's week. */
  const pick = (day: string) => setState({ ...state, day, open: null });
  /**
   * Whether the phone's week has the day's panel open, under the chips (its kind's summary's "open the day" opens it,
   * the day being open already); closed as the phone's week is left, so it is never open again unasked.
   */
  const [panelOpen, setPanelOpen] = useState(false);
  if (panelOpen && !want.phoneWeek) setPanelOpen(false);
  /** A week's selector on the month: its week, the day picked kept when it is in it, else its Monday. */
  const openWeek = (monday: string) => move({ ...state, mode: "week", day: shownDays(monday).includes(state.day) ? state.day : monday, open: null }, "view");
  /** A month on the year: the month, today picked in today's month, else its 1st. */
  const openMonth = (first: string) => move({ ...state, mode: "month", day: stepMonth(first, 0, calendarDayOf(Date.now())), open: null }, "view");
  const toggleKind = (kind: string) => {
    const next = state.kinds.includes(kind) ? state.kinds.filter((k) => k !== kind) : kinds.map((k) => k.kind).filter((k) => k === kind || state.kinds.includes(k));
    if (next.length > 0) setState({ ...state, kinds: next });
  };
  /** A tick of a kind's chip's menu, on or off: each kind's ticks kept in the kinds' and its menu's order, as the address reads them, a kind with none left out. */
  const tick = (of: CalendarKindView, key: string, on: boolean) => {
    const next: Record<string, string[]> = {};
    for (const kind of kinds) {
      const was = tickedOf(state, kind.kind);
      const keys = (kind.options?.ticks ?? []).map((t) => t.key).filter((k) => (kind === of && k === key ? on : was.has(k)));
      if (keys.length > 0) next[kind.kind] = keys;
    }
    setPressed(`ticks:${of.kind}`);
    setState({ ...state, ticked: next, open: null });
  };
  // The address's open= names the row whose drawer is open (rowOf); which of its events was opened (eventOf: a night's
  // In bed, not its sleep) is the page's alone, so that event alone is lit. Opened from an address, the row's own is.
  const [opening, setOpening] = useState<{ row: string; event: string } | null>(null);
  const open = (event: CalendarEvent) => {
    setOpening({ row: rowOf(event), event: eventOf(event) });
    setState({ ...state, open: rowOf(event) });
  };
  const close = useCallback(() => setStateRaw((was) => (was.open === null ? was : (setState({ ...was, open: null }), { ...was, open: null }))), [setState]);
  const setShowHidden = (show: boolean) => setState({ ...state, showHidden: show });

  // Add on the day: the tables whose rows are partly the captain's own (hangouts, calls; KindSpec's `own`), in the
  // drawer's place (AddRow.tsx), the day's date filled in; once added, the day is read again with the new card open.
  const [adding, setAdding] = useState<KindSpec | null>(null);
  // A desk's alone: a phone only reads.
  const desk = useEditInPlace();
  const adds = useMemo(() => (desk ? (specs ?? []) : []).filter((spec) => spec.own && (served ?? []).some((kind) => kind.kind === spec.kind && kind.cards)), [specs, served, desk]);
  useEffect(() => setAdding(null), [state.day, want.mode]);
  const startAdd = (spec: KindSpec) => {
    setAdding(spec);
    if (state.open !== null) setState({ ...state, open: null });
  };
  const added = (done: EditDone) => {
    const kind = adding?.kind;
    setAdding(null);
    setEdits((n) => n + 1);
    if (kind && done.id !== "") setState({ ...state, open: `${kind}:${done.id}` });
  };

  // The keys, wherever the focus is on the page: not in a field, the rail, a dialog or a menu, and never a key a control
  // has used (the seam's pageKey). ↑ ↓ and K J step the day's moments through their handle.
  const moments = useStops();
  const onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    // The drawer (or Add) hears Escape while the focus is in it; with the focus on the calendar beside it (a card
    // clicked to see another), Escape closes it all the same. Not from a field, a dialog or a popup, which take their own.
    if (event.key === "Escape" && !event.defaultPrevented && (state.open !== null || adding !== null) && !target.closest?.("input, textarea, select, [contenteditable], [role=dialog], [popover]")) {
      if (adding !== null) setAdding(null);
      else close();
      return;
    }
    if (state.open !== null || adding !== null) return;
    const key = pageKey(event);
    if (key === null) return;
    if (key === "ArrowLeft") step(-1);
    else if (key === "ArrowRight") step(1);
    else if ((view.mode === "day" || view.phoneWeek) && (key === "ArrowUp" || key === "k")) moments.step(-1, { preventScroll: true });
    else if ((view.mode === "day" || view.phoneWeek) && (key === "ArrowDown" || key === "j")) moments.step(1, { preventScroll: true });
    else if (key === "t") toToday();
    else if (key === "d") toMode("day");
    else if (key === "w") toMode("week");
    else if (key === "m") toMode("month");
    else if (key === "y") toMode("year");
    else return;
    event.preventDefault();
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyRef.current(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, []);

  // The drawer: its tab's columns and filters, from the server's tabs.
  const opened = state.open === null ? null : openOf(state.open, kinds);
  const openedSpec = opened && specs ? specs.find((k) => k.kind === opened.kind) : undefined;
  const leaveTo = (link: ViewLink) => {
    const address = specs ? linkAddress(specs, link) : null;
    if (address) TABLES_HOME.leave(address);
  };

  const glances = useMemo(() => ((view.mode === "month" || view.phoneWeek) && drawnSpan ? glancesOf(countedCards, view.days, EVENTS_DAY_BEGINS, drawnSpan.rows, kindsOn) : []), [view.mode, view.phoneWeek, drawnSpan, countedCards, view.days, kindsOn]);
  const cut = drawnSpan && drawnSpan.cut.length > 0 ? `${drawnSpan.cut.map((kind) => kind.label).join(", ")} cut at ${countText(MOST_PAGES * PAGE)} rows` : "";
  const nowDay = calendarDayOf(now);
  const segments = (narrow ? PHONE_SEGMENTS : DESK_SEGMENTS).map((segment) => (segment.key === want.mode && atWork("view") ? { ...segment, atWork: true } : segment));
  const openRow = opened ? `${opened.kind}:${opened.id}` : null;
  // The event lit (eventOf): the one opened, while its row's drawer is open; else the row's own.
  const openKey = openRow !== null && opening?.row === openRow ? opening.event : openRow;
  // The chips' counts, over the days counted (the day, the week, the month's own days) or the year, of the view drawn:
  // while another is read, each chip keeps the count it had (faint with the chip once the wait is slow), so it keeps
  // its width and changes once, to its new number (the captain: "the chip numbers can kind of like keep their sizes. So I'm
  // not dealing with like two width changes"). None while the first view is read.
  const tally: Tally | null =
    view.mode === "year"
      ? yearPlan && yearTally(yearPlan, kindsOn)
      : drawnSpan && spanTally({ events: countedOn(countedCards, view.counted, EVENTS_DAY_BEGINS), days: view.counted.map(rowsOn) }, kindsOn, view.counted.length > 1 ? EVENTS_DAY_BEGINS : null);
  const countOf = (kind: string): Count | null => (!kindsOn.some((k) => k.kind === kind) ? null : (tally?.[kind] ?? null));

  // The phone's week's panel, its chip among the kinds': the day picked as the panel is given it, and its chip's count.
  const filters = useRef<HTMLDivElement>(null);
  const panelAt: DayPanelAt | null =
    view.phoneWeek && panel
      ? {
          day: shownState.day,
          loading,
          isFuture: isFutureDay(shownState.day, nowDay),
          cards: drawnSpan ? cardsForDays(drawnSpan.events, [shownState.day], EVENTS_DAY_BEGINS) : NO_EVENTS,
          people,
          rows: rowsOn(shownState.day),
          names: drawnSpan?.names ?? NONE,
          hidden: drawnSpan?.hidden ?? NONE,
          showHidden: shownState.showHidden,
          onShowHidden: setShowHidden,
          personLink: personLinkOf,
        }
      : null;
  const panelChip =
    panel && panelAt ? (
      <PanelChip
        kind={panel.kind}
        label={panel.panel.label}
        name={panel.panel.chip?.name ?? panel.panel.label}
        icon={panel.panel.chip?.icon ?? kindOf.get(panel.kind)!.icon}
        count={!loading && panel.panel.chip ? { label: panel.panel.chip.name, value: countText(panel.panel.chip.count(panelAt)), note: "" } : null}
        disabled={held}
        anchor={filters}
        open={panelOpen}
        onOpenChange={setPanelOpen}
      >
        {panel.panel.content(panelAt)}
      </PanelChip>
    ) : null;

  // The week's heads: the zone at the corner, and a day's head opening its day, named by the words it shows ("9 Mon",
  // WCAG 2.5.3, label in name) and then its month; its weekday begins with a space, so the two stay words as text (a
  // flex item, its line's first space is never drawn).
  const corner = (
    <div className="cal-corner">
      <span className="cal-zone" title={`${zonePlace()}'s clock`}>{zoneText(now)}</span>
    </div>
  );
  const dayHead = (day: string, i: number) => (
    <div key={day} className={`cal-dayhead${day === nowDay ? " is-today" : ""}${day === shownState.day ? " is-picked" : ""}${i === view.days.length - 1 ? " is-last" : ""}`}>
      <Stop stop={headStop(day)} className="cal-day" onClick={() => openDay(day)} aria-label={`${dayNumber(day)} ${weekdayText(day)}, ${monthText([day])}: open the day`} title="Open the day">
        <span className="cal-day__num">{dayNumber(day)}</span>
        <span className="cal-day__name">
          {" "}
          {weekdayText(day)}
        </span>
      </Stop>
    </div>
  );
  // The kinds' rows over the week's lanes, while each kind is on, in the kinds' order: each day's cell what its kind
  // says of the day's rows and of its own cards there.
  const weekRows: WeekRow[] =
    view.mode !== "week"
      ? []
      : kindsOn.flatMap((kind) => {
          const row = kind.weekRow;
          if (!row) return [];
          const cell = (day: string) =>
            row.cell({
              day,
              loading,
              rows: rowsOn(day),
              names: drawnSpan?.names ?? NONE,
              hidden: drawnSpan?.hidden ?? NONE,
              showHidden: shownState.showHidden,
              cards: (week?.rows[kind.kind]?.[day] ?? []).map((item) => item.event),
              personLink: personLinkOf,
              openDay: view.phoneWeek && kind.kind === panel?.kind ? () => setPanelOpen(true) : () => openDay(day),
            });
          return [{ key: kind.kind, label: row.label, title: row.title, height: row.height, cell }];
        });
  // The bar is the view asked for (the view chosen, Today, the arrows' words, the title), at once; under it the chips and
  // the view are the view drawn, held as they were while another is read (`inert`: nothing in it can be pressed or take
  // the focus), and faint once the wait is slow (`cal--slow`, calendar.css), the control pressed at work.
  const unit = want.mode;
  return (
    <div className={`cal console__column cal--${view.mode}${slow ? " cal--slow" : ""}`}>
      <header className="cal__bar">
        <div className="cal__nav">
          <Segmented label={modesText(modes)} part="cal-modes" segments={segments} chosen={want.mode} onChoose={(key) => toMode(key as CalendarMode)} />
          {/* On today it cannot act: it stays a Tab stop (the focus is not dropped as it is pressed), saying so. */}
          <Button className="cal__today" disabled={onToday} focusableWhenDisabled atWork={atWork("today")} onPress={toToday}>
            Today
          </Button>
          <Button label={`Previous ${unit}`} title={`Previous ${unit} (←)`} atWork={atWork("prev")} onPress={() => step(-1)}>
            <Icon name="prev" />
          </Button>
          <Button label={`Next ${unit}`} title={`Next ${unit} (→)`} atWork={atWork("next")} onPress={() => step(1)}>
            <Icon name="next" />
          </Button>
        </div>
        <div className="cal__title">
          <h2>{want.mode === "year" ? state.day.slice(0, 4) : want.mode === "day" || want.phoneWeek ? longDateText(state.day) : monthText(want.mode === "month" ? [monthStart(state.day)] : want.days)}</h2>
          {cut && (
            <span className="cal__span" role="status">
              {cut}
            </span>
          )}
        </div>
      </header>
      <div className="cal__filters" ref={filters}>
        {/* Longer than the window is wide (a narrow desk, before the phone's wrap), the row scrolls sideways in the
            seam's strip, never the page. */}
        <Strip part="cal-kinds-strip">
          <Toolbar label="What is shown" part="cal-kinds">
            {(served ?? []).map((kind) => {
              const on = kindsOn.includes(kind);
              const toggle = () => toggleKind(kind.kind);
              const chip = kind.options ? (
                <OptionsKind
                  key={kind.kind}
                  kind={kind}
                  options={kind.options}
                  on={on}
                  ticked={tickedOf(state, kind.kind)}
                  count={countOf(kind.kind)}
                  disabled={held}
                  atWork={atWork(`ticks:${kind.kind}`)}
                  onToggle={toggle}
                  onTick={(key, ticked) => tick(kind, key, ticked)}
                />
              ) : (
                <KindChip key={kind.kind} kind={kind} on={on} count={countOf(kind.kind)} disabled={held} onToggle={toggle} />
              );
              // The panel's chip (a phone's week's) after its kind's.
              return kind.kind === panel?.kind && panelChip ? (
                <Fragment key={kind.kind}>
                  {chip}
                  {panelChip}
                </Fragment>
              ) : (
                chip
              );
            })}
          </Toolbar>
        </Strip>
      </div>
      {error && (
        <p className="viewer__error cal__error" role="alert">
          The archive is unavailable: {error}
        </p>
      )}
      <div className="cal__body" ref={body} inert={held} aria-busy={held || undefined}>
        {view.mode === "day" ? (
          <DayView
            key={shownState.day}
            day={shownState.day}
            from={view.from}
            isToday={shownState.day === nowDay}
            isFuture={isFutureDay(shownState.day, nowDay)}
            now={now}
            events={drawnSpan?.events ?? NO_EVENTS}
            rows={rowsOn(shownState.day)}
            names={drawnSpan?.names ?? NONE}
            people={people}
            hidden={drawnSpan?.hidden ?? NONE}
            showHidden={shownState.showHidden}
            kinds={kindsOn}
            hiding={hidesMoments(served ?? kinds, kindsOn)}
            panel={panel}
            personLink={personLinkOf}
            loading={loading}
            openKey={openKey}
            adds={adds}
            onShowHidden={setShowHidden}
            onOpen={open}
            onAdd={startAdd}
            moments={moments}
            takeFocus={shownFocus}
          />
        ) : view.mode === "year" ? (
          <YearGrid months={yearMonths(shownState.day)} plan={yearPlan} kinds={kindsOn} today={nowDay} picked={shownState.day} loading={loading} onMonth={openMonth} takeFocus={shownFocus} />
        ) : view.mode === "month" ? (
          <MonthGrid days={view.days} month={shownState.day.slice(0, 7)} today={nowDay} picked={shownState.day} glances={glances} kinds={kindsOn} loading={loading} onDay={openDay} onWeek={openWeek} takeFocus={shownFocus} />
        ) : view.phoneWeek ? (
          <PhoneWeek
            days={view.days}
            picked={shownState.day}
            now={now}
            nowDay={nowDay}
            glances={glances}
            kinds={kindsOn}
            loading={loading}
            week={week?.lanes ?? []}
            rows={weekRows}
            openKey={openKey}
            iconOf={(event) => eventIcon(event, kindOf.get(event.kind)!)}
            partIcon={partIcon}
            isLine={(event) => kindOf.get(event.kind)?.cards?.line === true}
            moments={moments}
            takeFocus={shownFocus}
            onPick={pick}
            onOpen={open}
          />
        ) : (
          <WeekList
            week={week?.lanes ?? []}
            now={now}
            nowDay={nowDay}
            picked={shownState.day}
            openKey={openKey}
            loading={loading}
            label="The week's calendar"
            corner={corner}
            head={dayHead}
            rows={weekRows}
            iconOf={(event) => eventIcon(event, kindOf.get(event.kind)!)}
            partIcon={partIcon}
            isLine={(event) => kindOf.get(event.kind)?.cards?.line === true}
            takeFocus={shownFocus}
            onOpen={open}
          />
        )}
      </div>
      {adding && <AddRow key={`${adding.kind}:${state.day}`} spec={adding} day={state.day} onClose={() => setAdding(null)} onAdded={added} />}
      {!adding && opened && openedSpec && (
        <RowDrawer
          spec={openedSpec}
          id={opened.id}
          onClose={close}
          onNarrow={() => undefined}
          person={cardPersonLink(opened.kind) ?? null}
          onView={leaveTo}
          canView={(link) => specs !== null && linkAddress(specs, link) !== null}
          onTable={(row) => TABLES_HOME.leave(rowAddress(openedSpec, row))}
          onEdited={() => setEdits((n) => n + 1)}
          onReread={() => setEdits((n) => n + 1)}
        />
      )}
    </div>
  );
}
