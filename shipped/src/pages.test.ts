// The marks (src/pages.ts) of the modules this repository ships: that every one has one, so a new one chooses, that a
// fresh install of them is the base alone (Events and the Logbook), and that settings saying every page, as the
// captain's archive's do, switch none of them off. Which page a mark, a switch and `pages` turn on is the core's
// src/pages.test.ts's.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MARKS } from "../../src/pages.ts";
import { REPO } from "../../server/dataHome.ts";
import { loadModules, FIRST_PARTY_ONLY } from "../../server/modules/loader.ts";
import { loadSettings } from "../../server/settings.ts";
import { firstPartyModules } from "../../server/modules/installed.ts";

const FIRST_PARTY = firstPartyModules();

const markOf = (id: string): unknown => (JSON.parse(readFileSync(join(REPO, "modules", id, "package.json"), "utf8")) as { lifeArchive?: { mark?: unknown } }).lifeArchive?.mark;

describe("the marks", () => {
  it("are on every module this repository ships, so a new one chooses", () => {
    expect(FIRST_PARTY.length).toBeGreaterThan(0);
    for (const id of FIRST_PARTY) expect(MARKS, id).toContain(markOf(id));
  });

  // What the modules this repository ships make of a fresh install.
  it("make a fresh install, its settings.json empty, the base alone: Events, always on, and the Logbook", async () => {
    const folder = mkdtempSync(join(tmpdir(), "life-archive-fresh-"));
    try {
      writeFileSync(join(folder, "settings.json"), "{}\n");
      const settings = loadSettings(folder, { env: {} });
      // The modules this repository ships, as the server loads them for these settings (a private one is the owner's).
      const { on } = await loadModules({ switches: settings.modules, pages: settings.pages, env: { [FIRST_PARTY_ONLY]: "1" } });
      expect(on.map((m) => m.id)).toEqual(["logbook"]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 60_000);

  it("switch nothing off for settings that say every page, as the captain's archive's do", async () => {
    const folder = mkdtempSync(join(tmpdir(), "life-archive-all-"));
    try {
      writeFileSync(join(folder, "settings.json"), `${JSON.stringify({ pages: "all" })}\n`);
      const settings = loadSettings(folder, { env: {} });
      const { on, off } = await loadModules({ switches: settings.modules, pages: settings.pages, env: { [FIRST_PARTY_ONLY]: "1" } });
      expect(off).toEqual([]);
      expect(on.map((m) => m.id)).toEqual(FIRST_PARTY);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 60_000);
});
