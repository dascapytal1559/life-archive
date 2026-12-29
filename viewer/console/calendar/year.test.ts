// The year (year.ts): its days and months, what it asks for, how a day is shaded and a small month's tally, on made-up
// modules' kinds (testing.ts: a made-up street's waves, knocks and picnics, a made-up post, a made-up home's chores and
// trips), the core declaring none.

import { describe, expect, it } from "vitest";
import { countLabel } from "./calendar.ts";
import { KINDS, kindsOf } from "./testing.ts";
import { busyLevel, countedKinds, monthTally, planYear, stepYear, yearAsks as asksOf, yearDays, yearMonths, yearStart, yearTally } from "./year.ts";

/** Every kind on: the made-up modules' (the post a module's day total). */
const ALL_KINDS = KINDS;

/** The year's asks of every kind, the Knocks chip's menu's ticks `knocks` (every knock by default). */
const yearAsks = (from: number, to: number, knocks: { unknown: boolean; missed: boolean } = { unknown: true, missed: true }) =>
  asksOf(KINDS, from, to, (kind) => new Set(kind === "knocks" ? [...(knocks.unknown ? ["unknown"] : []), ...(knocks.missed ? ["missed"] : [])] : []));

describe("the year's days", () => {
  it("are 1 January to 31 December, 366 in a leap year", () => {
    const days = yearDays("2026-10-29");
    expect(days).toHaveLength(365);
    expect(days[0]).toBe("2026-01-01");
    expect(days.at(-1)).toBe("2026-12-31");
    expect(yearDays("2028-02-10")).toHaveLength(366);
    expect(yearDays("2028-02-10")).toContain("2028-02-29");
    expect(yearStart("2026-10-29")).toBe("2026-01-01");
  });

  it("make twelve months, each by its first day", () => {
    const months = yearMonths("2026-10-29");
    expect(months).toHaveLength(12);
    expect(months[0]).toBe("2026-01-01");
    expect(months[9]).toBe("2026-10-01");
    expect(months[11]).toBe("2026-12-01");
  });

  it("step a year onto its 1 January, or onto today in today's year", () => {
    const today = "2026-10-29";
    expect(stepYear(today, -1, today)).toBe("2025-01-01");
    expect(stepYear("2025-01-01", 1, today)).toBe(today);
    expect(stepYear(today, 1, today)).toBe("2027-01-01");
    expect(stepYear("2024-02-29", -3, today)).toBe("2021-01-01");
  });
});

describe("what a year asks for", () => {
  it("is each charted kind's chart by day, a day's total and a module's coming from the day summaries", () => {
    const asks = yearAsks(1, 2);
    expect(asks.map((ask) => [ask.kind, ask.tab, ask.measure])).toEqual([
      ["knocks", "knocks", "knocks"],
      ["picnics", "picnics", "picnics"],
      ["chores", "chores", "chores"],
      ["trips", "trips", "trips"],
    ]);
    expect(asks.every((ask) => ask.filters.from === 1 && ask.filters.to === 2)).toBe(true);
  });

  it("asks for the knocks the Knocks chip's menu shows, and for everyone", () => {
    expect(yearAsks(1, 2, { unknown: false, missed: true }).find((ask) => ask.kind === "knocks")!.filters.choices).toEqual({ knocker: ["known"] });
    expect(yearAsks(1, 2, { unknown: false, missed: false }).find((ask) => ask.kind === "knocks")!.filters.choices).toEqual({ knocker: ["known"], answered: ["yes"] });
    expect(yearAsks(1, 2).find((ask) => ask.kind === "knocks")!.filters.choices).toEqual({});
    expect(yearAsks(1, 2).every((ask) => ask.filters.person === null)).toBe(true);
  });

  it("names each kind over its summary", () => {
    expect(KINDS.map(countLabel)).toEqual(["Waves", "Knocks", "Picnics", "Letters", "Chores", "Trips"]);
    expect(asksOf(KINDS, 1, 2, () => new Set()).map((ask) => ask.kind)).not.toContain("post");
  });
});

