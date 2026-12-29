import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isoAt, wallClock } from "life-archive/sdk/server.ts";
import { askBedtime, BEDTIME_FILE, bedtimeFile, readBedtime, takeBedtime } from "./bedtime.ts";

// Made-up instants in the archive's zone, as its clock reads them.
const at = (day: string, time: string) => wallClock(day, time);

let state: string;

beforeEach(async () => {
  state = join(await mkdtemp(join(tmpdir(), "voice-journal-bedtime-")), "state");
});

afterEach(async () => {
  await rm(join(state, ".."), { recursive: true, force: true });
});

describe("the bedtime request", () => {
  it("is a file beside the ledger that says only when it was made", async () => {
    const asked = at("2026-12-02", "23:30");
    expect(await askBedtime(state, asked)).toBe(join(state, BEDTIME_FILE));
    expect(JSON.parse(await readFile(bedtimeFile(state), "utf8"))).toEqual({ at: isoAt(asked) });
  });

  it("is none when nobody asked", async () => {
    expect(await readBedtime(state, at("2026-12-02", "23:30"))).toBeNull();
    expect(await takeBedtime(state, at("2026-12-02", "23:30"))).toBeNull();
  });

  it("is honoured through the night it was made in, past midnight, and read without being taken", async () => {
    const asked = at("2026-12-02", "23:30");
    await askBedtime(state, asked);
    expect(await readBedtime(state, at("2026-12-02", "23:31"))).toEqual({ asked: true, at: isoAt(asked) });
    expect(await readBedtime(state, at("2026-12-03", "05:59"))).toEqual({ asked: true, at: isoAt(asked) });
    expect(existsSync(bedtimeFile(state))).toBe(true);
  });

  it("is spent at the next 06:00", async () => {
    await askBedtime(state, at("2026-12-02", "23:30"));
    expect(await readBedtime(state, at("2026-12-03", "06:00"))).toMatchObject({ asked: false, why: expect.stringContaining("before the last 06:00") });
    // One made after midnight is spent at that morning's 06:00.
    await askBedtime(state, at("2026-12-03", "01:00"));
    expect(await readBedtime(state, at("2026-12-03", "05:00"))).toMatchObject({ asked: true });
    expect(await readBedtime(state, at("2026-12-03", "10:00"))).toMatchObject({ asked: false });
  });

  it("is taken away by the pass that takes it, honoured or not, so the next pass finds none", async () => {
    await askBedtime(state, at("2026-12-02", "23:30"));
    expect(await takeBedtime(state, at("2026-12-02", "23:31"))).toMatchObject({ asked: true });
    expect(await takeBedtime(state, at("2026-12-02", "23:32"))).toBeNull();
    await askBedtime(state, at("2026-12-02", "23:30"));
    expect(await takeBedtime(state, at("2026-12-03", "10:00"))).toMatchObject({ asked: false });
    expect(existsSync(bedtimeFile(state))).toBe(false);
  });

  it("is not honoured when it does not say when it was made", async () => {
    await askBedtime(state, at("2026-12-02", "23:30"));
    for (const text of ["", "{}", "not json", JSON.stringify({ at: "soon" })]) {
      await writeFile(bedtimeFile(state), text);
      expect(await readBedtime(state, at("2026-12-02", "23:31"))).toEqual({ asked: false, why: "it does not say when it was made" });
    }
  });
});

describe("npm run module -- journal bedtime", () => {
  const CLI = fileURLToPath(new URL("../../cli.ts", import.meta.url));
  const run = (args: string[]) =>
    spawnSync(process.execPath, ["--no-warnings", CLI, ...args, "--state", state, "--data", join(state, "..")], { encoding: "utf8", input: "", timeout: 25_000, env: { ...process.env, HOME: join(state, "..") } });

  it("writes the request, says how the pass is started, and status shows it until a pass takes it", async () => {
    expect(run(["status"]).stdout).not.toContain("The bedtime pass");
    const asked = run(["bedtime"]);
    expect(asked.status).toBe(0);
    expect(asked.stdout).toContain(`Asked (${bedtimeFile(state)})`);
    expect(asked.stdout).toContain("launchctl kickstart gui/$(id -u)/local.life-archive-voice-journal");
    expect(await readBedtime(state, Date.now())).toMatchObject({ asked: true });
    expect(run(["status"]).stdout).toContain("The bedtime pass is asked for");
    await takeBedtime(state, Date.now());
    expect(run(["status"]).stdout).not.toContain("The bedtime pass");
  });
});
