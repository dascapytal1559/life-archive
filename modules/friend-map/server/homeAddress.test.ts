// Where friend-map's page sends its bare address (page/src/views.ts's homeAddress): to the view it opens on, its query
// and hash kept; every other address, a view's own or none, is left as it is (no address from before is sent on). In a
// demo the page opens on the Spider web, as the app does, and every address that is not one of its two views' (Orbits,
// the Spider web) is sent there too; the views it offers are those two alone (viewsFor). friend-map's own demo site
// starts on the Spider web.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW, homeAddress, viewAt, VIEWS, viewsFor } from "../page/src/views.ts";

const pathOf = (slug: string) => VIEWS.find((view) => view.slug === slug)!.path;

describe("the page's bare address", () => {
  it("opens the view the page opens on, its query and hash kept", () => {
    const home = pathOf(DEFAULT_VIEW);
    expect(homeAddress({ pathname: "/", search: "?person=3", hash: "#x" }, false)).toBe(`${home}?person=3#x`);
    expect(homeAddress({ pathname: "", search: "", hash: "" }, false)).toBe(home);
  });

  it("leaves every other address alone, the old ones too", () => {
    for (const pathname of ["/spider", "/orbits", "/circles", "/demos/table", "/table", "/calendar", "/web", "/canvas"]) expect(homeAddress({ pathname, search: "", hash: "" }, false)).toBeNull();
  });
});

describe("in a demo", () => {
  it("offers Orbits and the Spider web alone", () => {
    expect(viewsFor({ offered: () => true, demo: true }).map((view) => view.title)).toEqual(["Orbits", "Spider web"]);
    expect(viewsFor({ offered: () => true, demo: false }).length).toBe(VIEWS.length);
  });

  // The captain, 29 December 2026, of the life archive's demo: "default this to spider web as well".
  it("sends the bare address and every view it does not offer to the Spider web, its query kept, and leaves its two views alone", () => {
    for (const pathname of ["/", "/orbits", "/circles", "/city", "/time-river", "/river", "/reciprocity", "/canvas"]) {
      expect(homeAddress({ pathname, search: "?person=3", hash: "" }, true)).toBe("/spider?person=3");
    }
    for (const pathname of ["/orbits-3d", "/spider", "/spider/"]) expect(homeAddress({ pathname, search: "", hash: "" }, true)).toBeNull();
  });

  // The captain, 28 December 2026: "friend map demo should default to the spider view". demo-site.json
  // names the view itself, so one that named Orbits would open there, and no build or check would say so.
  it("starts friend-map's own site on the Spider web", () => {
    const { open } = JSON.parse(readFileSync(new URL("../demo-site.json", import.meta.url), "utf8")) as { open: string };
    const page = "/pages/friend-map";
    expect(open.startsWith(page)).toBe(true);
    expect(viewAt(open.slice(page.length), viewsFor({ offered: () => true, demo: true }))?.title).toBe("Spider web");
  });
});
