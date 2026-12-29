// What of a demo built with real data is real (realData.ts), worked out from what the modules declare, with no list in
// the core: a module's own (its `demo.real.reaches`) and, through each service it hands its real data on through,
// what each module that asks for that service says of its own (`demo.dependsOn`), tied by the service's key, so a
// module naming a service no module hands real data on through is said so. On made-up modules (a garden whose harvest
// an orchard asks for); the shipped modules' own are shipped/tools/demo/realData.test.ts's. And what a build's mark says
// it holds, as marks are written now and as they were before modules declared their real data, and that a build
// carrying the mark is never deployed (realDataRefusal, which deploy.ts and moduleSite.ts both ask).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_DATA } from "../../sdk/demo.ts";
import type { ModuleDatabase, Tab } from "../../sdk/server.ts";
import { dependenceProblems, listedPaths, REAL_DATA_MARK, reachedBy, reachOf, realDataRefusal, realDataWhat, realIds, realOfMark, type DemoModule } from "./realData.ts";

const HARVEST = { key: "life-archive/GardenHarvest" } as const;
const TREES = "/life-archive/api/m/orchard/trees";
/** The trees' answers as the build keeps them, at their address on the demo's site. */
const KEPT_TREES = "/api/m/orchard/trees";
const tab = (kind: string) => ({ spec: { kind } }) as unknown as Tab;
const database = (file: string) => ({ file, migrations: [] }) as ModuleDatabase;
const record = async () => {};

/** A garden whose real beds a demo may hold, handed on through its harvest; an orchard that asks for it; a shed that asks for nothing. */
const MADE_UP: DemoModule[] = [
  {
    id: "garden",
    definition: { tabs: [tab("beds")], demo: { record, real: { store: "data/garden.sqlite", reaches: { questions: ["/life-archive/api/m/garden"], tables: true, calendar: true }, services: [HARVEST] } } },
  },
  {
    id: "orchard",
    definition: {
      database: database("orchard.sqlite"),
      tabs: [tab("picks")],
      demo: {
        record,
        dependsOn: [
          {
            service: HARVEST,
            database: true,
            tables: true,
            questions: [TREES],
            listed: { under: TREES, answer: TREES, paths: (recorded) => ((recorded as { body?: { trees?: unknown } } | null)?.body?.trees as string[] | undefined)?.map((id) => `${TREES}/${id}`) ?? null },
          },
          { service: { key: "life-archive/SoilTests" }, questions: ["/life-archive/api/m/orchard/soil"] },
        ],
      },
    },
  },
  { id: "shed", definition: { database: database("shed.sqlite"), demo: { record } } },
];

describe("what a build with real data holds real", () => {
  it("is the module's own and what each module asking a service it hands its data on through says, by the service's key", () => {
    expect(realIds(MADE_UP)).toEqual(["garden"]);
    expect(reachOf(["garden"], MADE_UP)).toEqual({
      databases: ["calendar.sqlite", "modules/orchard/orchard.sqlite"],
      // Each at its address on the demo's site, where the build keeps its answer.
      questions: ["/api/m/garden", "/api/beds", "/api/calendar/days", KEPT_TREES, "/api/picks"],
      listed: [expect.objectContaining({ under: KEPT_TREES, answer: KEPT_TREES })],
    });
    // A module that declares no real data reaches nothing that is known: the check takes the whole build as real.
    expect(reachOf(["shed"], MADE_UP)).toBeNull();
    expect(reachOf(["garden", "gone"], MADE_UP)).toBeNull();
  });

  it("holds an answer real by its question, and of a listed kind only those its listing names", () => {
    const reach = reachOf(["garden"], MADE_UP)!;
    const listed = listedPaths(reach, (question) => (question === KEPT_TREES ? { status: 200, body: { trees: ["apple 1"] } } : null));
    expect(listed).toEqual(new Map([[KEPT_TREES, new Set([`${KEPT_TREES}/apple%201`])]]));
    for (const path of ["/api/m/garden", "/api/m/garden/beds/2", "/api/beds/rows", "/api/calendar/days", KEPT_TREES, `${KEPT_TREES}/apple%201`]) {
      expect(reachedBy(reach, path, listed), path).toBe(true);
    }
    // Nor is an answer the build never keeps at the archive's server's address.
    for (const path of [`${KEPT_TREES}/pear`, "/api/m/gardens", "/api/m/orchard/soil", "/api/settings", "/life-archive/api/m/garden"]) expect(reachedBy(reach, path, listed), path).toBe(false);
    // No listing answer that reads: every one under it is taken as real.
    const unread = listedPaths(reach, () => null);
    expect(reachedBy(reach, `${KEPT_TREES}/pear`, unread)).toBe(true);
  });

  it("says a module that names a service no module hands its real data on through", () => {
    expect(dependenceProblems(MADE_UP)).toEqual(["orchard's demo.dependsOn names life-archive/SoilTests, which no module's demo.real hands its real data on through"]);
  });
});

describe("a build's mark", () => {
  it("says which modules' real data it holds, as written now and before", () => {
    expect(realOfMark({ notice: "x", real: { garden: "2026-03-15" }, builtAt: "now" })).toEqual({ garden: "2026-03-15" });
    // Before modules declared their real data, a mark named its module at its top.
    expect(realOfMark({ notice: "x", garden: "2026-03-15", workspace: ["rail"], builtAt: "now" } as never)).toEqual({ garden: "2026-03-15" });
    expect(realOfMark({ notice: "x", workspace: ["rail"], builtAt: "now" })).toEqual({});
    expect(realDataWhat({ notice: "x", real: { garden: "2026-03-15", orchard: "2026-03-16" }, workspace: ["rail"], builtAt: "now" })).toBe(
      "the garden snapshot of 2026-03-15 and the orchard snapshot of 2026-03-16 and the owner's rail settings",
    );
    expect(realDataWhat({ notice: "x", builtAt: "unknown", unreadable: true })).toBe("real data of an unknown kind");
  });
});

describe("a build for deploying", () => {
  it("is refused while it carries the real-data mark, and saying what it holds", () => {
    const out = mkdtempSync(join(tmpdir(), "life-archive-demo-real-"));
    try {
      mkdirSync(join(out, DEMO_DATA), { recursive: true });
      expect(realDataRefusal(out)).toBeNull();
      writeFileSync(join(out, REAL_DATA_MARK), JSON.stringify({ notice: "x", orchard: "2026-03-15", builtAt: "now" }));
      expect(realDataRefusal(out)).toBe(`${REAL_DATA_MARK}: built with real data (the orchard snapshot of 2026-03-15): a deployed demo is made-up data alone`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
