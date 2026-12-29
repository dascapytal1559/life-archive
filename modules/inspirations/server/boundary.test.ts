// The inspirations' boundary, beside sdk.test.ts's (which holds that no file of the core's imports a module, and a
// module the core through the SDK alone): nothing but the module reads or writes their tables or their kept files.
// Shown by running the archive's own processes over a made-up folder (the testing data's builder), each watched by
// server/fixtures/sqliteWatch.ts (the rig, testing/boundary.ts), which logs every statement prepared outside the
// module's code that reads or writes an inspiration table (in any database: the core's core.sqlite keeps its old copy)
// or any table of the module's own database: the server with the module on and every table asked (whichever modules
// are installed beside it) with the core's own pages, then with it off, check-data and the core's commands. The log
// stays empty, and the run with the module off leaves its inspirations.sqlite and files/ as they were. That the pages
// and commands of every module this repository ships keep off them too is shipped/modules/inspirations/server/
// boundary.test.ts's.
//
// Not watched: the testing data's build, whose fresh databases run every schema history, the core's first migration
// and friend map's archive's (from when the tables were its), which made the tables and drop the old copies, reading
// them to see they are empty. Those run only on a folder whose schema is behind, and shipped migrations are never edited.

import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ARCHIVE_COMMAND } from "life-archive/sdk/server.ts";
import { CHECK_DATA_COMMAND, SQLITE_WATCH_PRELOAD as WATCH } from "life-archive/sdk/testing.ts";
import { boundaryRig, coreReads, OWN, TESTING_SETTINGS, type BoundaryRig } from "../testing/boundary.ts";
import { INSPIRATIONS_DB } from "./db.ts";

let rig: BoundaryRig;

beforeAll(async () => {
  rig = await boundaryRig();
});

afterAll(async () => {
  await rig?.close();
});

describe("the inspirations' boundary", { timeout: 120_000 }, () => {
  it("holds while the archive's processes run: nothing but the module reads or writes their tables, and with it off its database and files stay as they were", async () => {
    // The module on: the core and whatever modules are installed beside it, the module's own work running.
    const on = await rig.serveAndAsk(TESTING_SETTINGS(), coreReads());
    expect(on.log).toContain("inspirations");
    expect(on.answers.filter(({ status }) => status !== 200)).toEqual([]);
    expect(rig.crossings()).toEqual([]);

    // The module off: what it holds now is what it holds after.
    const before = rig.moduleHolds();
    const served = await rig.serveAndAsk(rig.off, coreReads());
    expect(served.answers.filter(({ status }) => status !== 200)).toEqual([]);
    const checked = rig.runWatched(CHECK_DATA_COMMAND, [], rig.off);
    expect(checked.output).toContain("switched off, so not checked: inspirations");
    // The core's own commands that read the archive (the other modules' are the shipped test's).
    for (const args of [["content-log"], ["calendar"], ["calendar", "check"], ["connectors"], ["edits"]]) {
      const run = rig.runWatched(ARCHIVE_COMMAND, args, rig.off);
      expect({ args, status: run.status, output: run.status === 0 ? "" : run.output }).toEqual({ args, status: 0, output: "" });
    }
    expect(rig.crossings()).toEqual([]);
    expect(rig.moduleHolds()).toEqual(before);
  });

  it("logs a read of their tables from outside the module, and not one from the module's own code, so a pass is not a blind one", async () => {
    const outside = join(rig.root, "outside.ts");
    const store = join(OWN, "server/store.ts");
    await writeFile(outside, [
      `import { DatabaseSync } from "node:sqlite";`,
      `import { Inspirations } from ${JSON.stringify(store)};`,
      `const db = new DatabaseSync(process.argv[2], { readOnly: true });`,
      `new Inspirations(db).fileIds();`,
      `db.prepare("SELECT count(*) FROM inspiration_tag").get();`,
      `db.close();`,
    ].join("\n"));
    const log = rig.order.log;
    rig.order = { ...rig.order, log: join(rig.root, "control.jsonl") };
    try {
      const run = spawnSync(process.execPath, ["--no-warnings", "--import", WATCH, outside, join(rig.dataDir, "modules", "inspirations", INSPIRATIONS_DB)], { env: rig.watchedEnv(TESTING_SETTINGS()), encoding: "utf8" });
      expect(run.status, run.stderr).toBe(0);
      expect(rig.crossings()).toEqual([expect.stringMatching(/^read inspiration_tag in .*inspirations\.sqlite: /)]);
    } finally {
      rig.order = { ...rig.order, log };
    }
  });
});
