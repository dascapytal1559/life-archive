// Where a plan stands (standing.ts): confirmed by two sources (the plan, and his word that he went, his location or his
// photographs), missed by his word or his phone elsewhere throughout, and otherwise unproven from the day unproven plans
// are shown on, only planned before it.

import { describe, expect, it } from "vitest";
import type { KeptCheck } from "./kept.ts";
import type { Plan } from "./plans.ts";
import { standingOf } from "./standing.ts";
import type { Word } from "./words.ts";

const at = (time: string) => Date.parse(`2026-12-03T${time}:00+11:00`);
const PLAN: Plan = {
  id: 7, account: "riley.self@example.com", calendar: "riley.self@example.com", calendarName: "Riley Self", googleId: "made-up-7", status: "confirmed",
  title: "Made-up picnic", location: "Sampletown Park", start: at("18:15"), end: at("19:30"), allDay: null,
  answer: "own", others: 0, recurring: false, fromGmail: false, free: false,
};
const word = (went: Word["went"]): Word => ({ id: 1, planId: 7, went, start: null, end: null, words: "Went to the made-up picnic.", source: "journal", journalDay: "2026-12-03", saidAt: at("23:00"), keptBy: "reconcile", keptAt: at("23:30") });
const check = (rule: KeptCheck["rule"], evidence: KeptCheck["evidence"] = []): KeptCheck => ({ planId: 7, rule, why: rule === "likely" ? null : "made-up why", place: "Sampletown Park", evidence, checkedAt: at("23:30") });
const PHONE = { source: "recorder" as const, from: at("18:22"), to: at("19:28"), count: null, words: "phone: Sampletown Park 6:22–7:28 pm" };
const PHOTOS = { source: "photos" as const, from: at("18:40"), to: at("18:50"), count: 3, words: "photos: 3 taken there 6:40–6:50 pm" };

const stands = (w: Word | null, c: KeptCheck | null, from = "2026-12-05") => standingOf(PLAN, "2026-12-03", w, c, null, from);

describe("where a plan stands", () => {
  it("is confirmed by the plan and one other source: his journal's word, his location or his photographs", () => {
    expect(stands(word("yes"), null)).toMatchObject({ standing: "confirmed", support: [{ source: "calendar" }, { source: "journal" }] });
    expect(stands(null, check("likely", [PHONE]))).toMatchObject({ standing: "confirmed", support: [{ source: "calendar" }, { source: "location", words: PHONE.words }] });
    expect(stands(null, check("likely", [PHOTOS])).support.map((one) => one.source)).toEqual(["calendar", "photos"]);
    expect(stands(word("yes"), check("likely", [PHONE, PHOTOS])).support.map((one) => one.source)).toEqual(["calendar", "journal", "location", "photos"]);
  });

  it("is missed when he says so whatever the data says, or when his phone was elsewhere and he said nothing of going", () => {
    expect(stands(word("no"), check("likely", [PHONE])).standing).toBe("missed");
    expect(stands(null, check("elsewhere")).standing).toBe("missed");
    expect(stands(word("yes"), check("elsewhere")).standing).toBe("confirmed");
  });

  it("is unproven on a day from when unproven plans are shown, and only planned before it", () => {
    expect(stands(null, check("plan"), "2026-12-03").standing).toBe("unproven");
    expect(stands(null, null, "2026-12-04").standing).toBe("planned");
    expect(stands(word(null), null, "2026-12-04").standing).toBe("planned");
  });
});
