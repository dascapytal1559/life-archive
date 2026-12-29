// What npm's lockfile says each list brings (lockfile.ts), on a made-up one: a package is found as Node finds it, a
// list brings what it names and what those ask for, never an optional peer nobody asked for, and a module that is no
// workspace brings nothing. And the repository's own: each module's packages are its list's, none of them the core's.

import { describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { brought, liftedNames, placeOf, readLock, ROOT_PLACE, type Lock } from "./lockfile.ts";

/** A made-up install: the core lists lantern, the pond module trowel and a newer lantern than npm could lift. */
const LOCK: Lock = {
  "": { dependencies: { lantern: "^2.0.0" }, devDependencies: { "@pond/tester": "^1.0.0" } },
  "modules/pond": { dependencies: { trowel: "^1.0.0", lantern: "^3.0.0" }, devDependencies: { "@types/trowel": "^1.0.0" } },
  "node_modules/life-archive-pond": { resolved: "modules/pond", link: true },
  "node_modules/lantern": { dependencies: { wick: "^1.0.0" }, optionalDependencies: { "wick-darwin": "^1.0.0" }, peerDependencies: { kettle: "^1.0.0", oil: "^1.0.0" }, peerDependenciesMeta: { kettle: { optional: true } } },
  "node_modules/wick": {},
  "node_modules/wick-darwin": {},
  "node_modules/oil": {},
  // Installed for the pond's trowel alone, though the core's lantern would take it as an optional peer.
  "node_modules/kettle": {},
  "node_modules/@pond/tester": { dependencies: { wick: "^2.0.0" } },
  "node_modules/@pond/tester/node_modules/wick": {},
  "node_modules/trowel": { dependencies: { kettle: "^1.0.0" } },
  "node_modules/@types/trowel": {},
  "modules/pond/node_modules/lantern": { dependencies: { wick: "^1.0.0" } },
};

describe("where the lockfile has a package", () => {
  it("is the nearest node_modules at or above the place that asks, as Node finds it", () => {
    expect(placeOf(LOCK, ROOT_PLACE, "wick")).toBe("node_modules/wick");
    expect(placeOf(LOCK, "node_modules/@pond/tester", "wick")).toBe("node_modules/@pond/tester/node_modules/wick");
    expect(placeOf(LOCK, "modules/pond", "lantern")).toBe("modules/pond/node_modules/lantern");
    expect(placeOf(LOCK, "modules/pond/node_modules/lantern", "wick")).toBe("node_modules/wick");
  });

  it("is a workspace's own place for npm's link to it, and nowhere for a package not installed", () => {
    expect(placeOf(LOCK, ROOT_PLACE, "life-archive-pond")).toBe("modules/pond");
    expect(placeOf(LOCK, ROOT_PLACE, "spade")).toBeNull();
  });
});

describe("what a list brings", () => {
  const sorted = (places: Iterable<string>) => [...places].sort();

  it("is what it names and what those ask for: dependencies, optional ones and peers, and never a peer marked optional", () => {
    expect(sorted(brought(LOCK, [ROOT_PLACE]))).toEqual(["node_modules/@pond/tester", "node_modules/@pond/tester/node_modules/wick", "node_modules/lantern", "node_modules/oil", "node_modules/wick", "node_modules/wick-darwin"]);
  });

  it("is a module's own, with what could not be lifted and its types, beside the core's", () => {
    const pond = brought(LOCK, ["modules/pond"]);
    expect(sorted(pond)).toEqual(["modules/pond/node_modules/lantern", "node_modules/@types/trowel", "node_modules/kettle", "node_modules/trowel", "node_modules/wick"]);
    expect(sorted(brought(LOCK, [ROOT_PLACE, "modules/pond"]))).toEqual(sorted(new Set([...brought(LOCK, [ROOT_PLACE]), ...pond])));
  });

  it("is nothing for a module the lockfile does not hold: a private one, which is no workspace", () => {
    expect(brought(LOCK, ["modules/herb-bed"]).size).toBe(0);
  });

  it("is lent by the names in the root's node_modules itself, a scoped one by its scope and name, what is nested coming with its package", () => {
    expect(sorted(liftedNames(brought(LOCK, [ROOT_PLACE])))).toEqual(["@pond/tester", "lantern", "oil", "wick", "wick-darwin"]);
    expect(sorted(liftedNames(brought(LOCK, ["modules/pond"])))).toEqual(["@types/trowel", "kettle", "trowel", "wick"]);
  });
});

describe("the repository's lockfile", () => {
  it("holds the root's list, which brings packages, and no module's link among them", () => {
    const core = brought(readLock(REPO), [ROOT_PLACE]);
    expect(core.has("node_modules/react")).toBe(true);
    expect([...core].filter((place) => !place.includes("node_modules/"))).toEqual([]);
  });
});
