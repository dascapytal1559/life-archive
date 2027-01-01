// `npm run archive` (cli.ts) and the core's own commands: its list of commands names each of them (CORE_COMMANDS) and no
// other, a name the core has is always the core's command, and a module that claims one is said once and left out
// whole, as the server leaves it out (server/modules/claims.ts), the command going on without it. The archive's folder
// that is not there is never made, a command no one has, or one given a --dry-run it does not take, is refused before
// the archive is opened, and one whose module broke as it opened says why. On a made-up folder with the made-up modules alone, the garden, a pond that names the
// core's `import` and one whose rows cannot be read.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO } from "../dataHome.ts";
import { gardenEnv, installGarden } from "../fixtures/garden.ts";
import { CORE_COMMANDS } from "./commandOptions.ts";

const folder = mkdtempSync(join(tmpdir(), "life-archive-cli-"));
const archive = join(folder, "archive");
const modules = join(folder, "modules");
const alone = join(folder, "no-modules");
const flakyModules = join(folder, "flaky-modules");

beforeAll(async () => {
  await installGarden(modules);
  // A made-up module that names the core's `import` beside a command of its own.
  const pond = join(modules, "pond");
  mkdirSync(pond);
  writeFileSync(join(pond, "package.json"), JSON.stringify({ name: "life-archive-pond", private: true, lifeArchive: true }));
  writeFileSync(join(pond, "module.ts"), `export default { id: "pond", commands: { names: ["import", "pond"], run: async (command) => console.log("the pond's own " + command + " ran") } };\n`);
  mkdirSync(archive);
  mkdirSync(alone);
  // A made-up module whose rows can never be read, so its calendar build fails as the archive opens.
  const flaky = join(flakyModules, "flaky");
  mkdirSync(flaky, { recursive: true });
  writeFileSync(join(flaky, "package.json"), JSON.stringify({ name: "life-archive-flaky", private: true, lifeArchive: true }));
  writeFileSync(join(flaky, "module.ts"), `export default { id: "flaky", commands: { names: ["flaky"], run: async () => {} }, events: () => ({ labelPeople: () => ({}), detail: () => null, rows: () => { throw new Error("a made-up store that cannot be read"); } }) };\n`);
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** `npm run archive -- <args>` on the made-up archive (or the folder `at`), with the modules in `installed`. */
const run = (args: string[], installed = modules, at = archive) =>
  spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/archive/cli.ts"), ...args], {
    cwd: folder,
    encoding: "utf8",
    input: "",
    timeout: 60_000,
    env: { LIFE_ARCHIVE_DATA: at, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, ...gardenEnv(installed) },
  });

describe("the archive's commands", () => {
  it("list each of the core's own, and no other, with no module installed", () => {
    const listed = run([], alone);
    expect(listed.status).toBe(1);
    // A command's line starts two spaces in with its name; `disable` is said with `enable`.
    const named = new Set(listed.stdout.split("\n").flatMap((line) => [...(/^ {2}([a-z][a-z-]*)(?= |$)/.exec(line)?.slice(1) ?? []), ...(/^ {2}enable .* \/ (disable) /.exec(line)?.slice(1) ?? [])]));
    expect([...named].sort()).toEqual([...CORE_COMMANDS].sort());
  });

  it("are the core's, whatever a module names: one that names `import` is said once and left out whole, and the core's import answers", () => {
    const imported = run(["import"]);
    expect(imported.stderr.split("\n").filter((line) => line.includes("pond"))).toEqual(["The module pond claims the command import, which the life archive itself holds, so it is left out."]);
    expect(imported.stdout).not.toContain("the pond's own");
    expect(imported.stderr).toContain("name a connector, e.g. import <connector> <folder>");
    expect(imported.status).toBe(1);

    // Its other command goes with it, and every other module's command is answered as before.
    const own = run(["pond"]);
    expect(own.stderr).toContain("unknown command pond");
    expect(own.stdout).not.toContain("the pond's own");
    const garden = run(["garden", "zone"]);
    expect(garden.stderr).toBe("The module pond claims the command import, which the life archive itself holds, so it is left out.\n");
    expect(garden.status).toBe(0);
  });
});

describe("a command of a module that broke as the archive opened", () => {
  it("is said to be its module's, with why that broke, and never called unknown", () => {
    const at = join(folder, "broken-command-archive");
    mkdirSync(at);
    const ran = run(["flaky"], flakyModules, at);
    expect(ran.stderr.trimEnd().split("\n").at(-1)).toBe(
      "flaky is a command of the module flaky, which is broken and left out: its events' rows could not be read for the calendar: a made-up store that cannot be read");
    expect(ran.status).toBe(1);
  });
});

describe("the archive's folder", () => {
  it("that is not there is refused, in the server's words, and not made, as an archive started there would stand in for the real one", () => {
    const missing = join(folder, "missing");
    const ran = run(["content-log"], modules, missing);
    expect(ran.stderr).toContain(`There is no archive's folder at ${missing}, and none is made here: an archive started there would stand in for the real one.`);
    expect(ran.status).toBe(1);
    expect(existsSync(missing)).toBe(false);
  });

  it("is not opened for a command no one has, so nothing in it is made or brought up to date; one there and empty is a new archive", () => {
    const empty = join(folder, "empty");
    mkdirSync(empty);
    const unknown = run(["content-logs"], modules, empty);
    expect(unknown.stderr).toContain("unknown command content-logs");
    expect(unknown.status).toBe(1);
    expect(readdirSync(empty)).toEqual([]);
    const known = run(["content-log"], modules, empty);
    expect(known.status).toBe(0);
    expect(readdirSync(empty)).toEqual(expect.arrayContaining(["core.sqlite", "calendar.sqlite"]));
  });

  // Found on 1 January 2027: `person new <name> --dry-run` made the person, and `disable <connector> --dry-run` switched it off.
  it("is not opened for a command given a --dry-run it does not take, the core's or a module's, so none writes for real under it", () => {
    const untouched = join(folder, "untouched");
    mkdirSync(untouched);
    for (const args of [["disable", "rain-gauge"], ["garden", "zone"]]) {
      const ran = run([...args, "--dry-run"], modules, untouched);
      expect(ran.stderr).toContain(`${args[0]} takes no --dry-run, so nothing was done`);
      expect(ran.status).toBe(1);
      expect(readdirSync(untouched)).toEqual([]);
    }
  });
});

describe("the calendar's commands", () => {
  it("say a module whose rows could not be built as the archive opened, and fail, rather than call the calendar whole", () => {
    const at = join(folder, "flaky-archive");
    mkdirSync(at);
    const said = "flaky: broken and not built, so left out: its events' rows could not be read for the calendar: a made-up store that cannot be read";
    for (const args of [["calendar"], ["calendar", "check"], ["calendar", "rebuild"]]) {
      const ran = run(args, flakyModules, at);
      expect(ran.stdout.split("\n")).toContain(said);
      expect(ran.status).toBe(1);
    }
    const checked = run(["calendar", "check", "--json"], flakyModules, at);
    expect(JSON.parse(checked.stdout)).toMatchObject({ unbuilt: [{ id: "flaky", problem: "its events' rows could not be read for the calendar: a made-up store that cannot be read" }] });
    expect(checked.status).toBe(1);
    expect(JSON.parse(run(["calendar", "--json"], flakyModules, at).stdout).built).toEqual({ flaky: null });
  });
});
