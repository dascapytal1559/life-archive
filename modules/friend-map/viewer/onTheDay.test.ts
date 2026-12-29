// The arithmetic of the panel of everyone on the Events calendar's day (onTheDay.ts), as the core's calendar tests held
// it while it was the core's: everyone on the day's cards or messaged, the most messages first, then the most cards,
// and what each is counted by.

import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "life-archive/sdk/viewer.ts";
import { onDayText, peopleOn } from "./onTheDay.ts";

/** A card of `kind` naming `people`. */
const card = (key: string, kind: string, people: number[]): CalendarEvent => ({ key, kind, at: 0, until: 0, length: 0, allDay: false, title: key, detail: null, people, others: 0, row: { kind, id: key } });

describe("everyone on a day", () => {
  it("counts, with the day's cards, everyone on the day: the most messages first, then the most cards, then by id", () => {
    const on = [card("hangouts:c", "hangouts", [2, 3]), card("calls:a", "calls", [1, 2])];
    expect(peopleOn(on, [{ id: 1, count: 12 }, { id: 2, count: 3 }])).toEqual([
      { id: 1, cards: 1, messages: 12 },
      { id: 2, cards: 2, messages: 3 },
      { id: 3, cards: 1, messages: 0 },
    ]);
    expect(peopleOn(on)).toEqual([
      { id: 2, cards: 2, messages: 0 },
      { id: 1, cards: 1, messages: 0 },
      { id: 3, cards: 1, messages: 0 },
    ]);
  });

  it("says what each is counted by", () => {
    expect(onDayText({ id: 1, cards: 1, messages: 12 })).toBe("12 messages · 1 card");
    expect(onDayText({ id: 2, cards: 2, messages: 1 })).toBe("1 message · 2 cards");
    expect(onDayText({ id: 2, cards: 2, messages: 1250 }, "moment")).toBe("1,250 messages · 2 moments");
    expect(onDayText({ id: 3, cards: 0, messages: 0 })).toBe("");
  });
});
