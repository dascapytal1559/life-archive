// @vitest-environment jsdom
// The map views' zoom keys (zoomKeys.ts): + and = zoom in, - and _ out, 0 goes home, each marked used; any other key,
// and a zoom key that is not the page's (typed in a field, held with a modifier, used already), does nothing.

import { afterEach, expect, test, vi } from "vitest";
import { zoomKeys } from "./zoomKeys.ts";

afterEach(() => document.body.replaceChildren());

/** A key pressed on `on` (the page's body unless said), as the window hears it; whether its default was prevented. */
function press(key: string, view: Parameters<typeof zoomKeys>[0], { on = document.body, ctrlKey = false, used = false }: { on?: Element; ctrlKey?: boolean; used?: boolean } = {}) {
  const listen = zoomKeys(view);
  window.addEventListener("keydown", listen);
  const event = new KeyboardEvent("keydown", { key, ctrlKey, bubbles: true, cancelable: true });
  if (used) event.preventDefault();
  on.dispatchEvent(event);
  window.removeEventListener("keydown", listen);
  return used ? null : event.defaultPrevented;
}

const view = () => ({ zoomIn: vi.fn(), zoomOut: vi.fn(), home: vi.fn() });

test("each zoom key does its own, and is marked used", () => {
  for (const [key, zoom] of [["+", "zoomIn"], ["=", "zoomIn"], ["-", "zoomOut"], ["_", "zoomOut"], ["0", "home"]] as const) {
    const it = view();
    expect(press(key, it)).toBe(true);
    expect(it[zoom]).toHaveBeenCalledOnce();
    expect(Object.values(it).filter((fn) => fn.mock.calls.length > 0)).toHaveLength(1);
  }
});

test("another key, or a zoom key that is not the page's, does nothing and is left alone", () => {
  const it = view();
  expect(press("1", it)).toBe(false);
  const field = document.body.appendChild(document.createElement("input"));
  expect(press("+", it, { on: field })).toBe(false);
  expect(press("0", it, { ctrlKey: true })).toBe(false);
  press("-", it, { used: true });
  expect(Object.values(it).every((fn) => fn.mock.calls.length === 0)).toBe(true);
});
