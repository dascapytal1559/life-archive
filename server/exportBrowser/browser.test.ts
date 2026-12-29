// The export browser (browser.ts), on scratch folders and made-up browsers (fixtures/madeUpBrowser.ts): where it lives
// and how it is started, a job's told from one opened by hand, and quit whatever it answers, never another profile's.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { byHand, madeUpBrowser, madeUpProgram, scratchBrowser } from "../fixtures/madeUpBrowser.ts";
import { BrowserUnavailable, browserFlags, defaultApp, exportBrowser, jobProcesses, openByHand, profileProcesses, quitBrowser, startBrowser } from "./browser.ts";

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
