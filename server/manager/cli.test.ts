// The module manager's command (cli.ts), run as a process on a made-up archive's folder and a modules folder of
// its own, holding a made-up module of the owner's own (written against this checkout's SDK, as one under modules/
// is) and one written for an SDK that does not exist yet: what `list` and `check` print and how they exit, with no
// PATH, so neither can reach anything but this checkout; `on` and `off`, which write the one switch; and `core-only`,
// which says, asks for and ends a start without modules (coreOnly.ts's marker), which `list` says first. And that it
// says the other command of nearly its name, a module's own (`npm run module -- <id>`, server/moduleCommand.ts), when
// it is given a module's id in place of what to do, and does every word that command sends here (verbs.ts).

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MANAGER_VERBS } from "./verbs.ts";
import { SDK_MAJOR, SDK_VERSION } from "../../src/sdkVersion.ts";
import { REPO } from "../dataHome.ts";
import { MODULES_FOLDER_ENV } from "../modules/installed.ts";

// Some tests start the command as its own process several times over, and those startups add up past the default 30 s
// on a loaded shared machine with nothing wrong: the limit here is for a command that hangs.
vi.setConfig({ testTimeout: 180_000 });

const root = mkdtempSync(join(tmpdir(), "life-archive-module-command-"));
const modules = join(root, "modules");
/** The owner's own module: no mark, no range, a module.ts that compiles against this core. */
const OWN = "pond";
/** A ready module that says it runs on this SDK: off until switched on. */
const READY = "moss";
/** A module written for the next SDK, which this life archive is not. */
const LATER = "herb-bed";
const laterRange = `^${SDK_MAJOR + 1}.0.0`;

/** A made-up archive's folder under the test's own, with these settings. */
function archive(name: string, settings: object = {}): string {
  const folder = join(root, name);
  mkdirSync(folder);
  writeFileSync(join(folder, "settings.json"), JSON.stringify(settings));
  return folder;
}

/** The command, run on the archive in `folder` with the test's modules folder (from the test's own folder, for one that is not there). */
const run = (folder: string, ...args: string[]): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/manager/cli.ts"), ...args], {
    cwd: existsSync(folder) ? folder : root,
    encoding: "utf8",
    input: "",
    timeout: 60_000,
    env: { LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", LIFE_ARCHIVE_NO_ENV_FILE: "1", PATH: "", HOME: folder, [MODULES_FOLDER_ENV]: modules },
  });

