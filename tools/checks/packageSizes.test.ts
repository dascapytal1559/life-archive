// What the installed packages weigh (packageSizes.ts), on a made-up lockfile and made-up weights, and on made-up
// files: a package's own files, never what is nested under it.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Lock } from "./lockfile.ts";
import { bytesOnDisk, packageSizes, sizeLines } from "./packageSizes.ts";

const MB = 1024 * 1024;

/** The core lists lantern, which asks for wick and one for another machine; the pond and the herb bed both bring a trowel. */
const LOCK: Lock = {
  "": { workspaces: ["modules/pond", "modules/herb-bed"], dependencies: { lantern: "^1.0.0" } },
  "modules/pond": { dependencies: { trowel: "^1.0.0", kettle: "^1.0.0", lantern: "^1.0.0" } },
  "modules/herb-bed": { dependencies: { trowel: "^1.0.0" } },
  "node_modules/lantern": { dependencies: { wick: "^1.0.0" }, optionalDependencies: { "wick-linux": "^1.0.0" } },
  "node_modules/wick": {},
  "node_modules/wick-linux": {},
  "node_modules/trowel": {},
  "node_modules/kettle": {},
};

const WEIGHTS: Record<string, number> = { "node_modules/lantern": 10 * MB, "node_modules/wick": 2 * MB, "node_modules/trowel": 5 * MB, "node_modules/kettle": 40 * MB };

describe("what the packages weigh", () => {
  const sizes = packageSizes(LOCK, (place) => WEIGHTS[place] ?? null);

  it("is the core's list by itself, without what is not installed here", () => {
    expect(sizes.core).toEqual({ bytes: 12 * MB, packages: 2 });
  });

  it("is, for each module, what its list adds to the core's: never one of the core's, and one another module brings too", () => {
    expect(sizes.adds).toEqual([
      { place: "modules/pond", bytes: 45 * MB, packages: 2 },
      { place: "modules/herb-bed", bytes: 5 * MB, packages: 1 },
    ]);
  });

  it("is everything with each package once", () => {
    expect(sizes.all).toEqual({ bytes: 57 * MB, packages: 4 });
  });

  it("is printed as a base install, each module's share, and everything", () => {
    expect(sizeLines(sizes)).toEqual([
      "The core's own packages, which are all an install without any module's folder holds: 12 MB, 2 packages.",
      "What each module's own list adds to that:",
      "  modules/pond      45 MB  2 packages",
      "  modules/herb-bed   5 MB  1 package",
      "Everything: 57 MB, 4 packages (one that two modules bring is counted once).",
    ]);
  });

  it("says a module whose packages are not installed, its folder not being here, as that", () => {
    const without = packageSizes(LOCK, (place) => (place === "node_modules/kettle" || place === "node_modules/trowel" ? null : (WEIGHTS[place] ?? null)));
    expect(sizeLines(without)).toEqual([
      "The core's own packages, which are all an install without any module's folder holds: 12 MB, 2 packages.",
      "What each module's own list adds to that:",
      "  modules/pond      not installed here",
      "  modules/herb-bed  not installed here",
      "Everything: 12 MB, 2 packages (one that two modules bring is counted once).",
    ]);
  });

  it("is the core's alone where the root names no module", () => {
    expect(sizeLines(packageSizes({ ...LOCK, "": { dependencies: { lantern: "^1.0.0" } } }, (place) => WEIGHTS[place] ?? null))).toEqual([
      "The core's own packages, which are all an install without any module's folder holds: 12 MB, 2 packages.",
      "Everything: 12 MB, 2 packages (one that two modules bring is counted once).",
    ]);
  });
});

describe("what is installed at a place", () => {
  const made: string[] = [];
  afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it("is its own files on disk, in its folders too, without the packages nested under it; and nothing where it is not installed", () => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-package-sizes-"));
    made.push(root);
    const put = (path: string, bytes: number) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), Buffer.alloc(bytes, 1));
    };
    put("node_modules/lantern/index.js", 200_000);
    put("node_modules/lantern/dist/glass.js", 300_000);
    put("node_modules/lantern/node_modules/wick/index.js", 4_000_000);
    const bytesAt = bytesOnDisk(root);
    const lantern = bytesAt("node_modules/lantern")!;
    expect(lantern).toBeGreaterThanOrEqual(500_000);
    expect(lantern).toBeLessThan(1_000_000);
    expect(bytesAt("node_modules/lantern/node_modules/wick")).toBeGreaterThanOrEqual(4_000_000);
    expect(bytesAt("node_modules/kettle")).toBeNull();
  });
});
