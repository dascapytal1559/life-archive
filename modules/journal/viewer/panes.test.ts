// What the Journal page keeps of its folded panes (panes.ts): read back as written, and anything else read as both open.

import { expect, test } from "vitest";
import { foldedOf, foldedText } from "./panes.ts";

test("folded panes read back as written", () => {
  for (const folded of [{ days: true, side: false }, { days: false, side: true }, { days: true, side: true }]) expect(foldedOf(foldedText(folded))).toEqual(folded);
});

test("nothing kept, or anything but what was written, is both open", () => {
  for (const stored of [null, "", "not json", "[]", "null", "7", '{"days":"yes","side":1}']) expect(foldedOf(stored)).toEqual({ days: false, side: false });
  expect(foldedOf('{"side":true,"other":true}')).toEqual({ days: false, side: true });
});
