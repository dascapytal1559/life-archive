// The archive's command in the test's own process (archiveInProcess.ts): what it printed and its status, as a process
// of its own gives them; --data and the variables given for the call alone; the console given back; one at a time; and
// runHere, any command's work so, in the folder it names.

import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { MODULES_FOLDER_ENV } from "../modules/installed.ts";
import { runArchive, runHere } from "./archiveInProcess.ts";
import { gardenInheritedEnv, installGarden } from "./garden.ts";

let modulesDir: string;
let dataDir: string;

// Run against the made-up garden module alone, as the core's other CLI tests do, so this core test does not import and
// open every installed module's database just to exercise runArchive.
const archiveEnv = (extra: Readonly<Record<string, string | undefined>> = {}) => ({ ...gardenInheritedEnv(modulesDir), ...extra });

beforeAll(async () => {
  modulesDir = mkdtempSync(join(tmpdir(), "life-archive-in-process-modules-"));
  await installGarden(modulesDir);
});

afterAll(() => {
  rmSync(modulesDir, { recursive: true, force: true });
});

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "life-archive-in-process-"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

it("gives a command's output and status, on the folder --data names, and gives the environment and console back", async () => {
  const before = {
    data: process.env.LIFE_ARCHIVE_DATA,
    reader: process.env.LIFE_ARCHIVE_READER,
    modules: process.env[MODULES_FOLDER_ENV],
    log: console.log,
    write: process.stdout.write,
  };
  const ran = await runArchive(["content-log", "--data", dataDir], { env: archiveEnv({ LIFE_ARCHIVE_READER: "made-up-agent" }) });
  // Its standard error holds what the made-up garden module says as the archive opens a new folder.
  expect(ran).toMatchObject({ code: 0, stdout: "No content has been read through timeline, search, read-messages, event-content, the app's content routes or the viewer.\n" });
  expect({
    data: process.env.LIFE_ARCHIVE_DATA,
    reader: process.env.LIFE_ARCHIVE_READER,
    modules: process.env[MODULES_FOLDER_ENV],
    log: console.log,
    write: process.stdout.write,
  }).toEqual(before);
});

it("ends a command that fails with status 1 and its words on standard error", async () => {
  const unknown = await runArchive(["no-such-command", "--data", dataDir], { env: archiveEnv() });
  expect(unknown.code).toBe(1);
  expect(unknown.stderr).toMatch(/^unknown command no-such-command\n\nUsage: npm run archive -- <command> \[options\]/);
  expect(await runArchive(["backup", "--data", dataDir], { env: archiveEnv() })).toMatchObject({ code: 1, stderr: "give the backup a label, e.g. backup before-tag-cleanup\n" });
  // An option no one declares fails as it does in a process of its own: its error on standard error.
  expect(await runArchive(["content-log", "--no-such-option", "--data", dataDir], { env: archiveEnv() })).toMatchObject({ code: 1, stderr: expect.stringContaining("Unknown option '--no-such-option'") });
});

it("runs one command at a time, an archive command and another alike", async () => {
  let letGo = (): void => {};
  const held = new Promise<number>((resolve) => {
    letGo = () => resolve(0);
  });
  const first = runHere(() => held);
  try {
    await expect(runArchive(["content-log", "--data", dataDir], { env: archiveEnv() })).rejects.toThrow("runArchive and runHere run one command at a time");
    await expect(runHere(async () => 0)).rejects.toThrow("runArchive and runHere run one command at a time");
  } finally {
    letGo();
  }
  expect((await first).code).toBe(0);
  expect((await runArchive(["content-log", "--data", dataDir], { env: archiveEnv() })).code).toBe(0);
});

it("runs another command's work in the folder and with the variables it names, and gives both back", async () => {
  const was = { cwd: process.cwd(), reader: process.env.LIFE_ARCHIVE_READER };
  const ran = await runHere(
    async () => {
      console.log(`in ${realpathSync(process.cwd())}`);
      process.stderr.write(`reader ${process.env.LIFE_ARCHIVE_READER}\n`);
      return 3;
    },
    { cwd: dataDir, env: { LIFE_ARCHIVE_READER: "made-up-agent" } },
  );
  expect(ran).toEqual({ code: 3, stdout: `in ${realpathSync(dataDir)}\n`, stderr: "reader made-up-agent\n" });
  expect({ cwd: process.cwd(), reader: process.env.LIFE_ARCHIVE_READER }).toEqual(was);
  const thrown = await runHere(async () => {
    throw new Error("made-up failure");
  }, { cwd: dataDir });
  expect(thrown).toMatchObject({ code: 1, stdout: "", stderr: expect.stringContaining("made-up failure") });
  expect(process.cwd()).toBe(was.cwd);
});
