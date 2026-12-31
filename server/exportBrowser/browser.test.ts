// The export browser (browser.ts), on scratch folders and made-up browsers (fixtures/madeUpBrowser.ts): where it lives
// and how it is started, a job's told from one opened by hand, and quit whatever it answers, never another profile's.

import { execFile } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { byHand, madeUpBrowser, madeUpProgram, scratchBrowser, toldOf } from "../fixtures/madeUpBrowser.ts";
import { BrowserUnavailable, browserFlags, defaultApp, type ExportBrowser, exportBrowser, jobProcesses, keepNothingTyped, openByHand, profileProcesses, quitBrowser, startBrowser } from "./browser.ts";

let scratch: string;
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), "export-browser-"));
});
afterEach(() => rm(scratch, { recursive: true, force: true }));

describe("the export browser", () => {
  it("keeps its profile and downloads in the archive's folder, takes its app and port from the settings, and is started with its own profile and DevTools on the loopback", () => {
    const browser = exportBrowser("/made-up/data", { app: "/made-up/Chrome Beta.app" });
    const folder = "/made-up/data/export-browser";
    expect(browser).toEqual({ app: "/made-up/Chrome Beta.app", folder, profile: `${folder}/profile`, port: 4657, doorPort: 4658, downloads: `${folder}/downloads` });
    expect(exportBrowser("/made-up/data", { app: "/a", port: 4999, doorPort: 4998 })).toEqual({ app: "/a", folder, profile: `${folder}/profile`, port: 4999, doorPort: 4998, downloads: `${folder}/downloads` });
    expect(exportBrowser("/made-up/data", { app: null, port: 4657 }).app).toBe(defaultApp());
    expect(browserFlags(browser)).toEqual(expect.arrayContaining([`--user-data-dir=${folder}/profile`, "--remote-debugging-port=4657", "--remote-debugging-address=127.0.0.1"]));
    // Its pages drawn with the display asleep: a dialog that opens with an animation opens at night too.
    expect(browserFlags(browser)).toContain("--disable-frame-rate-limit");
    expect(defaultApp("darwin", "/Users/made-up", () => false)).toBe("/Applications/Google Chrome Beta.app");
    expect(defaultApp("darwin", "/Users/made-up", (path) => String(path).startsWith("/Users/"))).toBe("/Users/made-up/Applications/Google Chrome Beta.app");
    expect(defaultApp("linux")).toBe("/usr/bin/google-chrome-beta");
  });

  // Review direction 6's "orphaned-round-survives-hold": what a crashed job started may still drive the browser it left.
  it.each([
    ["with a job's flags as they are now", false, (flags: string[]) => flags],
    ["with an earlier version's flags", false, (flags: string[]) => flags.filter((flag) => flag !== "--disable-frame-rate-limit")],
    ["whose DevTools no longer answer", true, (flags: string[]) => flags],
  ])("never adopts one a job left running (%s): quits it and starts its own, told from one opened by hand", async (_left, quiet, flagsOf) => {
    const browser = await scratchBrowser(join(scratch, "data"));
    const { child, ended } = await madeUpBrowser(browser, scratch, quiet, flagsOf(browserFlags(browser)));
    // The job's own answers, whatever the one left did.
    if (quiet) await madeUpProgram(browser, scratch);
    try {
      expect(await startBrowser(browser, 5000)).toEqual({ leftover: true });
      await ended;
      const own = await jobProcesses(browser);
      expect(own).toEqual([expect.any(Number)]);
      expect(own).not.toContain(child.pid);
      expect(await openByHand(browser)).toBe("running");
    } finally {
      child.kill("SIGKILL");
      await quitBrowser(browser, 5000);
    }
  });

  it("is never touched while it is open by hand, and never takes another browser that answers at its port for its own", async () => {
    const browser = await scratchBrowser(join(scratch, "data"));
    const his = await byHand(browser);
    try {
      expect(await profileProcesses(browser)).toEqual([his.pid]);
      expect(await jobProcesses(browser)).toEqual([]);
      await expect(startBrowser(browser)).rejects.toMatchObject({ reason: "by-hand" });
      // Something else at its port, though the profile is his: never taken for a job's.
      const other = await madeUpBrowser({ ...browser, profile: join(scratch, "another-profile") }, scratch);
      try {
        const refused = await startBrowser(browser).catch((error: unknown) => error);
        expect(refused).toBeInstanceOf(BrowserUnavailable);
        expect(refused).toMatchObject({ reason: "port-taken", message: expect.stringMatching(/something else answers/) });
      } finally {
        other.child.kill("SIGKILL");
      }
      expect(await quitBrowser(browser, 100)).toBe(true);
      expect(await profileProcesses(browser)).toEqual([his.pid]);
    } finally {
      his.kill("SIGKILL");
    }
  });

  // The owner's phone page: what is typed is never stored, and Chrome's own profile would keep it: its form history, its
  // session files, its history and cache of a page whose address a site put it in, and its record of a download started
  // there, which goes to its own downloads whoever is connected. What the profile holds from before is its owner's.
  // Another profile last used is the one Chrome would open.
  it.each([
    ["the only profile", undefined, "Default"],
    ["the profile last used", "Profile 1", "Profile 1"],
    ["its own first profile, after a guest's window", "Guest Profile", "Default"],
  ])("is started on %s, able to keep nothing typed there, with all the profile held as it was", async (_which, used, name) => {
    const browser = await scratchBrowser(join(scratch, "data"));
    const profile = join(browser.profile, name);
    const tabs = join(profile, "Sessions", "Session_13443108700792252");
    await mkdir(join(profile, "Sessions"), { recursive: true });
    await writeFile(tabs, "tabs from before");
    await writeFile(join(profile, "History"), "history from before");
    await writeFile(join(profile, "Preferences"), JSON.stringify({ autofill: { last_version_deduped: 161 }, profile: { name: "Exports" } }));
    if (used) await writeFile(join(browser.profile, "Local State"), JSON.stringify({ profile: { last_used: used } }));
    await madeUpProgram(browser, scratch);
    try {
      await startBrowser(browser, 5000);
      const { stdout } = await promisify(execFile)("/bin/ps", ["-ww", "-o", "args=", "-p", String((await jobProcesses(browser))[0])]);
      expect(stdout).toContain(` --profile-directory=${name} `);
      expect(stdout).toContain(" --disk-cache-dir=/dev/null ");
      expect(JSON.parse(await readFile(join(profile, "Preferences"), "utf8"))).toEqual({ autofill: { last_version_deduped: 161, profile_enabled: false }, history: { saving_disabled: true }, download: { default_directory: browser.downloads, prompt_for_download: false }, profile: { name: "Exports" } });
      for (const closed of ["Sessions", "Sessions_Encrypted", "History", "shared_proto_db"]) expect((await stat(join(profile, closed))).mode & 0o222, closed).toBe(0);
      expect(await readFile(tabs, "utf8")).toBe("tabs from before");
      expect(await readFile(join(profile, "History"), "utf8")).toBe("history from before");
    } finally {
      await chmod(join(profile, "Sessions"), 0o700); // or the scratch folder could not be removed
      await quitBrowser(browser, 5000);
    }
  });

  // What cannot be read is never overwritten or guessed at, and what a link leads to is another's.
  it.each<[string, (browser: ExportBrowser, elsewhere: string) => Promise<unknown>]>([
    ["its settings are damaged", ({ profile }) => writeFile(join(profile, "Default", "Preferences"), '{"signed":"in as made-up')],
    ["the note of its last profile is damaged", ({ profile }) => writeFile(join(profile, "Local State"), '{"profile":{"last_used":"in as made-up')],
    ["the last profile is no folder of its own", ({ profile }) => writeFile(join(profile, "Local State"), JSON.stringify({ profile: { last_used: "../in as made-up" } }))],
    ["its profile is a link to another", async ({ profile }, elsewhere) => (await rename(profile, join(elsewhere, "profile")), symlink(join(elsewhere, "profile"), profile))],
    ["the profile last used is a link to another", async ({ profile }, elsewhere) => (await rename(join(profile, "Default"), join(elsewhere, "Default")), symlink(join(elsewhere, "Default"), join(profile, "Default")))],
    ["its settings are a link to another's", async ({ profile }, elsewhere) => (await rm(join(profile, "Default", "Preferences")), await writeFile(join(elsewhere, "Preferences"), "{}"), symlink(join(elsewhere, "Preferences"), join(profile, "Default", "Preferences")))],
    ["its downloads database is a link to another", ({ profile }, elsewhere) => symlink(elsewhere, join(profile, "Default", "shared_proto_db"))],
    ["its downloads are a link to another folder", ({ downloads }, elsewhere) => symlink(elsewhere, downloads)],
  ])("is not started when %s, by a job or by its owner, and all stays as it was", async (_what, spoil) => {
    const browser = await scratchBrowser(join(scratch, "data"));
    const elsewhere = join(scratch, "elsewhere");
    await mkdir(join(browser.profile, "Default", "Sessions"), { recursive: true });
    await writeFile(join(browser.profile, "Default", "Preferences"), JSON.stringify({ profile: { name: "Exports" } }));
    await mkdir(elsewhere);
    await writeFile(join(elsewhere, "kept"), "his");
    await spoil(browser, elsewhere);
    await madeUpProgram(browser, scratch);
    const all = async () => Promise.all((await readdir(scratch, { recursive: true })).sort().map(async (path) => {
      const found = await lstat(join(scratch, path));
      return [path, found.mode, found.isFile() ? await readFile(join(scratch, path), "utf8") : null];
    }));
    const before = await all();
    for (const start of [() => startBrowser(browser, 5000), () => openByHand(browser)]) {
      const refused = await start().catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(BrowserUnavailable);
      expect(refused).toMatchObject({ reason: "failed", message: expect.not.stringContaining("in as made-up") });
    }
    expect(await profileProcesses(browser)).toEqual([]);
    expect(await all()).toEqual(before);
  });

  // Chrome on macOS marks each download with the page it was started from, whose address a site may have put a code in,
  // unless it was told where to save: so no job's page opens in one that was not.
  it("is told where to save before a job has it, and is given to none when it will not be", async () => {
    const browser = await scratchBrowser(join(scratch, "data"));
    await madeUpProgram(browser, scratch);
    try {
      await startBrowser(browser, 5000);
      expect(JSON.parse(await readFile(toldOf(scratch), "utf8"))).toMatchObject({ method: "Browser.setDownloadBehavior", params: { behavior: "allow", downloadPath: browser.downloads } });
    } finally {
      await quitBrowser(browser, 5000);
    }
    await madeUpProgram(browser, scratch, false, true);
    await expect(startBrowser(browser, 5000)).rejects.toMatchObject({ reason: "no-devtools" });
    expect(await jobProcesses(browser)).toEqual([]);
  });

  // The owner's opening takes no hold, so it can meet a job's start: neither may fail the other or leave half a file.
  it("is set the same by the owner's opening and a job's start at once", async () => {
    const browser = await scratchBrowser(join(scratch, "data"));
    const profile = join(browser.profile, "Default");
    await mkdir(profile, { recursive: true });
    const settings = { profile: { name: "Exports" }, extensions: { settings: Object.fromEntries(Array.from({ length: 4000 }, (_, n) => [`made-up-extension-${n}`, { path: "x".repeat(200) }])) } };
    await writeFile(join(profile, "Preferences"), JSON.stringify(settings));
    // Eight at once: what two would meet only now and then.
    await Promise.all(Array.from({ length: 8 }, () => keepNothingTyped(browser)));
    expect(JSON.parse(await readFile(join(profile, "Preferences"), "utf8"))).toEqual({ ...settings, autofill: { profile_enabled: false }, history: { saving_disabled: true }, download: { default_directory: browser.downloads, prompt_for_download: false } });
    expect((await readdir(profile)).sort()).toEqual(["History", "Preferences", "Sessions", "Sessions_Encrypted", "shared_proto_db"]);
  });

  it("says when its app is not there, and starts nothing", async () => {
    await expect(startBrowser(await scratchBrowser(join(scratch, "data")))).rejects.toMatchObject({ reason: "no-app" });
  });

  it("is quit whatever its DevTools answer, and no other profile's browser is", async () => {
    const browser = await scratchBrowser(join(scratch, "data"));
    const { child, ended } = await madeUpBrowser(browser, scratch, true);
    try {
      expect(await quitBrowser({ ...browser, profile: browser.profile.slice(0, -1) }, 100)).toBe(true);
      expect(await profileProcesses(browser)).toEqual([child.pid]);
      expect(await quitBrowser(browser, 5000)).toBe(true);
      await ended;
    } finally {
      child.kill("SIGKILL");
    }
  });
});
