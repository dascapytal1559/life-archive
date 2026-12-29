// The module manager and a module kept beside the checkout, which its owner named in .env.local
// (modules/installed.ts's MODULES_BESIDE_ENV), run for real in a copy of the core of this checkout
// (tools/checks/coreAlone.ts's copyCore: a checkout of its own, whose .env.local is read), on a made-up module in a
// folder of its own outside the copy: `list`, `check`, `on` and `off` work for it as for one in modules/, and `new`
// refuses a module of its id, whose place it would take. The setting is kept in that file so no one has to
// export it. Nothing of this checkout's own modules or settings is touched.

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { copyCore } from "../../tools/checks/coreAlone.ts";
import { MODULES_BESIDE_ENV } from "../modules/installed.ts";

let copy: string;
let work: string;
let thicket: string;
let archive: string;

/** The copy's module manager, with nothing in its environment that names the archive or a module: .env.local does. */
const run = (...args: string[]): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, ["--no-warnings", join(copy, "server/manager/cli.ts"), ...args], {
    cwd: work,
    encoding: "utf8",
    input: "",
    timeout: 120_000,
    env: { LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: process.env.PATH ?? "", HOME: work },
  });

const settings = () => JSON.parse(readFileSync(join(archive, "settings.json"), "utf8")) as Record<string, unknown>;

beforeAll(() => {
  // By its real path, as the copy's own code names its folder (the temporary folder may be reached through a link).
  copy = realpathSync(copyCore());
  work = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-module-beside-")));
  archive = join(work, "archive");
  mkdirSync(archive);
  writeFileSync(join(archive, "settings.json"), "{}\n");
  // Kept outside the copy, in a folder not named by its id, with the link by which it finds the copy's SDK by name.
  thicket = join(work, "a clone of thicket");
  mkdirSync(join(thicket, "node_modules"), { recursive: true });
  symlinkSync(copy, join(thicket, "node_modules", "life-archive"));
  writeFileSync(join(thicket, "package.json"), JSON.stringify({ name: "life-archive-thicket", private: true, version: "0.4.0", lifeArchive: { sdk: `^${SDK_VERSION}`, mark: "ready", name: "Thicket", tracks: "What grows in the thicket.", suggestWhen: ["watch a thicket"], needs: [] } }));
  writeFileSync(join(thicket, "module.ts"), 'import { defineModule } from "life-archive/sdk/server.ts";\nexport default defineModule({ id: "thicket" });\n');
  writeFileSync(join(copy, ".env.local"), `LIFE_ARCHIVE_DATA="${archive}"\n${MODULES_BESIDE_ENV}="${thicket}"\n`);
}, 180_000);

afterAll(() => {
  for (const folder of [copy, work]) if (folder) rmSync(folder, { recursive: true, force: true });
});

describe("the module manager, of a module kept beside the checkout", () => {
  it("lists it, checks it and switches it on and off, as one in modules/", () => {
    const listed = run("list");
    expect(listed.status, listed.stderr).toBe(0);
    expect(listed.stdout).toMatch(/^ {2}off {4}thicket {2}0\.4\.0 {2}Thicket: What grows in the thicket\.$/m);
    const checked = run("check", "thicket");
    expect(checked.status, checked.stdout + checked.stderr).toBe(0);
    const on = run("on", "thicket");
    expect(on.status, on.stderr).toBe(0);
    expect(on.stdout).toContain("Thicket (thicket) is switched on.");
    expect(settings().modules).toEqual({ thicket: true });
    expect(run("list").stdout).toMatch(/^ {2}on {5}thicket /m);
    const off = run("off", "thicket");
    expect(off.status, off.stderr).toBe(0);
    expect(settings().modules).toEqual({ thicket: false });
  }, 180_000);

  it("refuses to make a module of its id in the checkout, whose place it would take, writing no folder", () => {
    const made = run("new", "thicket");
    expect([made.status, made.stderr]).toEqual([1, `A module thicket is kept beside this checkout already, in ${thicket} (the folder its owner named in ${MODULES_BESIDE_ENV}), and it would take the place of one put in this checkout: name another id.\n`]);
    expect(existsSync(join(copy, "modules", "thicket"))).toBe(false);
  }, 180_000);
});
