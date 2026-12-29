// What the Modules page reads (listAnswer.ts), on made-up modules: each one's whole row in every state the running
// server can have it in (on, off, broken at each step, not loaded, its work stopped) and every way it can have changed
// on disk since (switched off or on, its version, added, its folder gone, one that would or would not load now); one
// kept beside the checkout; the rows' order; what needs the owner (`attention`) in each case; a start without modules;
// and a record with no module at all.

import { describe, expect, it } from "vitest";
import type { PageChoice } from "../../src/pages.ts";
import { parseRange } from "../../src/versionRange.ts";
import type { ModuleRow } from "../../viewer/modulesWire.ts";
import { refusalSentence } from "./claims.ts";
import { sdkOutside, type BrokenModule, type BrokenStage, type FoundModule, type InstalledModule, type KeptBeside } from "./installed.ts";
import { sdkRefusal } from "./judged.ts";
import { moduleListAnswer, type StartRead } from "./listAnswer.ts";
import { StartRecord } from "./record.ts";

const SDK = "1.5.0";
const STARTED = Date.parse("2026-11-19T08:00:00.000Z");
const RESTART = "Restart the server to apply.";

/** A made-up module found in the checkout, named after its id, with a version and a range when given. */
const found = (id: string, { version, sdk, mark = "ready", name }: { version?: string; sdk?: string; mark?: FoundModule["mark"]; name?: string } = {}): FoundModule => ({
  id,
  folder: `/made-up/modules/${id}`,
  mark,
  lines: { name: name ?? id.charAt(0).toUpperCase() + id.slice(1), tracks: `What the ${id} keeps.` },
  pages: [],
  ...(version ? { version } : {}),
  ...(sdk ? { sdk: parseRange(sdk)! } : {}),
});

const brokenAt = (id: string, stage: BrokenStage, problem: string): BrokenModule => ({ id, folder: `/made-up/modules/${id}`, stage, problem });

/** The record of a start with these modules on, off and broken, and, when given, what it found. */
const record = ({ on = [], off = [], broken = [], found }: {
  on?: readonly InstalledModule[];
  off?: ReadonlyArray<FoundModule | BrokenModule>;
  broken?: readonly BrokenModule[];
  found?: ReadonlyArray<FoundModule | BrokenModule>;
} = {}) => new StartRecord({ on, off, broken, found }, STARTED);

/** The answer for `start`, over the modules `installed` now and these switches (pages: "added" unless said). */
const answer = (start: StartRead, installed: ReadonlyArray<(FoundModule | BrokenModule) & KeptBeside>, switches: Record<string, boolean> = {}, pages: PageChoice = "added") =>
  moduleListAnswer({ record: start, installed, switches, pages, sdk: SDK });

/** The one row of `id` in an answer. */
const rowOf = (said: { modules: readonly ModuleRow[] }, id: string): ModuleRow => said.modules.find((row) => row.id === id)!;

/** A row as a plain module from the checkout would have it, with `given` over it. */
const row = (id: string, given: Partial<ModuleRow>): ModuleRow => ({
  id,
  name: id.charAt(0).toUpperCase() + id.slice(1),
  tracks: `What the ${id} keeps.`,
  version: "1.2.0",
  state: "on",
  pending: null,
  from: { kind: "checkout" },
  needs: [],
  ...given,
});

