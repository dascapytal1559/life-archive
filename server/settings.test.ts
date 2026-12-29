import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Schema } from "effect";
import { archiveFolder, archiveUrl, envSetting, namedArchiveFolder, NO_ENV_FILE, REPO } from "./dataHome.ts";
import { FIRST_PARTY_FILE, firstPartyText } from "./modules/installed.ts";
import { loadSettings, moduleSettingsOf, SETTINGS_FILE, SettingsProblem } from "./settings.ts";

let folder: string;
const load = () => loadSettings(folder, { root: folder, env: {} });
const write = (settings: unknown) => writeFile(join(folder, SETTINGS_FILE), typeof settings === "string" ? settings : JSON.stringify(settings));
/** Installs made-up modules by these ids in the folder taken for the checkout: a package.json is all loadSettings reads of one. */
const install = async (...ids: string[]) => {
  for (const id of ids) {
    await mkdir(join(folder, "modules", id), { recursive: true });
    await writeFile(join(folder, "modules", id, "package.json"), JSON.stringify({ lifeArchive: true }));
  }
};

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-settings-"));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("the settings", () => {
  it("are a stranger's defaults with no file", () => {
    const machine = Intl.DateTimeFormat().resolvedOptions();
    expect(load()).toEqual({
      timeZone: machine.timeZone,
      locale: machine.locale,
      mapLanguage: "en",
      phoneCountry: null,
      owner: { name: "Me" },
      nasBackup: { hosts: ["nas"], repository: null, folders: [] },
      siteHost: { visits: null, signedIn: null, logins: {} },
      exportBrowser: { app: null, port: 4657, doorPort: 4658 },
      iphone: { onCable: [] },
      pages: "added",
      modules: {},
      moduleSettings: {},
    });
  });

  it("take the iPhone's cable commands, each two words or more of a module command", async () => {
    await write({ iphone: { onCable: [["garden", "water"]] } });
    expect(load().iphone).toEqual({ onCable: [["garden", "water"]] });
    await write({ iphone: { onCable: [["garden"]] } });
    expect(load).toThrow();
    await write({ iphone: { onCable: [["garden", "water; rm"]] } });
    expect(load).toThrow();
  });

  it("take the site host's ssh alias, and refuse one a shell would read as more than a word", async () => {
    await write({ siteHost: { visits: "made-up-host" } });
    expect(load().siteHost).toEqual({ visits: "made-up-host", signedIn: null, logins: {} });
    await write({ siteHost: { visits: "made-up-host; rm -rf ~" } });
    expect(load).toThrow(SettingsProblem);
  });

  it("switch a module by name, every other by its ready mark (src/pages.ts)", async () => {
    await write({ modules: { garden: false } });
    expect(load().modules).toEqual({ garden: false });
    await write({ modules: { garden: "off" } });
    expect(load).toThrow(SettingsProblem);
    await write({ pages: "every" });
    expect(load).toThrow(SettingsProblem);
  });

  it("leave the section of a module the file switches to the checkouts that have it, saying so, and read it where the module is installed", async () => {
    const said: string[] = [];
    await write({ owner: { name: "Riley" }, meadow: { rows: 3 }, modules: { meadow: false } });
    const without = loadSettings(folder, { root: folder, env: {}, warn: (line) => said.push(line) });
    expect(without.owner.name).toBe("Riley");
    expect(without.moduleSettings).toEqual({});
    expect(without.modules).toEqual({ meadow: false });
    expect(said).toEqual([`${join(folder, SETTINGS_FILE)}: "meadow" is a setting of a module this checkout does not have, so it is left as written and not read here (docs/settings.md)`]);
    // With the module installed, its section is its own.
    await install("meadow");
    expect(load().moduleSettings).toEqual({ meadow: { rows: 3 } });
  });

  it("read the sections that were the core's at their modules' places", async () => {
    await install("journal", "ai-usage", "friend-map", "exercise");
    const vault = { folder: "Notes/Vault" };
    const llmSessions = { projects: ["~/Projects/sample"] };
    const maps = { regions: { "sample-city": { name: "Sampletown", bbox: [10, 50, 11, 51] } } };
    const recordingKinds = { people: ["Riley"] };
    await write({ owner: { name: "Riley" }, journal: { recordingKinds, vault }, "ai-usage": { llmSessions }, exercise: { maps } });
    expect(load().moduleSettings).toEqual({ journal: { recordingKinds, vault }, "ai-usage": { llmSessions }, exercise: { maps } });
  });

  it("refuse the Cua agent's section, which went with the Cua Space's exports (8 December 2026)", async () => {
    await install("friend-map");
    await write({ cua: { agent: "sample-exports" } });
    expect(load).toThrow(/"cua" is no setting of the core's, and no module cua is installed/);
  });

  it("refuse a key they no longer take, in the archive's own file and a file LIFE_ARCHIVE_SETTINGS names alike, saying where it goes, and never rewrite it", async () => {
    await install("journal", "friend-map", "exercise");
    const named = () => loadSettings(folder, { root: folder, env: { LIFE_ARCHIVE_SETTINGS: SETTINGS_FILE } });
    await write({ vault: { folder: "Notes" }, journal: { vault: { folder: "Vault" } } });
    expect(load).toThrow(/"vault" is the journal module's setting now: write "journal": \{"vault": \{"folder":"Notes"\}\} instead/);
    await write({ maps: { regions: {} } });
    expect(load).toThrow(/"maps" is the exercise module's setting now: write "exercise": \{"maps": \{"regions":\{\}\}\} instead/);
    expect(named).toThrow(/"maps" is the exercise module's setting now/);
    expect(JSON.parse(await readFile(join(folder, SETTINGS_FILE), "utf8"))).toEqual({ maps: { regions: {} } });
    // The export browser's is the core's, refused where friend map kept it.
    await write({ "friend-map": { exports: { browser: { port: 4999 } } } });
    expect(load).toThrow(/"friend-map": \{"exports": \{"browser"\}\} is the core's setting: write "exportBrowser": \{"port":4999\} at the top level instead/);
  });

  it("take the export browser's app and port, and refuse a port no browser could listen on", async () => {
    await write({ exportBrowser: { app: "/made-up/Chrome Beta.app" } });
    expect(load().exportBrowser).toEqual({ app: "/made-up/Chrome Beta.app", port: 4657, doorPort: 4658 });
    await write({ exportBrowser: { port: 80 } });
    expect(load).toThrow(SettingsProblem);
  });

  it("leave a section of a module the core's old sections went into to the checkouts that have the module, and still stop at a core key misspelt", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await write({ owner: { name: "Riley" }, journal: { vault: { folder: "Notes" } }, exercise: { maps: { regions: {} } } });
      const without = load();
      expect(without.owner.name).toBe("Riley");
      expect(without.moduleSettings).toEqual({});
      expect(said).toHaveBeenCalledWith(expect.stringContaining(`"journal", "exercise" are settings of a module this checkout does not have, so they are left as written and not read here`));
      await write({ journal: { vault: { folder: "Notes" } }, vaults: { folder: "Notes" } });
      expect(load).toThrow(/"vaults" is no setting of the core's, and no module vaults is installed/);
    } finally {
      said.mockRestore();
    }
  });

  it("refuse `aspects`, the pages' old switches, as any key that names no setting and no module, and a key misspelt beside a module's section let by", async () => {
    await write({ aspects: { garden: true } });
    expect(load).toThrow(/"aspects" is no setting of the core's, and no module aspects is installed \(none is installed\)/);
    await write({ meadow: { rows: 3 }, modules: { meadow: true }, timezone: "Asia/Tokyo" });
    expect(() => loadSettings(folder, { root: folder, env: {}, warn: () => {} })).toThrow(/"timezone" is no setting of the core's/);
  });

  it("take what the file names, and a default for each key it does not", async () => {
    await write({ timeZone: "Asia/Tokyo", owner: { name: "Riley" } });
    const settings = load();
    expect(settings.timeZone).toBe("Asia/Tokyo");
    expect(settings.owner.name).toBe("Riley");
    expect(settings.nasBackup.hosts).toEqual(["nas"]);
  });

  it("take a key naming an installed module as that module's own, for it to read as strictly", async () => {
    // A made-up module installed in the folder taken for the checkout.
    await mkdir(join(folder, "modules", "garden"), { recursive: true });
    await writeFile(join(folder, "modules", "garden", "package.json"), JSON.stringify({ lifeArchive: true }));
    await write({ owner: { name: "Riley" }, garden: { plots: ["north"] } });
    const settings = load();
    expect(settings.moduleSettings).toEqual({ garden: { plots: ["north"] } });
    expect("garden" in settings).toBe(false);
    const Garden = Schema.Struct({ plots: Schema.Array(Schema.String) });
    expect(moduleSettingsOf("garden", Garden, settings)).toEqual({ plots: ["north"] });
    // Its section left out is {}, so a schema with defaults reads its defaults, and one without says what is missing.
    expect(() => moduleSettingsOf("garden", Garden, { ...settings, moduleSettings: {} })).toThrow(/the settings' "garden"/);
    // A key its schema does not know is refused, as the core's are.
    await write({ garden: { plots: ["north"], plotz: [] } });
    expect(() => moduleSettingsOf("garden", Garden, load())).toThrow(SettingsProblem);
    // A key naming neither a setting nor an installed module stops it, naming the key.
    await write({ gardne: { plots: [] } });
    expect(load).toThrow(/"gardne" is no setting of the core's, and no module gardne is installed \(the installed modules are garden\)/);
  });

  it("stop at a file that cannot be used, rather than run on defaults its owner did not choose", async () => {
    for (const wrong of ["{", { timezone: "Asia/Tokyo" }, { owner: { nickname: "Riley" } }, { timeZone: "Mars/Olympus" }, { locale: "not a locale" }, { phoneCountry: "+61" }, { nasBackup: { hosts: "nas" } }]) {
      await write(wrong);
      expect(load, JSON.stringify(wrong)).toThrow(SettingsProblem);
    }
  });

  it("name the key that no setting has", async () => {
    await write({ timezone: "Asia/Tokyo" });
    expect(load).toThrow(/timezone/);
  });

  it("are read from LIFE_ARCHIVE_SETTINGS when it names a file, which must be there", async () => {
    await writeFile(join(folder, "other.json"), JSON.stringify({ owner: { name: "Riley" } }));
    await write({ owner: { name: "Ignored" } });
    expect(loadSettings(folder, { root: folder, env: { LIFE_ARCHIVE_SETTINGS: "other.json" } }).owner.name).toBe("Riley");
    expect(() => loadSettings(folder, { root: folder, env: { LIFE_ARCHIVE_SETTINGS: "missing.json" } })).toThrow(SettingsProblem);
  });

  it("are each a row of docs/settings.md's table, and testing-data/settings.json is a sound file", async () => {
    const doc = await readFile(join(REPO, "docs", "settings.md"), "utf8");
    const paths = (group: object, prefix = ""): string[] =>
      Object.entries(group).flatMap(([key, value]) => (value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0 ? paths(value, `${prefix}${key}.`) : [`${prefix}${key}`]));
    // A module's own settings are its README's, not this table's (the sections that were the core's have a table of their own, below it).
    const { moduleSettings: _modules, ...core } = load();
    const start = doc.indexOf("\n## settings.json\n");
    const table = doc.slice(start, doc.indexOf("\n## ", start + 1));
    expect([...table.matchAll(/^\| `([^`]+)` \|/gm)].map(([, key]) => key).sort()).toEqual(paths(core).sort());
    expect(loadSettings(folder, { root: REPO, env: { LIFE_ARCHIVE_SETTINGS: "testing-data/settings.json" } }).phoneCountry).toBe("61");
  });
});

describe("a section of a module this checkout does not have, by the archive's own folder", () => {
  // The checkout is a folder of its own here, with no module, so a folder under the archive's modules/ is the archive's
  // data alone and never a module installed.
  const said: string[] = [];
  const elsewhere = (options: { env?: NodeJS.ProcessEnv } = {}) => loadSettings(folder, { root: join(folder, "checkout"), env: options.env ?? {}, warn: (line) => said.push(line) });
  beforeEach(() => {
    said.length = 0;
  });

  it("is let by, saying so, when the archive's folder holds that module's data", async () => {
    await mkdir(join(folder, "modules", "meadow"), { recursive: true });
    await write({ owner: { name: "Riley" }, meadow: { rows: 3 } });
    const settings = elsewhere();
    expect(settings.owner.name).toBe("Riley");
    expect(settings.moduleSettings).toEqual({});
    expect(said).toEqual([`${join(folder, SETTINGS_FILE)}: "meadow" is a setting of a module this checkout does not have, so it is left as written and not read here (docs/settings.md)`]);
    // So it is in a file LIFE_ARCHIVE_SETTINGS names, while there is an archive's folder to hold the data.
    expect(elsewhere({ env: { LIFE_ARCHIVE_SETTINGS: join(folder, SETTINGS_FILE) } }).moduleSettings).toEqual({});
  });

  it("is refused, naming the key, when the archive's folder holds none of its data and `modules` does not switch it", async () => {
    await write({ meadow: { rows: 3 } });
    expect(elsewhere).toThrow(/"meadow" is no setting of the core's, and no module meadow is installed \(none is installed\)/);
    // A file of that name is no module's data.
    await mkdir(join(folder, "modules"), { recursive: true });
    await writeFile(join(folder, "modules", "meadow"), "");
    expect(elsewhere).toThrow(/"meadow" is no setting of the core's/);
    // With no archive's folder (the file LIFE_ARCHIVE_SETTINGS names alone) there is no folder to hold it.
    await rm(join(folder, "modules", "meadow"));
    await mkdir(join(folder, "modules", "meadow"));
    expect(() => loadSettings(null, { root: join(folder, "checkout"), env: { LIFE_ARCHIVE_SETTINGS: join(folder, SETTINGS_FILE) } })).toThrow(/"meadow" is no setting of the core's/);
    expect(said).toEqual([]);
  });

  // The ask: a section that outlived its module's data, deleted by hand, stopped every entry point, the module manager's
  // purge among them, with words that did not say it was a departed module's or how to clear it.
  it("is refused, saying how to clear it, when the checkout's history shows its module left", async () => {
    const checkout = join(folder, "checkout");
    await mkdir(join(checkout, "modules", "kelp"), { recursive: true });
    const git = (...args: string[]) => {
      const run = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=made-up", "-c", "user.email=made-up@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: checkout, encoding: "utf8" });
      expect(run.status, run.stderr).toBe(0);
      return run.stdout.trim();
    };
    git("init", "-q");
    // meadow came and went with the list alone, as a module git never tracked does; kelp's files
    // left the repository while the list still names it, as a module's do when it moves to a repository of its own.
    await writeFile(join(checkout, FIRST_PARTY_FILE), firstPartyText(["kelp", "meadow"]));
    await writeFile(join(checkout, "modules", "kelp", "package.json"), JSON.stringify({ lifeArchive: true }));
    git("add", "-A");
    git("commit", "-q", "-m", "meadow and kelp join");
    await writeFile(join(checkout, FIRST_PARTY_FILE), firstPartyText(["kelp"]));
    git("rm", "-q", "modules/kelp/package.json");
    git("commit", "-q", "-a", "-m", "meadow leaves, and kelp moves out");
    const [commit, day] = git("log", "-1", "--format=%h%x00%cs", "--abbrev=8").split("\0");
    await write({ meadow: { rows: 3 } });
    const file = join(folder, SETTINGS_FILE);
    expect(elsewhere).toThrow(`${file} is not what docs/settings.md describes: "meadow" is the settings section of a module that left: meadow left this repository with commit ${commit} on ${day} (meadow leaves, and kelp moves out). The archive keeps no data of it, so nothing reads the section. Take "meadow" out of ${file}, keeping its words elsewhere if they may be wanted again.`);
    // A module the list names is only not fetched here, and a key the history never held is a misspelt one.
    for (const key of ["kelp", "meadw"]) {
      await write({ [key]: {} });
      expect(elsewhere).toThrow(`"${key}" is no setting of the core's, and no module ${key} is installed (none is installed)`);
    }
  });

  it("is refused for a key that is no module's id, though a folder of that name is there", async () => {
    await mkdir(join(folder, "modules", "meadow_bed"), { recursive: true });
    await write({ meadow_bed: { rows: 3 } });
    expect(elsewhere).toThrow(/"meadow_bed" is no setting of the core's, and no module meadow_bed is installed/);
  });
});

describe("the settings, with no archive's folder named", () => {
  it("are the file LIFE_ARCHIVE_SETTINGS names, else the defaults", async () => {
    await writeFile(join(folder, "other.json"), JSON.stringify({ owner: { name: "Riley" } }));
    expect(loadSettings(null, { root: folder, env: {} })).toEqual(load());
    expect(loadSettings(null, { root: folder, env: { LIFE_ARCHIVE_SETTINGS: "other.json" } }).owner.name).toBe("Riley");
    expect(() => loadSettings(null, { root: folder, env: { LIFE_ARCHIVE_SETTINGS: "missing.json" } })).toThrow(SettingsProblem);
  });

  it("are what a process reads (settings()), which needs no folder for them and makes none", async () => {
    await writeFile(join(folder, "other.json"), JSON.stringify({ owner: { name: "Riley" } }));
    // A process of its own, as settings() reads once: nothing named, a made-up home, and .env.local not read at all (the
    // checkout running the tests may name the archive's folder there).
    const ownerOf = (env: NodeJS.ProcessEnv) =>
      spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", `import { settings } from ${JSON.stringify(pathToFileURL(join(REPO, "server", "settings.ts")).href)}; console.log(settings().owner.name);`], {
        cwd: folder,
        encoding: "utf8",
        timeout: 25_000,
        env: { PATH: "", HOME: folder, [NO_ENV_FILE]: "1", ...env },
      });
    const named = ownerOf({ LIFE_ARCHIVE_SETTINGS: join(folder, "other.json") });
    expect([named.stdout, named.stderr, named.status]).toEqual(["Riley\n", "", 0]);
    const defaults = ownerOf({});
    expect([defaults.stdout, defaults.stderr, defaults.status]).toEqual(["Me\n", "", 0]);
    expect(await readdir(folder)).toEqual(["other.json"]);
  });
});

describe(".env.example", () => {
  it("is, its lines uncommented, a .env.local that names the archive's folder in its usual place and changes nothing else", async () => {
    const example = await readFile(join(REPO, ".env.example"), "utf8");
    const before = { url: archiveUrl({ root: folder, env: {} }) };
    expect(namedArchiveFolder({ root: folder, env: {} })).toBeNull();
    await writeFile(join(folder, ".env.local"), example);
    expect(namedArchiveFolder({ root: folder, env: {} })).toBeNull();
    await writeFile(join(folder, ".env.local"), example.split("\n").map((line) => line.replace(/^# ([A-Z_]+=)/, "$1")).join("\n"));
    expect({ url: archiveUrl({ root: folder, env: {} }) }).toEqual(before);
    expect(archiveFolder({ root: folder, env: {} })).toBe(join(homedir(), "life-archive-data"));
    expect(envSetting("POLAR_LOGIN_PORT", { root: folder, env: {} })).toBe("4655");
  });
});
