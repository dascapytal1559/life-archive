import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE_ALONE_KEY, CORE_FILE, MARKED_DOWN_KEY, openCore, READY_MARKS_KEY } from "./archive/coreDb.ts";
import { NO_ENV_FILE, REPO } from "./dataHome.ts";
import { upgradePages } from "./pagesUpgrade.ts";
import { loadSettings, SETTINGS_FILE } from "./settings.ts";
import { TIME_ZONE } from "../src/time.ts";

/** Made-up modules whose marks went down, standing in for MARKED_DOWN's. */
const MARKED_DOWN_HERE = ["garden", "orchard"];

let folder: string;
let file: string;
const pages = () => loadSettings(folder, { root: folder, env: {} }).pages;
const written = async () => JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;

/** A core.sqlite as older code left it: whole, but without the marks of the changes it did not know (both, by default: the code before the ready marks). */
function olderCore(keys: readonly string[] = [READY_MARKS_KEY, BASE_ALONE_KEY]): void {
  openCore(join(folder, CORE_FILE)).close();
  const db = new DatabaseSync(join(folder, CORE_FILE));
  for (const key of keys) db.prepare("DELETE FROM meta WHERE key = ?").run(key);
  db.close();
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-ready-pages-"));
  file = join(folder, SETTINGS_FILE);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(folder, { recursive: true, force: true });
});

