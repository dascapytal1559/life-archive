// The rail's width (railWidth.ts): the width kept on this device read back held to the rail's bounds (its own when
// none is kept or it is no width), nothing kept for its own width, its icons alone wide enough for the icon column and
// no wider, and what a screen reader hears of it.

import { expect, test } from "vitest";
import { iconsOnly, RAIL_WIDTH, railWidthOf, railWidthText, railWidthToStore } from "./railWidth.ts";

test("nothing kept, or no width kept, is the rail's own", () => {
  expect(railWidthOf(null)).toBe(256);
  expect(railWidthOf("")).toBe(256);
  expect(railWidthOf("wide")).toBe(256);
  expect(railWidthOf("-40")).toBe(256);
  expect(railWidthOf("12.5")).toBe(256);
});

test("a width kept is read back held to the rail's bounds, as a drag would have left it", () => {
  expect(railWidthOf("300")).toBe(300);
  expect(railWidthOf("9000")).toBe(RAIL_WIDTH.max);
  expect(railWidthOf("160")).toBe(RAIL_WIDTH.min);
  expect(railWidthOf("69")).toBe(RAIL_WIDTH.icons);
  expect(railWidthOf("0")).toBe(RAIL_WIDTH.icons);
});

test("the rail's own width is kept as nothing, any other as its number", () => {
  expect(railWidthToStore(256)).toBeNull();
  expect(railWidthToStore(69)).toBe("69");
  expect(railWidthToStore(320)).toBe("320");
});

test("its icons alone: two 14px sides, a row's two 10px insets, the 20px icon column and the 1px border", () => {
  expect(RAIL_WIDTH.icons).toBe(69);
  expect(iconsOnly(69)).toBe(true);
  expect(iconsOnly(184)).toBe(false);
  expect(RAIL_WIDTH.icons).toBeLessThan(RAIL_WIDTH.min);
});

test("a screen reader hears its icons alone by name, any other width in pixels", () => {
  expect(railWidthText(69)).toBe("Icons only");
  expect(railWidthText(256)).toBe("256 pixels");
});
