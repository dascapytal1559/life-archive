// The Plans kind on the Events calendar (sdk/calendar.ts): each plan on his Google calendars as a card at its time, or
// across its days for an all-day one. The archive's calendar is a record of what happened, and his Google calendar is
// planning (the captain, 5 December 2026: "we should only include things in our archive calendar that we have
// verified"), so by default the kind shows only a plan confirmed by two sources, drawn as any event, and one nothing
// has confirmed yet from the day the archive began showing them on (server/standing.ts), drawn dotted as unproven.
// Its chip's menu ticks his whole Google calendar in ("a button where I can toggle it so I can see my Google calendar
// in my archive calendar, but by default it stays off"), kept in the calendar's address as its other ticks are
// (plans=google): then every plan shows, those only planned or missed hollow with a dashed edge, as a plan and not a
// thing that happened (viewer/calendar.css). His word on a plan (server/words.ts: he went, or missed it) leads its card.
// A card is at when the plan ran (server/times.ts: his word, else his location, else the plan's own time); a confirmed
// one whose times are still the plan's (his photographs or his journal alone confirmed it) says so on its card ("Times
// as planned"), as its drawer says when it was planned for and how its times are known. One that was another event of
// his, the same outing (a hangout he logged: server/parts.ts), is drawn inside that event's card while it is drawn
// (CalendarEvent's foldedInto), the event's time and length standing, rather than as an entry of its own.
// Both halves declare it (module.ts and viewer.tsx): the page draws only what viewer.tsx declares, and the agents'
// door's calendar_day lists a day's plans by what module.ts does. Just after the Walked? cards (5.2).

import { cardOf, secondsCell, textCell, type CalendarKind } from "life-archive/sdk/calendar.ts";
import type { Answer } from "./events.ts";
import { PLANS, PLANS_NAME } from "./wire.ts";

/** His word on a plan in a cell (words.ts): whether he went, then his words: "Missed: “Slept through the talk.”". */
export function wordCell(went: string | null, heard: string): string {
  const said = went === "yes" ? "Went" : went === "no" ? "Missed" : "Said";
  return `${said}: “${heard}”`;
}

/** His answer in words, as the table, the card and the drawer say it. */
export const ANSWER_WORDS: Record<Answer, string> = { own: "His own", accepted: "Going", tentative: "Maybe", declined: "Declined", "not-answered": "Not answered" };

/** The tick of the chip's menu that shows his whole Google calendar, every plan where it stands. */
export const GOOGLE_TICK = "google";

/** Each standing as the Plans table names it (server/standing.ts's STANDINGS), which a card's look is named by. */
export const STANDING_NAMES: Record<string, string> = { confirmed: "Confirmed", unproven: "Unproven", missed: "Missed", planned: "Only planned" };

/** The standings the calendar shows while his whole Google calendar is not ticked in: the confirmed and the unproven. */
export function plansChoices(ticked: ReadonlySet<string>): Record<string, string[]> {
  return ticked.has(GOOGLE_TICK) ? {} : { standing: ["confirmed", "unproven"] };
}

export const PLANS_KIND: CalendarKind = {
  kind: PLANS,
  label: PLANS_NAME,
  one: "plan",
  many: "plans",
  icon: "events",
  order: 5.3,
  options: { label: "Which plans", ticks: [{ key: GOOGLE_TICK, label: "All of Google Calendar" }] },
  cards: {
    of: (rows) =>
      rows.map((row) => {
        const timed = typeof row.cells.when === "number";
        const at = timed ? Number(row.cells.when) : (row.at ?? 0);
        const length = secondsCell(row.cells.length);
        const answer = textCell(row.cells.answer);
        const standing = textCell(row.cells.standing);
        const look = Object.entries(STANDING_NAMES).find(([, name]) => name === standing)?.[0];
        const asPlanned = look === "confirmed" ? textCell(row.cells.asPlanned) : null;
        const card = cardOf(PLANS, row, at, length, null, textCell(row.cells.what) ?? "Untitled", [textCell(row.cells.word), asPlanned, textCell(row.cells.where), answer === ANSWER_WORDS.own ? null : answer]);
        const looked = look ? { ...card, cardLook: look } : card;
        // A plan that was another event of his (a hangout he logged) is drawn inside that event's card (the table's partOf).
        const partOf = textCell(row.cells.partOf);
        const placed = partOf === null ? looked : { ...looked, foldedInto: partOf };
        // An all-day plan spans its days and took no hours of his: no length, so a day off adds no 24 hours to the
        // Plans chip's time in all (day.ts's timeNote counts a card with no time by the length it keeps).
        return timed ? placed : { ...placed, allDay: true, length: 0 };
      }),
    choices: plansChoices,
    dated: true,
    spanning: true,
    year: { measure: "plans" },
  },
  listedAs: "plan on his calendar (confirmed by two sources, unproven from when the archive began showing them, or, asked for, his whole Google calendar)",
  adds: "the plans on his calendars confirmed by a second source, and those not yet confirmed from when it began showing them",
};
