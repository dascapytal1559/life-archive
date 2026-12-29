// The arithmetic of the panel of everyone on the Events calendar's day (DayPeople.tsx, the Messages kind's panel beside
// the day's list, messagesView.tsx): who was on the day, in its cards or messaged, and what each is counted by. Pure, so
// onTheDay.test.ts holds it.

import { LOCALE, type CalendarEvent } from "life-archive/sdk/viewer.ts";
import type { Messaged } from "../calendarKinds.ts";

/** Someone on a day: in how many of its cards, and how many messages with them. */
export interface OnDay {
  id: number;
  cards: number;
  messages: number;
}

/** Everyone on a day, the most messages first, then the most cards: in its cards (`events`) or messaged (`messaged`). */
export function peopleOn(events: readonly CalendarEvent[], messaged: readonly Messaged[] = []): OnDay[] {
  const on = new Map<number, OnDay>();
  const of = (id: number) => on.get(id) ?? on.set(id, { id, cards: 0, messages: 0 }).get(id)!;
  for (const event of events) for (const id of event.people) of(id).cards += 1;
  for (const { id, count } of messaged) of(id).messages += count;
  return [...on.values()].sort((a, b) => b.messages - a.messages || b.cards - a.cards || a.id - b.id);
}

/** "12 messages · 1 call": what someone on a day is counted by. */
export function onDayText(who: OnDay, cardWord = "card"): string {
  const parts: string[] = [];
  if (who.messages > 0) parts.push(`${who.messages.toLocaleString(LOCALE)} ${who.messages === 1 ? "message" : "messages"}`);
  if (who.cards > 0) parts.push(`${who.cards} ${who.cards === 1 ? cardWord : `${cardWord}s`}`);
  return parts.join(" · ");
}
