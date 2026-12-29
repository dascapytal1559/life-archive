// Skin-prick tests on the Medical record page (catalogue.ts's spt-* tests, ranges.ts's BSACI line, skinPrick.ts, judge.ts),
// over the made-up man's records and the skin-prick sheet a made-up agent filed (../fixtures/filed.ts): each wheal is
// judged against its own sheet's controls (positive from 3 mm above the negative control's wheal), a sheet with a
// wheal to its negative control moves the line, one whose histamine control made none, or with no controls, is not
// read; a hand-written estimate of immunotherapy's chance and an uncertain reading stay with their results; a treatment
// naming a skin-prick test answers it before one for the whole system; and the Allergies tab holds them.

import { describe, expect, it } from "vitest";
import { madeUpFiled, MADE_UP_FILED_FILES, MADE_UP_PRICK_DAY } from "../fixtures/filed.ts";
import { madeUpByHand } from "../fixtures/health.ts";
import { HEALTH_TABS } from "../viewer/tabs.ts";
import { TESTS } from "./catalogue.ts";
import type { Filed } from "./filed.ts";
import { healthAnswer } from "./judge.ts";
import { RANGES, SOURCES, type Judged } from "./ranges.ts";
import type { ByHand } from "./store.ts";

/** The page's answer, with by-hand.json's treatments only when asked (the made-up one answers every allergy result). */
const answer = (filed: Filed, treatments: ByHand["treatments"] = []) =>
  healthAnswer({ byHand: { ...madeUpByHand(), treatments }, imported: null, filed, labs: [], today: "2026-03-01", peak: null, exercise: false });
const testOf = (filed: Filed, key: string) => answer(filed).tests.find((t) => t.key === key)!;

/** The made-up sheet with some wheals changed. */
function withWheals(wheals: Record<string, number>): Filed {
  const filed = madeUpFiled();
  for (const result of filed.results) if (result.test in wheals) result.value = wheals[result.test];
  return filed;
}

