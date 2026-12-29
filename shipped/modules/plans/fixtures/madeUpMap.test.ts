// The plans module's made-up map (modules/plans/fixtures/madeUpMap.ts) is looked up on over a testing folder, known by
// the core's own mark of one (server/dataHome.ts's TESTING_MARK, which the SDK does not hand on, so the module keeps a
// copy of its name): held here to the core's own test of a testing folder, so a folder the core takes as made up is one
// the module never asks the real map from, and one it does not is never taken for made up.

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isTestingFolder, TESTING_MARK } from "../../../../server/dataHome.ts";
import { madeUpMapIn } from "../../../../modules/plans/fixtures/madeUpMap.ts";

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "life-archive-plans-mark-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe("the made-up map over a testing folder", () => {
  it("is the map wherever the core's own mark makes a folder a testing one, and only there", () => {
    expect([isTestingFolder(folder), madeUpMapIn(folder)]).toEqual([false, null]);
    writeFileSync(join(folder, TESTING_MARK), "{}\n");
    expect(isTestingFolder(folder)).toBe(true);
    expect(madeUpMapIn(folder)?.name).toBe("the made-up map");
    rmSync(join(folder, TESTING_MARK));
    mkdirSync(join(folder, TESTING_MARK));
    expect([isTestingFolder(folder), madeUpMapIn(folder)]).toEqual([false, null]);
  });
});
