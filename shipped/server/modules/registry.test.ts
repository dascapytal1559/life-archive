// The registry of the modules this repository ships (registry.ts's firstPartyRegistry): every one stating all its lines,
// so MODULES.md (tools/docs/registryDoc.ts) can always be written, the Logbook the base and the ready ones those the
// captain can add, Friend Map among them. How the registry reads a module's lines is the core's
// server/modules/registry.test.ts's, on made-up modules.

import { describe, expect, it } from "vitest";
import { firstPartyRegistry } from "../../../server/modules/registry.ts";
import { registryMarkdown } from "../../../tools/docs/registryDoc.ts";

describe("the registry of modules", () => {
  it("has every module this repository ships, each with all its lines: the Logbook the base, Friend Map ready to add", () => {
    const registry = firstPartyRegistry();
    expect(registry.problems).toEqual([]);
    expect(registry.base.map((b) => b.id)).toEqual(["logbook"]);
    expect(registry.addable.filter((p) => p.mark === "ready").map((p) => p.id)).toEqual(["friend-map", "rituals"]);
    const text = registryMarkdown(registry);
    expect(text).toContain("### Friend Map (`friend-map`)");
    expect(text).toContain("`npm run modules -- on <id>` in the archive's checkout, which switches it on");
    for (const module of registry.addable) expect(text).toContain(`(\`${module.id}\`)`);
  });
});