describe("skin-prick tests", () => {
  it("are in the catalogue as wheals in mm in the allergy system, with no printed name the import would match, each with the BSACI line", () => {
    const pricks = TESTS.filter((t) => t.prick);
    expect(pricks.length).toBeGreaterThan(30);
    for (const test of pricks) {
      expect(test).toMatchObject({ unit: "mm", system: "allergy", printed: [] });
      expect(test.key).toMatch(/^spt-/);
      expect((RANGES[test.key] as Judged).source).toBe("bsaci-spt");
    }
    expect(pricks.filter((t) => t.prick !== "allergen").map((t) => t.key)).toEqual(["spt-histamine", "spt-negative"]);
    expect(SOURCES["bsaci-spt"].url).toMatch(/^https:\/\/www\.bsaci\.org\//);
  });

  it("judge each wheal against its own sheet: positive from 3 mm above the negative control, by the BSACI procedure", () => {
    const filed = madeUpFiled();
    const rye = testOf(filed, "spt-rye-grass");
    expect(rye.points).toEqual([expect.objectContaining({ date: MADE_UP_PRICK_DAY, value: 7, unit: "mm", status: "out", by: "bsaci-spt", limits: { low: null, high: 3, lowOpen: false, highOpen: true } })]);
    expect(rye).toMatchObject({ system: "Allergy", status: "out", authority: { source: "bsaci-spt" } });
    expect(rye.authority!.note).toContain("This sheet's controls: negative 0 mm, histamine 6 mm.");
    // Its band over the page's whole span (from the made-up man's earliest result), as its one sheet sets it.
    expect(rye.bands).toEqual([expect.objectContaining({ from: answer(filed).span.from, to: "2026-03-01", high: 3, highOpen: true })]);
    expect(testOf(filed, "spt-cat").status).toBe("in");
    expect(testOf(filed, "spt-dog").points[0]).toMatchObject({ status: "in", note: "a crossed-out mark beside it" });
    expect(testOf(filed, "spt-histamine").status).toBe("in");
    expect(testOf(filed, "spt-negative").status).toBe("in");
    // A wheal of exactly 3 mm above the negative control's is positive.
    expect(testOf(withWheals({ "spt-cat": 3 }), "spt-cat").status).toBe("out");
  });

  it("keep the doctor's estimate of immunotherapy's chance and an uncertain reading with their results, unjudged when no number", () => {
    const filed = madeUpFiled();
    expect(testOf(filed, "spt-timothy-grass").points[0]).toMatchObject({ immunotherapy: 80, uncertain: null, filed: 5, sources: [MADE_UP_FILED_FILES.sheet] });
    expect(testOf(filed, "spt-birch")).toMatchObject({
      status: "unjudged", kind: "words", authority: null, noAuthority: expect.stringMatching(/words or marks, not numbers/),
      points: [expect.objectContaining({ text: "NA", uncertain: "hand-written mark, unclear: NA or a number", unit: null })],
    });
  });

  it("move the line by a wheal to the negative control, and leave a sheet unread whose histamine control made none or that has no controls", () => {
    const dermographism = withWheals({ "spt-negative": 2, "spt-cat": 4, "spt-timothy-grass": 5 });
    expect(testOf(dermographism, "spt-negative").status).toBe("out");
    expect(testOf(dermographism, "spt-cat").points[0]).toMatchObject({ status: "in", limits: { high: 5, highOpen: true } });
    expect(testOf(dermographism, "spt-timothy-grass").status).toBe("out");
    const noHistamine = withWheals({ "spt-histamine": 0 });
    expect(testOf(noHistamine, "spt-histamine").status).toBe("out");
    expect(testOf(noHistamine, "spt-rye-grass")).toMatchObject({ status: "unjudged", authority: null, noAuthority: expect.stringMatching(/histamine control on the same sheet \(0 mm\) made no wheal larger .* invalid/) });
    const noControls = madeUpFiled();
    noControls.results = noControls.results.filter((r) => !["spt-histamine", "spt-negative"].includes(r.test));
    expect(testOf(noControls, "spt-rye-grass")).toMatchObject({ status: "unjudged", noAuthority: expect.stringMatching(/No negative control/) });
  });

  it("read a control written as a mark of no wheal, or as under a number, as no wheal; and any other words as none transcribed", () => {
    const written = (negative: Partial<Filed["results"][number]>, histamine: Partial<Filed["results"][number]> = {}): Filed => {
      const filed = madeUpFiled();
      for (const result of filed.results) Object.assign(result, result.test === "spt-negative" ? negative : result.test === "spt-histamine" ? histamine : {});
      return filed;
    };
    for (const mark of ["–", "-", "Neg", "NEGATIVE", "nil", "0"]) {
      const rye = testOf(written({ value: null, text: mark }), "spt-rye-grass");
      expect(rye, mark).toMatchObject({ status: "out", points: [expect.objectContaining({ limits: expect.objectContaining({ high: 3 }) })] });
      expect(rye.authority!.note, mark).toContain(`This sheet's controls: negative "${mark}", histamine 6 mm.`);
    }
    // A negative printed "<1" made no wheal: a wheal of 3 mm is positive, by the BSACI line from 0 mm.
    const under = written({ value: 1, qualifier: "<" }, {});
    under.results.find((r) => r.test === "spt-cat")!.value = 3;
    expect(testOf(under, "spt-cat").points[0]).toMatchObject({ status: "out", limits: expect.objectContaining({ high: 3 }) });
    expect(testOf(under, "spt-cat").authority!.note).toContain("negative <1 mm");
    // A histamine control written as no wheal leaves the sheet invalid; a word that is no mark is no control.
    expect(testOf(written({}, { value: null, text: "neg" }), "spt-rye-grass")).toMatchObject({ status: "unjudged", noAuthority: expect.stringMatching(/histamine control on the same sheet \("neg"\) made no wheal larger/) });
    expect(testOf(written({ value: null, text: "smudged" }), "spt-rye-grass")).toMatchObject({ status: "unjudged", noAuthority: expect.stringMatching(/No negative control/) });
  });

  it("are answered by a treatment that names them before one for the whole system, and the Allergies tab holds them", () => {
    const filed = madeUpFiled();
    expect(testOf(filed, "spt-rye-grass")).toMatchObject({ status: "out", treatment: null });
    const page = answer(filed, madeUpByHand().treatments);
    expect(page.tests.find((t) => t.key === "spt-dust-mite")).toMatchObject({ status: "treated", treatment: "Sample immunotherapy, dust mite, since Sep 2025" });
    expect(page.tests.find((t) => t.key === "spt-rye-grass")).toMatchObject({ status: "treated", treatment: "Sample treatment, since Aug 2025" });
    expect(page.tests.find((t) => t.key === "spt-cat")).toMatchObject({ status: "in", treatment: null });
    expect(page.records.treatments.find((t) => t.filed !== null)).toEqual({
      system: "Allergy", tests: ["Dust mite, European (D. pteronyssinus) (skin prick)", "Dust mite (specific IgE)"], what: "Sample immunotherapy, dust mite", since: "2025-09", sources: [MADE_UP_FILED_FILES.dosing], filed: 10,
    });
    // A sheet's controls say whether it can be read: no treatment answers them, not even one for the whole system.
    const controls = answer(withWheals({ "spt-negative": 2, "spt-histamine": 1 }), madeUpByHand().treatments);
    expect(controls.tests.find((t) => t.key === "spt-negative")).toMatchObject({ status: "out", treatment: null });
    expect(controls.tests.find((t) => t.key === "spt-histamine")).toMatchObject({ status: "out", treatment: null });
    const allergies = HEALTH_TABS.find((tab) => tab.key === "allergies")!;
    expect(page.tests.filter(allergies.holds).filter((t) => t.key.startsWith("spt-"))).toHaveLength(8);
  });
});
