// MODULES.md's words to agents (registryDoc.ts), on a made-up registry: that adding a module is one command, `on`,
// what to show the person before it, that the agents' door never adds, and how a module of another repository is kept.
// Which modules it lists and how is the registry's own tests' (server/modules/registry.test.ts, and
// shipped/server/modules/registry.test.ts for this repository's).

import { describe, expect, it } from "vitest";
import type { FoundModule } from "../../server/modules/installed.ts";
import { registryOf } from "../../server/modules/registry.ts";
import { registryMarkdown } from "./registryDoc.ts";

const garden: FoundModule = { id: "garden", folder: "/made-up/modules/garden", mark: "ready", lines: { name: "Garden", tracks: "What they planted, and when.", suggestWhen: ["keep a garden diary"], needs: [] }, pages: [] };

describe("MODULES.md's words to agents", () => {
  it("say the one command that adds a module, what to show the person first, and that the door never adds", () => {
    const text = registryMarkdown(registryOf([garden]));
    const forAgents = text.split("\n").find((line) => line.startsWith("**For agents.**")) ?? "";
    expect(forAgents).toContain("first show the person its README (what it holds, what it needs), and add it only when they agree: `npm run modules -- on <id>` in the archive's checkout, which switches it on");
    expect(forAgents).toContain("The agents' door (`start_here`) suggests modules and never adds one.");
    expect(forAgents).toContain("A module of another repository is kept in a folder of its own and named in `LIFE_ARCHIVE_MODULES_BESIDE`");
  });
});
