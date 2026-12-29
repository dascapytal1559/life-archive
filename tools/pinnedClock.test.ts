// A process started on pinnedClockEnv reads the instant it was given as now, and so does each node process it starts;
// its clock still runs, and a date it is given is that date.

import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { pinnedClockEnv } from "./pinnedClock.ts";

const AT = "2026-11-20T01:00:00.000Z";

/** What `script` prints, run by node on the pinned clock. */
const printed = (script: string): string => {
  const ran = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 25_000,
    env: { PATH: process.env.PATH, ...pinnedClockEnv(AT) },
  });
  expect(ran.stderr).toBe("");
  return ran.stdout.trim();
};

describe("a pinned clock", () => {
  it("starts at the instant given, runs on, and leaves a given date as it is", () => {
    const [now, constructed, given, called, isDate, later] = JSON.parse(
      printed(`
        const now = Date.now();
        const constructed = new Date().toISOString();
        await new Promise((resolve) => setTimeout(resolve, 50));
        console.log(JSON.stringify([now, constructed, new Date(0).toISOString(), typeof Date(), new Date() instanceof Date, Date.now()]));
      `),
    ) as [number, string, string, string, boolean, number];
    expect(now - Date.parse(AT)).toBeGreaterThanOrEqual(0);
    expect(now - Date.parse(AT)).toBeLessThan(5_000);
    expect(constructed.slice(0, 16)).toBe(AT.slice(0, 16));
    expect(given).toBe("1970-01-01T00:00:00.000Z");
    expect(called).toBe("string");
    expect(isDate).toBe(true);
    expect(later - now).toBeGreaterThanOrEqual(40);
  });

  it("is the clock of each node process the pinned one starts", () => {
    const child = printed(`
      const { execFileSync } = await import("node:child_process");
      console.log(execFileSync(process.execPath, ["-e", "console.log(new Date().toISOString())"], { encoding: "utf8" }));
    `);
    expect(child.slice(0, 16)).toBe(AT.slice(0, 16));
  });
});
