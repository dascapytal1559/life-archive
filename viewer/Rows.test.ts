// How many rows an open table's head says (Rows.tsx's headCount): once on the page, the chart's title first.

import { expect, test } from "vitest";
import { headCount } from "./Rows.tsx";
import { readout } from "./VolumeChart.tsx";

test("the head leaves the count to the chart's title where the two say the same words", () => {
  const chart = readout(61, { unit: "count" }, ["workout", "workouts"]);
  expect(chart).toBe("61 workouts");
  expect(headCount("61 workouts", chart, false)).toBe("");
});

test("it says what the chart's title does not: a narrowed table's part of the whole, and the rows of a chart that counts something else", () => {
  expect(headCount("12 of 61 workouts", readout(12, { unit: "count" }, ["workout", "workouts"]), false)).toBe("12 of 61 workouts");
  // People's chart counts who was active, fewer than there are.
  expect(headCount("14 people", readout(11, { unit: "count" }, ["person", "people"]), false)).toBe("14 people");
  expect(headCount("61 workouts", readout(3120, { unit: "minutes" }, ["workout", "workouts"]), false)).toBe("61 workouts");
});

test("until the chart has answered it says nothing, rather than say it and take it back, unless the chart never will", () => {
  expect(headCount("61 workouts", null, false)).toBe("");
  expect(headCount("61 workouts", null, true)).toBe("61 workouts");
});

test("the chart's title counts one row as one", () => {
  expect(readout(1, { unit: "count" }, ["call", "calls"])).toBe("1 call");
  expect(readout(0, { unit: "count" }, ["call", "calls"])).toBe("0 calls");
  expect(readout(90, { unit: "minutes" }, ["call", "calls"])).toMatch(/ on calls$/);
  expect(readout(1, { unit: "characters" }, ["message", "messages"])).toBe("1 character");
  expect(readout(2681, { unit: "characters" }, ["message", "messages"])).toBe("2,681 characters");
});
