// The module manager's hold on the archive's files (archiveFiles.ts), in temporary folders taken for an archive's: its
// lock held, refused, taken over and let go; the settings' writer, what it writes and in what layout, and what it
// refuses and in what words; and the pure changes it writes. Made-up modules (pond, herb-bed, lily).

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ENV_FILE } from "../dataHome.ts";
import { changeSettings, MANAGER_LOCK_FILE, withManagerLock, withSwitch } from "./archiveFiles.ts";

let folder: string;
const lock = () => join(folder, MANAGER_LOCK_FILE);
const settingsFile = () => join(folder, "settings.json");
const text = () => readFileSync(settingsFile(), "utf8");

/** A process that has ended: its id names no running process. */
const deadPid = (): number => spawnSync(process.execPath, ["-e", ""]).pid!;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "archive-files-"));
  // The archive's own file, whatever the tests' made-up settings (vitest.config.ts) or a checkout's .env.local name.
  vi.stubEnv("LIFE_ARCHIVE_SETTINGS", undefined);
  vi.stubEnv(NO_ENV_FILE, "1");
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe("the manager's lock", () => {
  it("is held while the work runs, naming this process and since when, and let go after, with the work's answer", () => {
    const answer = withManagerLock(folder, () => {
      const [pid, since] = readFileSync(lock(), "utf8").split("\n");
      expect(Number(pid)).toBe(process.pid);
      expect(Number.isNaN(Date.parse(since!))).toBe(false);
      return "done";
    });
    expect(answer).toBe("done");
    expect(existsSync(lock())).toBe(false);
  });

  it("is let go when the work throws, and the work's error is what is thrown", () => {
    expect(() =>
      withManagerLock(folder, () => {
        throw new Error("pond would not move in");
      }),
    ).toThrow("pond would not move in");
    expect(existsSync(lock())).toBe(false);
  });

  it("refuses a second run while another process holds it, saying which and since when, and leaves its lock alone", () => {
    const held = `${process.ppid}\n2026-11-18T09:30:00.000Z\n`;
    writeFileSync(lock(), held);
    const work = vi.fn();
    expect(() => withManagerLock(folder, work)).toThrow(
      `The module manager is running on the archive in ${folder} already: process ${process.ppid} has held ${lock()} since 2026-11-18T09:30:00.000Z. Wait for it to end; if process ${process.ppid} is no module manager, remove ${lock()} and run this again.`,
    );
    expect(work).not.toHaveBeenCalled();
    expect(readFileSync(lock(), "utf8")).toBe(held);
  });

  it("refuses a run inside a run of this process, which holds it already", () => {
    withManagerLock(folder, () => {
      expect(() => withManagerLock(folder, () => "inner")).toThrow(`process ${process.pid}, this one, has held ${lock()} since `);
      // The inner refusal did not take the outer run's lock away.
      expect(existsSync(lock())).toBe(true);
    });
    expect(existsSync(lock())).toBe(false);
  });

  it("takes over a lock whose process is dead", () => {
    writeFileSync(lock(), `${deadPid()}\n2026-11-18T09:30:00.000Z\n`);
    const pid = withManagerLock(folder, () => Number(readFileSync(lock(), "utf8").split("\n")[0]));
    expect(pid).toBe(process.pid);
    expect(existsSync(lock())).toBe(false);
  });

  it("refuses a lock that names no process, saying what to do", () => {
    writeFileSync(lock(), "");
    expect(() => withManagerLock(folder, () => "never")).toThrow(
      `${lock()} is there but names no process (one may be making it this instant, or it was left half written): if no module manager runs on the archive in ${folder}, remove it and run this again.`,
    );
    expect(existsSync(lock())).toBe(true);
  });

  it("never makes the archive's folder, saying it is not there", () => {
    const missing = join(folder, "not-here");
    expect(() => withManagerLock(missing, () => "never")).toThrow(
      `${missing}, the archive's folder, is not there, so no module manager runs on it: check that LIFE_ARCHIVE_DATA (the environment, then .env.local) names the archive's folder.`,
    );
    expect(existsSync(missing)).toBe(false);
  });

  it("refuses work that gives a promise, having let go", () => {
    expect(() => withManagerLock(folder, async () => "late")).toThrow(/runs synchronous work only/);
    expect(existsSync(lock())).toBe(false);
  });
});

