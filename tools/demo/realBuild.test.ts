// A demo built with a module's snapshot in place of its made-up store (build.ts's --real-<id>; snapshot.ts), and with a
// made-up owner's workspace (his rail's order, a module's own part), on made-up data alone: a made-up garden's store,
// its snapshot taken here, which no module of this checkout reads. It carries the mark, and the check refuses it; its
// scratch folder is made in the archive's folder and never kept; nor is it ever written inside git, nor for the main
// preview. The shipped modules' own (every page, the real rituals, Friend Map's look) are
// shipped/tools/demo/realBuild.test.ts's.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { railOrderFile } from "../../server/viewer/railOrder.ts";
import { buildDemo } from "./build.ts";
import { overrideWorkspace } from "./override.ts";
import { REAL_BUILDS_FOLDER, REAL_DATA_MARK, realDataOf } from "./realData.ts";
import { storeIn, takeSnapshot, type RealData } from "./snapshot.ts";

/** The made-up garden's store, from its folder in the archive's. */
const STORE = "garden.sqlite";

let scratch: string;
let out: string;
let problems: string[];
let real: RealData;
const logged: string[] = [];

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-real-build-"));
  const archive = join(scratch, "archive");
  const store = storeIn(archive, "garden", STORE);
  mkdirSync(join(store, ".."), { recursive: true });
  const garden = new DatabaseSync(store);
  garden.exec("CREATE TABLE bed (name TEXT); INSERT INTO bed VALUES ('tomatoes'), ('beans');");
  garden.close();
  const snapshot = await takeSnapshot(archive, "garden", STORE, "2026-03-15");
  real = { id: "garden", day: "2026-03-15", snapshot, store: STORE };
  // His rail's order, as the archive keeps its copy, and the garden's own part of his settings, put in by the garden.
  writeFileSync(railOrderFile(archive), JSON.stringify({ order: ["garden", "events"] }));
  const parts = new Map([["garden", async (from: string, folder: string) => writeFileSync(join(folder, "garden-look.json"), JSON.stringify({ from }))]]);
  const workspace = await overrideWorkspace(archive, { workspace: ["rail", "garden"] }, ["events", "garden"], () => {}, parts);
  // A working folder an earlier build with real data left behind (its process gone), which this one removes; and one of
  // a build still running (this process's), which it leaves.
  mkdirSync(join(archive, REAL_BUILDS_FOLDER, ".scratch-left-behind", "made-up"), { recursive: true });
  mkdirSync(join(archive, REAL_BUILDS_FOLDER, `.scratch-${process.pid}-running`, "made-up"), { recursive: true });
  out = join(scratch, "real-build");
  problems = await Effect.runPromise(
    buildDemo({ out, network: false, keep: false, log: (line) => logged.push(line), archives: [join(scratch, "no-archive")], archive, real: [real], workspace }),
  );
}, 300_000);

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("a demo with a module's real data", () => {
  it("carries the mark, and the check refuses it", () => {
    expect(realDataOf(out)).toMatchObject({ real: { garden: "2026-03-15" }, workspace: ["rail", "garden"] });
    // Its only finding: everything else of the build, without the network, passes.
    expect(problems).toEqual([`${REAL_DATA_MARK}: built with real data (the garden snapshot of 2026-03-15 and the owner's rail, garden settings): never publishable`]);
  });

  it("is never written inside git", async () => {
    const inRepo = join(REPO, "dist-demo-real-test");
    const refused = await Effect.runPromise(Effect.flip(buildDemo({ out: inRepo, network: false, keep: false, log: () => {}, real: [real] })));
    expect(refused.message).toMatch(/never written inside a git checkout/);
    expect(existsSync(inRepo)).toBe(false);
    const kept = await Effect.runPromise(Effect.flip(buildDemo({ out: join(scratch, "kept"), network: false, keep: true, log: () => {}, archive: join(scratch, "archive"), real: [real] })));
    expect(kept.message).toMatch(/keeps no scratch folder/);
    expect(existsSync(join(scratch, "kept"))).toBe(false);
  });

  it("made its scratch folder in the archive's folder, and left nothing there, an earlier build's left-behind one neither", () => {
    const builds = join(scratch, "archive", REAL_BUILDS_FOLDER);
    const made = logged.map((line) => /^Making the demo's made-up folder .* in (.*)$/.exec(line)?.[1]).find((path) => path !== undefined);
    expect(made?.startsWith(join(builds, `.scratch-${process.pid}-`))).toBe(true);
    expect(existsSync(made!)).toBe(false);
    expect(readdirSync(builds)).toEqual([`.scratch-${process.pid}-running`]);
    const still = join(builds, `.scratch-${process.pid}-running`);
    expect(logged).toContain(`${still}: process ${process.pid} looks like it is still building with real data (if it is not a demo build, remove ${still})`);
  });
});
