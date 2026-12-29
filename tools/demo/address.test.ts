// An address of the archive's server as the demo serves it (address.ts): at its site's root, /life-archive taken off.

import { describe, expect, it } from "vitest";
import { demoAddress } from "./address.ts";

describe("an address on the demo's site", () => {
  it("is the archive's server's with /life-archive taken off, at the site's root", () => {
    expect(demoAddress("/life-archive")).toBe("/");
    expect(demoAddress("/life-archive/events")).toBe("/events");
    expect(demoAddress("/life-archive/events/tables")).toBe("/events/tables");
    expect(demoAddress("/life-archive/api/settings")).toBe("/api/settings");
    expect(demoAddress("/life-archive/pages/orchard")).toBe("/pages/orchard");
    // Anything that is not the archive's is as it was: the friend map's contract, a path that only starts alike, a word.
    for (const other of ["/api/archive/people", "/life-archived/x", "/home/sample/Projects/life-archive", "life-archive/x", ""]) expect(demoAddress(other), other).toBe(other);
  });
});
