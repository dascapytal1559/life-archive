// With no archive's folder named (dataHome.ts), what needs the archive refuses as a process: the server's entry and the
// archive's commands say the one sentence alone on standard error, with no stack, exit 2 and make nothing, and the
// refusal thrown in a promise nobody awaits is said the same; any other error is left to Node as before. Each process
// runs with nothing named, .env.local not read at all (the checkout running the tests may name the archive's folder
// there), no PATH and a made-up home, so one that failed to refuse could reach nothing. That the reads over the testing
// data (--testing) need no archive's folder is shipped/server/archiveNotNamed.test.ts's: only friend map's commands take it.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { ArchiveNameRetired, ArchiveNotNamed, NO_ENV_FILE, REPO } from "./dataHome.ts";

const home = mkdtempSync(join(tmpdir(), "life-archive-not-named-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

/** Node on `args`, in the made-up home, with nothing naming the archive's folder (and none of vitest's environment) but `env`. */
const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, ["--no-warnings", ...args], {
    cwd: home,
    encoding: "utf8",
    input: "",
    timeout: 25_000,
    env: { PATH: "", HOME: home, [NO_ENV_FILE]: "1", LIFE_ARCHIVE_URL: "http://127.0.0.1:1", ...env },
  });

const SENTENCE = `${new ArchiveNotNamed(REPO).message}\n`;

/** Code that imports dataHome.ts and then runs `then`, as an entry point would. */
const script = (then: string) => ["--input-type=module", "-e", `import { archiveFolder } from ${JSON.stringify(pathToFileURL(join(REPO, "server", "dataHome.ts")).href)};\n${then}`];

describe("with no archive's folder named", () => {
  it.each([
    ["the server's entry", ["server/main.ts"]],
    ["the archive's command", ["server/archive/cli.ts", "content-log"]],
    ["the archive's command, misspelt", ["server/archive/cli.ts", "content-logs"]],
    ["the data's check", ["server/check-data.ts"]],
  ])("%s says the one sentence alone, exits 2 and makes nothing", (_what, args) => {
    const ran = run([join(REPO, args[0]!), ...args.slice(1)]);
    expect(ran.stderr).toBe(SENTENCE);
    expect(ran.stdout).toBe("");
    expect(ran.status).toBe(2);
    expect(readdirSync(home)).toEqual([]);
  });

  it("is said the same when thrown in a promise nobody awaits", () => {
    const ran = run(script("void Promise.resolve().then(() => archiveFolder());"));
    expect([ran.stderr, ran.status]).toEqual([SENTENCE, 2]);
  });

  it("leaves every other error to Node, as before: its stack, and exit 1", () => {
    const ran = run(script('archiveFolder; throw new Error("something else went wrong");'));
    expect(ran.stderr).toContain("Error: something else went wrong\n    at ");
    expect(ran.status).toBe(1);
  });
});

describe("with the archive's folder named by its old name, FRIEND_MAP_DATA", () => {
  it("the archive's command says the one sentence naming LIFE_ARCHIVE_DATA alone, exits 2 and makes nothing", () => {
    const ran = run([join(REPO, "server/archive/cli.ts"), "content-log"], { FRIEND_MAP_DATA: join(home, "old-name") });
    expect(ran.stderr).toBe(`${new ArchiveNameRetired("the environment").message}\n`);
    expect(ran.stdout).toBe("");
    expect(ran.status).toBe(2);
    expect(readdirSync(home)).toEqual([]);
  });
});
