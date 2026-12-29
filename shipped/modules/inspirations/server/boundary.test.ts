// The inspirations' boundary beside every module this repository ships (modules/inspirations/server/boundary.test.ts
// holds it with the inspirations alone): the archive's processes run over the testing data's made-up folder, watched
// (modules/inspirations/testing/boundary.ts's rig), and the other modules' pages and commands among them, as their
// pages ask for them and as the captain runs them (friend map's people, calendar and tags, Health's, Fitness's,
// rituals' and the Journal's pages), with the module on and off. Nothing but the module reads or writes their tables,
// every page answers with the module on and off, and off, its database and files stay as they were.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ARCHIVE_COMMAND, CHECK_DATA_COMMAND } from "../../../../server/commandFiles.ts";
import { API_BASE, moduleApi } from "../../../../sdk/wire.ts";
import { boundaryRig, TESTING_SETTINGS, type BoundaryRig } from "../../../../modules/inspirations/testing/boundary.ts";

let rig: BoundaryRig;

beforeAll(async () => {
  rig = await boundaryRig();
});

afterAll(async () => {
  await rig?.close();
});

/** The pages' reads beyond the tables': the core's and each shipped module's own, as their pages ask for them (each module's wire.ts). */
function others(): string[] {
  const today = new Date().toISOString().slice(0, 10);
  return [
    `${API_BASE}/calendar/days?from=2020-01-01&to=${today}`, `${API_BASE}/sources`, `${API_BASE}/settings`, "/api/archive/people",
    moduleApi("health"), `${moduleApi("exercise")}/activities`, `${moduleApi("exercise")}/pillars`, `${moduleApi("rituals")}/dashboard`, `${moduleApi("journal")}/days`,
  ];
}

describe("the inspirations' boundary", { timeout: 120_000 }, () => {
  it("holds while the archive's processes run: nothing but the module reads or writes their tables, and with it off its database and files stay as they were", async () => {
    // The module on: the core and the other modules beside it, the module's own work running.
    const on = await rig.serveAndAsk(TESTING_SETTINGS(), others());
    expect(on.log).toContain("inspirations");
    expect(on.answers.filter(({ status }) => status !== 200)).toEqual([]);
    expect(rig.crossings()).toEqual([]);

    // The module off: what it holds now is what it holds after.
    const before = rig.moduleHolds();
    const served = await rig.serveAndAsk(rig.off, others());
    expect(served.answers.filter(({ status }) => status !== 200)).toEqual([]);
    const checked = rig.runWatched(CHECK_DATA_COMMAND, [], rig.off);
    expect(checked.output).toContain("switched off, so not checked: inspirations");
    for (const args of [["people"], ["changes"], ["content-log"], ["calendar"], ["connectors"], ["tag", "list"]]) {
      const run = rig.runWatched(ARCHIVE_COMMAND, args, rig.off);
      expect({ args, status: run.status, output: run.status === 0 ? "" : run.output }).toEqual({ args, status: 0, output: "" });
    }
    expect(rig.crossings()).toEqual([]);
    expect(rig.moduleHolds()).toEqual(before);
  });
});
