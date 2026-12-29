// Exercise's page half (viewer.tsx), as the core's page reads it: its one page, Fitness, which keeps the key it had
// before the captain renamed it, exercise, so its old address opens it; and not rituals' old key, which is Rituals' own
// page's again since 19 November 2026 (Fitness held it while Rituals' tabs were folded in, and two pages answering to
// one key is a registry the console refuses). Its tabs and their places are the shipped set's tests'
// (shipped/viewer/console/registry.test.ts); its kind on the calendar is calendarKind.test.ts's.

import { describe, expect, it } from "vitest";
import { FITNESS_ICON } from "./icons.ts";
import viewer from "./viewer.tsx";

describe("exercise's page half", () => {
  it("has the Fitness page", () => {
    expect(viewer.aspects.map(({ key, label, icon }) => ({ key, label, icon }))).toEqual([{ key: "fitness", label: "Fitness", icon: FITNESS_ICON }]);
  });

  it("holds its own two tabs alone, Activities and Bryan Johnson", () => {
    expect(viewer.views.map((view) => [view.label, view.aspects, view.section])).toEqual([
      ["Activities", ["fitness"], "activities"],
      ["Bryan Johnson", ["fitness"], "bryan-johnson"],
    ]);
  });
});
