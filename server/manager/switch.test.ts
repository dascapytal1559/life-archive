// Switching a module on or off (switch.ts), on made-up modules: what each switch would do by the loader's own rule,
// what is refused and why, and the one switch written into the archive's settings.json and nothing else.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseRange } from "../../src/versionRange.ts";
import type { BrokenModule, FoundModule } from "../modules/installed.ts";
import { switchPlan, writeSwitch } from "./switch.ts";

const found = (id: string, mark: FoundModule["mark"], name?: string): FoundModule => ({ id, folder: `/made-up/modules/${id}`, mark, lines: name ? { name } : {}, pages: [] });
const MODULES: Array<FoundModule | BrokenModule> = [
  found("garden", "ready", "Garden"),
  found("notes", "base", "Notes"),
  found("own", null),
  { ...found("herb-bed", "ready", "Herb bed"), sdk: parseRange("^2.0.0")! },
  { id: "garbled", folder: "/made-up/modules/garbled", stage: "manifest", problem: "/made-up/modules/garbled/package.json could not be read" },
];
const plan = (id: string, on: boolean, switches: Record<string, boolean> = {}, pages: "added" | "ready" | "all" = "added") => switchPlan(MODULES, id, on, { switches, pages, sdk: "1.4.0" });

describe("what a switch would do", () => {
  it("writes a module on that is off, and off that is on", () => {
    expect(plan("garden", true)).toEqual({ kind: "write", words: "Garden (garden) is switched on." });
    expect(plan("garden", true, { garden: false })).toEqual({ kind: "write", words: "Garden (garden) is switched on." });
    expect(plan("garden", false, { garden: true })).toEqual({ kind: "write", words: "Garden (garden) is switched off." });
    // One with no name of its own is said by its id alone.
    expect(plan("own", false)).toEqual({ kind: "write", words: "own (own) is switched off." });
  });

  it("writes nothing where it is so already: by its own switch, or on with none (the base's, a private module's, every one under \"all\")", () => {
    expect(plan("garden", true, { garden: true })).toEqual({ kind: "already", words: "Garden (garden) is switched on already." });
    expect(plan("garden", false, { garden: false })).toEqual({ kind: "already", words: "Garden (garden) is switched off already." });
    expect(plan("notes", true)).toEqual({ kind: "already", words: "Notes (notes) is on already, with no switch of its own." });
    expect(plan("own", true)).toEqual({ kind: "already", words: "own (own) is on already, with no switch of its own." });
    expect(plan("garden", true, {}, "all")).toEqual({ kind: "already", words: "Garden (garden) is on already, with no switch of its own." });
    // Off with no switch is off by its mark, not by a switch: switching it off writes the switch, so it stays off whatever `pages` becomes.
    expect(plan("garden", false)).toEqual({ kind: "write", words: "Garden (garden) is switched off." });
  });

  it("refuses to switch on one the loader would refuse, with why, and switches either off all the same", () => {
    expect(plan("herb-bed", true)).toEqual({
      kind: "refused",
      words: "Herb bed (herb-bed) cannot be switched on, as it would not run here: /made-up/modules/herb-bed/package.json says it runs on SDK ^2.0.0, and this life archive's SDK is 1.4.0: update the life archive.",
    });
    expect(plan("garbled", true)).toEqual({ kind: "refused", words: "garbled cannot be switched on: /made-up/modules/garbled/package.json could not be read." });
    expect(plan("herb-bed", false).kind).toBe("write");
    expect(plan("garbled", false)).toEqual({ kind: "write", words: "garbled (garbled) is switched off." });
  });

  it("refuses an id that is no module here, saying which are", () => {
    expect(plan("pond", true)).toEqual({ kind: "refused", words: "No module pond is in this checkout (the modules here are garden, notes, own, herb-bed, garbled)." });
    expect(switchPlan([], "pond", false, { switches: {}, pages: "added" })).toEqual({ kind: "refused", words: "No module pond is in this checkout (none is installed)." });
  });
});

describe("the switch written", () => {
  const made: string[] = [];
  // Every test reads the made-up settings from a file LIFE_ARCHIVE_SETTINGS names (vitest.config.ts), which is never
  // written: these write an archive's own, so they name none.
  beforeEach(() => {
    vi.stubEnv("LIFE_ARCHIVE_SETTINGS", undefined);
    vi.stubEnv("LIFE_ARCHIVE_NO_ENV_FILE", "1");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });
  const archive = (settings: object): string => {
    const folder = mkdtempSync(join(tmpdir(), "life-archive-module-switch-"));
    made.push(folder);
    writeFileSync(join(folder, "settings.json"), `${JSON.stringify(settings, null, 2)}\n`);
    return folder;
  };
  const read = (folder: string) => JSON.parse(readFileSync(join(folder, "settings.json"), "utf8")) as Record<string, unknown>;

  it("is that one switch under `modules`, every other key and switch as it was", () => {
    const folder = archive({ owner: { name: "Riley" }, modules: { notes: false }, pages: "added" });
    expect(writeSwitch(folder, "garden", true)).toBe(true);
    expect(read(folder)).toEqual({ owner: { name: "Riley" }, modules: { notes: false, garden: true }, pages: "added" });
    expect(Object.keys(read(folder))).toEqual(["owner", "modules", "pages"]);
    expect(writeSwitch(folder, "garden", false)).toBe(true);
    expect(read(folder).modules).toEqual({ notes: false, garden: false });
    // Written so already, nothing is written.
    expect(writeSwitch(folder, "garden", false)).toBe(false);
  });

  it("makes `modules` where the settings had none", () => {
    const folder = archive({ owner: { name: "Riley" } });
    writeSwitch(folder, "garden", true);
    expect(read(folder)).toEqual({ owner: { name: "Riley" }, modules: { garden: true } });
  });
});
