// @vitest-environment jsdom
// The week's lanes (WeekList.tsx) drawing each event in the lines every row has (day.ts's rowWords) on its day's
// timeline: its time alone beside its icon (the timeline's dot), then its title with a detail of one part beside it, then
// a detail of two parts or more on a third line; a kind drawn as a line (a ritual) the same, quieter ("Sweep 0:45"); one
// with no time its title beside its icon, after the timeline under a No time rule. No card is as tall as it ran. Where the calendar
// puts a kind's cards (the lanes, or a row of its own) is CalendarView.test.tsx's and day.test.ts's.

import "../../ui/testing/setup.ts";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { dayStart, wallClock } from "../../../src/time.ts";
import type { CalendarEvent } from "./calendar.ts";
import { weekListOf } from "./day.ts";
import { WeekList } from "./WeekList.tsx";

const DAY = "2026-03-10";
const at = (time: string) => wallClock(DAY, time);

/** A card of `kind`, from `from` for `minutes`, its details part by part. */
function card(title: string, kind: string, from: number, minutes: number, details: string[] = [], allDay = false): CalendarEvent {
  return { key: `${kind}:${title}`, kind, at: from, until: from + minutes * 60_000, length: minutes * 60, allDay, title, detail: details.join(" · ") || null, details, people: [], others: 0, row: { kind, id: title } };
}

const SWEEP = card("Sweep", "chores", at("20:30"), 0, ["0:45"]);
const DISHES = card("Dishes", "chores", dayStart(DAY), 0, [], true);
const LUNCH = card("Lunch", "picnics", at("12:30"), 90, ["In the park"]);
const WALK = card("Walk", "picnics", at("17:10"), 40, ["3.1 km", "40 min"]);

function week() {
  render(
    <WeekList
      week={weekListOf([SWEEP, DISHES, LUNCH, WALK], [DAY], "06:00")}
      now={at("23:00") + 86_400_000}
      nowDay="2026-03-11"
      picked={DAY}
      openKey={null}
      loading={false}
      label="The week's calendar"
      head={(day) => <div key={day}>{day}</div>}
      iconOf={() => "check"}
      isLine={(event) => event.kind === "chores"}
      onOpen={() => {}}
    />,
  );
  const named = (name: RegExp) => screen.getByRole("button", { name });
  return { sweep: named(/Sweep/), dishes: named(/Dishes/), lunch: named(/Lunch/), walk: named(/Walk/) };
}

test("draws an event as its time alone beside its icon, the timeline's dot, then its title with a detail of one part beside it", () => {
  const { lunch } = week();
  const head = lunch.querySelector(".cal-wev__head")!;
  expect(head.querySelector(".cal-tldot svg")).not.toBeNull();
  // Never how long it ran beside its time.
  expect(head.querySelector(".cal-wev__when")!.textContent).toBe("12:30 pm");
  expect(head.querySelector(".cal-wev__title")).toBeNull();
  const what = lunch.querySelector(".cal-wev__what")!;
  expect(what.querySelector(".cal-wev__title")!.textContent).toBe("Lunch");
  expect(what.querySelector(".cal-wev__meta")!.textContent).toBe(" In the park");
  expect(lunch.querySelector(".cal-wev__under")).toBeNull();
});

test("draws a detail of two parts on a third line of its own, under the title", () => {
  const { walk } = week();
  expect(walk.querySelector(".cal-wev__when")!.textContent).toBe("5:10 pm");
  expect(walk.querySelector(".cal-wev__what")!.textContent).toBe(" Walk");
  expect(walk.querySelector(".cal-wev__under")!.textContent).toBe(" 3.1 km · 40 min");
  expect(walk.getAttribute("aria-label")).toBe("5:10 pm · Walk · 3.1 km · 40 min");
});

test("draws a card as tall as its words, never as long as it ran", () => {
  const { lunch, sweep } = week();
  expect(lunch.style.height).toBe("");
  expect(sweep.style.height).toBe("");
});

test("draws a card of a kind drawn as a line by the same lines, quieter: its detail of one part beside its title", () => {
  const { sweep } = week();
  expect(sweep.classList.contains("is-line")).toBe(true);
  expect(sweep.querySelector(".cal-wev__head .cal-wev__when")!.textContent).toBe("8:30 pm");
  expect(sweep.querySelector(".cal-wev__what")!.textContent).toBe(" Sweep 0:45");
  expect(sweep.querySelector(".cal-wev__what .cal-wev__meta")!.textContent).toBe(" 0:45");
});

test("draws one with no time with its title beside its icon, after its day's timeline, a section of its own under a No time rule", () => {
  const { dishes } = week();
  expect(dishes.querySelector(".cal-wev__when")).toBeNull();
  // Its words in a box of their own in the head, which a phone wraps (week.css).
  expect(dishes.querySelector(".cal-wev__head > .cal-wev__named > .cal-wev__title")!.textContent).toBe("Dishes");
  expect(dishes.querySelector(".cal-wev__what")).toBeNull();
  // Its item stands on no line (week.css), and the rule parts it from the last at a time.
  const column = [...document.querySelector(".cal-wcol")!.children];
  expect(column.map((li) => li.querySelector(".cal-wev__title")?.textContent ?? li.className)).toEqual(["Lunch", "Walk", "Sweep", "cal-wcol__apart", "Dishes"]);
  expect(column[3].textContent).toBe("No time");
  expect(dishes.closest("li")!.classList.contains("is-allday")).toBe(true);
});

test("puts the present after the last at a time, above the No time rule, when the day's events at a time are all past", () => {
  render(
    <WeekList
      week={weekListOf([SWEEP, DISHES, LUNCH], [DAY], "06:00")}
      now={at("22:00")}
      nowDay={DAY}
      picked={DAY}
      openKey={null}
      loading={false}
      label="The week's calendar"
      head={(day) => <div key={day}>{day}</div>}
      iconOf={() => "check"}
      onOpen={() => {}}
    />,
  );
  const column = [...document.querySelector(".cal-wcol")!.children];
  expect(column.map((li) => li.querySelector(".cal-wev__title")?.textContent ?? li.className)).toEqual(["Lunch", "Sweep", "cal-wnow", "cal-wcol__apart", "Dishes"]);
});

test("draws no rule on a day with nothing at a time, nor on one with nothing without", () => {
  render(
    <WeekList
      week={weekListOf([DISHES, card("Tea", "picnics", wallClock("2026-03-11", "16:00"), 30)], [DAY, "2026-03-11"], "06:00")}
      now={at("23:00") + 86_400_000}
      nowDay="2026-03-12"
      picked={DAY}
      openKey={null}
      loading={false}
      label="The week's calendar"
      head={(day) => <div key={day}>{day}</div>}
      iconOf={() => "check"}
      onOpen={() => {}}
    />,
  );
  expect(document.querySelector(".cal-wcol__apart")).toBeNull();
});
