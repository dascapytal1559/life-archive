// The chart's notes placed and laid out as T3's are (usageNotes.ts): only on the chart's days, each chip under its
// day where it fits in the plot, in the first row it clears.

import { describe, expect, it } from "vitest";
import { layoutChips, placeNotes } from "./usageNotes.ts";

describe("the chart's notes", () => {
  it("show on the days the chart has, by their place in it", () => {
    const notes = [{ date: "2026-11-02", label: "Made-up start" }, { date: "2026-10-01", label: "Made-up before" }];
    expect(placeNotes(notes, ["2026-11-01", "2026-11-02"])).toEqual([{ note: notes[0], index: 1 }]);
  });

  it("hang centred under their day, kept inside the plot, a chip that would touch another in the next row down", () => {
    // Ten days across 1000px: a day is 100px, its centre at 50, 150, ...
    expect(layoutChips([{ index: 4, width: 80 }], 10, 1000)).toEqual([{ left: 410, row: 0, x: 450 }]);
    expect(layoutChips([{ index: 0, width: 120 }, { index: 9, width: 120 }], 10, 1000)).toEqual([
      { left: 0, row: 0, x: 50 },
      { left: 880, row: 0, x: 950 },
    ]);
    expect(layoutChips([{ index: 4, width: 150 }, { index: 5, width: 150 }, { index: 6, width: 150 }], 10, 1000).map((c) => c.row)).toEqual([0, 1, 0]);
  });
});
