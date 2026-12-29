// Every launchd agent of the archive's starts its job's own launcher (launcher.c, built by jobs.ts's buildJobLauncher),
// named after the job, which runs the agent's command: what macOS shows for the job, and what a grant the job needs is
// given to.

import { execFile, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isAlive } from "./alive.ts";
import { buildJobLauncher, compile, launchdPlist, launcherPath, launcherRecord, LAUNCHER_ENV, usbEventPlist } from "./jobs.ts";

describe("a job's launcher's name", () => {
  it("is the job's label without its local., in the home folder's Application Support, outside any checkout", () => {
    expect(launcherPath("local.life-archive", "/home/sample")).toBe("/home/sample/Library/Application Support/LifeArchive/life-archive");
    expect(launcherPath("local.life-archive-mac-exports", "/home/sample")).toBe("/home/sample/Library/Application Support/LifeArchive/life-archive-mac-exports");
  });
});

/** Resolves once `file` is there (looked for every 50 ms, up to 5 s). */
async function appeared(file: string): Promise<void> {
  for (let tries = 0; tries < 100 && !existsSync(file); tries++) await new Promise((resolve) => setTimeout(resolve, 50));
}

/** The launcher's source, which buildJobLauncher compiles. */
const LAUNCHER_SOURCE = fileURLToPath(new URL("./launcher.c", import.meta.url));

/** A made-up job's launchd agent. */
const agent = { label: "local.life-archive-sample", comment: "A made-up job.", program: ["/opt/node/bin/node", "--no-warnings", "jobs/sample.ts", "run"], repo: "/opt/life-archive", path: "/opt/node/bin:/usr/bin:/bin", logFile: "/logs/sample.log" };

describe("a job's launchd agent", () => {
  it("starts the job's launcher, which runs its command", () => {
    const text = launchdPlist({ ...agent, schedule: { everySeconds: 900 } });
    expect(text).toContain(`<key>ProgramArguments</key><array><string>${launcherPath("local.life-archive-sample")}</string>` +
      "<string>/opt/node/bin/node</string><string>--no-warnings</string><string>jobs/sample.ts</string><string>run</string></array>");
    expect(text).toContain("<key>ProcessType</key><string>Background</string>");
  });

  it("is started at each of several times a day, or by a USB device appearing and by nothing else", () => {
    const daily = launchdPlist({ ...agent, schedule: { times: [{ hour: 0, minute: 5 }, { hour: 8, minute: 0 }] } });
    expect(daily).toContain("<key>StartCalendarInterval</key><array><dict><key>Hour</key><integer>0</integer><key>Minute</key><integer>5</integer></dict>" +
      "<dict><key>Hour</key><integer>8</integer><key>Minute</key><integer>0</integer></dict></array>");
    const plugged = usbEventPlist(agent, { vendor: 1452, product: 4776 });
    expect(plugged).toContain("<key>LaunchEvents</key><dict><key>com.apple.iokit.matching</key>");
    expect(plugged).toContain("<key>idVendor</key><integer>1452</integer><key>idProduct</key><integer>4776</integer><key>IOMatchLaunchStream</key><true/>");
    expect(plugged).not.toMatch(/StartInterval|StartCalendarInterval|RunAtLoad|KeepAlive/);
  });

  it("runs as an app's own process when it says Standard", () => {
    expect(launchdPlist({ ...agent, schedule: { hour: 6, minute: 0 }, processType: "Standard" })).toContain("<key>ProcessType</key><string>Standard</string>");
  });
});

describe("a job's launcher off macOS", () => {
  it("is refused before a compiler is asked or a folder made, in the sentence every install says", async () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    const folder = await mkdtemp(join(tmpdir(), "launcher-"));
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      await expect(buildJobLauncher("local.life-archive-sample", { out: join(folder, "launchers", "life-archive-sample") })).rejects.toThrow(
        `local.life-archive-sample is a launchd agent, which only macOS has: here, run the job's own command from cron or a systemd timer instead (SETUP.md's "Scheduled jobs")`,
      );
      expect(existsSync(join(folder, "launchers"))).toBe(false);
    } finally {
      Object.defineProperty(process, "platform", platform);
      await rm(folder, { recursive: true, force: true });
    }
  });
});

// The launcher is macOS's (its signature is codesign's): built and run on a Mac with the compiler alone.
const hasClang = process.platform === "darwin" && spawnSync("/usr/bin/clang", ["--version"], { stdio: "ignore" }).status === 0;

