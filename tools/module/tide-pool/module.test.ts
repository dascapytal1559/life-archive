// The tide pool's own test, with the testing SDK imported by the SDK's name: finds kept on a day and read
// back, in a life archive on a testing folder with the module loaded as the server loads it.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import tidePool, { findsOn, IMPORTED_BY, keepFind } from "./module.ts";
import { nextLook } from "./wire.ts";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "tide-pool-"));
  life = await testingLifeArchive(root, tidePool);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("keeps a day's finds and reads them back in order", () => {
  const db = life.module.db!;
  keepFind(db, { day: "2026-11-25", what: "a made-up hermit crab" });
  keepFind(db, { day: "2026-11-25", what: "a made-up sea star" });
  keepFind(db, { day: "2026-11-26", what: "a made-up limpet" });
  expect(findsOn(db, "2026-11-25")).toEqual(["a made-up hermit crab", "a made-up sea star"]);
  expect(findsOn(db, "2026-11-24")).toEqual([]);
  expect(findsOn(db, nextLook("2026-11-25"))).toEqual(["a made-up limpet"]);
});

it("imports the SDK by the name the SDK says", () => {
  expect(IMPORTED_BY).toBe("life-archive");
});
