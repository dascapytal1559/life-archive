// The command for a module kept in a folder of its own (cli.ts): how its arguments are read, and, run as a process on
// this checkout, what it says of a folder it cannot work on. What each verb does is its own file's test.

import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { asked } from "./cli.ts";
import { FolderRefused } from "./folder.ts";

const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-module-cli-")));
afterAll(() => rmSync(PLACE, { recursive: true, force: true }));

describe("the command's arguments", () => {
  it("are a verb, the folder it is run in unless one is named, and for the join whether npm stays offline", () => {
    expect(asked(["link"], "/made-up/pond")).toEqual({ verb: "link", folder: "/made-up/pond", offline: false, rest: [] });
    expect(asked(["link", "--offline", "../herb-bed"], "/made-up/pond")).toEqual({ verb: "link", folder: "../herb-bed", offline: true, rest: [] });
    expect(asked(["check", "/made-up/herb-bed"], "/made-up/pond")).toEqual({ verb: "check", folder: "/made-up/herb-bed", offline: false, rest: [] });
  });

  it("hand vitest what follows a --, for the tests alone", () => {
    expect(asked(["test", "--", "server/rows.test.ts", "-t", "a made-up row"], "/made-up/pond")).toEqual({ verb: "test", folder: "/made-up/pond", offline: false, rest: ["server/rows.test.ts", "-t", "a made-up row"] });
    expect(asked(["test", "../herb-bed", "--"], "/made-up/pond")).toMatchObject({ folder: "../herb-bed", rest: [] });
    expect(() => asked(["check", "--", "-t", "x"], "/made-up/pond")).toThrow("check takes nothing after a --");
  });

  it("are, for a demo, the place it opens on, the folder it is built into and whether the made-up folder is kept, each the demo's alone", () => {
    expect(asked(["demo"], "/made-up/pond")).toEqual({ verb: "demo", folder: "/made-up/pond", offline: false, rest: [], keep: false });
    expect(asked(["demo", "--open", "events/pond", "--out", "../demo-of-pond", "--keep"], "/made-up/pond")).toEqual({ verb: "demo", folder: "/made-up/pond", offline: false, rest: [], open: "events/pond", out: "../demo-of-pond", keep: true });
    // A place that is a page's address, an option written with an =, and a folder named among them.
    expect(asked(["demo", "--open=/pages/pond", "../herb-bed", "--out", "/made-up/out"], "/made-up/pond")).toMatchObject({ folder: "../herb-bed", open: "/pages/pond", out: "/made-up/out" });
    expect(() => asked(["demo", "--open"], "/made-up/pond")).toThrow("--open of demo takes a word after it");
    expect(() => asked(["demo", "--no-network"], "/made-up/pond")).toThrow("--no-network is no option of demo");
    expect(() => asked(["check", "--open", "events"], "/made-up/pond")).toThrow("--open is no option of check");
  });

  it("are refused, with how it is used, for no verb, one it does not know, an option that is not the verb's and two folders", () => {
    for (const args of [[], ["install"], ["check", "--offline"], ["test", "-t", "x"], ["link", "a", "b"]]) expect(() => asked(args, "/made-up/pond"), args.join(" ")).toThrow(FolderRefused);
    expect(() => asked([], "/made-up/pond")).toThrow(/^No command was given: life-archive-module link /);
    expect(() => asked(["install"], "/made-up/pond")).toThrow(/^"install" is no command of it: /);
    expect(() => asked(["test", "-t", "x"], "/made-up/pond")).toThrow("-t is no option of test (vitest's arguments go after a --)");
  });
});

describe("the command, run on this checkout", () => {
  /** The command run in `cwd` with no archive named and nothing of the tests' environment but the PATH. */
  const run = (cwd: string, ...args: string[]) => spawnSync(process.execPath, ["--no-warnings", join(REPO, "tools/module/cli.ts"), ...args], { cwd, encoding: "utf8", env: { PATH: process.env.PATH ?? "" } });

  it("needs no archive: it refuses a folder inside the checkout and one that is no module in a sentence, exit 2, and writes nothing", () => {
    const inside = run(join(REPO, "server/fixtures/garden"), "link", "--offline");
    expect([inside.status, inside.stdout]).toEqual([2, ""]);
    expect(inside.stderr).toMatch(/is inside this checkout .*, so it needs no join/);
    const empty = run(PLACE, "link", "--offline");
    expect([empty.status, empty.stdout]).toEqual([2, ""]);
    expect(empty.stderr).toBe(`${PLACE} is no module's folder: its package.json cannot be read as JSON (ENOENT: no such file or directory, open '${join(PLACE, "package.json")}'). Name a module's folder, or run this in one.\n`);
    const checked = run(PLACE, "check");
    expect([checked.status, checked.stderr]).toEqual([2, empty.stderr]);
    const tests = run(PLACE, "test");
    expect(tests.status).toBe(2);
    expect(tests.stderr).toMatch(/has no vitest\.config\.ts, the settings its tests run by from its own folder: join it to the life archive first/);
    const unknown = run(PLACE);
    expect([unknown.status, unknown.stderr.startsWith("No command was given: ")]).toEqual([2, true]);
  });
});
