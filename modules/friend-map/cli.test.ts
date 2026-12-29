// The friend map module's command (cli.ts, commandWords.ts; `npm run module -- friend-map <word>`): which file each word
// runs, how its arguments are read, and the handing on, with the work stubbed: a made-up command stands for the word's
// file, so no import, job or install is run. Then the command itself as a process, on a made-up archive's folder with
// no PATH: its usage, and each word reaching its own file with a word that file refuses before it does anything.

import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { asked, fileOf, USAGE, WORDS } from "./commandWords.ts";

const CLI = fileURLToPath(new URL("./cli.ts", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "life-archive-friend-map-cli-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

// The stub: a command that says whether it is the file run, its arguments and its input, then exits as told, or waits.
const COMMAND = join(folder, "command.mjs");
writeFileSync(COMMAND, `
const [what, code] = process.argv.slice(2);
if (what === "wait") { console.log("waiting"); setInterval(() => {}, 1000); }
else {
  let input = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) input += chunk;
  console.log(JSON.stringify({ isTheFileRun: import.meta.main, args: process.argv.slice(2), input }));
  process.exitCode = what === "exit" ? Number(code) : 0;
}
`);
// What cli.ts does with a word, with the stub as the word's file.
const LAUNCHER = join(folder, "launcher.mjs");
writeFileSync(LAUNCHER, `
import { handOn } from ${JSON.stringify(pathToFileURL(fileURLToPath(new URL("./commandWords.ts", import.meta.url))).href)};
handOn(${JSON.stringify(COMMAND)}, process.argv.slice(2));
`);

const env = { ...process.env, LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_URL: "http://127.0.0.1:1", HOME: folder, PATH: "" };
const run = (...args: string[]) => spawnSync(process.execPath, ["--no-warnings", CLI, ...args], { cwd: folder, encoding: "utf8", input: "", timeout: 25_000, env });

describe("the friend map command's words", () => {
  it("are the four the root's scripts were, each running the file its script ran, the site host's and this Mac's exports, and the iPhone's backup's call history, password, volume password and top-up", () => {
    expect(Object.fromEntries(Object.entries(WORDS).map(([word, { file }]) => [word, file]))).toEqual({
      "extract-wechat": "connectors/wechat-ios/extract.ts",
      "extract-calls": "connectors/call-history/extract.ts",
      "take-from-backup": "connectors/takeFromBackup.ts",
      "iphone-backup-password": "connectors/backupPasswordCommand.ts",
      "iphone-backup-volume-password": "jobs/iphoneTopup/volumeCommand.ts",
      "whatsapp-mac-calls": "connectors/whatsapp-db/macCalls.ts",
      "site-host-exports": "jobs/site-host-exports.ts",
      "mac-exports": "jobs/mac-exports.ts",
      "mac-imports": "jobs/mac-imports.ts",
      "iphone-topup": "jobs/iphone-topup.ts",
    });
    for (const word of Object.keys(WORDS) as Array<keyof typeof WORDS>) expect(existsSync(fileOf(word)), word).toBe(true);
  });

  it("are read as the first argument that is no option, wherever --data stands, and the rest goes on as it is", () => {
    expect(asked(["mac-exports", "setup", "--at", "06:00", "--no-enable"])).toEqual({ word: "mac-exports", rest: ["setup", "--at", "06:00", "--no-enable"] });
    expect(asked(["--data", "/made-up", "mac-imports", "--dry-run"])).toEqual({ word: "mac-imports", rest: ["--data", "/made-up", "--dry-run"] });
    expect(asked(["--data=/made-up", "extract-wechat", "host:folder", "--date", "2026-01-02"])).toEqual({ word: "extract-wechat", rest: ["--data=/made-up", "host:folder", "--date", "2026-01-02"] });
    expect(asked(["whatsapp-mac-calls"])).toEqual({ word: "whatsapp-mac-calls", rest: [] });
    expect(asked(["frobnicate", "mac-imports"])).toEqual({ given: "frobnicate" });
    expect(asked([])).toBeUndefined();
    expect(asked(["--data", "/made-up"])).toBeUndefined();
  });
});

describe("handing a word on to its file (the work stubbed)", () => {
  it("runs the file itself with the rest of the arguments, this process's input and output, and exits with its code", () => {
    const ran = spawnSync(process.execPath, ["--no-warnings", LAUNCHER, "exit", "3", "--why", "a made-up reason"], { encoding: "utf8", input: "typed in\n", timeout: 25_000, env });
    expect(ran.stderr).toBe("");
    expect(JSON.parse(ran.stdout)).toEqual({ isTheFileRun: true, args: ["exit", "3", "--why", "a made-up reason"], input: "typed in\n" });
    expect(ran.status).toBe(3);
  });

  it("passes SIGTERM on, and exits as a process the signal ended does", async () => {
    const child = spawn(process.execPath, ["--no-warnings", LAUNCHER, "wait"], { stdio: ["ignore", "pipe", "inherit"], env });
    const exited = once(child, "close").then(([code]) => code as number | null);
    await once(child.stdout.setEncoding("utf8"), "data");
    child.kill("SIGTERM");
    expect(await exited).toBe(128 + 15);
  });
});

describe("npm run module -- friend-map", () => {
  it("says its usage with no word, or help, and runs nothing", () => {
    for (const args of [[], ["help"], ["--data", folder]]) {
      const ran = run(...args);
      expect(ran.stderr, args.join(" ")).toBe("");
      expect(ran.stdout, args.join(" ")).toBe(`${USAGE}\n`);
      expect(ran.status, args.join(" ")).toBe(0);
    }
    expect(USAGE.split("\n")[0]).toBe("Usage: npm run module -- friend-map <word> [its arguments]");
    for (const word of Object.keys(WORDS)) expect(USAGE).toContain(`\n  ${word} `);
  });

  it("says its usage for a word it does not know, and exits 1", () => {
    const ran = run("frobnicate", "--dry-run");
    expect(ran.stdout).toBe(`${USAGE}\n`);
    expect(ran.status).toBe(1);
  });

  // Each file's own refusal, which it makes before it reads or writes anything: no import, job or install is reached.
  it.each([
    ["extract-wechat", ["one-folder", "another-folder"], "Usage: npm run module -- friend-map extract-wechat [<iPhone backup folder, or host:folder>] [--data <dir>] [--date YYYY-MM-DD]"],
    ["extract-calls", ["one-folder", "another-folder"], "Usage: npm run module -- friend-map extract-calls [<iPhone backup folder, or host:folder>] [--date YYYY-MM-DD]"],
    ["take-from-backup", ["one-domain"], "Usage: npm run module -- friend-map take-from-backup <domain> <path pattern> <into folder> [--backup <iPhone backup folder, or host:folder>]"],
    ["iphone-backup-password", ["frobnicate"], "Usage: npm run module -- friend-map iphone-backup-password save | check [<iPhone backup folder>] | forget"],
    ["iphone-backup-volume-password", ["frobnicate"], "Usage: npm run module -- friend-map iphone-backup-volume-password save | forget"],
    ["whatsapp-mac-calls", ["frobnicate"], "unknown command frobnicate: install, or none for a run"],
    ["mac-exports", ["frobnicate"], "ERROR unknown command frobnicate: run, status, setup, nudge, browser, install, round or bridge"],
    ["mac-imports", ["frobnicate"], "ERROR unknown command frobnicate: run or install"],
    ["iphone-topup", ["frobnicate"], "iphone-topup failed: unknown command frobnicate: status, or none for a run"],
  ])("hands %s on to its own file, which answers and exits as when it is run by itself", (word, rest, refusal) => {
    const through = run(word, ...rest);
    const alone = spawnSync(process.execPath, ["--no-warnings", fileOf(word as keyof typeof WORDS), ...rest], { cwd: folder, encoding: "utf8", input: "", timeout: 25_000, env });
    expect(`${through.stdout}${through.stderr}`).toContain(refusal);
    expect(through.status).toBe(1);
    expect(alone.status).toBe(1);
    // Each line but its time, which two of them begin with, is the same.
    const lines = (text: string) => text.replace(/^\S*\d{2}:\d{2}\S* /gm, "");
    expect(lines(through.stdout)).toBe(lines(alone.stdout));
    expect(lines(through.stderr)).toBe(lines(alone.stderr));
  });
});
