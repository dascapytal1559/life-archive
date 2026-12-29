// The demo build's --modules (tools/demo/build.ts, record.ts) over the modules this repository ships: the Logbook is the
// base, by its mark, and the shipped modules are those a demo can hold. The options' rules themselves, on made-up
// modules, are the core's (tools/demo/options.test.ts).

import { describe, expect, it } from "vitest";
import { demoBaseIds, demoModuleIds } from "../../../tools/demo/record.ts";

describe("--modules", () => {
  it("takes the Logbook for the base, by its mark", () => {
    expect(demoBaseIds()).toEqual(["logbook"]);
  });

  it("knows the modules this repository ships", () => {
    const ids = demoModuleIds();
    for (const id of ["friend-map", "rituals", "logbook", "folder-history"]) expect(ids, id).toContain(id);
  });
});
