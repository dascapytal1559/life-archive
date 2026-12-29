// The plain words for a module that needs its owner (words.ts): every step a module can stop at has its sentences
// (a step added without them fails here), a module out of its range is told which way to go as sdkOutside's own
// reason says, one refused for a claim is told its own sentence and what to do by who holds the claim, and no
// sentence anywhere says "plug-in", the word before "module".

import { describe, expect, it } from "vitest";
import { parseRange } from "../../src/versionRange.ts";
import { refusalSentence } from "./claims.ts";
import { sdkOutside, STAGE_WORDS, type BrokenStage } from "./installed.ts";
import { BROKEN_WORDS, brokenWords, changeWords, CORE_ONLY_WORDS, PENDING_WORDS, stoppedWords, type ModuleChange, type PlainWords } from "./words.ts";

/** Every step a module can stop at, as the core lists them (installed.ts's STAGE_WORDS, a record over BrokenStage). */
const STAGES = Object.keys(STAGE_WORDS) as BrokenStage[];

/** One change of each kind; `satisfies` fails to compile when a kind is added without one here. */
const CHANGES = {
  "switched-off": { kind: "switched-off" },
  "switched-on": { kind: "switched-on" },
  version: { kind: "version", from: "1.2.0", to: "1.3.0" },
  moved: { kind: "moved", from: "/made-up/orchard", to: "/made-up/another orchard" },
  added: { kind: "added" },
  gone: { kind: "gone" },
  mended: { kind: "mended" },
  "would-not-load": { kind: "would-not-load", stage: "manifest", problem: "/made-up/modules/garden/package.json could not be read" },
} satisfies { [K in ModuleChange["kind"]]: Extract<ModuleChange, { kind: K }> };

const garden = { folder: "/made-up/modules/garden" };

