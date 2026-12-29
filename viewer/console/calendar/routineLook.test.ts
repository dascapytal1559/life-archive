// @vitest-environment jsdom
// A routine moment (a card of a kind drawn as a line, its `line`: a ritual done, a night's sleep, a coffee) is drawn quiet
// by the calendar's own sheets (day.css, week.css), whatever its kind: no card behind it and its words muted, on the day
// and in the week, while in the week a card of any other kind keeps its card, and on the day it too has none behind it
// (the captain, 2 Dec 2026: "We're not gonna show an event as taking up a whole row"), its words in full. Its kind's own sheet brings its
// colour alone: before 1 December 2026 each routine kind's module drew the quiet look itself, so Coffee, which declared
// no such sheet, stayed a full card beside Rituals' and Sleep's lines. Steps to it, or opened, it is a card again. jsdom
// applies the sheets' rules outside @media alone: the desk's, which are the routine look's.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

// The console's tokens the sheets draw these with, made up (jsdom resolves a token only where one is set).
const TOKENS = ":root { --c-surface: rgb(10, 10, 10); --c-surface-2: rgb(20, 20, 20); --c-text: rgb(240, 240, 240); --c-muted: rgb(120, 120, 120); }";
const SHEETS = [TOKENS, ...["day.css", "week.css"].map((file) => readFileSync(join(import.meta.dirname, file), "utf8"))];

beforeEach(() => {
  for (const text of SHEETS) document.head.append(Object.assign(document.createElement("style"), { textContent: text }));
});

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

/** A card on the day's list (DayList.tsx, DayView.tsx's Moment) of `kind`, drawn as a line or not, with any more classes `more`. */
function moment(kind: string, line: boolean, more = ""): { card: HTMLElement; title: HTMLElement } {
  const row = document.createElement("li");
  row.className = `cal-tl__row${line ? " is-line" : ""}`;
  row.innerHTML = `<div class="cal-tl__card"><button class="cal-moment cal-card--${kind}${line ? " is-line" : ""}${more}"><span class="cal-moment__head"><span class="cal-moment__title">A moment</span></span></button></div>`;
  document.body.append(row);
  return { card: row.querySelector(".cal-moment")!, title: row.querySelector(".cal-moment__title")! };
}

/** A card in a day's lane of the week (WeekList.tsx's WeekRowItem) of `kind`, drawn as a line or not, with any more classes `more`. */
function lane(kind: string, line: boolean, more = ""): { card: HTMLElement; title: HTMLElement } {
  const column = document.createElement("ol");
  column.className = "cal-wcol";
  column.innerHTML = `<li><button class="cal-wev cal-card--${kind}${line ? " is-line" : ""}${more}"><span class="cal-wev__head"><span class="cal-wev__when">1:30 pm</span></span><span class="cal-wev__what"><span class="cal-wev__title">A moment</span></span></button></li>`;
  document.body.append(column);
  return { card: column.querySelector(".cal-wev")!, title: column.querySelector(".cal-wev__title")! };
}

const boxless = (card: HTMLElement) => {
  const style = getComputedStyle(card);
  return { background: style.backgroundColor, border: style.borderTopColor };
};
const QUIET = { background: "rgba(0, 0, 0, 0)", border: "rgba(0, 0, 0, 0)" };

test.each([
  ["the day", moment],
  ["the week", lane],
])("on %s a routine moment of any kind (a coffee, a made-up kind's) is one quiet line, its words muted; any other keeps its card in the week and has none on the day", (_view, draw) => {
  for (const kind of ["coffee", "tides"]) {
    const routine = draw(kind, true);
    expect(boxless(routine.card)).toEqual(QUIET);
    expect(getComputedStyle(routine.title).fontWeight).toBe("400");
    expect(getComputedStyle(routine.title).color).toBe("rgb(120, 120, 120)");
  }
  const card = draw("coffee", false);
  expect(getComputedStyle(card.card).backgroundColor).toBe(draw === moment ? QUIET.background : "rgb(20, 20, 20)");
  expect(getComputedStyle(card.title).fontWeight).toBe("500");
});

test("a routine moment stepped to or opened is a card again", () => {
  // Stepped to on the day: the card the day's cursor draws.
  expect(getComputedStyle(moment("coffee", true, " is-on").card).backgroundColor).toBe("rgb(10, 10, 10)");
  // Opened, on the day and in the week: its card, ringed.
  expect(getComputedStyle(moment("coffee", true, " is-lit").card).backgroundColor).toBe("rgb(20, 20, 20)");
  expect(getComputedStyle(lane("coffee", true, " is-lit").card).backgroundColor).toBe("rgb(20, 20, 20)");
});
