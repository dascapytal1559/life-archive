// @vitest-environment jsdom
// The logbook's kinds' colours on the Events calendar (calendar.css, logbook.tokens.css): every kind of something he ate
// or drank (Coffee and Meals) in food and drink's one roast brown, by day and by
// night (the captain, 5 December 2026: "let's make dinner a brown colour. Same color as coffee. And I guess all food and
// drinks should use that colour"), on its chip pressed, its icon on a card or a day's line, and its dot on a month's
// day; the Logbook's own in teal. Each is drawn as the calendar draws it (Kinds.tsx, DayList.tsx, MonthGrid.tsx).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { COFFEE, LOGBOOK, MEAL } from "../calendarKind.ts";
import viewer from "../viewer.tsx";

// The console's teal, made up (jsdom resolves a token only where one is set); the module's own tokens are its sheet's.
const TEAL = "rgb(1, 2, 3)";
const SHEETS = [`:root { --c-teal: ${TEAL}; }`, ...["logbook.tokens.css", "calendar.css"].map((file) => readFileSync(join(import.meta.dirname, file), "utf8"))];
const BROWN = { light: "rgb(124, 74, 45)", dark: "rgb(200, 149, 107)" };

beforeEach(() => {
  document.documentElement.dataset.skin = "console";
  for (const text of SHEETS) document.head.append(Object.assign(document.createElement("style"), { textContent: text }));
});

afterEach(() => {
  delete document.documentElement.dataset.theme;
  document.head.replaceChildren();
  document.body.replaceChildren();
});

/** The colours `kind` is drawn in: its chip's icon pressed, its icon on the day's line, its dot on a month's day. */
function colours(kind: string): { chip: string; icon: string; dot: string } {
  document.body.innerHTML = [
    `<button aria-pressed="true"><span class="cal-kind__face cal-card--${kind}"><svg class="icon"></svg></span></button>`,
    `<span class="cal-tl__dot cal-tldot cal-card--${kind}"><svg class="icon"></svg></span>`,
    `<i class="cal-mdot cal-mdot--${kind}"></i>`,
  ].join("");
  const [chip, icon] = [...document.querySelectorAll<SVGElement>(".icon")];
  return { chip: getComputedStyle(chip).color, icon: getComputedStyle(icon).color, dot: getComputedStyle(document.querySelector(".cal-mdot")!).backgroundColor };
}

describe.each(["light", "dark"] as const)("by %s", (theme) => {
  beforeEach(() => {
    if (theme === "dark") document.documentElement.dataset.theme = "dark";
  });

  test.each([COFFEE.kind, MEAL.kind])("%s is food and drink's roast brown, on its chip, its icon and its dot", (kind) => {
    const brown = BROWN[theme];
    expect(colours(kind)).toEqual({ chip: brown, icon: brown, dot: brown });
  });

  test("the Logbook's own entries are teal", () => {
    expect(colours(LOGBOOK.kind)).toEqual({ chip: TEAL, icon: TEAL, dot: TEAL });
  });
});

test("coffee and meals are kinds the module's page half declares", () => {
  const declared = viewer.calendar?.map((kind) => kind.kind) ?? [];
  for (const kind of [COFFEE, MEAL]) expect(declared).toContain(kind.kind);
});
