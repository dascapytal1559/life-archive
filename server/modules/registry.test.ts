// The registry of modules (registry.ts), on made-up modules: each module's lines, from its own manifest, a module
// missing one named so MODULES.md (tools/docs/registryDoc.ts) is not written without it. That every module this
// repository ships states them all is shipped/server/modules/registry.test.ts's; what `npm run modules -- list` says of
// them is server/manager/list.test.ts's.

import { describe, expect, it } from "vitest";
import { registryMarkdown } from "../../tools/docs/registryDoc.ts";
import type { FoundModule } from "./installed.ts";
import { registryOf } from "./registry.ts";

const lines = { name: "Garden", tracks: "What they planted, and when.", suggestWhen: ["keep a garden diary"], needs: ["a garden"] };
const found = (id: string, mark: FoundModule["mark"], given: FoundModule["lines"] = lines): FoundModule => ({ id, folder: `/made-up/modules/${id}`, mark, lines: given, pages: [] });

describe("the registry of modules", () => {
  it("lists the base apart, the ready modules before the unfinished, and leaves a private module out", () => {
    const registry = registryOf([
      found("weeds", "unfinished"),
      found("garden", "ready"),
      found("notes", "base", { name: "Notes", tracks: "Their notes." }),
      found("own", null, {}),
      found("allotment", "ready"),
    ]);
    expect(registry.problems).toEqual([]);
    expect(registry.base).toEqual([{ id: "notes", name: "Notes", tracks: "Their notes." }]);
    expect(registry.addable.map((p) => [p.id, p.mark])).toEqual([["allotment", "ready"], ["garden", "ready"], ["weeds", "unfinished"]]);
    expect(registry.addable[1]).toEqual({ id: "garden", name: "Garden", mark: "ready", repository: "modules/garden/", tracks: lines.tracks, suggestWhen: lines.suggestWhen, needs: lines.needs });
  });

  it("names each module missing a line, and a broken one, and the document refuses to be written without them", () => {
    const registry = registryOf([
      found("garden", "ready", { name: "Garden", tracks: "What they planted." }),
      found("notes", "base", { name: "Notes" }),
      found("free", "ready", { ...lines, needs: [] }),
      { id: "garbled", folder: "/made-up/modules/garbled", stage: "manifest", problem: "its package.json could not be read" },
    ]);
    expect(registry.addable.map((p) => p.id)).toEqual(["free"]);
    expect(registry.problems).toEqual([
      "garbled: its package.json could not be read",
      `garden: its package.json's lifeArchive says no suggestWhen, needs (docs/modules.md's "The registry")`,
      `notes: its package.json's lifeArchive says no tracks (docs/modules.md's "The registry")`,
    ]);
    expect(() => registryMarkdown(registry)).toThrow(/garden: .* says no suggestWhen, needs/);
  });
});
