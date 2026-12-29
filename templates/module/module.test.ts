// Sample's own test: it loads as the server loads it, writes its made-up entries, puts each on the calendar and lists
// it in its table; and every name of it that another module could meet holds its id. `npm run modules -- check` says
// only that it compiles and may load here; this says it works. Change it as the module changes.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NO_FILTERS, rowsOf, tabOf, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import sampleModule from "./module.ts";
import { ENTRY_KIND } from "./server/entries.ts";
import { SAMPLE } from "./wire.ts";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${SAMPLE}-`));
  life = await testingLifeArchive(root, sampleModule);
  await sampleModule.fixtures!.write(root, { folder: root, db: life.module.db! });
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("puts each made-up entry on the calendar, and lists it in its table", () => {
  expect(life.archive.calendar.sink.rowsOf(SAMPLE).map((row) => row.kind)).toEqual([ENTRY_KIND, ENTRY_KIND, ENTRY_KIND]);
  const table = rowsOf(life.reads(), tabOf(sampleModule.tabs!, SAMPLE), NO_FILTERS, { offset: 0, limit: 10, sort: "when", direction: "desc", after: null });
  expect(table.total).toBe(3);
  expect(table.rows.map((row) => row.cells.what).toSorted()).toEqual(["A made-up entry", "One with no amount", "One with no time"]);
});

it("names everything another module could meet by its own id, so a module made from it claims none of its names", async () => {
  const its = (name: string) => name === SAMPLE || name.startsWith(`${SAMPLE}-`);
  expect(JSON.parse(await readFile(new URL("package.json", import.meta.url), "utf8")).name).toBe(`life-archive-${SAMPLE}`);
  expect(sampleModule.database?.file).toBe(`${SAMPLE}.sqlite`);
  expect(sampleModule.tabs!.map((tab) => tab.spec.kind).filter((kind) => !its(kind))).toEqual([]);
  expect(sampleModule.calendar!.map((kind) => kind.kind).filter((kind) => !its(kind))).toEqual([]);
  const rowKinds = new Set(life.archive.calendar.sink.rowsOf(SAMPLE).map((row) => row.kind));
  expect([...rowKinds].filter((kind) => !kind.startsWith(`${SAMPLE.replaceAll("-", "_")}_`))).toEqual([]);
});
