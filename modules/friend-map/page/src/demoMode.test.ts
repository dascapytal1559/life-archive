// @vitest-environment jsdom
// The page in a demo (demoMode.ts), where it is not drawn (Demos.test.tsx and ViewSwitcher.test.tsx hold what is): out
// of one until its entry says so; nothing of use recorded; its visitor's choices kept in the browser, apart from the
// app's; its own look to start with (the names' fade, Orbits' name padding: demo/defaults.test.ts holds that a demo
// built with its owner's own look has none); and its names: no No name except…, and everyone off the map as First L.. Outside a demo, each is the
// app's as ever.

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_SAVED } from "./demo/defaults.ts";
import { makeNameFadeStores, DEFAULT_NAME_FADE } from "./demos/nameFade.ts";
import { DEFAULT_NAME_PADDING, makeNamePaddingStores } from "./demos/namePadding.ts";
import { demoMode, enterDemo, keptAs } from "./demoMode.ts";
import { namesFor, nameStylesFor } from "./names.ts";
import { sendUsage } from "./usage.ts";

afterEach(() => localStorage.clear());

describe("the page in a demo", () => {
  it("is out of one until its entry says so", () => {
    expect(demoMode).toBe(false);
    enterDemo(true);
    expect(demoMode).toBe(true);
    enterDemo(false);
    expect(demoMode).toBe(false);
  });

  it("records nothing of use, where the app sends each report to its server", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const report = { view: "web", opened: 1, seconds: 0 };
    sendUsage(report, { demo: true, fetch });
    expect(fetch).not.toHaveBeenCalled();
    sendUsage(report, { demo: false, fetch });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/usage", expect.objectContaining({ method: "POST", body: JSON.stringify(report) }));
  });

  it("keeps its visitor's choices apart from the app's", () => {
    expect(keptAs("friend-map.table.hide", true)).toBe("friend-map.table.hide@demo");
    expect(keptAs("friend-map.table.hide", false)).toBe("friend-map.table.hide");
    // A saved setting (the app keeps it on its server) is kept in the browser, apart, in a demo.
    makeNameFadeStores(true).top.set(25);
    expect(localStorage.getItem("friend-map.name-fade.top@demo")).toBe("25");
    expect(localStorage.getItem("friend-map.name-fade.top")).toBeNull();
  });

  it("starts at its own look: its names fade to half the ranking, to the app's faintest, and Orbits keeps 10 pixels between names", () => {
    expect(DEMO_SAVED).toEqual({ "name-fade.bottom": "50" });
    const fade = makeNameFadeStores(true);
    expect([fade.top.get(), fade.bottom.get(), fade.faintest.get()]).toEqual([DEFAULT_NAME_FADE.top, 50, DEFAULT_NAME_FADE.faintest]);
    expect(makeNamePaddingStores(true)["orbits-3d"].get()).toBe(10);
    // The app's own.
    const app = makeNameFadeStores(false);
    expect([app.top.get(), app.bottom.get(), app.faintest.get()]).toEqual([DEFAULT_NAME_FADE.top, DEFAULT_NAME_FADE.bottom, DEFAULT_NAME_FADE.faintest]);
    expect(makeNamePaddingStores(false)["orbits-3d"].get()).toBe(DEFAULT_NAME_PADDING);
  });

  it("offers no No name except…, and names everyone off the map as First L.", () => {
    expect(nameStylesFor(true).map((s) => s.style)).toEqual(["first", "initial", "full", "hide"]);
    expect(nameStylesFor(false).map((s) => s.style)).toEqual(["first", "initial", "full", "hide", "except"]);
    const person = { id: 1, name: "Ada Sample", aliases: ["Addy"] };
    const demo = namesFor("full", undefined, true);
    expect([demo.mapLabel(person).primary, demo.label(person).primary, demo.shown("Bea Example")]).toEqual(["Ada Sample", "Ada S.", "Bea E."]);
    const app = namesFor("full", undefined, false);
    expect([app.mapLabel(person).primary, app.label(person).primary, app.shown("Bea Example")]).toEqual(["Ada Sample", "Ada Sample", "Bea Example"]);
  });
});
