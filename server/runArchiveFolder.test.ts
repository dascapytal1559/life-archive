// A scheduled job's run refused (jobs.ts's runArchiveFolder, and refuseAtLoad for a refusal met as the process loads):
// no archive's folder named, its old name set, or settings it cannot use. Its ERROR line, its notice raised once a day
// however often launchd runs it (noticeOnceADay, which any job's failure is raised through), and its exit 2; a folder
// named is answered as it is. Made-up folders in a fresh
// temporary one, never the jobs' log folder.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ArchiveNameRetired, ArchiveNotNamed } from "./dataHome.ts";
import { noticeOnceADay, refuseAtLoad, runArchiveFolder } from "./jobs.ts";
import { SettingsProblem } from "./settings.ts";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

class Exited extends Error {
  readonly code: number;
  constructor(code: number) {
    super(`exited ${code}`);
    this.code = code;
  }
}

/** One run of a made-up job on a made-up day: what it logged, what it raised, and how it ended. */
function runOn(marks: string, now: Date, folder: () => string) {
  return ending((stand) => runArchiveFolder({ job: "made-up-job", title: "Made-up job failed", folder, marks, now, ...stand }));
}

/** What a run logged, what it raised, and how it ended, with its log, notice and exit stood in for. */
function ending(start: (stand: { log: (line: string) => void; notify: (title: string, message: string) => void; exit: (code: number) => never }) => string | void) {
  const lines: string[] = [];
  const raised: Array<[string, string]> = [];
  let ended: string | number | undefined;
  try {
    ended = start({ log: (line) => lines.push(line), notify: (title, message) => raised.push([title, message]), exit: (code) => { throw new Exited(code); } }) ?? undefined;
  } catch (error) {
    if (!(error instanceof Exited)) throw error;
    ended = error.code;
  }
  return { lines, raised, ended };
}

describe("a scheduled job's archive's folder", () => {
  it("is the folder named, saying nothing", () => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    expect(runOn(marks, new Date(), () => "/made-up/archive")).toEqual({ lines: [], raised: [], ended: "/made-up/archive" });
  });

  it("with none named, logs its ERROR line, raises its notice once a day, and exits 2", () => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    const unnamed = () => {
      throw new ArchiveNotNamed("/made-up/checkout");
    };
    const sentence = new ArchiveNotNamed("/made-up/checkout").message;
    const day = new Date("2026-11-20T03:00:00");
    const first = runOn(marks, day, unnamed);
    expect(first).toEqual({ lines: [`ERROR ${sentence}`], raised: [["Made-up job failed", sentence]], ended: 2 });
    expect(readFileSync(join(marks, "made-up-job.refused"), "utf8")).toBe("2026-11-20\n");
    // Fifteen minutes on, the same day: the line again, no second notice.
    expect(runOn(marks, new Date(day.getTime() + 15 * 60_000), unnamed)).toEqual({ lines: [`ERROR ${sentence}`], raised: [], ended: 2 });
    // The next day it is said again.
    expect(runOn(marks, new Date("2026-11-21T03:00:00"), unnamed).raised).toHaveLength(1);
  });

  it.each([
    ["its old name set", new ArchiveNameRetired("the environment")],
    ["settings it cannot use", new SettingsProblem({ message: "made-up settings.json is not what docs/settings.md describes" })],
  ])("with %s, logs its ERROR line, raises its notice once a day, and exits 2", (_what, refusal) => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    const refused = () => {
      throw refusal;
    };
    const day = new Date("2026-11-20T03:00:00");
    expect(runOn(marks, day, refused)).toEqual({ lines: [`ERROR ${refusal.message}`], raised: [["Made-up job failed", refusal.message]], ended: 2 });
    expect(runOn(marks, new Date(day.getTime() + 15 * 60_000), refused)).toEqual({ lines: [`ERROR ${refusal.message}`], raised: [], ended: 2 });
  });

  it("leaves any other failure to its caller", () => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    expect(() => runOn(marks, new Date(), () => {
      throw new Error("made-up failure");
    })).toThrow("made-up failure");
  });
});

describe("a refusal met as the process loads", () => {
  const retired = new ArchiveNameRetired("/made-up/checkout/.env.local");

  it.each([
    ["a job of the archive's own", "local.life-archive-made-up-job"],
    ["a module's job", "local.pond-sync"],
  ])("in a run launchd started of %s, is said as a scheduled run's, once a day, by the agent's label", (_which, label) => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    const env = { XPC_SERVICE_NAME: label };
    const day = new Date("2026-11-20T03:00:00");
    const first = ending((stand) => refuseAtLoad(retired, { env, marks, now: day, ...stand }));
    expect(first).toEqual({ lines: [`ERROR ${retired.message}`], raised: [[`The life archive's ${label} could not start`, retired.message]], ended: 2 });
    expect(readFileSync(join(marks, `${label}.refused`), "utf8")).toBe("2026-11-20\n");
    expect(ending((stand) => refuseAtLoad(retired, { env, marks, now: new Date(day.getTime() + 15 * 60_000), ...stand })).raised).toEqual([]);
  });

  it.each([
    ["no launchd agent", {}],
    ["a shell in Terminal", { XPC_SERVICE_NAME: "0" }],
    ["an app launchd started", { XPC_SERVICE_NAME: "application.com.example.MadeUp.12345.67890" }],
    ["another tool's daemon", { XPC_SERVICE_NAME: "com.example.other-daemon" }],
    ["a Homebrew service", { XPC_SERVICE_NAME: "homebrew.mxcl.example" }],
  ])("in %s, returns, so the refusal is said as any command says it", (_where, env) => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    expect(ending((stand) => refuseAtLoad(retired, { env, marks, ...stand }))).toEqual({ lines: [], raised: [], ended: undefined });
  });

  it("returns on any other failure, even in an agent's run", () => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    expect(ending((stand) => refuseAtLoad(new Error("made-up failure"), { env: { XPC_SERVICE_NAME: "local.life-archive-made-up-job" }, marks, ...stand }))).toEqual({ lines: [], raised: [], ended: undefined });
  });
});

describe("a job's failure notice", () => {
  it("is raised the first time each day, its mark kept, whatever the words; a mark that cannot be kept raises it again", () => {
    const marks = mkdtempSync(join(tmpdir(), "la-job-marks-"));
    folders.push(marks);
    const raised: Array<[string, string]> = [];
    const notice = (message: string, now: Date, folder = marks) =>
      noticeOnceADay({ mark: "made-up-job.alerted", title: "Made-up job failed", message, marks: folder, now, notify: (title, words) => raised.push([title, words]) });
    const day = new Date("2026-11-20T22:00:00");
    expect(notice("made-up fault", day)).toBe(true);
    expect(readFileSync(join(marks, "made-up-job.alerted"), "utf8")).toBe("2026-11-20\n");
    expect(notice("made-up fault", new Date(day.getTime() + 60_000))).toBe(false);
    expect(notice("another made-up fault", new Date(day.getTime() + 120_000))).toBe(false);
    expect(notice("made-up fault", new Date("2026-11-21T07:00:00"))).toBe(true);
    expect(raised).toEqual([["Made-up job failed", "made-up fault"], ["Made-up job failed", "made-up fault"]]);
    // A folder that cannot be made (under a file): no mark, so the next says it again rather than never.
    const blocked = join(marks, "made-up-job.alerted", "below");
    expect(notice("made-up fault", day, blocked)).toBe(true);
    expect(notice("made-up fault", day, blocked)).toBe(true);
  });
});
