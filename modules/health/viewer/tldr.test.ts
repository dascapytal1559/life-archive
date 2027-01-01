import { expect, it } from "vitest";
import { TESTS, testOf } from "../server/catalogue.ts";
import type { HealthPoint, HealthTest, Limits, Status } from "../wire.ts";
import { tldrOf } from "./tldr.ts";

// Made-up results on made-up ranges.
const between = (low: number | null, high: number | null, highOpen = false): Limits => ({ low, high, lowOpen: false, highOpen });
const point = (value: number | null, status: Status, limits: Limits | null, note: string | null = null): HealthPoint => ({
  date: "2026-02-18", age: 50, value, qualifier: null, text: value === null ? "a word" : null, unit: null, printed: "", status,
  limits, by: null, labRange: null, lab: "Sample Pathology",
  sources: ["x"], alsoAs: [], note, uncertain: null, immunotherapy: null, filed: null,
});
const said = (key: string, points: HealthPoint[], more: Partial<HealthTest> = {}) => tldrOf({ key, points, screen: null, treatment: null, ...more });

it("says where a result stands in its range, and that a cortisol sample from early in the day tends to read higher", () => {
  const range = between(60, 340);
  const cortisol = (...points: HealthPoint[]) => said("cortisol-pm", points);
  const early = /Samples as early as 13:05 tend to read higher/;
  expect(cortisol(point(400, "out", range, "Collected at 13:05"))).toMatch(/is above the range\./);
  expect(cortisol(point(400, "out", range, "Collected at 13:05"))).toMatch(early);
  expect(cortisol(point(400, "out", range, "Collected at 16:40"))).not.toMatch(/early/);
  expect(cortisol(point(400, "out", range))).not.toMatch(/early/);
  expect(cortisol(point(40, "out", range))).toMatch(/is below the range\./);
  expect(cortisol(point(55, "mild", range))).toMatch(/is mildly below the range\./);
  expect(cortisol(point(335, "edge", range))).toMatch(/is in range, but close to a limit\./);
  expect(cortisol(point(400, "unjudged", null))).not.toMatch(/result/);
  // A newer result changes it.
  expect(cortisol(point(400, "out", range), point(200, "in", range))).toMatch(/is in range\./);
});

it("says an allergen's result as a reaction or none, proving no allergy, and a control's as expected or not", () => {
  const wheal = between(null, 3, true);
  expect(said("spt-cat", [point(3, "out", wheal)])).toMatch(/is positive, which shows sensitivity but does not prove an allergy\./);
  expect(said("ige-cat", [point(5, "out", wheal)], { treatment: "Drops, since 2026-01" })).toMatch(/is positive\.$/);
  expect(said("spt-cat", [point(2.9, "edge", wheal)])).toMatch(/is negative\./);
  expect(said("spt-histamine", [point(4, "in", between(1, null))])).toMatch(/is as expected\./);
  expect(said("spt-histamine", [point(0, "out", between(1, null))])).toMatch(/is not as expected\./);
});

it("says a screen's result by what was looked for: a germ, or the antibodies that protect from one", () => {
  const screen = (key: string, status: Status) => said(key, [point(null, status, null)], { screen: { shown: testOf(key)!.words!.shown, line: "" } });
  expect(screen("hiv", "in")).toMatch(/is negative\./);
  expect(screen("hiv", "out")).toMatch(/is positive\./);
  expect(screen("hbsab", "in")).toMatch(/shows you are immune\./);
  expect(screen("hbsab", "out")).toMatch(/found none\./);
  expect(screen("urine-mycoplasma", "unjudged")).not.toMatch(/result/);
});

it("has one for every test the page knows but the sample's own quality", () => {
  expect(TESTS.filter((test) => said(test.key, [point(1, "unjudged", null)]) === null).map((test) => test.key)).toEqual(["haemolysis-index"]);
});
