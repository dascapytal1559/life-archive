// The seam's resize rules (resize.ts): where a drag lands (held to the bounds, folded past half the way to the fold) and
// where each key moves a pane, folding and opening again by Enter, stepping down to the fold from the least and back up.

import { expect, test } from "vitest";
import { fitSize, keySize, type ResizeBounds } from "./resize.ts";

const BOUNDS: ResizeBounds = { min: 180, max: 400, folded: 60 };
const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({ key: k, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...more });

test("a drag is held between the least and the most, and rounded to a pixel", () => {
  expect(fitSize(250.4, BOUNDS)).toBe(250);
  expect(fitSize(900, BOUNDS)).toBe(400);
  expect(fitSize(150, BOUNDS)).toBe(180);
});

test("a drag past half the way from the least to the fold folds the pane; a pane that never folds stops at its least", () => {
  expect(fitSize(121, BOUNDS)).toBe(180);
  expect(fitSize(119, BOUNDS)).toBe(60);
  expect(fitSize(-40, BOUNDS)).toBe(60);
  expect(fitSize(10, { min: 180, max: 400 })).toBe(180);
});

test("the arrows step it, Shift a large step, held at the most", () => {
  expect(keySize(key("ArrowRight"), 256, 256, BOUNDS)).toBe(272);
  expect(keySize(key("ArrowLeft"), 256, 256, BOUNDS)).toBe(240);
  expect(keySize(key("ArrowRight", { shiftKey: true }), 256, 256, BOUNDS)).toBe(320);
  expect(keySize(key("ArrowRight"), 395, 395, BOUNDS)).toBe(400);
  expect(keySize(key("ArrowRight"), 400, 400, BOUNDS)).toBe(400);
});

test("← stops at the least first, then folds; → from the fold opens it at the least", () => {
  expect(keySize(key("ArrowLeft"), 190, 190, BOUNDS)).toBe(180);
  expect(keySize(key("ArrowLeft"), 180, 180, BOUNDS)).toBe(60);
  expect(keySize(key("ArrowLeft"), 60, 300, BOUNDS)).toBe(60);
  expect(keySize(key("ArrowRight"), 60, 300, BOUNDS)).toBe(180);
  expect(keySize(key("ArrowLeft"), 180, 180, { min: 180, max: 400 })).toBe(180);
});

test("Home folds it (or takes it to its least), End to its most", () => {
  expect(keySize(key("Home"), 256, 256, BOUNDS)).toBe(60);
  expect(keySize(key("Home"), 256, 256, { min: 180, max: 400 })).toBe(180);
  expect(keySize(key("End"), 256, 256, BOUNDS)).toBe(400);
});

test("Enter folds it and opens it again at the size it had; nothing on a pane that never folds", () => {
  expect(keySize(key("Enter"), 300, 300, BOUNDS)).toBe(60);
  expect(keySize(key("Enter"), 60, 300, BOUNDS)).toBe(300);
  expect(keySize(key("Enter"), 300, 300, { min: 180, max: 400 })).toBeUndefined();
});

test("another key, or an arrow with a modifier, is not the handle's", () => {
  expect(keySize(key("ArrowUp"), 256, 256, BOUNDS)).toBeUndefined();
  expect(keySize(key("a"), 256, 256, BOUNDS)).toBeUndefined();
  expect(keySize(key("ArrowLeft", { altKey: true }), 256, 256, BOUNDS)).toBeUndefined();
  expect(keySize(key("ArrowLeft", { metaKey: true }), 256, 256, BOUNDS)).toBeUndefined();
});