describe("changeSettings", () => {
  it("writes a change and reads back, in the server's layout, with the file's other keys in their order", () => {
    writeFileSync(settingsFile(), `{"owner": {"name": "Me"}, "modules": {"pond": true, "lily": false}, "pond": {"depth": 2}}`);
    expect(changeSettings(folder, (written) => withSwitch(written, "pond", false))).toBe(true);
    expect(text()).toBe(`{
  "owner": {
    "name": "Me"
  },
  "modules": {
    "pond": false,
    "lily": false
  },
  "pond": {
    "depth": 2
  }
}
`);
    expect(Object.keys(JSON.parse(text()))).toEqual(["owner", "modules", "pond"]);
  });

  it("writes nothing when nothing changes, leaving a hand-laid layout as it is", () => {
    const handLaid = `{ "modules": { "pond": true } }`;
    writeFileSync(settingsFile(), handLaid);
    expect(changeSettings(folder, (written) => withSwitch(written, "pond", true))).toBe(false);
    expect(changeSettings(folder, (written) => ({ ...written }))).toBe(false);
    expect(text()).toBe(handLaid);
  });

  it("takes no file as {}, makes none for nothing, and makes one when there is something to write", () => {
    expect(changeSettings(folder, (written) => withSwitch(written, "pond", undefined))).toBe(false);
    expect(existsSync(settingsFile())).toBe(false);
    expect(changeSettings(folder, (written) => {
      expect(written).toEqual({});
      return withSwitch(written, "herb-bed", false);
    })).toBe(true);
    expect(text()).toBe(`{\n  "modules": {\n    "herb-bed": false\n  }\n}\n`);
  });

  it("compares against the file, not the object handed out, which a change may have changed in place", () => {
    writeFileSync(settingsFile(), `{"modules": {"pond": true}}`);
    expect(changeSettings(folder, (written) => {
      (written.modules as Record<string, unknown>).pond = false;
      return written as Record<string, unknown>;
    })).toBe(true);
    expect(JSON.parse(text())).toEqual({ modules: { pond: false } });
  });

  it("refuses when the file changed on disk between the read and the write, and leaves it as the other writer made it", () => {
    writeFileSync(settingsFile(), `{"modules": {"pond": true}}`);
    const theirs = `{"modules": {"pond": true}, "owner": {"name": "Me"}}\n`;
    expect(() =>
      changeSettings(folder, (written) => {
        writeFileSync(settingsFile(), theirs);
        return withSwitch(written, "pond", false);
      }),
    ).toThrow(
      `${settingsFile()} changed on disk while this was changing it (another process wrote it: the archive's server as it starts, or a hand edit), so nothing was written: run this again.`,
    );
    expect(text()).toBe(theirs);
  });

  it("refuses a file made between the read and the write, where there was none", () => {
    const theirs = `{"owner": {"name": "Me"}}\n`;
    expect(() =>
      changeSettings(folder, (written) => {
        writeFileSync(settingsFile(), theirs);
        return withSwitch(written, "pond", false);
      }),
    ).toThrow(/changed on disk while this was changing it/);
    expect(text()).toBe(theirs);
  });

  it("refuses a file that is not JSON, naming it", () => {
    writeFileSync(settingsFile(), `{"modules": {"pond": true},}`);
    expect(() => changeSettings(folder, (written) => withSwitch(written, "pond", false))).toThrow(
      new RegExp(`^${escaped(settingsFile())} is not JSON \\(.+\\): mend it by hand, then run this again\\.$`),
    );
    expect(text()).toBe(`{"modules": {"pond": true},}`);
  });

  it("refuses a file that is not an object, naming it and what it holds", () => {
    for (const [written, kind] of [["[]", "an array"], ["null", "null"], ['"pond"', "a string"], ["3", "a number"]] as const) {
      writeFileSync(settingsFile(), written);
      expect(() => changeSettings(folder, (settings) => withSwitch(settings, "pond", false))).toThrow(
        `${settingsFile()} holds ${kind}, not an object of settings (docs/settings.md): mend it by hand, then run this again.`,
      );
      expect(text()).toBe(written);
    }
  });

  it("never writes, nor even reads, while LIFE_ARCHIVE_SETTINGS names a file", () => {
    const named = join(folder, "named.json");
    writeFileSync(named, `{"modules": {"pond": true}}`);
    vi.stubEnv("LIFE_ARCHIVE_SETTINGS", named);
    const change = vi.fn((written: Readonly<Record<string, unknown>>) => withSwitch(written, "pond", false));
    expect(() => changeSettings(folder, change)).toThrow(
      `${settingsFile()} is not changed: this process reads its settings from ${named}, which LIFE_ARCHIVE_SETTINGS names and which is never written. Run this without LIFE_ARCHIVE_SETTINGS (in the environment or .env.local) to change the archive's own settings.`,
    );
    expect(change).not.toHaveBeenCalled();
    expect(readFileSync(named, "utf8")).toBe(`{"modules": {"pond": true}}`);
    expect(existsSync(settingsFile())).toBe(false);
  });

  it("refuses an archive's folder that is not there, and makes none", () => {
    const missing = join(folder, "not-here");
    expect(() => changeSettings(missing, (written) => withSwitch(written, "pond", false))).toThrow(
      `${missing}, the archive's folder, is not there, so its settings are not changed: check that LIFE_ARCHIVE_DATA (the environment, then .env.local) names the archive's folder.`,
    );
    expect(existsSync(missing)).toBe(false);
  });

  it("leaves no temporary file behind, and writes nothing when the change throws", () => {
    writeFileSync(settingsFile(), `{"modules": {"pond": true}}`);
    expect(() =>
      changeSettings(folder, () => {
        throw new Error("pond refused");
      }),
    ).toThrow("pond refused");
    expect(changeSettings(folder, (written) => withSwitch(written, "lily", true))).toBe(true);
    expect(readdirSync(folder)).toEqual(["settings.json"]);
  });
});

