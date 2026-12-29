// A kind's total may say how it is written as a figure (kind.ts's KindTotal `format`), from the AI usage kind's ask for
// "2.54B tokens" in its week row and compact figures on every chip: the chip, a day's line, a month's day, the week's
// and the year's tally all use it, and a kind without one keeps the whole count with its separators.

import { describe, expect, it } from "vitest";
import type { DayRow } from "../../wire.ts";
import { countValue, countWords, dayCounts, type DayGlance } from "./calendar.ts";
import { spanTally } from "./day.ts";
import type { CalendarKind } from "./kind.ts";
import { planYear, yearDays, yearTally } from "./year.ts";

/** A made-up silo's grain, counted in grams, written in tonnes ("2.54 t") on a chip and a month's day. */
const tonnes = (n: number) => `${(n / 1_000_000).toFixed(2)} t`;
const rowsOf = (grams: number): DayRow[] => [{ module: "made-up-farm", kind: "grain_day", people: [], summary: { grams } }];
const total = (rows: readonly DayRow[]) => rows.reduce((sum, row) => sum + Number(row.summary.grams), 0);
const silo = (format?: (n: number) => string): CalendarKind => ({
  kind: "silo", label: "Silo", one: "silo", many: "silos", icon: "next",
  total: { label: "Grain", one: "gram", many: "grams", of: total, ...(format ? { format } : {}) },
});

describe("a total's own figure", () => {
  const glance = (grams: number): DayGlance => ({ day: "2026-03-02", counts: {}, cards: {}, rows: rowsOf(grams) });

  it("writes a day's count, its chip, its month's day and its words with the kind's format", () => {
    const kind = silo(tonnes);
    expect(countWords(kind, 2_540_000)).toBe("2.54 t grams");
    expect(countWords(kind, 1)).toBe("0.00 t gram");
    expect(countValue(kind, 2_540_000)).toBe("2.54 t");
    expect(dayCounts(glance(2_540_000), [kind]).map((n) => [n.count, n.short, n.text])).toEqual([[2_540_000, "2.54 t", "2.54 t grams"]]);
    expect(spanTally({ events: [], days: [rowsOf(2_000_000), rowsOf(540_000)] }, [kind]).silo).toEqual({ label: "Grain", value: "2.54 t", note: " " });
    const plan = planYear({ silo: { "2026-03-02": 2_000_000, "2026-03-09": 540_000 } }, yearDays("2026-03-02"), [kind]);
    expect(yearTally(plan, [kind]).silo).toEqual({ label: "Grain", value: "2.54 t", note: "on 2 days" });
  });

  it("keeps the whole count, with its separators, and a thousand shortened on a month's day, for a kind with none", () => {
    const kind = silo();
    expect(countWords(kind, 2_540_000)).toBe("2,540,000 grams");
    expect(countValue(kind, 2_540_000)).toBe("2,540,000");
    expect(dayCounts(glance(2_540_000), [kind]).map((n) => n.short)).toEqual(["2.5M"]);
    expect(dayCounts(glance(193), [kind]).map((n) => n.short)).toEqual(["193"]);
    expect(spanTally({ events: [], days: [rowsOf(2_000_000), rowsOf(540_000)] }, [kind]).silo!.value).toBe("2,540,000");
  });
});
