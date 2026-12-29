// What an import counts and says (counts.ts): a live run's batches added up, every count its module's apply answered
// at any depth, and the lines an import says of its counts, the module's own between the core's.

import { describe, expect, it } from "vitest";
import { addCounts, countsLines, emptyCounts, type ImportCounts } from "./counts.ts";

/** A made-up module's own counts beside the core's: a number, and a group of groups. */
type BedCounts = ImportCounts<{ beds: number; seen: { herbs: { added: number }; ferns: { added: number } } }>;

const batch = (beds: number, herbs: number, ferns: number, events: ImportCounts["events"], tallies: Record<string, number>): BedCounts => ({
  beds, seen: { herbs: { added: herbs }, ferns: { added: ferns } }, ...emptyCounts(), events, tallies,
});

describe("a live run's counts", () => {
  it("add up every number its batches counted, at any depth, the module's own and the events by kind among them", () => {
    const first = batch(1, 2, 0, { reading: { added: 2, updated: 0, unchanged: 0 } }, { "lines not read": 1 });
    const second = batch(2, 1, 3, { reading: { added: 1, updated: 1, unchanged: 4 }, note: { added: 1, updated: 0, unchanged: 0 } }, { "lines not read": 2, cleaned: 1 });
    const sum = addCounts(first, second);
    expect(sum).toEqual({
      beds: 3,
      seen: { herbs: { added: 3 }, ferns: { added: 3 } },
      events: { reading: { added: 3, updated: 1, unchanged: 4 }, note: { added: 1, updated: 0, unchanged: 0 } },
      tallies: { "lines not read": 3, cleaned: 1 },
    });
    // The first's keys in their order, then those only the second has.
    expect(Object.keys(sum)).toEqual(["beds", "seen", "events", "tallies"]);
    expect(Object.keys(sum.events)).toEqual(["reading", "note"]);
    // Neither batch's counts are changed, nor shared with the sum.
    expect(first.seen.herbs.added).toBe(2);
    expect(sum.events.note).not.toBe(second.events.note);
  });
});

describe("what an import says of its counts", () => {
  it("says its events by kind, then what its module says of its own, then its tallies", () => {
    const counts = batch(4, 0, 0, { reading: { added: 2, updated: 1, unchanged: 0 } }, { "lines not read": 1 });
    expect(countsLines(counts, (c) => [`Beds: ${c.beds}.`])).toEqual(["Events, reading: 2 new, 1 changed, 0 already had.", "Beds: 4.", "  lines not read: 1"]);
    expect(countsLines(counts)).toEqual(["Events, reading: 2 new, 1 changed, 0 already had.", "  lines not read: 1"]);
    expect(countsLines(emptyCounts())).toEqual([]);
  });
});
