// The static demo's module switches (switches.ts): the visitor's ticks kept in this browser, and
// the recorded answers made a server's with exactly the modules on now, over made-up modules (a garden, an orchard and
// a beehive).

import { describe, expect, it } from "vitest";
import type { ModuleRow, ModulesAnswer } from "../modulesWire.ts";
import type { SourceRow, SourcesAnswer } from "../sourcesWire.ts";
import type { KindsAnswer, KindSpec, PageSettings } from "../wire.ts";
import { heldIn, keepTicks, onNow, switchedKinds, switchedModules, switchedSettings, switchedSources, switchesOf, SWITCHES_KEY, visitorTicks } from "./switches.ts";

/** A browser's storage, in memory. */
function storage(): Storage {
  const kept = new Map<string, string>();
  return {
    get length() {
      return kept.size;
    },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
    clear: () => kept.clear(),
  };
}

/** What the demo's server recorded, every module it holds on: the garden, the orchard and the beehive; the pond installed and not held. */
const RECORDED: PageSettings = {
  timeZone: "Australia/Melbourne",
  locale: "en-AU",
  mapLanguage: "en",
  modules: { garden: true, orchard: true, beehive: true, pond: false },
  moduleNames: { garden: "Garden", orchard: "Orchard", beehive: "Beehive" },
  moduleSettings: { garden: { beds: 4 }, beehive: { hives: 2 } },
  claimOrder: ["beehive", "garden", "orchard"],
};
const HELD = ["garden", "orchard", "beehive"];

describe("the visitor's ticks", () => {
  it("are kept in this browser while a module is off, a tick back on forgotten", () => {
    const kept = storage();
    expect(visitorTicks(kept)).toEqual({});
    keepTicks(["orchard"], false, kept);
    expect(visitorTicks(kept)).toEqual({ orchard: false });
    keepTicks(["orchard"], true, kept);
    expect(kept.getItem(SWITCHES_KEY)).toBeNull();
  });

  it("read as none from storage that holds something else, or from a browser that keeps nothing", () => {
    const kept = storage();
    for (const junk of ["not json", "[1]", "null", '{"garden":"yes","orchard":false}']) {
      kept.setItem(SWITCHES_KEY, junk);
      expect(visitorTicks(kept), junk).toEqual(junk.includes("orchard") ? { orchard: false } : {});
    }
    expect(visitorTicks(null)).toEqual({});
    expect(() => keepTicks(["garden"], false, null)).not.toThrow();
  });

  it("keep every module at once: all off, one on again alone, then all on again forgets every tick", () => {
    const kept = storage();
    keepTicks(HELD, false, kept);
    expect([...onNow(HELD, visitorTicks(kept))]).toEqual([]);
    keepTicks(["orchard"], true, kept);
    expect([...onNow(HELD, visitorTicks(kept))]).toEqual(["orchard"]);
    keepTicks(HELD, true, kept);
    expect(kept.getItem(SWITCHES_KEY)).toBeNull();
  });
});

describe("the modules on now", () => {
  it("are every one the demo holds, but those the visitor ticked off (the captain, 28 December 2026: every module on)", () => {
    expect([...onNow(HELD, {})]).toEqual(HELD);
    expect([...onNow(HELD, { orchard: false, beehive: true })]).toEqual(["garden", "beehive"]);
    // A tick of a module the demo does not hold switches nothing on.
    expect([...onNow(HELD, { pond: true })]).toEqual(HELD);
  });

  it("are chosen among those the demo holds: those on in its recorded settings", () => {
    expect(heldIn(RECORDED)).toEqual(HELD);
  });
});

describe("the answers, as a server with those modules on would give them", () => {
  const on = new Set(["garden", "beehive"]);

  it("settings: the others switched off, and nothing of theirs told", () => {
    expect(switchedSettings(RECORDED, on)).toEqual({
      ...RECORDED,
      modules: { garden: true, orchard: false, beehive: true, pond: false },
      moduleNames: { garden: "Garden", beehive: "Beehive" },
      moduleSettings: { garden: { beds: 4 }, beehive: { hives: 2 } },
      claimOrder: ["beehive", "garden"],
    });
    const bare: PageSettings = { timeZone: "UTC", locale: "en", mapLanguage: "en", modules: { garden: true }, moduleSettings: {} };
    expect(switchedSettings(bare, new Set())).toEqual({ ...bare, modules: { garden: false } });
  });

  it("tables and sources: none of a module switched off, the core's and those of a module not held kept", () => {
    const kind = (key: string, module?: string) => ({ kind: key, ...(module ? { module } : {}) }) as KindSpec;
    const kinds: KindsAnswer = { kinds: [kind("days"), kind("beds", "garden"), kind("trees", "orchard"), kind("fish", "pond")] };
    expect(switchedKinds(kinds, on, HELD).kinds.map((k) => k.kind)).toEqual(["days", "beds", "fish"]);
    const row = (connector: string, module?: string) => ({ connector, ...(module ? { module } : {}) }) as SourceRow;
    const sources: SourcesAnswer = { at: 1, rows: [row("rain", "garden"), row("picker", "orchard"), row("older")] };
    expect(switchedSources(sources, on, HELD)).toEqual({ at: 1, rows: [row("rain", "garden"), row("older")] });
  });

  it("the Modules page: the modules held, each on or off now, none waiting on a restart", () => {
    const module = (id: string, state: ModuleRow["state"]) => ({ id, name: id, state, pending: "after a restart", needs: [] }) as unknown as ModuleRow;
    const answer = { attention: "none", problems: [], modules: [module("garden", "on"), module("orchard", "on"), module("beehive", "on"), module("pond", "off")] } as unknown as ModulesAnswer;
    expect(switchedModules(answer, on, HELD).modules.map(({ id, state, pending }) => [id, state, pending])).toEqual([
      ["garden", "on", null],
      ["orchard", "off", null],
      ["beehive", "on", null],
    ]);
  });

  it("the Modules page: a module switched off needs nothing of the owner, and what needs him is worked out from those left", () => {
    const need = (kind: "broken" | "changed") => ({ kind, says: "Made-up words.", todo: "Made-up words." });
    const module = (id: string, needs: ReturnType<typeof need>[]) => ({ id, name: id, state: "on", pending: null, needs }) as unknown as ModuleRow;
    const answer = { attention: "broken", problems: [], modules: [module("garden", [need("changed")]), module("orchard", [need("broken")]), module("beehive", [])] } as unknown as ModulesAnswer;
    const switched = switchedModules(answer, on, HELD);
    expect(switched.modules.map(({ id, needs }) => [id, needs.length])).toEqual([["garden", 1], ["orchard", 0], ["beehive", 0]]);
    expect(switched.attention).toBe("restart");
    expect(switchedModules(answer, new Set(["beehive"]), HELD).attention).toBe("none");
    expect(switchedModules({ ...answer, problems: [{ says: "x", todo: "y" }] } as unknown as ModulesAnswer, new Set(), HELD).attention).toBe("broken");
  });

  it("the gear's switches: each module held by its name, in the names' order, on or off now", () => {
    expect(switchesOf(RECORDED, on)).toEqual([
      { id: "beehive", name: "Beehive", on: true },
      { id: "garden", name: "Garden", on: true },
      { id: "orchard", name: "Orchard", on: false },
    ]);
    expect(switchesOf({ ...RECORDED, moduleNames: {} }, on).map(({ name }) => name)).toEqual(["beehive", "garden", "orchard"]);
  });
});