describe("the upgrades of what is on by default", () => {
  it("leaves a fresh install on the base alone, with no settings.json written, before and after its core is made", () => {
    expect(upgradePages(folder, file)).toBe(false);
    openCore(join(folder, CORE_FILE)).close();
    expect(upgradePages(folder, file)).toBe(false);
    expect(existsSync(file)).toBe(false);
    expect(pages()).toBe("added");
  });

  it("turns every page on for an archive made before them, keeping the rest of its settings, once", async () => {
    olderCore();
    await writeFile(file, JSON.stringify({ timeZone: "Australia/Melbourne", owner: { name: "Riley" } }));
    expect(upgradePages(folder, file)).toBe(true);
    expect(await written()).toEqual({ timeZone: "Australia/Melbourne", owner: { name: "Riley" }, pages: "all" });
    expect(pages()).toBe("all");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('"pages": "all" written'));

    // Its core is marked the next time it is opened; the owner may then take the key out and keep the base alone.
    openCore(join(folder, CORE_FILE)).close();
    await writeFile(file, JSON.stringify({ timeZone: "Australia/Melbourne" }));
    expect(upgradePages(folder, file)).toBe(false);
    expect(pages()).toBe("added");
  });

  it("keeps every ready page on for an archive made after the ready marks but before nothing was on by default, once", async () => {
    olderCore([BASE_ALONE_KEY]);
    await writeFile(file, JSON.stringify({ timeZone: "Australia/Melbourne", modules: { garden: false } }));
    expect(upgradePages(folder, file)).toBe(true);
    // A module it had switched off by name stays off: its switch wins over `pages`.
    expect(await written()).toEqual({ timeZone: "Australia/Melbourne", modules: { garden: false }, pages: "ready" });
    expect(pages()).toBe("ready");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('"pages": "ready" written'));

    openCore(join(folder, CORE_FILE)).close();
    await writeFile(file, "{}");
    expect(upgradePages(folder, file)).toBe(false);
    expect(pages()).toBe("added");
  });

  it("switches on by name, once, the modules whose mark went down in an archive on every ready page that had them on", async () => {
    olderCore([MARKED_DOWN_KEY]);
    await writeFile(file, JSON.stringify({ pages: "ready", modules: { orchard: false } }));
    expect(upgradePages(folder, file, MARKED_DOWN_HERE)).toBe(true);
    // One it switched off by name stays off; the other, on by `pages` before its mark went down, is on by name now.
    expect(await written()).toEqual({ pages: "ready", modules: { orchard: false, garden: true } });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('"garden": true written under "modules"'));
    // Its core is marked the next time it is opened; the owner may then take the switch out.
    openCore(join(folder, CORE_FILE)).close();
    await writeFile(file, JSON.stringify({ pages: "ready" }));
    expect(upgradePages(folder, file, MARKED_DOWN_HERE)).toBe(false);
  });

  it("gives an archive made before nothing was on by default and before the marks went down both, at once", async () => {
    olderCore([BASE_ALONE_KEY, MARKED_DOWN_KEY]);
    expect(upgradePages(folder, file, MARKED_DOWN_HERE)).toBe(true);
    expect(await written()).toEqual({ pages: "ready", modules: { garden: true, orchard: true } });
  });

  it("switches none on in an archive that was not on every ready page: they were off there, or on with every page", async () => {
    for (const pages of ["added", "all"]) {
      olderCore([MARKED_DOWN_KEY]);
      await writeFile(file, JSON.stringify({ pages }));
      expect(upgradePages(folder, file, MARKED_DOWN_HERE), pages).toBe(false);
      expect(await written()).toEqual({ pages });
    }
  });

  it("is run by settings() on the archive's own settings.json, before its core is marked, whichever file the process reads", async () => {
    olderCore();
    const other = join(folder, "other.json");
    await writeFile(other, "{}");
    // As the server does: its settings read, then its core opened, which marks it.
    const pagesSeen = (env: Record<string, string> = {}) => {
      const script = [
        `import { settings } from ${JSON.stringify(join(REPO, "server", "settings.ts"))};`,
        `import { openCore } from ${JSON.stringify(join(REPO, "server", "archive", "coreDb.ts"))};`,
        `const { pages } = settings();`,
        `openCore(${JSON.stringify(join(folder, CORE_FILE))}).close();`,
        `console.log(pages);`,
      ].join("\n");
      const ran = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], {
        encoding: "utf8",
        // The settings here name no zone, so the process takes the machine's: it is told the one the core was made in, or it refuses the core.
        env: { LIFE_ARCHIVE_DATA: folder, [NO_ENV_FILE]: "1", HOME: folder, PATH: "", TZ: TIME_ZONE, ...env },
      });
      expect(ran.status, ran.stderr).toBe(0);
      return ran.stdout.trim();
    };
    // A command run once with another file reads that file, left as it is, and the archive's own keeps what it had.
    expect(pagesSeen({ LIFE_ARCHIVE_SETTINGS: other })).toBe("added");
    expect(await readFile(other, "utf8")).toBe("{}");
    expect(await written()).toEqual({ pages: "all" });
    // Marked now: the upgrade is had once, and the archive's own settings.json still has every page on.
    expect(pagesSeen()).toBe("all");
    await writeFile(file, "{}");
    expect(pagesSeen()).toBe("added");
  });

  it("writes settings.json whole, through a link to it, which stays a link", async () => {
    olderCore();
    const real = join(folder, "kept.json");
    await writeFile(real, JSON.stringify({ owner: { name: "Riley" } }));
    await symlink(real, file);
    expect(upgradePages(folder, file)).toBe(true);
    expect((await lstat(file)).isSymbolicLink()).toBe(true);
    expect(JSON.parse(await readFile(real, "utf8"))).toEqual({ owner: { name: "Riley" }, pages: "all" });
    expect((await readdir(folder)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("never makes a file LIFE_ARCHIVE_SETTINGS names that is not there, which settings() refuses", () => {
    olderCore();
    const missing = join(folder, "missing.json");
    const script = `import { settings } from ${JSON.stringify(join(REPO, "server", "settings.ts"))}; settings();`;
    const ran = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], {
      encoding: "utf8",
      env: { LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_SETTINGS: missing, [NO_ENV_FILE]: "1", HOME: folder, PATH: "" },
    });
    expect(ran.status).not.toBe(0);
    expect(ran.stderr).toContain("could not be read");
    expect(existsSync(missing)).toBe(false);
  });

  it("never overrides a `pages` the owner chose, nor touches a file loadSettings will refuse", async () => {
    olderCore();
    await writeFile(file, JSON.stringify({ pages: "ready" }));
    expect(upgradePages(folder, file)).toBe(false);
    expect(pages()).toBe("ready");
    for (const text of ["not json", "[]", "null"]) {
      await writeFile(file, text);
      expect(upgradePages(folder, file)).toBe(false);
      expect(await readFile(file, "utf8")).toBe(text);
    }
  });
});
