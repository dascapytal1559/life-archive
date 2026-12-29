// The rankings module as the server loads it: it opens, its made-up data is the Fish board its page and the demo show,
// check-data finds nothing wrong in it, the privacy guard is handed the names of the people whose rankings it keeps (never
// the owner's, who has none), and every name of it another module could meet holds its id.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_RANKER } from "./fixtures/rankings.ts";
import { guardNames } from "./guardNames.ts";
import rankingsModule from "./module.ts";
import { Rankings } from "./server/store.ts";
import { RANKINGS } from "./wire.ts";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${RANKINGS}-`));
  life = await testingLifeArchive(root, rankingsModule);
  await rankingsModule.fixtures!.write(root, { folder: root, db: life.module.db! });
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("writes the made-up Fish board, ranked by you and a made-up friend, in which check-data finds nothing wrong", () => {
  const [board] = new Rankings(life.module.db!).answer().boards;
  expect([board!.name, board!.items.length, board!.rankings.map((ranking) => ranking.ranker.name)]).toEqual(["Fish", 12, [null, MADE_UP_RANKER]]);
  expect(rankingsModule.checkData!(life.module.db!, root)).toEqual([]);
});

it("hands the privacy guard the names of the people whose rankings it keeps, and none where it has no database", () => {
  const part = guardNames(root)!;
  expect(part.source).toBe(join(root, "modules", RANKINGS, `${RANKINGS}.sqlite`));
  expect(part.read()).toEqual({ person_names: [MADE_UP_RANKER] });
  expect(guardNames(join(root, "elsewhere"))).toBeNull();
});

it("names everything another module could meet by its own id", async () => {
  expect(JSON.parse(await readFile(new URL("package.json", import.meta.url), "utf8")).name).toBe(`life-archive-${RANKINGS}`);
  expect(rankingsModule.database?.file).toBe(`${RANKINGS}.sqlite`);
  expect(rankingsModule.commands?.names).toEqual([RANKINGS]);
});
