// A module's own command (moduleCommand.ts, `npm run module -- <id>`), run as a process on a made-up folder with a
// modules folder of made-up modules (MODULES_FOLDER_ENV): one the loader would refuse, its package.json broken or its
// range of the SDK's versions one this life archive's is outside, is refused before a line of its code is imported;
// one merely switched off still runs, with its own arguments. And of a module kept in a folder of its own beside the
// checkout (MODULES_BESIDE_ENV), found with the checkout's own modules: its command runs from its own folder.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MANAGER_VERBS } from "./manager/verbs.ts";
import { REPO } from "./dataHome.ts";
import { MODULES_BESIDE_ENV, MODULES_FOLDER_ENV } from "./modules/installed.ts";
import { SDK_VERSION } from "../src/sdkVersion.ts";

const folder = mkdtempSync(join(tmpdir(), "life-archive-module-command-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const data = join(folder, "data");
mkdirSync(data);
writeFileSync(join(data, "settings.json"), JSON.stringify({ timeZone: "Asia/Tokyo" }));
const modules = join(folder, "modules");

/** A made-up module `id` with `packageJson` as its package.json and a command that says it ran, with its arguments. */
function aModule(id: string, packageJson: unknown): string {
  const at = join(modules, id);
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, "package.json"), JSON.stringify(packageJson));
  writeFileSync(join(at, "cli.ts"), `console.log(${JSON.stringify(`${id} ran:`)}, process.argv.slice(2).join(" "));\n`);
  return join(at, "package.json");
}

// Switched off (an unfinished one, and the made-up folder's settings switch on only what is added); broken (a mark no
// module says); for a later SDK, its manifest sound; and for a later SDK saying a key this life archive does not read.
aModule("meadow", { version: "0.1.0", lifeArchive: { mark: "unfinished" } });
const pond = aModule("pond", { version: "1.0.0", lifeArchive: { mark: "done" } });
const herbBed = aModule("herb-bed", { version: "1.0.0", lifeArchive: { sdk: "^9.0.0", mark: "ready" } });
const later = aModule("later-bed", { version: "2.0.0", lifeArchive: { sdk: "^9.0.0", jobs: ["water"] } });

const run = (...args: string[]) =>
  spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/moduleCommand.ts"), ...args], {
    cwd: folder,
    encoding: "utf8",
    input: "",
    timeout: 25_000,
    env: { LIFE_ARCHIVE_DATA: data, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, [MODULES_FOLDER_ENV]: modules },
  });

describe("a module's own command", () => {
  it("runs for a module merely switched off, with its own arguments", () => {
    const ran = run("meadow", "sow", "--rows", "3");
    expect(ran.stderr).toBe("");
    expect(ran.stdout).toBe("meadow ran: sow --rows 3\n");
    expect(ran.status).toBe(0);
  });

  it("is refused, and none of the module's code runs, when its package.json is broken", () => {
    const ran = run("pond", "fill");
    expect(ran.stdout).toBe("");
    expect(ran.stderr).toBe(`The module pond is refused, so its command does not run: ${pond}: its lifeArchive is not a module's: its mark is "done", not one of base, ready, unfinished (docs/modules.md's "Marks").\n`);
    expect(ran.status).toBe(1);
  });

  it("is refused, and none of the module's code runs, when this life archive's SDK is outside the range it says, whatever else it says", () => {
    for (const [id, file] of [["herb-bed", herbBed], ["later-bed", later]] as const) {
      const ran = run(id);
      expect(ran.stdout, id).toBe("");
      expect(ran.stderr, id).toBe(`The module ${id} is refused, so its command does not run: ${file} says it runs on SDK ^9.0.0, and this life archive's SDK is ${SDK_VERSION}: update the life archive.\n`);
      expect(ran.status, id).toBe(1);
    }
  });

  it("names the modules installed when asked for none, or one not installed", () => {
    const none = run();
    expect(none.stderr).toBe("Name a module: npm run module -- <id> [its arguments] (the installed modules are herb-bed, later-bed, meadow, pond).\n");
    expect(none.status).toBe(1);
    expect(run("orchard").stderr).toMatch(/^No module orchard is installed: /);
  });

  it("runs the command of a module kept beside the checkout, from its own folder, by the id its package.json names", () => {
    // Two folders of the test's own, neither named by its module's id: one with a command, one with none.
    const kept = (name: string, id: string, cli: boolean): string => {
      const at = join(folder, "kept-beside", name);
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, "package.json"), JSON.stringify({ name: `life-archive-${id}`, version: "0.1.0", lifeArchive: true }));
      if (cli) writeFileSync(join(at, "cli.ts"), `console.log(${JSON.stringify(`${id} ran:`)}, process.argv.slice(2).join(" "));\n`);
      return at;
    };
    const [thicket, fernery] = [kept("a clone of thicket", "thicket", true), kept("fernery-clone", "fernery", false)];
    // With this checkout's own modules, whichever it has: no folder is named in their place.
    const beside = (...args: string[]) =>
      spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/moduleCommand.ts"), ...args], {
        cwd: folder,
        encoding: "utf8",
        input: "",
        timeout: 25_000,
        env: { LIFE_ARCHIVE_DATA: data, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, [MODULES_BESIDE_ENV]: [thicket, fernery].join(delimiter) },
      });
    const ran = beside("thicket", "clear", "--paths", "2");
    expect(ran.stderr).toBe("");
    expect(ran.stdout).toBe("thicket ran: clear --paths 2\n");
    expect(ran.status).toBe(0);
    const none = beside("fernery");
    expect(none.stderr).toBe(`The module fernery has no command of its own (no ${join(fernery, "cli.ts")}).\n`);
    expect(none.status).toBe(1);
    // Where a folder is named in place of the checkout's modules/, these modules only: none kept beside is found.
    const only = spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/moduleCommand.ts"), "thicket"], {
      cwd: folder,
      encoding: "utf8",
      input: "",
      timeout: 25_000,
      env: { LIFE_ARCHIVE_DATA: data, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, [MODULES_FOLDER_ENV]: modules, [MODULES_BESIDE_ENV]: thicket },
    });
    expect(only.stderr).toBe("No module thicket is installed: npm run module -- <id> [its arguments] (the installed modules are herb-bed, later-bed, meadow, pond).\n");
  });

  it("says the module manager's command when given one of its words in place of a module's id, as the two are one letter apart", () => {
    for (const verb of MANAGER_VERBS) {
      const ran = run(verb, "pond", "--apply");
      expect(ran.stdout).toBe("");
      expect(ran.stderr).toBe(`"${verb}" is the module manager's, not a module's own command: npm run modules -- ${verb} pond --apply (modules, not module).\n`);
      expect(ran.status).toBe(1);
    }
  });
});
