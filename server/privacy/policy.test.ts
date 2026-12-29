// The privacy policy's tiers (policy.ts): their order and names, where privacyWith puts each key of a module's lines
// (sdk/server.ts's ModulePrivacy).

import { describe, expect, it } from "vitest";
import type { ModulePrivacy } from "../../sdk/server.ts";
import { PRIVACY, privacyWith } from "./policy.ts";

/** A made-up module with one line under every key, each line naming its key. */
const EVERY_KEY: Required<ModulePrivacy> = {
  sensitive: ["the made-up pond's letters"],
  sensitiveGuards: ["only local models read the pond's letters"],
  personal: ["the pond keepers' names"],
  heldBack: ["the owner's notes on the pond"],
  open: ["when the pond was fed, and how much"],
  guards: ["the pond's calendar rows carry a feeding's facts, never a note"],
};

describe("the privacy policy", () => {
  it("has three tiers, in order: sensitive, personal and open to public", () => {
    expect(Object.keys(PRIVACY)).toEqual(["sensitive", "personal", "open"]);
    expect([PRIVACY.sensitive.title, PRIVACY.personal.title, PRIVACY.open.title]).toEqual(["Sensitive", "Personal", "Open to public"]);
  });

  it("puts each key of a module's lines into its tier, after the core's own lines", () => {
    const tiers = privacyWith([EVERY_KEY]);
    expect(tiers.sensitive.holds).toEqual([...(PRIVACY.sensitive.holds ?? []), ...EVERY_KEY.sensitive]);
    expect(tiers.sensitive.guards).toEqual([...PRIVACY.sensitive.guards, ...EVERY_KEY.sensitiveGuards]);
    expect(tiers.personal.holds).toEqual([...(PRIVACY.personal.holds ?? []), ...EVERY_KEY.personal]);
    expect(tiers.personal.guards).toEqual(PRIVACY.personal.guards);
    expect(tiers.open.heldBack).toEqual([...PRIVACY.open.heldBack, ...EVERY_KEY.heldBack]);
    expect(tiers.open.holds).toEqual([...(PRIVACY.open.holds ?? []), ...EVERY_KEY.open]);
    expect(tiers.open.guards).toEqual([...PRIVACY.open.guards, ...EVERY_KEY.guards]);
    // The tiers' own words stay the core's.
    for (const key of ["sensitive", "personal", "open"] as const) {
      expect(tiers[key].title).toBe(PRIVACY[key].title);
      expect(tiers[key].rule).toBe(PRIVACY[key].rule);
    }
  });

});
