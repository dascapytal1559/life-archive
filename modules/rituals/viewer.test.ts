// Rituals' page half (viewer.tsx), as the core's page reads it: its own page, Rituals, with its two tabs, Daily
// first (the page's own address) and Weekly, under that page alone and no other (the captain, 19 November 2026: "The
// rituals dashboard should get its own page by the way, its own module"); the places the tabs had while folded into
// Events and Fitness, moved to where they are now; and its kind on the Events calendar. Where the core places the page
// and reads those addresses, with Fitness's page there and without it, is the shipped set's tests'
// (shipped/viewer/console/registry.test.ts and ritualsAlone.test.ts), and the module switched off loads none of it
// (viewer/modules.ts).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RITUALS_ICON } from "./icons.ts";
import viewer from "./viewer.tsx";
import { RITUALS } from "./calendarKind.ts";

/** The module's manifest's pages in the menu (its package.json's lifeArchive.pages). */
const pages = (JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { lifeArchive: { pages: { key: string; order?: number }[] } }).lifeArchive.pages;

describe("rituals' page half", () => {
  it("has a page of its own, Rituals, the one its manifest names for the menu", () => {
    expect(viewer.aspects.map((aspect) => [aspect.key, aspect.label, aspect.icon])).toEqual([["rituals", "Habits", RITUALS_ICON]]);
    expect(pages.map((page) => page.key)).toEqual(["rituals"]);
  });

  it("puts its two tabs on that page alone, Daily first and at the page's own address, then Weekly", () => {
    expect(viewer.views.map(({ key, label, aspects, section, order }) => ({ key, label, aspects, section, order }))).toEqual([
      { key: "rituals-daily", label: "Daily", aspects: ["rituals"], section: "daily", order: undefined },
      { key: "rituals-habits", label: "Weekly", aspects: ["rituals"], section: "weekly", order: undefined },
    ]);
  });

  it("declares its kind on the Events calendar", () => {
    expect(viewer.calendar).toEqual([RITUALS]);
  });
});
