// The inspirations' visits on this Mac (macHost.ts): a command runs in the visits' own folder with a bare environment
// (none of the archive's settings or keys, and the folder as its HOME), its output said, a failure's end said, and past
// its time stopped with everything it started; a file is copied out; the pinned yt-dlp build for each system; the
// browser's program and flags (headless, a profile of its own, no keychain); and the words a host that cannot be
// reached is said in. No browser is started and nothing is asked of any site.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { unreachableWords } from "./fetch.ts";
import { chromeFlags, chromeProgram, macHost, runHere, visitEnv, visitsHome } from "./macHost.ts";
import { YT_DLP_BUILDS, ytDlpBuild } from "./ytdlp.ts";

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "inspiration-mac-host-test-"));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const ran = (command: string, seconds = 10) => Effect.runPromise(Effect.result(runHere(home, command, seconds, "the made-up step")));

describe("a command on this Mac", () => {
  it("runs in the visits' folder, that folder its HOME, with nothing of the archive's environment", async () => {
    process.env.MADE_UP_ARCHIVE_KEY = "made-up-key";
    try {
      expect(await ran('pwd; echo "$HOME"; echo "key:${MADE_UP_ARCHIVE_KEY:-none}"')).toMatchObject({ _tag: "Success", success: expect.stringMatching(/\nkey:none$/) });
      const said = await ran('echo "$HOME"');
      expect(said._tag === "Success" && said.success).toBe(home);
    } finally {
      delete process.env.MADE_UP_ARCHIVE_KEY;
    }
    expect(Object.keys(visitEnv(home, { PATH: "/usr/bin", MADE_UP_ARCHIVE_KEY: "x" })).sort()).toEqual(["HOME", "LANG", "PATH", "TMPDIR"]);
  });

  it("says a failure by its last lines, and stops a command past its time with every process it started", async () => {
    expect(await ran("echo one; echo two >&2; exit 3")).toMatchObject({ _tag: "Failure", failure: { message: "on this Mac, the made-up step failed: one two" } });
    const marker = join(home, "still-running");
    const started = Date.now();
    expect(await ran(`(sleep 3; touch ${marker}) & sleep 30`, 1)).toMatchObject({ _tag: "Failure", failure: { message: "on this Mac, the made-up step took longer than the 1 s it was given", timedOut: true } });
    expect(Date.now() - started).toBeLessThan(10_000);
    await new Promise((done) => setTimeout(done, 3500));
    expect(existsSync(marker)).toBe(false);
  });
});

describe("this Mac as the visits' host", () => {
  it("copies a file out into the caller's folder", async () => {
    writeFileSync(join(home, "made-up.mp4"), "made-up video");
    const out = await mkdtemp(join(tmpdir(), "inspiration-mac-host-out-"));
    try {
      const path = await Effect.runPromise(macHost(home, null).bringOut(join(home, "made-up.mp4"), out, 5000));
      expect(path).toBe(join(out, "made-up.mp4"));
      expect(readFileSync(path, "utf8")).toBe("made-up video");
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("says what to do when it has no Chrome, and names itself in what it says", async () => {
    const host = macHost(home, null);
    expect(host).toMatchObject({ name: "this Mac", at: "on this Mac" });
    const browser = await Effect.runPromise(Effect.result(Effect.scoped(host.browser)));
    expect(browser).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/install Google Chrome \(or Chromium\), or name its program in settings.json's inspirations.chrome$/) } });
  });

  it("keeps its own in the user's cache, never their home folder itself", () => {
    expect(visitsHome({ XDG_CACHE_HOME: "/made-up/cache" })).toBe("/made-up/cache/life-archive/inspirations-visits");
    expect(visitsHome({})).toMatch(/\/\.cache\/life-archive\/inspirations-visits$/);
  });
});

describe("its tools", () => {
  it("fetches yt-dlp's macOS build on macOS and its Linux build on x86-64 Linux, and none elsewhere", () => {
    expect(ytDlpBuild("darwin", "arm64")).toBe(YT_DLP_BUILDS.macos);
    expect(ytDlpBuild("linux", "x64")).toBe(YT_DLP_BUILDS.linux);
    expect(ytDlpBuild("linux", "arm64")).toBeNull();
    expect(YT_DLP_BUILDS.macos.url).toMatch(/^https:\/\/github\.com\/yt-dlp\/yt-dlp\/releases\/download\/[\d.]+\/yt-dlp_macos$/);
  });

  it("finds Chrome where each system keeps it, the setting's first", () => {
    const app = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    expect(chromeProgram("/made-up/chrome", "darwin", {}, () => false)).toBe("/made-up/chrome");
    expect(chromeProgram(undefined, "darwin", {}, (file) => file === app)).toBe(app);
    expect(chromeProgram(undefined, "darwin", {}, () => false)).toBeNull();
    expect(chromeProgram(undefined, "linux", { PATH: "/made-up/bin:/usr/bin" }, (file) => file === "/usr/bin/chromium")).toBe("/usr/bin/chromium");
  });

  it("starts the browser headless, in a profile of its own, DevTools on the loopback, and never the keychain", () => {
    expect(chromeFlags("/made-up/profile")).toEqual(
      expect.arrayContaining(["--headless=new", "--user-data-dir=/made-up/profile", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--use-mock-keychain", "--disable-sync"]),
    );
  });
});

describe("a host that cannot be reached", () => {
  it("says which it is and where it is chosen", () => {
    expect(unreachableWords("site-host")).toBe(`the inspirations' visits run on the site host (settings.json's inspirations.visits is "site-host"; "mac" runs them on this Mac), and it could not be reached`);
    expect(unreachableWords("mac")).toBe(`the inspirations' visits run on this Mac (settings.json's inspirations.visits is "mac", or unset), and it could not be reached`);
  });
});
