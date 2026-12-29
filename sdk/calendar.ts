// What a module declares a kind of event on the Events calendar with (viewer/console/calendar/kind.ts; docs/console.md's
// "The calendar's kinds are a list"): the declaration's shapes (its `order` among them: where it sits among the core's
// kinds), and the helpers its cards and its day totals are written with. A module writes each of its kinds once, in a
// file both its halves import: its server half declares them as sdk/server.ts's `calendar` (what the agents' door's day
// tool reads), and its page half as sdk/viewer.ts's `calendar`, adding what needs drawing (sdk/viewer.ts's
// CalendarKindView). Nothing here runs anywhere in particular: no React, no Node, so such a file stays importable by
// both. Kept apart from sdk/wire.ts, which a module's own page imports and whose server serves it only the files that
// reaches (server/modulePages.ts's PAGE_READS).

export {
  cardOf, cardPart, isPeopleCell, rowsOfKind, secondsCell, summaryNumber, textCell,
  type CalendarEvent, type CalendarKind, type DayNames, type KindCards, type KindOption, type KindOptions, type KindTotal,
} from "../viewer/console/calendar/kind.ts";
// A count and its word as the calendar says one ("37 messages", "1 call"), for a kind's words of its day total,
// and the calendar day a card is on (its days run from 06:00 until a night settles each), for a kind that says a day by its cards.
export { cardDay, counted } from "../viewer/console/calendar/calendar.ts";
// Where the Events calendar places a row of it (its day, and whether it has a time of its own), for a module that keeps
// something of another's rows by their keys (sdk/server.ts's ModuleCalendar.rowsAt) and shows it under the day the row
// is on now: the attached photos and links. From 5.31.0.
export { calendarPlace } from "../src/calendarDay.ts";
// A number, a length and a time of day as the console writes them ("1,250", "2 h 30 min", "7:30 pm"), for a kind's
// words of its cards and totals.
export { countText, lengthText, timeText } from "../viewer/format.ts";
// A stretch of a day ("2:50 – 3:10 pm") and a run of whole days ("31 Oct – 2 Nov") as the calendar says them, and a
// card's one short line on the day's list (its title and its words together), for a kind that says a day in words.
export { rangeText, spanText } from "../viewer/console/calendar/dates.ts";
export { lineText } from "../viewer/console/calendar/day.ts";
export type { DayRow, Row } from "../viewer/wire.ts";
// An icon by its name in the console's set, or a drawing of a module's own (a stroked path, plain data, so the file a
// kind is declared in holds it without React), for a kind's `icon`.
export type { IconDrawing, IconName } from "../viewer/console/icons.tsx";