describe("how a day of the year is shaded", () => {
  it("takes a kind's busy day as the 90th percentile of its days with any, at least 1", () => {
    expect(busyLevel([])).toBe(1);
    expect(busyLevel([0, 0])).toBe(1);
    expect(busyLevel([0, 1, 1, 1])).toBe(1);
    // Ten days with any, 10 to 100: the ninth is the 90th percentile; the one outlier does not set the scale.
    expect(busyLevel([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 1000])).toBe(90);
    expect(busyLevel([0.5])).toBe(1);
  });

  const days = ["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05"];

  it("gives each kind on up to a point, its count against its busy day, and adds them up", () => {
    // Waves' busy day is 200 (the 90th percentile of 50, 100, 200); picnics' is 1.
    const counts = { waves: { "2026-03-01": 50, "2026-03-02": 100, "2026-03-03": 200 }, picnics: { "2026-03-02": 1, "2026-03-04": 1 } };
    const plan = planYear(counts, days, ALL_KINDS);
    expect(plan.kinds).toEqual([
      { kind: "waves", total: 350, days: 3, busy: 200 },
      { kind: "picnics", total: 2, days: 2, busy: 1 },
    ]);
    expect(plan.days.map((d) => d.points)).toEqual([0.25, 1.5, 1, 1, 0]);
    // Quarters of the fullest day (1.5): 0.25 is the first, 1 the third, 1.5 the fourth; nothing is none.
    expect(plan.days.map((d) => d.shade)).toEqual([1, 4, 3, 3, 0]);
    expect(plan.days[1].counts).toEqual({ waves: 100, picnics: 1 });
  });

  it("is the kind chips' counts: each kind's total on how many days", () => {
    const counts = { waves: { "2026-03-01": 1200, "2026-03-03": 200 }, picnics: { "2026-03-02": 1 } };
    expect(yearTally(planYear(counts, days, ALL_KINDS), ALL_KINDS)).toEqual({
      waves: { label: "Waves", value: "1,400", note: "on 2 days" },
      picnics: { label: "Picnics", value: "1", note: "on 1 day" },
    });
    expect(yearTally(planYear(counts, days, kindsOf("picnics")), ALL_KINDS)).toEqual({ picnics: { label: "Picnics", value: "1", note: "on 1 day" } });
  });

  it("counts only the kinds on that were read, so one kind on shades by it alone", () => {
    const counts = { waves: { "2026-03-01": 50, "2026-03-02": 100, "2026-03-03": 200 }, picnics: { "2026-03-02": 1, "2026-03-04": 1 } };
    const picnics = planYear(counts, days, kindsOf("picnics"));
    expect(picnics.kinds.map((k) => k.kind)).toEqual(["picnics"]);
    expect(picnics.days.map((d) => d.shade)).toEqual([0, 4, 0, 4, 0]);
    expect(countedKinds(counts, kindsOf("knocks", "picnics", "waves"))).toEqual(["waves", "picnics"]);
    expect(planYear({}, days, ALL_KINDS).kinds).toEqual([]);
    expect(planYear({}, days, ALL_KINDS).days.every((d) => d.shade === 0)).toBe(true);
  });
});

describe("a small month's tally", () => {
  const days = yearDays("2026-01-01");
  const counts = {
    waves: { "2026-01-05": 1200, "2026-01-20": 300, "2026-02-03": 7 },
    knocks: { "2026-01-06": 2 },
    picnics: { "2026-02-14": 1 },
    post: { "2026-02-01": 40 },
  };
  const today = "2026-02-20";

  it("adds up each kind on over the month's own days, in the chips' order, leaving out a kind with none", () => {
    const plan = planYear(counts, days, ALL_KINDS);
    expect(monthTally(plan, "2026-01-01", today)).toEqual([
      { kind: "waves", total: 1500 },
      { kind: "knocks", total: 2 },
    ]);
    expect(monthTally(plan, "2026-02-01", today)).toEqual([
      { kind: "waves", total: 7 },
      { kind: "picnics", total: 1 },
      { kind: "post", total: 40 },
    ]);
  });

  it("follows the chips: only the kinds switched on", () => {
    expect(monthTally(planYear(counts, days, kindsOf("post", "knocks")), "2026-01-01", today)).toEqual([{ kind: "knocks", total: 2 }]);
    expect(monthTally(planYear(counts, days, kindsOf("post", "knocks")), "2026-02-01", today)).toEqual([{ kind: "post", total: 40 }]);
  });

  it("is empty for a month with nothing, or one still to come", () => {
    const plan = planYear(counts, days, ALL_KINDS);
    expect(monthTally(plan, "2026-03-01", today)).toEqual([]);
    expect(monthTally(planYear({ waves: { "2026-12-02": 5 } }, days, ALL_KINDS), "2026-12-01", today)).toEqual([]);
  });
});
