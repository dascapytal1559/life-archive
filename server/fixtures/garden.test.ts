// The made-up module (garden/module.ts), which the core's tests take as their module: found and loaded by its place as
// any module is, written for this SDK; its made-up waterings in its database, rebuilt into the calendar with no drift;
// its table listing them, a watering with no time on its date; and its note read only through its route, kept in the
// trail of content reads.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Context } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testingLifeArchive, type TestingLifeArchive } from "../../sdk/testing.ts";
import { type ModuleStore } from "../../sdk/server.ts";
import { serve } from "../jsonApi.ts";
import { loadModules } from "../modules/loader.ts";
import { NO_FILTERS } from "../../viewer/wire.ts";
import { GARDEN, GARDEN_API, GARDEN_TAB, installGardenIn, MADE_UP_WATERINGS } from "./garden.ts";
import garden from "./garden/module.ts";

let root: string;
let life: TestingLifeArchive;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-garden-"));
  life = await testingLifeArchive(join(root, "data"), garden);
  await garden.fixtures!.write(join(root, "data"), life.module.context as ModuleStore);
  life.archive.calendar.rebuild();
});

afterAll(async () => {
  life?.close();
  await rm(root, { recursive: true, force: true });
});

describe("the made-up module", () => {
  it("is found and loaded by its place in a checkout, as any module is", async () => {
    const checkout = join(root, "checkout");
    await installGardenIn(checkout);
    const modules = await loadModules({ root: checkout });
    expect(modules.broken).toEqual([]);
    expect(modules.on.map((m) => m.id)).toEqual([GARDEN]);
    expect(modules.on[0]!.definition).toBe(garden);
  });

  it("keeps its made-up waterings, each a row of the calendar, which a rebuild makes again with no drift", () => {
    const rows = GARDEN_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 10, sort: "when", direction: "asc", after: null }).rows;
    expect(rows.map((row) => [row.cells.plant, row.cells.day, row.cells.when === null ? "no time" : "timed", row.cells.note])).toEqual([
      ["basil", "2026-11-11", "no time", null],
      ["fern", "2026-11-11", "timed", null],
      ["lemon tree", "2026-11-12", "timed", "Yes"],
    ]);
    expect(rows).toHaveLength(MADE_UP_WATERINGS.length);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("answers a note only through its route, to its own page, each read kept in the trail", async () => {
    const server = createServer((req, res) => void serve(Context.empty(), garden.routes!(life.module.context as never) as never)(req, res));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect(await (await fetch(`${base}${GARDEN_API}`)).json()).toEqual({ waterings: 3 });
      const before = life.archive.contentLog.list({ limit: 1 })[0];
      expect((await fetch(`${base}${GARDEN_API}/waterings/3/note`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
      expect(life.archive.contentLog.list({ limit: 1 })[0]).toEqual(before);
      const note = await fetch(`${base}${GARDEN_API}/waterings/3/note`, { headers: { "sec-fetch-site": "same-origin" } });
      expect(await note.json()).toEqual({ title: "lemon tree", subtitle: "2026-11-12", text: "made-up words: the leaves look pale" });
      expect(life.archive.contentLog.list({ limit: 1 })[0]).toMatchObject({ surface: "viewer", what: "garden-note", scope: { watering: 3 } });
    } finally {
      server.close();
    }
  });
});
