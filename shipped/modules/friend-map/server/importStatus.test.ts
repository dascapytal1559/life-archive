// Every connector of the modules this repository ships (friend map's, the exercise module's, the media module's, the AI
// usage module's) against its own module's import runbook, modules/<id>/docs/import-runbook.md: each has its steps
// there, under the way it is had, and no runbook has a section for a connector that is gone or is another module's;
// the core's docs/import-runbook.md, which says what every import shares, has none. Friend map's own connectors are held
// to its runbook by modules/friend-map/server/importStatus.test.ts too, with friend map alone; this needs them all side
// by side.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadModules, moduleConnectors } from "../../../../sdk/testing.ts";
import type { ImportWay } from "../../../../modules/friend-map/server/importStatus.ts";

describe("every connector", () => {
  it("says how a fresh copy is had unless it is live, and has its steps in its own module's docs/import-runbook.md, under its way", async () => {
    const modules = await loadModules({ all: true });
    // Every module's connectors, each with its module (its ledger).
    const registry = moduleConnectors(modules);
    expect(registry.length).toBeGreaterThan(0);
    // Each module's runbook that is there, with its sections.
    const runbooks = new Map<string, Map<string, ImportWay | undefined>>();
    for (const m of modules.on) {
      const file = join(m.folder, "docs", "import-runbook.md");
      if (existsSync(file)) runbooks.set(m.id, sectionsOf(await readFile(file, "utf8")));
    }
    for (const { id, manifest, ledger } of registry) {
      expect(manifest, id).not.toBeNull();
      if (manifest!.capabilities.sync) expect(manifest!.obtain, id).toBeUndefined();
      else expect(manifest!.obtain?.step, id).toBeTruthy();
      const runbook = `modules/${ledger}/docs/import-runbook.md`;
      const sections = runbooks.get(ledger) ?? new Map<string, ImportWay | undefined>();
      expect([...sections.keys()], `${runbook} has no section headed \`${id}\``).toContain(id);
      expect(sections.get(id), `${id}'s section is under the wrong part of ${runbook}`).toBe(manifest!.capabilities.sync ? "live" : manifest!.obtain!.from);
    }
    // And no section for a connector that is not there any more, or that is another module's.
    const strays = [...runbooks].flatMap(([module, sections]) => [...sections.keys()].filter((id) => !registry.some((entry) => entry.id === id && entry.ledger === module)).map((id) => `${module}: ${id}`));
    expect(strays).toEqual([]);
    // The core's runbook has no connector's section: each is in its module's.
    const core = await readFile(new URL("../../../../docs/import-runbook.md", import.meta.url), "utf8");
    expect([...sectionsOf(core).keys()]).toEqual([]);
  });
});

/** A runbook's sections, each headed by its connector's id, with the way the part of the runbook it is under is about. */
function sectionsOf(runbook: string): Map<string, ImportWay | undefined> {
  const sections = new Map<string, ImportWay | undefined>();
  let way: ImportWay | undefined;
  for (const line of runbook.split("\n")) {
    if (line.startsWith("## ")) way = WAY_PARTS[line.slice(3)];
    const id = /^#{3,4} `([a-z0-9-]+)`$/.exec(line)?.[1];
    if (id) sections.set(id, way);
  }
  return sections;
}

/** The runbooks' parts, by their headings, and the way each is about. */
const WAY_PARTS: Record<string, ImportWay> = {
  "Live: nothing to import": "live",
  "From this Mac": "mac",
  "From an iPhone backup": "iphone-backup",
  "From the platform": "platform",
};
