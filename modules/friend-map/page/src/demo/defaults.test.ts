// A demo's own defaults (defaults.ts): the made-up demo's name fade over the saved settings, and Orbits' name padding,
// and none at all in a demo built with its owner's own Friend Map look, where his saved settings stand alone.

import { describe, expect, it } from "vitest";
import { DEMO_ORBITS_NAME_PADDING, DEMO_SAVED, demoOrbitsNamePadding, demoSaved, OWN_LOOK } from "./defaults.ts";

describe("the demo's saved defaults", () => {
  it("are the demo's name fade, and none with the owner's own look", () => {
    expect(demoSaved(false)).toEqual({ "name-fade.bottom": "50" });
    expect(demoSaved(true)).toEqual({});
    // Outside a build that says so (the tests, the server's own Vite), it is the made-up demo's.
    expect(OWN_LOOK).toBe(false);
    expect(DEMO_SAVED).toEqual(demoSaved(false));
  });

  it("are Orbits' name padding of 10, and none with the owner's own look", () => {
    expect(demoOrbitsNamePadding(false)).toBe(10);
    expect(demoOrbitsNamePadding(true)).toBeNull();
    expect(DEMO_ORBITS_NAME_PADDING).toBe(demoOrbitsNamePadding(false));
  });
});
