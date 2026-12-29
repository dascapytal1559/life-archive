// A demo is never built without a module it was to hold (build.ts's brokenRefusal): in a checkout of the core whose
// modules/ holds one made-up module, the pond (madeUpModule.ts), first-party and marked ready but whose code throws as it
// loads, the pond's own demo (--modules pond) and the default one (the base and every ready module, --pages) both fail,
// naming the pond with the loader's own reason, before anything is recorded, and write no demo. What the refusal says
// is held here too, for one module and for two.

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { testingSettingsFile } from "../../server/fixtures/testingSettings.ts";
import { FIRST_PARTY_FILE, FIRST_PARTY_LINE, firstPartyText } from "../../server/modules/installed.ts";
import { copyCore } from "../checks/coreAlone.ts";
import { gitEnvironment } from "../gitEnvironment.ts";
import { brokenRefusal } from "./build.ts";
import { writeMadeUpModule } from "./madeUpModule.ts";

let scratch: string;
let source: string;
let named: SpawnSyncReturns<string>;
let ready: SpawnSyncReturns<string>;

/** Runs build.ts of the checkout `source` with `args`, as npm run build:demo does there. */
const buildIn = (args: readonly string[]): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, ["--no-warnings", join(source, "tools", "demo", "build.ts"), "--no-network", "--no-override", ...args], {
    cwd: source,
    encoding: "utf8",
    timeout: 300_000,
    env: { ...process.env, LIFE_ARCHIVE_DATA: join(scratch, "no-archive"), LIFE_ARCHIVE_SETTINGS: testingSettingsFile(source) },
  });

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-broken-demo-"));
  source = copyCore(REPO);
  writeMadeUpModule(join(source, "modules"), "pond");
  // Marked ready, so the default demo holds it too; and its code throws as it loads.
  const manifest = join(source, "modules", "pond", "package.json");
  const written = JSON.parse(readFileSync(manifest, "utf8")) as { lifeArchive: Record<string, unknown> };
  writeFileSync(manifest, `${JSON.stringify({ ...written, lifeArchive: { ...written.lifeArchive, mark: "ready", suggestWhen: ["feed the fish"], needs: [] } }, null, 2)}\n`);
  writeFileSync(join(source, "modules", "pond", "module.ts"), 'throw new Error("the pond is frozen over");\n');
  // First-party there, and tracked, as a module this repository makes is: a build of the first-party modules holds it.
  // The list names the pond alone: with the repository's own
  // modules still named, none of them there, the default demo would refuse for those (build.ts's absentRefusal) before
  // it met the pond.
  const listing = join(source, FIRST_PARTY_FILE);
  const others = readFileSync(listing, "utf8").split("\n").filter((line) => !FIRST_PARTY_LINE.test(line)).join("\n");
  writeFileSync(listing, `${others}\n${firstPartyText(["pond"])}`);
  const git = (...args: string[]) => spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=pond-keeper", "-c", "user.email=keeper@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: source, env: gitEnvironment(), encoding: "utf8" });
  git("add", "-A");
  git("commit", "-q", "-m", "the pond, which does not load");
  named = buildIn(["--modules", "pond", "--out", join(scratch, "named")]);
  ready = buildIn(["--out", join(scratch, "ready")]);
}, 600_000);

afterAll(() => {
  for (const folder of [scratch, source]) if (folder) rmSync(folder, { recursive: true, force: true });
});

describe("a demo with a module it was to hold broken", () => {
  it("is not built when --modules names it, naming it with the loader's reason, and writes no demo", () => {
    expect(named.status, named.stdout).toBe(1);
    expect(named.stderr).toMatch(/^the build failed: the demo was to hold a module that is broken, so it is not built: pond, at loading its code \(.*the pond is frozen over.*\)\. Mend it \(npm run modules -- check pond says why\), then build again$/m);
    expect(named.stdout).not.toContain("The demo is ready");
    expect(existsSync(join(scratch, "named"))).toBe(false);
  });

  it("is not built when --pages takes it in by its mark, either", () => {
    expect(ready.status, ready.stdout).toBe(1);
    expect(ready.stderr).toMatch(/the demo was to hold a module that is broken, so it is not built: pond, at loading its code \(.*the pond is frozen over/);
    expect(existsSync(join(scratch, "ready"))).toBe(false);
  });

  it("says each module broken, and nothing when none is", () => {
    expect(brokenRefusal([])).toBeNull();
    const pond = { id: "pond", folder: "/made/up/modules/pond", stage: "import" as const, problem: "it threw" };
    const heron = { id: "heron", folder: "/made/up/modules/heron", stage: "range" as const, problem: "it says SDK ^9.0.0" };
    expect(brokenRefusal([pond, heron])).toBe(
      "the demo was to hold 2 modules that are broken, so it is not built: pond, at loading its code (it threw); heron, at its SDK range (it says SDK ^9.0.0). Mend each (npm run modules -- check pond heron says why), then build again",
    );
  });
});