describe("the Modules page's answer", () => {
  it("answers a module on and one off as the server has them, with nothing needing the owner", () => {
    const garden = found("garden", { version: "1.2.0" });
    const pond = found("pond", { version: "1.2.0" });
    const said = answer(record({ on: [garden], off: [pond] }), [garden, pond], { garden: true, pond: false });
    expect(said).toEqual({
      sdk: SDK,
      started: "2026-11-19T08:00:00.000Z",
      coreOnly: null,
      attention: "none",
      problems: [],
      modules: [row("garden", {}), row("pond", { state: "off" })],
    });
  });

  it("answers a module broken at each step with what happened, what to do and the reason, as the server has it", () => {
    const range = sdkOutside({ folder: "/made-up/modules/garden", sdk: parseRange("^2.0.0")! }, SDK)!;
    const claim = refusalSentence("garden", { claim: { kind: "address", name: "/life-archive/api/pond" }, held: { kind: "address", name: "/life-archive/api/pond" }, holder: "pond" }, (id) => ({ garden: "Garden", pond: "Pond" })[id] ?? id);
    const cases: Array<{ stage: BrokenStage; problem: string; now: FoundModule | BrokenModule; says: string; todo: string; detail?: string }> = [
      { stage: "manifest", problem: "/made-up/modules/garden/package.json could not be read: Unexpected token", now: brokenAt("garden", "manifest", "/made-up/modules/garden/package.json could not be read: Unexpected token"), says: "Its package.json, the file that says what the module is, could not be read.", todo: "Update or fix the module." },
      { stage: "range", problem: range, now: found("garden", { version: "1.2.0", sdk: "^2.0.0" }), says: "It was written for a newer version of life archive.", todo: "Update life archive." },
      { stage: "import", problem: "/made-up/modules/garden/module.ts could not be loaded: Expected ',', got '<eof>'", now: found("garden", { version: "1.2.0" }), says: "Its code could not be loaded.", todo: "Update or fix the module." },
      { stage: "declarations", problem: "/made-up/modules/garden/module.ts says it is module \"shed\", but its folder is garden", now: found("garden", { version: "1.2.0" }), says: "Its code describes itself in a way the life archive cannot accept.", todo: "Update or fix the module." },
      { stage: "claims", problem: claim, now: found("garden", { version: "1.2.0" }), says: "Garden (garden) claims the address /life-archive/api/pond, which Pond (pond) holds.", todo: "Switch one of the two off, or update the module." },
      { stage: "database", problem: "its database /made-up/data/modules/garden/garden.sqlite could not be opened: near \"THIS\": syntax error", now: found("garden", { version: "1.2.0" }), says: "Its database could not be opened.", todo: "The detail says why." },
      { stage: "hooks", problem: "its services failed as they were built: the made-up service threw", now: found("garden", { version: "1.2.0" }), says: "It failed as it started.", todo: "Update or fix the module." },
    ];
    for (const { stage, problem, now, says, todo } of cases) {
      const said = answer(record({ broken: [brokenAt("garden", stage, problem)] }), [now], { garden: true });
      const detail = stage === "claims" ? {} : { detail: problem };
      // One whose package.json cannot be read states nothing of itself: its id is its name.
      const own = stage === "manifest" ? { name: "garden", tracks: null, version: null } : {};
      expect(rowOf(said, "garden"), stage).toEqual(row("garden", { ...own, state: "broken", needs: [{ kind: "broken", says, todo, ...detail }] }));
      expect(said.attention, stage).toBe("broken");
    }
  });

  it("answers a module whose work failed or died since with when and why, and says nothing of work that ended", () => {
    const [garden, pond] = [found("garden", { version: "1.2.0" }), found("pond", { version: "1.2.0" })];
    const start = record({ on: [garden, pond] });
    start.workStopped("garden", { at: Date.parse("2026-11-19T09:15:00.000Z"), how: "failed", why: "the made-up feed answered 500" });
    start.workStopped("pond", { at: Date.parse("2026-11-19T09:16:00.000Z"), how: "ended", why: "it ended" });
    const said = answer(start, [garden, pond], { garden: true, pond: true });
    expect(said.modules).toEqual([
      row("garden", { needs: [{ kind: "stopped", says: "It is on, but its background work has stopped.", todo: "Restart the server.", detail: "its work failed: the made-up feed answered 500", at: "2026-11-19T09:15:00.000Z" }] }),
      row("pond", {}),
    ]);
    expect(said.attention).toBe("broken");
  });

  it("says a module switched off or on since the server started, as the server still has it, with what a restart does", () => {
    const [garden, pond] = [found("garden", { version: "1.2.0" }), found("pond", { version: "1.2.0" })];
    const said = answer(record({ on: [garden], off: [pond] }), [garden, pond], { garden: false, pond: true });
    expect(rowOf(said, "garden")).toEqual(row("garden", { pending: "off after a restart", needs: [{ kind: "changed", says: "Switched off since the server started.", todo: RESTART }] }));
    expect(rowOf(said, "pond")).toEqual(row("pond", { state: "off", pending: "on after a restart", needs: [{ kind: "changed", says: "Switched on since the server started.", todo: RESTART }] }));
    expect(said.attention).toBe("restart");
    // Switched on by the settings' pages rather than by name is switched on all the same.
    expect(rowOf(answer(record({ off: [found("pond", { version: "1.2.0", mark: "unfinished" })] }), [found("pond", { version: "1.2.0", mark: "unfinished" })], {}, "all"), "pond").pending).toBe("on after a restart");
  });

  it("says a broken module switched off since as broken still, off after a restart", () => {
    const said = answer(record({ broken: [brokenAt("garden", "import", "a made-up reason")] }), [found("garden", { version: "1.2.0" })], { garden: false });
    expect(rowOf(said, "garden")).toEqual(row("garden", {
      state: "broken",
      pending: "off after a restart",
      needs: [
        { kind: "broken", says: "Its code could not be loaded.", todo: "Update or fix the module.", detail: "a made-up reason" },
        { kind: "changed", says: "Switched off since the server started.", todo: RESTART },
      ],
    }));
    expect(answer(record({ broken: [brokenAt("garden", "import", "a made-up reason")] }), [found("garden")], { garden: false }).attention).toBe("broken");
  });

  it("says a module's version changed since the server started, once the record keeps what it found then; without, it cannot", () => {
    const then = found("garden", { version: "1.2.0" });
    const now = found("garden", { version: "1.3.0" });
    const plain = record({ on: [then] });
    const kept = record({ on: [then], found: [then] });
    expect(rowOf(answer(kept, [now], { garden: true }), "garden")).toEqual(row("garden", { version: "1.3.0", needs: [{ kind: "changed", says: "Its version changed since the server started, from 1.2.0 to 1.3.0.", todo: RESTART }] }));
    expect(rowOf(answer(plain, [now], { garden: true }), "garden")).toEqual(row("garden", { version: "1.3.0" }));
    // One off then is kept as found in the record already: switched on since, its new version is said too. Off still, a restart applies nothing.
    expect(rowOf(answer(record({ off: [then] }), [now], { garden: true }), "garden").needs).toEqual([
      { kind: "changed", says: "Switched on since the server started.", todo: RESTART },
      { kind: "changed", says: "Its version changed since the server started, from 1.2.0 to 1.3.0.", todo: RESTART },
    ]);
    expect(rowOf(answer(record({ off: [then] }), [now]), "garden").needs).toEqual([]);
  });

  // The kept setting can name another folder while the server still runs the first.
  it("says a running module's folder changed, and names the folder it runs from until a restart", () => {
    const then = { ...found("orchard", { version: "0.2.0" }), folder: "/made-up/orchard", beside: true as const };
    const now = { ...then, folder: "/made-up/another orchard" };
    expect(rowOf(answer(record({ on: [then], found: [then] }), [now], { orchard: true }), "orchard")).toEqual(row("orchard", {
      version: "0.2.0",
      from: { kind: "beside", folder: "/made-up/orchard" },
      needs: [{ kind: "changed", says: "Its code's folder changed since the server started.", todo: RESTART, detail: "At startup the server found it in /made-up/orchard; after a restart it comes from /made-up/another orchard." }],
    }));
  });

  it("answers a module kept beside the checkout with the folder it is in, and one added since the server started as off until a restart", () => {
    const pond = found("pond", { version: "1.0.0" });
    const orchard = { ...found("orchard", { version: "0.2.0", mark: null }), folder: "/made-up/orchard", beside: true as const };
    const said = answer(record({ on: [pond] }), [pond, orchard], { pond: true });
    expect(rowOf(said, "pond")).toEqual(row("pond", { version: "1.0.0" }));
    expect(rowOf(said, "orchard")).toEqual(row("orchard", {
      version: "0.2.0",
      state: "off",
      pending: "on after a restart",
      from: { kind: "beside", folder: "/made-up/orchard" },
      needs: [{ kind: "changed", says: "Added since the server started.", todo: RESTART }],
    }));
    // One put in modules/ since, switched off by its mark: off, and nothing to apply.
    expect(rowOf(answer(record(), [found("shed", { version: "0.1.0", mark: "unfinished" })]), "shed")).toEqual(row("shed", { version: "0.1.0", state: "off" }));
  });

  it("answers a module whose folder has gone since the server started", () => {
    const orchard = found("orchard", { version: "0.2.0" });
    const meadow = found("meadow", { version: "2.0.0" });
    // A record that keeps no manifest of one that was on (StartRead's `found`) names it by its id, and its version is unknown.
    expect(rowOf(answer(record({ on: [orchard] }), []), "orchard")).toEqual(row("orchard", { name: "orchard", tracks: null, version: null, pending: "gone after a restart", needs: [{ kind: "changed", says: "Its folder has gone since the server started.", todo: RESTART }] }));
    // Off then, it was found then, and is named as it was.
    expect(rowOf(answer(record({ off: [meadow] }), []), "meadow")).toEqual(row("meadow", { version: "2.0.0", state: "off", pending: "gone after a restart", needs: [{ kind: "changed", says: "Its folder has gone since the server started.", todo: RESTART }] }));
  });

  it("says a module that would not load as it is now, before a restart breaks it, and one broken then that should load now", () => {
    const then = found("garden", { version: "1.2.0" });
    const outside = found("garden", { version: "1.2.0", sdk: "^2.0.0" });
    const problem = sdkOutside(outside, SDK)!;
    expect(rowOf(answer(record({ on: [then] }), [outside], { garden: true }), "garden")).toEqual(row("garden", {
      pending: "broken after a restart",
      needs: [{ kind: "changed", says: "Changed since the server started, and it would not load as it is now.", todo: "Update life archive.", detail: problem }],
    }));
    // Switched off, it would not run, and its range is no matter.
    expect(rowOf(answer(record({ on: [then] }), [outside], { garden: false }), "garden").needs).toEqual([{ kind: "changed", says: "Switched off since the server started.", todo: RESTART }]);
    // Broken at its range then, and in its range now.
    const mended = answer(record({ broken: [brokenAt("garden", "range", problem)] }), [then], { garden: true });
    expect(rowOf(mended, "garden")).toEqual(row("garden", {
      state: "broken",
      pending: "on after a restart",
      needs: [
        { kind: "broken", says: "It was written for a newer version of life archive.", todo: "Update life archive.", detail: problem },
        { kind: "changed", says: "Changed since the server started, and it should load now.", todo: RESTART },
      ],
    }));
  });

  it("orders those that need the owner first (broken, then stopped, then changed), then those on, then those off, each by name", () => {
    const modules = ["garden", "pond", "orchard", "shed", "meadow", "barn", "hive"].map((id) => found(id, { version: "1.2.0" }));
    const [garden, pond, orchard, shed, meadow, barn, hive] = modules;
    const start = record({ on: [garden!, pond!, orchard!, shed!], off: [meadow!, barn!], broken: [brokenAt("hive", "import", "a made-up reason")] });
    start.workStopped("orchard", { at: STARTED + 1000, how: "died", why: "a made-up reason" });
    const said = answer(start, modules, { garden: true, pond: false, orchard: true, shed: true, hive: true });
    expect(said.modules.map((m) => m.id)).toEqual(["hive", "orchard", "pond", "garden", "shed", "barn", "meadow"]);
    expect(said.attention).toBe("broken");
  });

  it("answers a start without modules: every one switched on not loaded, one switched off off as on any day, nothing broken and nothing to apply, and coreOnly saying why and how to end it", () => {
    const [garden, pond] = [found("garden", { version: "1.2.0" }), found("pond", { version: "1.2.0" })];
    const start = new StartRecord({ on: [], off: [], broken: [], notLoaded: [garden, pond], coreOnly: { since: "2026-11-19T07:55:00.000Z", why: "a made-up reason" } }, STARTED);
    // One switched off, which is off whether or not the others were loaded; and one that would not load as it is on disk, which is no matter while nothing is loaded.
    const said = answer(start, [garden, found("pond", { version: "1.2.0", sdk: "^2.0.0" })], { garden: false, pond: true });
    expect(said).toEqual({
      sdk: SDK,
      started: "2026-11-19T08:00:00.000Z",
      coreOnly: {
        since: "2026-11-19T07:55:00.000Z",
        why: "a made-up reason",
        says: "The server was started without modules. Nothing is wrong with them: they were not loaded.",
        todo: "To bring them back, run npm run modules -- core-only off, then restart.",
      },
      attention: "none",
      problems: [],
      modules: [row("pond", { state: "not-loaded" }), row("garden", { state: "off" })],
    });
  });

  it("says a module written for an earlier major as broken until its range is raised, never as one a restart mends", () => {
    const on = { pond: true };
    const old = found("pond", { sdk: ">=0.9.0" });
    const raised = found("pond", { sdk: ">=1.0.0" });
    const asked = (start: StartRead, pond: FoundModule) => rowOf(moduleListAnswer({ record: start, installed: [pond], switches: on, pages: "added", sdk: SDK }), "pond");
    const problem = sdkRefusal(old, { version: SDK })!;
    const refused = asked(record({ broken: [brokenAt("pond", "range", problem)] }), old);
    expect(refused).toMatchObject({ state: "broken", needs: [{ kind: "broken", detail: expect.stringContaining("another major version: update the module") }] });
    expect(refused.needs).toHaveLength(1);
    // One that runs now, changed to say an earlier major, would not load after a restart.
    expect(asked(record({ on: [raised] }), old).needs).toEqual([expect.objectContaining({ kind: "changed", says: "Changed since the server started, and it would not load as it is now.", detail: problem })]);
    // Raised, it should load.
    expect(asked(record({ broken: [brokenAt("pond", "range", problem)] }), raised).needs.map((need) => need.kind)).toEqual(["broken", "changed"]);
  });

  it("answers a record with no module at all", () => {
    expect(answer(record(), [])).toEqual({ sdk: SDK, started: "2026-11-19T08:00:00.000Z", coreOnly: null, attention: "none", problems: [], modules: [] });
  });

  it("says the caller's own problems, each making attention broken whatever its kind", () => {
    const pond = found("pond", { version: "1.0.0" });
    const settings = { kind: "changed" as const, says: "A made-up sentence.", todo: "A made-up remedy.", detail: "/made-up/data/settings.json is not JSON" };
    const said = moduleListAnswer({ record: record({ on: [pond] }), installed: [pond], switches: { pond: true }, pages: "added", sdk: SDK, problems: [settings] });
    expect(said.problems).toEqual([settings]);
    expect(said.attention).toBe("broken");
  });
});
