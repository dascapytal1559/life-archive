// The range of the SDK's versions each module this repository ships says it runs on (its package.json's
// `lifeArchive.sdk`): that every one says one, so a module published on its own says which SDK it was written
// against; that it is a minimum alone (`>=5.7.0`), so the minimum's major is what the module was written
// for (server/modules/judged.ts); and that this life archive's SDK (sdk/server.ts's SDK_VERSION) is in each, so the loader
// refuses none of them; and that every one states its version (npm's own, at its package.json's top level), so whoever adds it can
// say which they have. How a range and a version are read and held is the core's (src/versionRange.test.ts,
// server/modules/installed.test.ts and server/modules/loader.test.ts, on made-up modules).

import { describe, expect, it } from "vitest";
import { SDK_VERSION } from "../../../sdk/server.ts";
import { REPO } from "../../../server/dataHome.ts";
import { firstPartyModules, installedModules } from "../../../server/modules/installed.ts";
import { inRange, parseVersion } from "../../../src/versionRange.ts";

const FIRST_PARTY = firstPartyModules();

/** The modules this repository ships that this checkout has, each as installedModules finds it. */
function shippedHere() {
  const shipped = FIRST_PARTY;
  expect(shipped.length).toBeGreaterThan(0);
  const found = new Map(installedModules(REPO, {}).map((module) => [module.id, module]));
  return shipped.map((id) => [id, found.get(id)] as const);
}

describe("the range of the SDK's versions", () => {
  it("is said by every module this repository ships, as a minimum alone, and this life archive's SDK is in each", () => {
    for (const [id, module] of shippedHere()) {
      expect(module && "problem" in module ? module.problem : null, id).toBeNull();
      const range = module && "sdk" in module ? module.sdk : undefined;
      expect(range?.text, `${id} says no range of the SDK's versions in its package.json's lifeArchive.sdk`).toBeDefined();
      expect(range!.sets.length === 1 && range!.sets[0]!.length === 1 && range!.sets[0]![0]!.op === ">=", `${id} runs on SDK ${range!.text}, not a minimum alone (">=<the version it was written for>")`).toBe(true);
      expect(inRange(SDK_VERSION, range!), `${id} runs on SDK ${range!.text}, and this life archive's SDK is ${SDK_VERSION}`).toBe(true);
    }
  });
});

describe("a module's version", () => {
  it("is stated by every module this repository ships, as a version written exactly", () => {
    for (const [id, module] of shippedHere()) {
      expect(module && "problem" in module ? module.problem : null, id).toBeNull();
      const version = module && "version" in module ? module.version : undefined;
      expect(version, `${id} states no version at its package.json's top level`).toBeDefined();
      expect(parseVersion(version!), `${id}'s version is ${version}`).not.toBeNull();
    }
  });
});