describe("the plain words for a module", () => {
  it("has a sentence for what happened and one for what to do at every step a module can stop at", () => {
    expect(Object.keys(BROKEN_WORDS).sort()).toEqual([...STAGES].sort());
    for (const stage of STAGES) {
      // A claim's own sentence is what happened (claims.ts's refusalSentence, which starts with the module's name).
      const words = brokenWords(stage, "A made-up reason");
      expect(words.says, stage).toMatch(/^[A-Z].*\.$/);
      expect(words.todo, stage).toMatch(/^[A-Z].*\.$/);
    }
  });

  it("gives every step but a claim its technical reason as the detail", () => {
    for (const stage of STAGES.filter((s) => s !== "claims")) expect(brokenWords(stage, "a made-up reason").detail, stage).toBe("a made-up reason");
  });

  it("says the words the owner picked for each step", () => {
    expect(brokenWords("import", "x")).toEqual({ says: "Its code could not be loaded.", todo: "Update or fix the module.", detail: "x" });
    // A module that imports the SDK by its name, in a checkout with no link to itself: the checkout's to mend, not the module's.
    const unlinked = "/made-up/modules/pond/module.ts could not be loaded: Cannot find package 'life-archive' imported from /made-up/modules/pond/module.ts";
    expect(brokenWords("import", unlinked)).toEqual({
      says: "Its code could not be loaded, because this copy of the life archive has not been installed since it was last updated.",
      todo: "Run npm install in the life archive's folder, then start it again.",
      detail: unlinked,
    });
    // Another package it cannot find is its own to bring.
    expect(brokenWords("import", "Cannot find package 'life-archive-charts' imported from x").todo).toBe("Update or fix the module.");
    expect(brokenWords("database", "x")).toEqual({ says: "Its database could not be opened.", todo: "The detail says why.", detail: "x" });
    expect(brokenWords("hooks", "x")).toEqual({ says: "It failed as it started.", todo: "Update or fix the module.", detail: "x" });
    expect(brokenWords("manifest", "x")).toEqual({ says: "Its package.json, the file that says what the module is, could not be read.", todo: "Update or fix the module.", detail: "x" });
    expect(brokenWords("declarations", "x")).toEqual({ says: "Its code describes itself in a way the life archive cannot accept.", todo: "Update or fix the module.", detail: "x" });
  });

  it("tells a module out of its range which way to go, as sdkOutside's own reason says", () => {
    const newer = sdkOutside({ ...garden, sdk: parseRange("^2.0.0")! }, "1.5.0")!;
    expect(brokenWords("range", newer)).toEqual({ says: "It was written for a newer version of life archive.", todo: "Update life archive.", detail: newer });
    const older = sdkOutside({ ...garden, sdk: parseRange("^0.3.0")! }, "1.5.0")!;
    expect(brokenWords("range", older)).toEqual({ says: "It was written for an older version of life archive.", todo: "Update the module.", detail: older });
    // A reason that says neither way (a range read some other way) is "another version", with both ways to go.
    expect(brokenWords("range", "a made-up reason")).toMatchObject({ says: "It was written for another version of life archive.", todo: "Update the module or life archive." });
  });

  it("says a module refused for a claim in its own sentence, with no detail, and what to do by who holds the claim", () => {
    const byModule = refusalSentence("pond", { claim: { kind: "address", name: "/life-archive/api/garden" }, held: { kind: "address", name: "/life-archive/api/garden" }, holder: "garden" }, (id) => (id === "garden" ? "Garden" : id));
    expect(brokenWords("claims", byModule)).toEqual({ says: "The module pond claims the address /life-archive/api/garden, which Garden (garden) holds.", todo: "Switch one of the two off, or update the module." });
    const byCore = refusalSentence("pond", { claim: { kind: "page", name: "events" }, held: { kind: "page", name: "events" }, holder: null });
    expect(brokenWords("claims", byCore)).toEqual({ says: "The module pond claims the page events, which the life archive itself holds.", todo: "Switch it off, or update the module." });
  });

  it("says work that stopped, with how and why as the detail and when as its instant", () => {
    expect(stoppedWords({ at: Date.parse("2026-11-19T09:15:00.000Z"), how: "died", why: "the made-up watch threw" })).toEqual({
      says: "It is on, but its background work has stopped.",
      todo: "Restart the server.",
      detail: "its work died: the made-up watch threw",
      at: "2026-11-19T09:15:00.000Z",
    });
  });

  it("says each change since the server started, and to restart to apply it; one that would not load is told what to do about that", () => {
    expect(changeWords(CHANGES["switched-off"])).toEqual({ says: "Switched off since the server started.", todo: "Restart the server to apply." });
    expect(changeWords(CHANGES.version)).toEqual({ says: "Its version changed since the server started, from 1.2.0 to 1.3.0.", todo: "Restart the server to apply." });
    expect(changeWords({ kind: "version", to: "1.0.0" }).says).toBe("Its version changed since the server started, from none to 1.0.0.");
    expect(changeWords(CHANGES.added).says).toBe("Added since the server started.");
    expect(changeWords(CHANGES["would-not-load"])).toEqual({
      says: "Changed since the server started, and it would not load as it is now.",
      todo: "Update or fix the module.",
      detail: "/made-up/modules/garden/package.json could not be read",
    });
    for (const change of Object.values(CHANGES).filter((c) => c.kind !== "would-not-load")) expect(changeWords(change).todo, change.kind).toBe("Restart the server to apply.");
  });

  it("never says plug-in", () => {
    const all: PlainWords[] = [
      ...STAGES.map((stage) => brokenWords(stage, "a made-up reason")),
      ...Object.values(CHANGES).map(changeWords),
      stoppedWords({ at: 0, how: "failed", why: "a made-up reason" }),
      CORE_ONLY_WORDS,
    ];
    const sentences = [...all.flatMap(({ says, todo }) => [says, todo]), ...Object.values(PENDING_WORDS)];
    for (const sentence of sentences) expect(sentence).not.toMatch(/plug-?in/i);
  });
});