/** `text` as a regular expression matching it literally. */
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("withSwitch", () => {
  const written = { owner: { name: "Me" }, modules: { lily: true, pond: true }, pond: { depth: 2 } };

  it("switches a module on or off where its switch is, the other switches and every other key as they were, in their order", () => {
    const off = withSwitch(written, "pond", false);
    expect(off).toEqual({ owner: { name: "Me" }, modules: { lily: true, pond: false }, pond: { depth: 2 } });
    expect(Object.keys(off)).toEqual(["owner", "modules", "pond"]);
    expect(Object.keys(off.modules as object)).toEqual(["lily", "pond"]);
    expect(withSwitch(off, "pond", true)).toEqual(written);
  });

  it("puts a new switch last in modules, and a new modules last in the file", () => {
    expect(Object.keys(withSwitch(written, "herb-bed", false).modules as object)).toEqual(["lily", "pond", "herb-bed"]);
    const fresh = withSwitch({ owner: { name: "Me" }, pond: { depth: 2 } }, "herb-bed", false);
    expect(fresh).toEqual({ owner: { name: "Me" }, pond: { depth: 2 }, modules: { "herb-bed": false } });
    expect(Object.keys(fresh)).toEqual(["owner", "pond", "modules"]);
  });

  it("takes a switch away with undefined, and modules with it only when that left it empty", () => {
    expect(withSwitch(written, "pond", undefined)).toEqual({ owner: { name: "Me" }, modules: { lily: true }, pond: { depth: 2 } });
    const alone = { modules: { pond: false }, owner: { name: "Me" } };
    expect(withSwitch(alone, "pond", undefined)).toEqual({ owner: { name: "Me" } });
    // A "modules": {} a person wrote stays, as does a file without the switch.
    expect(withSwitch({ modules: {}, owner: { name: "Me" } }, "pond", undefined)).toEqual({ modules: {}, owner: { name: "Me" } });
    expect(withSwitch({ owner: { name: "Me" } }, "pond", undefined)).toEqual({ owner: { name: "Me" } });
    expect(withSwitch(written, "herb-bed", undefined)).toEqual(written);
  });

  it("changes nothing in place", () => {
    const before = structuredClone(written);
    withSwitch(written, "pond", false);
    withSwitch(written, "pond", undefined);
    withSwitch(written, "herb-bed", true);
    expect(written).toEqual(before);
  });

  it("refuses a modules that is not an object of switches", () => {
    expect(() => withSwitch({ modules: ["pond"] }, "pond", false)).toThrow(
      `"modules" in the settings is an array, not an object of switches (docs/settings.md), so pond's switch cannot be written into it: mend it by hand first.`,
    );
    expect(() => withSwitch({ modules: null }, "pond", undefined)).toThrow(/"modules" in the settings is null, not an object of switches/);
  });
});