beforeAll(() => {
  mkdirSync(join(modules, OWN), { recursive: true });
  writeFileSync(join(modules, OWN, "package.json"), JSON.stringify({ name: "life-archive-pond", private: true, lifeArchive: true }));
  writeFileSync(join(modules, OWN, "module.ts"), `import { defineModule } from ${JSON.stringify(join(REPO, "sdk/server.ts"))};\nexport default defineModule({ id: "pond" });\n`);
  mkdirSync(join(modules, READY));
  writeFileSync(join(modules, READY, "package.json"), JSON.stringify({ name: "life-archive-moss", private: true, version: "1.0.0", lifeArchive: { sdk: `^${SDK_VERSION}`, mark: "ready", name: "Moss", tracks: "What grows on the north side." } }));
  writeFileSync(join(modules, READY, "module.ts"), `import { defineModule } from ${JSON.stringify(join(REPO, "sdk/server.ts"))};\nexport default defineModule({ id: "moss" });\n`);
  mkdirSync(join(modules, LATER));
  writeFileSync(join(modules, LATER, "package.json"), JSON.stringify({ name: "life-archive-herb-bed", private: true, version: "2.0.0", lifeArchive: { sdk: laterRange, mark: "ready", name: "Herb bed", tracks: "What they grew to cook with." } }));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("npm run modules -- list", () => {
  it("lists what is in the checkout with whether it is on in this archive, and tells one that is off it would not run here", () => {
    const ran = run(archive("fresh"), "list");
    expect(ran.stderr).toBe("");
    expect(ran.status).toBe(0);
    expect(ran.stdout).toMatch(new RegExp(`^Your own modules:\\n {2}on +${OWN} +a private module`, "m"));
    expect(ran.stdout).toMatch(new RegExp(`^ {2}off +${LATER} +2\\.0\\.0 +Herb bed: What they grew to cook with\\. \\(it would not run here: .*update the life archive\\)$`, "m"));
    expect(ran.stdout).toContain(`This life archive's SDK is ${SDK_VERSION}`);
  });

  it("lists one that is on and outside its range as broken, and is the same as data with --json", () => {
    const folder = archive("on", { modules: { [LATER]: true } });
    expect(run(folder, "list").stdout).toMatch(new RegExp(`^Broken, so off:\\n {2}broken +${LATER} +2\\.0\\.0 +.*says it runs on SDK \\${laterRange}`, "m"));
    const data = JSON.parse(run(folder, "list", "--json").stdout) as { sdk: string; modules: Array<{ id: string; state: string; version?: string }> };
    expect(data.sdk).toBe(SDK_VERSION);
    expect(data.modules.map((p) => [p.id, p.state])).toEqual([[LATER, "broken"], [READY, "off"], [OWN, "on"]]);
  });
});

describe("npm run modules -- check", () => {
  it("passes the module named when it says it runs here and compiles, running none of its code", () => {
    const ran = run(archive("check-one"), "check", OWN);
    expect(ran.stdout).toMatch(new RegExp(`^${OWN}\\n {2}says it runs here {2}yes: it says no range .*\\n {2}compiles here {6}yes: in \\d`, "m"));
    expect(ran.stdout).toContain("Every module checked would run on this life archive (1).");
    expect(ran.status).toBe(0);
  }, 60_000);

  it("checks every module here when none is named, switched on or not, and exits 1 when one fails a gate", () => {
    const ran = run(archive("check-all"), "check");
    expect(ran.stdout).toMatch(new RegExp(`^${LATER} 2\\.0\\.0\\n {2}says it runs here {2}no: .*says it runs on SDK \\${laterRange}, and this life archive's SDK is ${SDK_VERSION.replaceAll(".", "\\.")}: update the life archive\\n {2}compiles here {6}not tried$`, "m"));
    expect(ran.stdout).toContain(`1 of the 3 checked would not run on this life archive: ${LATER}.`);
    expect(ran.status).toBe(1);
  }, 60_000);

  it("refuses a name that is no module here, saying which are", () => {
    const ran = run(archive("check-none"), "check", "orchard");
    expect(ran.stderr).toContain(`No module orchard is installed here (the modules here are ${LATER}, ${READY}, ${OWN}).`);
    expect(ran.status).toBe(1);
  });
});

describe("npm run modules -- on and off", () => {
  const settingsOf = (folder: string) => JSON.parse(readFileSync(join(folder, "settings.json"), "utf8")) as Record<string, unknown>;

  it("write the module's one switch into the archive's settings and say to restart, and write nothing where it is so already", () => {
    const folder = archive("switch", { owner: { name: "Riley" } });
    const on = run(folder, "on", READY);
    expect(on.stderr).toBe("");
    expect(on.stdout).toBe(`Moss (moss) is switched on. (${join(folder, "settings.json")})\nRestart the archive's server for it to take effect: it reads its settings as it starts.\n`);
    expect(on.status).toBe(0);
    expect(settingsOf(folder)).toEqual({ owner: { name: "Riley" }, modules: { moss: true } });
    expect(run(folder, "list").stdout).toMatch(/^ {2}on +moss /m);
    const again = run(folder, "on", READY);
    expect(again.stdout).toBe("Moss (moss) is switched on already.\n");
    expect(again.status).toBe(0);
    const off = run(folder, "off", READY);
    expect(off.stdout).toContain("Moss (moss) is switched off.");
    expect(settingsOf(folder)).toEqual({ owner: { name: "Riley" }, modules: { moss: false } });
    // The owner's own module is on by being there: nothing to write.
    expect(run(folder, "on", OWN).stdout).toBe("pond (pond) is on already, with no switch of its own.\n");
    expect(settingsOf(folder)).toEqual({ owner: { name: "Riley" }, modules: { moss: false } });
  });

  it("refuse to switch on one that would not run here, and an id that is no module here, writing nothing", () => {
    const folder = archive("switch-refused");
    const later = run(folder, "on", LATER);
    expect(later.stderr).toMatch(new RegExp(`^Herb bed \\(${LATER}\\) cannot be switched on, as it would not run here: .*update the life archive\\.$`, "m"));
    expect(later.status).toBe(1);
    const none = run(folder, "off", "orchard");
    expect(none.stderr).toContain("No module orchard is in this checkout");
    expect(none.status).toBe(1);
    expect(settingsOf(folder)).toEqual({});
    expect(run(folder, "on").stderr).toContain("on takes one module's id.");
  });
});

describe("npm run modules -- core-only", () => {
  it("says whether the next start is without modules, asks for one with why, says it first in the list, and ends it", () => {
    const folder = archive("core-only", { owner: { name: "Riley" } });
    const marker = join(folder, "core-only.json");
    const before = run(folder, "core-only");
    expect(before.stdout).toBe(`The archive's server starts with its modules (there is no ${marker}). npm run modules -- core-only on [--why "<words>"] starts it without any, when a module stops it from starting.\n`);
    expect(before.status).toBe(0);

    const on = run(folder, "core-only", "on", "--why", "the shed ends the server as it starts");
    expect(on.stderr).toBe("");
    expect(on.status).toBe(0);
    expect(on.stdout).toMatch(/^The archive's server will start without modules \(.*core-only\.json written\): .*Restart the archive's server for it to take effect/);
    const note = JSON.parse(readFileSync(marker, "utf8")) as { since: string; why: string };
    expect(note.why).toBe("the shed ends the server as it starts");
    expect(Number.isNaN(Date.parse(note.since))).toBe(false);
    // Nothing else of the archive's is written: the settings as they were.
    expect(JSON.parse(readFileSync(join(folder, "settings.json"), "utf8"))).toEqual({ owner: { name: "Riley" } });

    expect(run(folder, "core-only").stdout).toBe(`The archive's server starts without modules (${marker}), since ${note.since}, because: ${note.why}: it loads none of them, lists each one switched on as not loaded (one switched off stays off), and writes nothing as it starts. npm run modules -- core-only off ends this; then restart the server.\n`);
    expect(run(folder, "core-only", "on").stdout).toContain("starts without modules already");
    const list = run(folder, "list");
    expect(list.stdout.split("\n")[0]).toBe(`The archive's server starts without modules (${marker}), since ${note.since}, because: ${note.why}: whatever is on below is not loaded until npm run modules -- core-only off and a restart.`);
    expect(list.stdout).toMatch(/^Your own modules:$/m);
    expect((JSON.parse(run(folder, "list", "--json").stdout) as { coreOnly: unknown }).coreOnly).toEqual({ ...note, problem: null });

    const off = run(folder, "core-only", "off");
    expect(off.stdout).toBe(`The archive's server will start with its modules again (${marker} removed). Restart the archive's server for it to take effect: it reads this as it starts.\n`);
    expect(existsSync(marker)).toBe(false);
    expect(run(folder, "core-only", "off").stdout).toContain("starts with its modules already");
    expect(run(folder, "list").stdout).toMatch(/^The base, on in every archive/);
    expect((JSON.parse(run(folder, "list", "--json").stdout) as { coreOnly: unknown }).coreOnly).toBeNull();
  });

  it("refuses an archive's folder that is not there, making none, and words it does not take", () => {
    const missing = join(root, "moved-away");
    for (const args of [["core-only"], ["core-only", "on"], ["core-only", "off"]]) {
      const ran = run(missing, ...args);
      expect(ran.stderr).toContain(`${missing}, the archive's folder, is not there`);
      expect(ran.stdout).toBe("");
      expect(ran.status).toBe(1);
    }
    expect(existsSync(missing)).toBe(false);
    const folder = archive("core-only-words");
    for (const [args, words] of [[["core-only", "maybe"], "core-only takes on or off, not maybe."], [["core-only", "off", "--why", "x"], "core-only off takes no --why."], [["core-only", "on", "--why"], "--why needs the words."], [["core-only", "on", "--soon"], "core-only on takes no --soon."]] as const) {
      const ran = run(folder, ...args);
      expect(ran.stderr).toContain(`${words}\nnpm run modules -- list`);
      expect(ran.status).toBe(1);
    }
    expect(existsSync(join(folder, "core-only.json"))).toBe(false);
  });
});

describe("npm run modules", () => {
  it("says how it is used when told nothing, or something it does not do", () => {
    const folder = archive("usage");
    for (const [args, words] of [[[], "Say what to do."], [["install"], 'There is no "install".'], [["list", "--all"], "list takes no --all."]] as const) {
      const ran = run(folder, ...args);
      expect(ran.stderr).toContain(`${words}\nnpm run modules -- list [--json] | check [<id> ...] | on <id> | off <id>`);
      expect(ran.stdout).toBe("");
      expect(ran.status).toBe(1);
    }
  });

  it("says a module's own command when given a module's id in place of what to do, as the two are one letter apart", () => {
    const ran = run(archive("a-modules-own"), OWN, "stock", "--fish", "3");
    expect(ran.stderr).toContain(`${OWN} is a module, not something the module manager does: its own command is npm run module -- ${OWN} stock --fish 3 (module, not modules).\nnpm run modules -- list`);
    expect(ran.stdout).toBe("");
    expect(ran.status).toBe(1);
  });

  it("does each of the words the other command sends here (verbs.ts), and says each in how it is used", () => {
    const folder = archive("verbs");
    // How it is used, which a run with no word says: one run, for every word.
    const usage = run(folder).stderr;
    for (const verb of MANAGER_VERBS) {
      const ran = run(folder, verb);
      expect(`${ran.stdout}${ran.stderr}`).not.toContain(`There is no "${verb}"`);
      expect(usage).toMatch(new RegExp(`[ |]${verb}[ \\n]`));
    }
  });
});
