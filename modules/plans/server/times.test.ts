// When a plan ran (times.ts): his word's times first, then when his location had him at its place, then the plan's own,
// each end apart; his photographs never time one. Made-up plans and made-up evidence alone.

import { describe, expect, it } from "vitest";
import { setClock } from "life-archive/sdk/testing.ts";
import type { Evidence } from "./corroborate.ts";
import { asPlannedMark, locationSpan, ranLine, ranOf, timesFromWords } from "./times.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

const at = (time: string) => Date.parse(`2026-12-03T${time}:00+11:00`);
const PLAN = { start: at("18:15"), end: at("19:30"), allDay: null };
const ev = (source: Evidence["source"], from: string, to: string) => ({ source, from: at(from), to: at(to) });
const PHONE = ev("recorder", "18:22", "19:28");
const word = (went: "yes" | "no" | null, start: string | null = null, end: string | null = null) => ({ went, start: start === null ? null : at(start), end: end === null ? null : at(end) });

describe("when a plan ran", () => {
  it("is when his location had him there, not the calendar's times, when nothing he said times it", () => {
    expect(ranOf(PLAN, null, [PHONE])).toEqual({ start: at("18:22"), end: at("19:28"), startFrom: "location", endFrom: "location" });
    expect(ranOf(PLAN, word("yes"), [PHONE])).toMatchObject({ startFrom: "location", endFrom: "location" });
  });

  it("takes the earliest arrival and latest leaving either source of his location saw", () => {
    expect(locationSpan([PHONE, ev("google", "18:10", "19:05")])).toEqual({ from: at("18:10"), to: at("19:28") });
    expect(locationSpan([ev("photos", "18:00", "19:40")])).toBeNull();
  });

  it("takes his word's times before his location's, each end apart", () => {
    expect(ranOf(PLAN, word("yes", "18:00", "20:00"), [PHONE])).toEqual({ start: at("18:00"), end: at("20:00"), startFrom: "word", endFrom: "word" });
    expect(ranOf(PLAN, word(null, null, "20:00"), [PHONE])).toEqual({ start: at("18:22"), end: at("20:00"), startFrom: "location", endFrom: "word" });
    expect(ranOf(PLAN, word("yes", "18:30"), [])).toEqual({ start: at("18:30"), end: at("19:30"), startFrom: "word", endFrom: "plan" });
  });

  it("never times a plan by his photographs: one only they confirm keeps the plan's times, said as the plan's", () => {
    const ran = ranOf(PLAN, null, [ev("photos", "18:40", "18:50")]);
    expect(ran).toEqual({ start: PLAN.start, end: PLAN.end, startFrom: "plan", endFrom: "plan" });
    expect(asPlannedMark(ran)).toBe("Times as planned");
    expect(ranLine(PLAN, ran)).toBe("6:15 pm–7:30 pm as planned: neither his word nor his location says when it ran");
  });

  it("keeps the plan's times for one he missed, and for one all day", () => {
    expect(ranOf(PLAN, word("no"), [PHONE])).toMatchObject({ start: PLAN.start, end: PLAN.end, startFrom: "plan", endFrom: "plan" });
    expect(ranOf({ ...PLAN, allDay: { startDay: "2026-12-03", endDay: "2026-12-04" } }, null, [PHONE])).toMatchObject({ startFrom: "plan", endFrom: "plan" });
  });

  it("passes over a time that would end it before it began, for the next source down", () => {
    // He says it began at 7:29 pm; his phone left at 7:28 pm, so the end is the plan's 7:30 pm.
    expect(ranOf(PLAN, word("yes", "19:29"), [PHONE])).toEqual({ start: at("19:29"), end: at("19:30"), startFrom: "word", endFrom: "plan" });
    // He says it ended at 6:20 pm; his phone came at 6:22 pm, so the start is the plan's 6:15 pm.
    expect(ranOf(PLAN, word("yes", null, "18:20"), [PHONE])).toEqual({ start: at("18:15"), end: at("18:20"), startFrom: "plan", endFrom: "word" });
    // He says it began at 8 pm, after the plan's end and with no end of his: a moment at 8 pm, its end his start's, never his word.
    const moment = ranOf(PLAN, word("yes", "20:00"), []);
    expect(moment).toEqual({ start: at("20:00"), end: at("20:00"), startFrom: "word", endFrom: "start" });
    expect(timesFromWords(moment)).toBe("His word, then its start");
  });

  it("says where its times came from, and in a line with the plan's", () => {
    expect(timesFromWords({ startFrom: "location", endFrom: "location" })).toBe("His location");
    expect(timesFromWords({ startFrom: "plan", endFrom: "word" })).toBe("As planned, then his word");
    expect(asPlannedMark({ startFrom: "location", endFrom: "word" })).toBeNull();
    expect(asPlannedMark({ startFrom: "word", endFrom: "plan" })).toBe("End as planned");
    expect(ranLine(PLAN, ranOf(PLAN, null, [PHONE]))).toBe("6:22 pm–7:28 pm, by his location (planned 6:15 pm–7:30 pm)");
  });
});
