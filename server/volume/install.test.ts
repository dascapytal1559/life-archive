// The owner's ask: the server is installed as this account's own launchd agent before the archive's volume first opens,
// as the page that unlocks it is that agent's, and nothing is made in the volume's place. The real install, its launcher
// built and signed as on any Mac, in a new account's empty home folder, with launchctl alone recorded in place of run.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const asked = vi.hoisted((): string[][] => []);
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  const { promisify } = await import("node:util");
  const run = promisify(real.execFile);
  const execFile = Object.assign((...args: Parameters<typeof real.execFile>) => real.execFile(...args), {
    [promisify.custom]: async (program: string, args: string[], ...rest: []) => {
      if (program !== "/bin/launchctl") return run(program, args, ...rest);
      asked.push(args);
      // None of the label is loaded.
      if (args[0] !== "bootstrap") throw new Error("Could not find service");
      return { stdout: "", stderr: "" };
    },
  });
  return { ...real, execFile };
});

const VOLUME = "/Volumes/Made-up archive with no disk";
const LABEL = "local.life-archive-made-up-install";
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "life-archive-install-"));
  for (const [name, value] of Object.entries({ HOME: home, LIFE_ARCHIVE_VOLUME: "ED1CF3CD-C741-4B22-8845-C066F393A5FD", LIFE_ARCHIVE_DATA: `${VOLUME}/life-archive` })) vi.stubEnv(name, value);
  // Where the logs go is read as jobs.ts loads.
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const hasClang = process.platform === "darwin" && spawnSync("/usr/bin/clang", ["--version"], { stdio: "ignore" }).status === 0;
it.skipIf(!hasClang)("installs and loads an agent while the volume is locked, its launchd log's folder made off the volume", async () => {
  const { installLaunchAgent, launchdPlist, LOG_FOLDER } = await import("../jobs.ts");
  expect(LOG_FOLDER).toBe(`${VOLUME}/.life-archive/logs`);
  const text = launchdPlist({ label: LABEL, comment: "made up", program: ["/srv/node", "server/main.ts"], repo: "/srv/archive", path: "/usr/bin", schedule: { keepAlive: true }, logFile: join(LOG_FOLDER, "made-up.log"), whileLocked: "serve the page" });
  const file = join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
  expect(await installLaunchAgent(LABEL, text)).toBe(file);
  expect(readFileSync(file, "utf8")).toContain(`<key>StandardOutPath</key><string>${home}/Library/Logs/LifeArchive/made-up.log</string>`);
  expect(readdirSync(join(home, "Library", "Logs"))).toEqual(["LifeArchive"]);
  expect(asked.at(-1)).toEqual(["bootstrap", `gui/${process.getuid!()}`, file]);
  expect(existsSync(VOLUME)).toBe(false);
}, 60_000);
