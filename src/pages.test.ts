// The marks (pages.ts): which page a module's mark, its switch and the settings' `pages` turn on. That every module this
// repository ships has a mark, and what they make of a fresh install, is shipped/src/pages.test.ts's.

import { describe, expect, it } from "vitest";
import { pageOn } from "./pages.ts";

describe("the marks", () => {
  it("let a switch win, then the base and a private module, then `pages`", () => {
    for (const pages of ["added", "ready", "all"] as const) {
      expect(pageOn("base", undefined, pages)).toBe(true);
      expect(pageOn(null, undefined, pages)).toBe(true);
      expect(pageOn("base", false, pages)).toBe(false);
      expect(pageOn("unfinished", true, pages)).toBe(true);
    }
    expect(pageOn("ready", undefined, "added")).toBe(false);
    expect(pageOn("unfinished", undefined, "added")).toBe(false);
    expect(pageOn("ready", undefined, "ready")).toBe(true);
    expect(pageOn("unfinished", undefined, "ready")).toBe(false);
    expect(pageOn("unfinished", undefined, "all")).toBe(true);
    expect(pageOn("ready", false, "all")).toBe(false);
  });
});
