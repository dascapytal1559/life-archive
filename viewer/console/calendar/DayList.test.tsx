// @vitest-environment jsdom
// The day's list (DayList.tsx) parting what has no time from the day's line: its rows at a time first, the present
// among them on today, then a "No time" rule and the rows with no time under it, a section of their own (day.css
// draws no line through them); no rule on a day of one sort; and each row's dot in its event's own look, as its card.

import "../../ui/testing/setup.ts";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { dayStart, MIDNIGHT, wallClock } from "../../../src/time.ts";
import { useStops } from "../../ui/stops.tsx";
import type { CalendarEvent } from "./calendar.ts";
import { dayListOf } from "./day.ts";
import { DayList } from "./DayList.tsx";

const DAY = "2026-03-10";
const at = (time: string) => wallClock(DAY, time);

function card(title: string, from: number, minutes: number, allDay = false): CalendarEvent {
  return { key: `picnics:${title}`, kind: "picnics", at: from, until: from + minutes * 60_000, length: minutes * 60, allDay, title, detail: null, details: [], people: [], others: 0, row: { kind: "picnics", id: title } };
}

const LUNCH = card("Lunch", at("12:30"), 60);
const WALK = card("Walk", at("17:10"), 40);
const FAIR = card("Fair", dayStart(DAY), 0, true);

function Day({ events, now }: { events: CalendarEvent[]; now: number | null }) {
  const handle = useStops();
  return (
    <DayList
      items={dayListOf(events, DAY, MIDNIGHT)}
      now={now}
      empty={null}
      label="The day's events"
      handle={handle}
      icon={() => "check"}
      row={(item) => <span className="title">{item.event.title}</span>}
    />
  );
}

/** The list's items as their titles, or their class for one with none (the present, the rule). */
const listed = () => [...document.querySelector(".cal-tl")!.children].map((li) => li.querySelector(".title")?.textContent ?? li.className);

test("draws what has no time after the day's line, under a No time rule, with the present above the rule", () => {
  render(<Day events={[FAIR, WALK, LUNCH]} now={at("20:00")} />);
  expect(listed()).toEqual(["Lunch", "Walk", "cal-tl__now", "cal-tl__apart", "Fair"]);
  expect(document.querySelector(".cal-tl__apart")!.textContent).toBe("No time");
  expect(document.querySelector(".cal-tl__row.is-allday .title")!.textContent).toBe("Fair");
});

test("draws no rule on a day of one sort", () => {
  render(<Day events={[FAIR]} now={null} />);
  expect(listed()).toEqual(["Fair"]);
  render(<Day events={[LUNCH, WALK]} now={null} />);
  expect(document.querySelector(".cal-tl__apart")).toBeNull();
});

test("gives a row's dot its event's own look, as its card has it, and none to an event with no look of its own", () => {
  render(<Day events={[{ ...LUNCH, cardLook: "unproven" }, WALK]} now={null} />);
  expect([...document.querySelectorAll(".cal-tl__dot")].map((dot) => dot.className)).toEqual([
    "cal-tl__dot cal-tldot cal-card--picnics is-unproven",
    "cal-tl__dot cal-tldot cal-card--picnics",
  ]);
});
