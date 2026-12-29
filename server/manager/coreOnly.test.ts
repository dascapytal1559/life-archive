// A start without modules asked for (coreOnly.ts), on made-up archives' folders: the marker read (absent, its note,
// one that cannot be read or is not its note's shape, which still asks for one), written and removed under the
// manager's lock, left as it is when it is so already, never into a folder that is not there; and the words said of it.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MANAGER_LOCK_FILE } from "./archiveFiles.ts";
import { askCoreOnly, CORE_ONLY_FILE, coreOnlyAsked, coreOnlyChangeText, coreOnlyFile, coreOnlyListLine, coreOnlyStartLine, coreOnlyText, endCoreOnly, readCoreOnly } from "./coreOnly.ts";

const root = mkdtempSync(join(tmpdir(), "life-archive-core-only-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A made-up archive's folder, empty. */
function folder(name: string): string {
  const made = join(root, name);
  mkdirSync(made);
  return made;
}

const NOW = "2026-11-19T08:00:00.000Z";

describe("the marker read", () => {
  it("is none where it is not there, and none for a folder that is not there", () => {
    expect(readCoreOnly(folder("none"))).toBeNull();
    expect(readCoreOnly(join(root, "not-there"))).toBeNull();
  });

  it("is its note: since when and why, words trimmed and none for empty words", () => {
    const at = folder("note");
    writeFileSync(coreOnlyFile(at), JSON.stringify({ since: NOW, why: "  the shed ends the server  " }));
    expect(readCoreOnly(at)).toEqual({ since: NOW, why: "the shed ends the server", problem: null });
    writeFileSync(coreOnlyFile(at), JSON.stringify({ since: NOW, why: " " }));
    expect(readCoreOnly(at)).toEqual({ since: NOW, why: null, problem: null });
    writeFileSync(coreOnlyFile(at), JSON.stringify({ since: NOW }));
    expect(readCoreOnly(at)).toEqual({ since: NOW, why: null, problem: null });
  });

  it("still asks for a start without modules when its note cannot be read, or is not its shape, since its file was written", () => {
    const at = folder("garbled");
    const written = new Date("2026-11-18T22:15:00.000Z");
    for (const [text, problem] of [["{", /could not be read as its note \(.*JSON.*\)/], ["[]", /is not \{ "since": <instant>, "why": <words> \}/], [`{"since":"soon"}`, /is not \{ "since"/], [`{"since":"${NOW}","why":3}`, /is not \{ "since"/]] as const) {
      writeFileSync(coreOnlyFile(at), text);
      utimesSync(coreOnlyFile(at), written, written);
      const asked = readCoreOnly(at)!;
      expect(asked).toMatchObject({ since: written.toISOString(), why: null });
      expect(asked.problem).toMatch(problem);
      expect(asked.problem).toContain(`so it is taken as written at ${written.toISOString()}`);
    }
  });

  it("is refused by the manager's reading for a folder that is not there, naming it", () => {
    expect(() => coreOnlyAsked(join(root, "moved"))).toThrow(`${join(root, "moved")}, the archive's folder, is not there`);
    expect(coreOnlyAsked(folder("asked-none"))).toBeNull();
  });
});

describe("asking for one and ending it", () => {
  it("writes the note under the manager's lock, keeps one asked for already as it is, and removes it", () => {
    const at = folder("ask");
    expect(askCoreOnly(at, "  the shed  ", NOW)).toEqual({ changed: true, asked: { since: NOW, why: "the shed", problem: null } });
    expect(JSON.parse(readFileSync(coreOnlyFile(at), "utf8"))).toEqual({ since: NOW, why: "the shed" });
    // Asked again, later and for another reason: the first note stands.
    expect(askCoreOnly(at, "again", "2026-11-20T00:00:00.000Z")).toEqual({ changed: false, asked: { since: NOW, why: "the shed", problem: null } });
    expect(endCoreOnly(at)).toEqual({ changed: true, asked: null });
    expect(readCoreOnly(at)).toBeNull();
    expect(endCoreOnly(at)).toEqual({ changed: false, asked: null });
    expect(askCoreOnly(at, null, NOW).asked).toEqual({ since: NOW, why: null, problem: null });
  });

  it("ends one whose note cannot be read", () => {
    const at = folder("end-garbled");
    writeFileSync(coreOnlyFile(at), "not a note");
    expect(endCoreOnly(at).changed).toBe(true);
    expect(readCoreOnly(at)).toBeNull();
  });

  it("refuses a folder that is not there, making none, and a run another holds the lock of", () => {
    const missing = join(root, "elsewhere");
    expect(() => askCoreOnly(missing, null, NOW)).toThrow("the archive's folder, is not there");
    expect(() => endCoreOnly(missing)).toThrow("the archive's folder, is not there");
    expect(existsSync(missing)).toBe(false);
    const held = folder("held");
    // A lock naming a process that is alive: this test's parent, which is no module manager but is running.
    writeFileSync(join(held, MANAGER_LOCK_FILE), `${process.ppid}\n${NOW}\n`);
    expect(() => askCoreOnly(held, null, NOW)).toThrow("The module manager is running on the archive");
    expect(readCoreOnly(held)).toBeNull();
  });
});

describe("what is said of it", () => {
  const file = `/made-up/${CORE_ONLY_FILE}`;
  const asked = { since: NOW, why: "the shed ends the server", problem: null };

  it("says the state, and what to do", () => {
    expect(coreOnlyText(null, file)).toBe(`The archive's server starts with its modules (there is no ${file}). npm run modules -- core-only on [--why "<words>"] starts it without any, when a module stops it from starting.\n`);
    expect(coreOnlyText(asked, file)).toBe(`The archive's server starts without modules (${file}), since ${NOW}, because: the shed ends the server: it loads none of them, lists each one switched on as not loaded (one switched off stays off), and writes nothing as it starts. npm run modules -- core-only off ends this; then restart the server.\n`);
    expect(coreOnlyText({ ...asked, why: null, problem: "it could not be read" }, file)).toContain(`since ${NOW}: it loads none of them`);
    expect(coreOnlyText({ ...asked, why: null, problem: "it could not be read" }, file)).toContain(" Its note: it could not be read. ");
  });

  it("says what on and off did, and to restart", () => {
    expect(coreOnlyChangeText({ changed: true, asked }, file)).toMatch(/^The archive's server will start without modules \(\/made-up\/core-only\.json written\): .* Restart the archive's server for it to take effect/);
    expect(coreOnlyChangeText({ changed: false, asked }, file)).toBe(`The archive's server starts without modules already (${file}), since ${NOW}, because: the shed ends the server. Nothing was written.\n`);
    expect(coreOnlyChangeText({ changed: true, asked: null }, file)).toBe(`The archive's server will start with its modules again (${file} removed). Restart the archive's server for it to take effect: it reads this as it starts.\n`);
    expect(coreOnlyChangeText({ changed: false, asked: null }, file)).toBe(`The archive's server starts with its modules already (there is no ${file}). Nothing was removed.\n`);
  });

  it("says it first in the list, and in one line of the server's log", () => {
    expect(coreOnlyListLine(asked, file)).toBe(`The archive's server starts without modules (${file}), since ${NOW}, because: the shed ends the server: whatever is on below is not loaded until npm run modules -- core-only off and a restart.`);
    expect(coreOnlyStartLine(asked, file, ["pond", "shed"])).toBe(
      `Modules none loaded: the server was started without modules (${file}), since ${NOW}, because: the shed ends the server; pond, shed switched on and not loaded, and nothing written as it started. npm run modules -- core-only off, then a restart, loads them again.`,
    );
    expect(coreOnlyStartLine({ ...asked, why: null }, file, [])).toContain(`since ${NOW}; none is switched on, and nothing written`);
  });
});