describe.skipIf(!hasClang)("the launcher", () => {
  let folder: string;
  let out: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "launcher-"));
    out = join(folder, "launchers", "life-archive-sample");
    await buildJobLauncher("local.life-archive-sample", { out });
  }, 60_000);
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it("is signed with the job's label", async () => {
    const signature = spawnSync("/usr/bin/codesign", ["--display", "--verbose=2", out], { encoding: "utf8" });
    expect(signature.stderr).toContain("Identifier=local.life-archive-sample");
    expect(spawnSync("/usr/bin/codesign", ["--verify", out]).status).toBe(0);
    // Another job's is another program to macOS.
    const other = join(folder, "launchers", "life-archive-other");
    await buildJobLauncher("local.life-archive-other", { out: other });
    expect((await readFile(other)).equals(await readFile(out))).toBe(false);
  }, 60_000);

  // The bug: on 21 December 2026 three installs after an Xcode update replaced launchers whose source had not changed,
  // and their jobs hung without the Full Disk Access the old bytes had.
  it("is kept byte for byte when the compiler is updated, and is never replaced without stopping to say its permissions go", async () => {
    const label = "local.life-archive-kept";
    const kept = join(folder, "launchers", "life-archive-kept");
    const now = { clang: "/usr/bin/clang" };
    // The compiler before its update: the same source, other bytes.
    const before = { clang: join(folder, "clang-before") };
    await writeFile(before.clang, '#!/bin/sh\nexec /usr/bin/clang "$@" -Os\n');
    await chmod(before.clang, 0o755);

    expect(await compile(LAUNCHER_SOURCE, kept, label, [before])).toBe("built");
    const bytes = await readFile(kept);
    const same = async () => (await readFile(kept)).equals(bytes);
    expect(await compile(LAUNCHER_SOURCE, kept, label, [now])).toBe("unchanged");
    expect(await same()).toBe(true);

    // One from before there were records: known while a compiler here still makes it, and recorded from then on.
    await rm(launcherRecord(kept));
    await expect(compile(LAUNCHER_SOURCE, kept, label, [now])).rejects.toThrow(/nothing was changed: .* no record says .* must be given again/);
    expect(await same()).toBe(true);
    expect(await compile(LAUNCHER_SOURCE, kept, label, [now, before])).toBe("unchanged");
    expect(await compile(LAUNCHER_SOURCE, kept, label, [now])).toBe("unchanged");
    expect(await same()).toBe(true);

    const changed = join(folder, "launcher.c");
    await writeFile(changed, (await readFile(LAUNCHER_SOURCE, "utf8")).replace("#define GRACE_SECONDS 15", "#define GRACE_SECONDS 14"));
    await expect(compile(changed, kept, label, [now, before])).rejects.toThrow(/nothing was changed: launcher\.c has changed since .* must be given again/);
    expect(await same()).toBe(true);
    expect((await readdir(join(folder, "launchers"))).filter((name) => name.startsWith(".building-"))).toEqual([]);

    // Deleted, as the refusal says to: built anew.
    await rm(kept);
    expect(await compile(changed, kept, label, [now])).toBe("built");
    expect(await same()).toBe(false);
    expect(await compile(changed, kept, label, [before])).toBe("unchanged");
  }, 60_000);

  it("runs its command where it was started, says it is the launcher, and exits as the command does", async () => {
    const said = join(folder, "said.json");
    const script = `require("node:fs").writeFileSync(${JSON.stringify(said)}, JSON.stringify({ args: process.argv.slice(1), cwd: process.cwd(), launcher: process.env.${LAUNCHER_ENV} })); process.exitCode = 3;`;
    const ran = spawnSync(out, [process.execPath, "-e", script, "one", "two words"], { cwd: folder });
    expect(ran.status).toBe(3);
    expect(JSON.parse(await readFile(said, "utf8"))).toEqual({ args: ["one", "two words"], cwd: expect.stringContaining("launcher-"), launcher: out });
  });

  it("passes launchd's SIGTERM on to its command, and exits as the command does", async () => {
    const ready = join(folder, "ready");
    const script = `process.on("SIGTERM", () => process.exit(5)); require("node:fs").writeFileSync(${JSON.stringify(ready)}, ""); setInterval(() => {}, 1000);`;
    const child = spawn(out, [process.execPath, "-e", script]);
    const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
    await appeared(ready);
    child.kill("SIGTERM");
    expect(await exited).toBe(5);
  }, 20_000);

  it("kills a command that has not stopped 15 s after the signal it passed on, before launchd would kill the launcher alone", async () => {
    // The 15 s, under launchd's ExitTimeOut (20 s, which no plist of ours changes).
    expect(launchdPlist({ ...agent, schedule: { everySeconds: 900 } })).not.toContain("ExitTimeOut");
    /** Starts `launcher` running a command that says when it is told to stop, and does not. */
    const stubborn = async (launcher: string, name: string) => {
      const ready = join(folder, `${name}-ready`);
      const termed = join(folder, `${name}-termed`);
      const script = `const fs = require("node:fs"); process.on("SIGTERM", () => fs.writeFileSync(${JSON.stringify(termed)}, "")); fs.writeFileSync(${JSON.stringify(ready)}, String(process.pid)); setInterval(() => {}, 1000);`;
      const child = spawn(launcher, [process.execPath, "-e", script]);
      const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
      await appeared(ready);
      return { child, exited, termed, command: Number(await readFile(ready, "utf8")) };
    };
    // The job's own launcher gives the command its time: told to stop, it is still running.
    const own = await stubborn(out, "own");
    own.child.kill("SIGTERM");
    await appeared(own.termed);
    expect(isAlive(own.command)).toBe(true);
    process.kill(own.command, "SIGKILL");
    expect(await own.exited).toBe(128 + 9);
    // Once that time is up, the launcher kills it: on a copy built with a grace of 1 s rather than sit 15 out.
    const quickLauncher = join(folder, "launchers", "life-archive-quick");
    await promisify(execFile)("/usr/bin/clang", ["-O2", "-Wall", "-DGRACE_SECONDS=1", "-o", quickLauncher, LAUNCHER_SOURCE]);
    const quick = await stubborn(quickLauncher, "quick");
    quick.child.kill("SIGTERM");
    expect(await quick.exited).toBe(128 + 9);
    expect(existsSync(quick.termed)).toBe(true);
    expect(isAlive(quick.command)).toBe(false);
  }, 40_000);

  it("refuses a command not named by its full path, or none", async () => {
    await writeFile(join(folder, "node"), "");
    expect(spawnSync(out, ["node"], { cwd: folder }).status).toBe(2);
    expect(spawnSync(out, []).status).toBe(2);
  });
});
