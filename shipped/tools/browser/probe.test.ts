// The phone's page list, as the lane's probe reports it, over a stand-in page that has no page button: a console page
// that must have one is a list that did not open (and the rules say so), friend-map's own page is none to tap.

import type { Page } from "playwright-core";
import { describe, expect, test } from "vitest";
import { PHONE } from "./pages.ts";
import { phoneMenu } from "./probe.ts";
import { laneProblems, type LaneSeen } from "./rules.ts";

/** A page on which no element matches any selector. */
const buttonless = { locator: () => ({ first: () => ({ count: async () => 0 }) }) } as unknown as Page;

describe("the phone's page list", () => {
  test("a missing page button on a console page is a list that did not open; on friend-map's page it is none", async () => {
    const missing = await phoneMenu(buttonless, true);
    expect(missing).toEqual({ opened: false, seen: { overflow: 0, outside: [] }, failed: "no page button" });
    expect(await phoneMenu(buttonless, false)).toBeNull();

    const seen: LaneSeen = { walks: [], flows: [], faintText: {}, phone: [{ page: "calls table", seen: { overflow: 0, outside: [] }, menu: missing, taps: [], errors: [] }], errors: {} };
    expect(laneProblems(seen, { keyboardNavigation: "off", knownDifferences: {}, faintText: {}, tapAreas: { "calls table": [] } })).toEqual([
      "On a phone, the page list on calls table could not be tapped open: no page button.",
    ]);
  });

  test("only friend-map's own page is read on a phone without a page list", () => {
    expect(PHONE.filter((page) => page.pageList === false).map((page) => page.path)).toEqual(["/life-archive/pages/friend-map/"]);
  });
});
