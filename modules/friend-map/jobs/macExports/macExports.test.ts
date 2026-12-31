// The Mac's export rounds (docs/data.md's "Exports on this Mac"), on made-up folders: what the round's bridge lets a
// round see of the downloads and how it reports them, the bridge served over stdio, the rounds' records as the collector reads them, the round folder
// as its RoundHost service, the export browser taken and quit around a round, and the round's model held to the bridge's
// tools. The export browser's own tests are the core's (server/exportBrowser/).

import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Effect, Fiber } from "effect";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { type BrowserTab, type ExportBrowser, exportBrowser, moduleFolder, Notifier, ROUND_FILES } from "life-archive/sdk/server.ts";
import { madeUpExportBrowser, scratchExportBrowser } from "life-archive/sdk/testing.ts";
import { parseEvents } from "../cuaExports/plan.ts";
import { RoundHost } from "../cuaExports/round.ts";
import { ROUND_RULES } from "../cuaExports/roundRules.ts";
import { askOwner, exportDownloads, HANDED, macBridge, serveStdio } from "./bridge.ts";
import { downloadPlaces, findDownload, isExportName } from "./downloads.ts";
import { agentRun, macLayer, pruneRuns, readRuns, roundFolder, ROUND_LIMIT_MS, writeRun } from "./host.ts";
import { claudeArgs, runRound, takeFills } from "./runner.ts";

/** Whether a stop is made up as finished; the archive's own otherwise. */
const f = vi.hoisted(() => ({ finished: false }));
vi.mock("life-archive/sdk/server.ts", async (real) => {
  const sdk = await real<typeof import("life-archive/sdk/server.ts")>();
  return { ...sdk, exportBrowserOwnerStop: (...given: Parameters<typeof sdk.exportBrowserOwnerStop>) => (f.finished ? Effect.succeed({ finished: true }) : sdk.exportBrowserOwnerStop(...given)) };
});

let scratch: string;
let exportsFolder: string;
let own: string;
let folder: string;
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mac-exports-"));
  exportsFolder = join(scratch, "export-browser", "downloads");
  own = join(scratch, "made-up-downloads");
  folder = join(scratch, "round");
  for (const dir of [exportsFolder, own, folder]) await mkdir(dir, { recursive: true });
});
afterEach(() => rm(scratch, { recursive: true, force: true }));

const noTab = () => Promise.reject(new Error("no browser in this test"));
const refusedLogins = { login: () => { throw new Error("no login handed"); } };
const context = () => ({ folder, downloads: downloadPlaces(exportsFolder, own), since: Date.now() - 60_000, tab: noTab, logins: refusedLogins, say: () => {} });
const call = (name: string, args: Record<string, unknown>) => macBridge(context()).call(name, args);
const FILLS = ROUND_FILES.fills;

describe("the round's downloads", () => {
  it("knows an export's names, as Chrome saves them and as they are reported", () => {
    expect(isExportName("instagram-made.up-2026-11-30-abc.zip")).toBe(true);
    expect(isExportName("messages (1).zip")).toBe(true);
    expect(isExportName("messages-1.zip")).toBe(true);
    expect(isExportName("package (2).zip", ["discord"])).toBe(true);
    expect(isExportName("messages.zip", ["discord"])).toBe(false);
    expect(isExportName("tax-return.pdf")).toBe(false);
  });

  it("lists the export browser's exports and Discord's package from the owner's downloads, and nothing else of his", async () => {
    await writeFile(join(exportsFolder, "facebook-made.up-2026-11-30-abc.zip"), "made-up export");
    await writeFile(join(exportsFolder, "Unconfirmed 123.crdownload"), "partial");
    await writeFile(join(own, "package.zip"), "made-up package ... Messages/index.json ...");
    // Another program's package.zip is none of Discord's.
    await writeFile(join(own, "package (1).zip"), "a made-up parcel ... parcel/readme.txt ...");
    await writeFile(join(own, "messages.zip"), "not the round's");
    await writeFile(join(own, "holiday photos.zip"), "his own");
    const listed = await exportDownloads(context());
    expect(listed.map((one) => [one.name, one.finished]).sort()).toEqual([["(an unfinished download)", false], ["facebook-made.up-2026-11-30-abc.zip", true], ["package.zip", true]]);
    expect(findDownload(downloadPlaces(exportsFolder, own), "messages.zip")).toBeNull();
    expect(findDownload(downloadPlaces(exportsFolder, own), "../made-up-downloads/package.zip")).toBeNull();
  });

  it("leaves out an unfinished download older than the round", async () => {
    const old = join(exportsFolder, "Unconfirmed 9.crdownload");
    await writeFile(old, "partial");
    await utimes(old, new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));
    expect(await exportDownloads(context())).toEqual([]);
  });

  it("reports a download with its size and SHA-256 and the plan's round, renamed first to the name it is reported by", async () => {
    await writeFile(join(folder, "plan.json"), JSON.stringify({ today: "2026-11-30", tasks: [], next: [], round: "round-0123456789ab" }));
    await writeFile(join(exportsFolder, "messages (1).zip"), "made-up chats");
    await expect(call("report", { kind: "downloaded", platform: "messenger", files: ["messages (1).zip"] })).rejects.toThrow(/rename it first/);
    await call("rename_download", { from: "messages (1).zip", to: "messages-1.zip" });
    await call("report", { kind: "downloaded", platform: "messenger", files: ["messages-1.zip"] });
    const event = JSON.parse((await readFile(join(folder, "events.jsonl"), "utf8")).trim());
    expect(event).toMatchObject({ kind: "downloaded", platform: "messenger", round: "round-0123456789ab", files: [{ name: "messages-1.zip", bytes: 13, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }] });
    await expect(call("rename_download", { from: "holiday.zip", to: "messages-2.zip" })).rejects.toThrow(/there is no download "holiday.zip"/);
    await writeFile(join(exportsFolder, "facebook-made.up-2026-11-30-abc.zip"), "made-up facebook export");
    await expect(call("report", { kind: "downloaded", platform: "instagram", files: ["facebook-made.up-2026-11-30-abc.zip"] })).rejects.toThrow(/facebook-made.up-2026-11-30-abc.zip is another platform's download, not instagram's/);
  });

  it("opens only its pages, by name, and reads whole only the two Accounts Centres", async () => {
    await expect(call("open_page", { page: "https://example.org/" })).rejects.toThrow(/opens only/);
    expect(Object.values(ROUND_RULES.pages).every((url) => url.startsWith("https://"))).toBe(true);
    expect(ROUND_RULES.open).toEqual(["https://accountscenter.instagram.com", "https://accountscenter.facebook.com"]);
  });

  it("records a refused fill for the vault's trail, never touching the browser without a login", async () => {
    const said: string[] = [];
    const bridge = macBridge({ ...context(), say: (line) => said.push(line) });
    const reply = (await bridge.answer({ id: 1, method: "tools/call", params: { name: "reenter_password", arguments: {} } })) as { result: { isError?: boolean } };
    expect(reply.result.isError).toBe(true);
    expect(said).toEqual(["reenter_password: refused"]);
    const fill = JSON.parse((await readFile(join(folder, FILLS), "utf8")).trim());
    expect(fill).toMatchObject({ site: "facebook", outcome: "refused", page: null });
    expect((await stat(join(folder, FILLS))).mode & 0o777).toBe(0o600);
    expect(bridge.tools.map((tool) => tool.name)).toEqual(["plan", "open_page", "read_page", "click", "type_text", "reenter_password", "enter_pin", "downloads", "rename_download", "report", "wait"]);
  });
});

describe("the round's bridge over stdio", () => {
  it("answers each message a line, in turn, and a batch as one bad request, running none of it", async () => {
    const { PassThrough } = await import("node:stream");
    const input = new PassThrough();
    const output = new PassThrough();
    const served = serveStdio(macBridge(context()), input, output);
    const lines: string[] = [];
    output.on("data", (chunk) => lines.push(...String(chunk).split("\n").filter(Boolean)));
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\nnot json\n`);
    input.end(`${JSON.stringify([{ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "report", arguments: { kind: "pending", platform: "discord" } } }])}\n`);
    await served;
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { jsonrpc: "2.0", id: 1, result: { tools: expect.any(Array) } },
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "a request is one JSON-RPC message: a batch is not taken" } },
    ]);
    expect(existsSync(join(folder, "events.jsonl"))).toBe(false);
  });
});

describe("the rounds' records", () => {
  it("are alive while their supervisor runs, failed when it vanished unended or ended badly", () => {
    const at = "2026-11-30T19:00:00.000Z";
    const now = Date.parse(at) + 3_600_000;
    expect(agentRun({ id: "run-1", at, pid: 1 }, () => true, now)).toEqual({ id: "run-1", alive: true, failed: false });
    expect(agentRun({ id: "run-1", at, pid: 1 }, () => false, now)).toEqual({ id: "run-1", alive: false, failed: true });
    expect(agentRun({ id: "run-1", at, pid: 1, ended: at, exit: 0 })).toEqual({ id: "run-1", alive: false, failed: false });
    expect(agentRun({ id: "run-1", at, pid: 1, ended: at, exit: 1 })).toEqual({ id: "run-1", alive: false, failed: true });
    expect(agentRun({ id: "run-1", at, pid: 1, ended: at, exit: null, why: "the browser did not start" })).toEqual({ id: "run-1", alive: false, failed: true });
  });

  it("are over when older than any round lasts, whatever has its pid now, and when no supervisor's process came within a minute", () => {
    const at = "2026-11-30T19:00:00.000Z";
    const later = (ms: number) => Date.parse(at) + ms;
    expect(agentRun({ id: "run-1", at, pid: 1 }, () => true, later(ROUND_LIMIT_MS + 60_000)).alive).toBe(true);
    expect(agentRun({ id: "run-1", at, pid: 1 }, () => true, later(ROUND_LIMIT_MS + 3_600_000))).toEqual({ id: "run-1", alive: false, failed: true });
    expect(agentRun({ id: "run-1", at }, () => true, later(10_000))).toEqual({ id: "run-1", alive: true, failed: false });
    expect(agentRun({ id: "run-1", at }, () => true, later(120_000))).toEqual({ id: "run-1", alive: false, failed: true });
  });

  it("say a round whose supervisor could not be started failed, so it is not busy, and go once old, ended or not", async () => {
    const dataDir = join(scratch, "data");
    const layer = macLayer(dataDir, exportBrowser(dataDir, { app: "/made-up/Chrome Beta.app" }), () => Promise.reject(new Error("no room")), []);
    const [started, runs] = await Effect.runPromise(Effect.gen(function* () {
      const space = yield* RoundHost;
      return [yield* Effect.result(space.startRound), yield* space.runs] as const;
    }).pipe(Effect.provide(layer)));
    expect(started).toMatchObject({ _tag: "Failure" });
    expect(runs).toEqual([{ id: expect.any(String), alive: false, failed: true }]);
    const kept = roundFolder(dataDir);
    await writeRun(kept, { id: "run-unended", at: "2026-09-30T19:00:00.000Z", pid: 1 });
    await pruneRuns(kept, Date.now());
    expect((await readRuns(kept)).map((record) => record.id)).toEqual([runs[0]!.id]);
  });

  it("serve the round folder as the collector's RoundHost: its files, the downloads, and a round started apart", async () => {
    const dataDir = join(scratch, "data");
    const browser = exportBrowser(dataDir, { app: "/made-up/Chrome Beta.app" });
    await mkdir(browser.downloads, { recursive: true });
    await writeFile(join(browser.downloads, "instagram-made.up-2026-11-30-abc.zip"), "made-up export");
    const started: string[] = [];
    const layer = macLayer(dataDir, browser, async (id) => (started.push(id), 4242), downloadPlaces(browser.downloads, own));
    const id = await Effect.runPromise(Effect.gen(function* () {
      const space = yield* RoundHost;
      expect(yield* space.read("plan.json")).toBeNull();
      yield* space.write("plan.json", "{}\n");
      expect(yield* space.read("plan.json")).toBe("{}\n");
      yield* space.copyOut("instagram-made.up-2026-11-30-abc.zip", join(scratch, "taken.zip"));
      yield* space.removeDownload("instagram-made.up-2026-11-30-abc.zip");
      return yield* space.startRound;
    }).pipe(Effect.provide(layer)));
    expect(await readFile(join(scratch, "taken.zip"), "utf8")).toBe("made-up export");
    expect(started).toEqual([id]);
    expect((await readRuns(roundFolder(dataDir))).map((record) => [record.id, record.pid])).toEqual([[id, 4242]]);
    await writeRun(roundFolder(dataDir), { id, at: "2026-11-30T19:00:00.000Z", pid: 4242, ended: "2026-11-30T19:10:00.000Z", exit: 0 });
    expect(await Effect.runPromise(Effect.gen(function* () { return yield* (yield* RoundHost).runs; }).pipe(Effect.provide(layer)))).toEqual([{ id, alive: false, failed: false }]);
  });
});

/** A made-up export browser (the SDK's): a process on its profile that answers as a job's does, and ends when it is asked to close. */
async function madeUpBrowser(): Promise<{ browser: ExportBrowser; child: ChildProcess; ended: Promise<unknown> }> {
  const browser = await scratchExportBrowser(join(scratch, "data"));
  return { browser, ...(await madeUpExportBrowser(browser, scratch)) };
}

describe("the export browser's end", () => {
  it("comes at a round's end though a round before left it running", async () => {
    const { browser, child, ended } = await madeUpBrowser();
    try {
      await writeFile(join(folder, "plan.json"), JSON.stringify({ today: "2026-11-30", tasks: [], next: [] }));
      await writeFile(join(folder, "PLAYBOOK.md"), "made up");
      // A model that does nothing and ends well.
      vi.stubEnv("CLAUDE_BIN", "/usr/bin/true");
      const said: string[] = [];
      expect(await Effect.runPromise(runRound({ id: "run-1", dataDir: scratch, folder, browser, model: "made-up", log: (line) => said.push(line) }))).toBe(0);
      await ended;
      expect(said).toEqual(expect.arrayContaining(["quit the export browser a job before left running, and started it anew", "quit the export browser"]));
      // Its hold given back with it: the next job takes it at once.
      expect(existsSync(join(browser.folder, "holder.json"))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      child.kill("SIGKILL");
    }
  });
});

describe("a round that cannot run its model", () => {
  const round = async (browser: ExportBrowser) => {
    const exit = await Effect.runPromise(runRound({ id: "run-1", dataDir: scratch, folder, browser, model: "made-up", log: () => {} }));
    return { exit, record: (await readRuns(folder))[0]! };
  };

  it("ends its record saying why, quits the browser and removes the handed logins, whatever could not be had", async () => {
    for (const [bin, plan, why] of [["/made-up/no-such-claude", true, /^the model could not be started: .*ENOENT/], ["/usr/bin/true", false, /ENOENT.*plan\.json/]] as const) {
      const { browser, child, ended } = await madeUpBrowser();
      try {
        await rm(join(folder, "plan.json"), { force: true });
        if (plan) await writeFile(join(folder, "plan.json"), JSON.stringify({ today: "2026-11-30", tasks: [], next: [] }));
        await writeFile(join(folder, "PLAYBOOK.md"), "made up");
        vi.stubEnv("CLAUDE_BIN", bin);
        const { exit, record } = await round(browser);
        expect(exit).toBe(1);
        expect(record).toMatchObject({ exit: null, ended: expect.any(String), why: expect.stringMatching(why) });
        await ended;
        expect(existsSync(join(folder, HANDED))).toBe(false);
      } finally {
        vi.unstubAllEnvs();
        child.kill("SIGKILL");
      }
    }
  });
});

describe("a round's handed logins", () => {
  it("are left out of the backup, where the round keeps them", async () => {
    const { default: friendMap } = await import("../../module.ts");
    expect(friendMap.backup!.exclude).toContain(relative(moduleFolder("/made-up", "friend-map"), join(roundFolder("/made-up"), HANDED)));
  });
});

describe("a round's fills", () => {
  it("go into the trail once each, under the round they were in, and the handed logins go whatever comes of it", async () => {
    const fill = (site: string) => JSON.stringify({ site, page: null, outcome: "accepted", typed: ["password"], at: "2026-11-30T19:00:00.000Z" });
    await writeFile(join(folder, FILLS), `${fill("facebook")}\n${fill("messenger-pin")}\n${fill("instagram")}\n`);
    await writeFile(join(folder, HANDED), "{}\n");
    const kept: Array<[unknown, string]> = [];
    let locked = true;
    const record = async (_dataDir: string, one: Record<string, unknown>, round: string) => {
      if (locked && one.site === "messenger-pin") throw new Error("the vault is locked");
      kept.push([one.site, round]);
    };
    await expect(takeFills(scratch, folder, "run-1", record)).rejects.toThrow("the vault is locked");
    expect(existsSync(join(folder, HANDED))).toBe(false);
    expect(kept).toEqual([["facebook", "run-1"]]);
    locked = false;
    await appendFile(join(folder, FILLS), `${fill("facebook")}\n`);
    await takeFills(scratch, folder, "run-2", record);
    expect(kept).toEqual([["facebook", "run-1"], ["messenger-pin", "run-1"], ["instagram", "run-1"], ["facebook", "run-2"]]);
    expect(existsSync(join(folder, FILLS))).toBe(false);
  });
});

describe("the round's model", () => {
  it("has the bridge's tools and no other: no built-in tool, no MCP server of the owner's, no settings of his", () => {
    const args = claudeArgs({ playbook: "made-up playbook", model: "sonnet", folder: "/made-up/round", dataDir: "/made-up/data", node: "/made-up/node" });
    const at = (flag: string) => args[args.indexOf(flag) + 1];
    expect(at("--tools")).toBe("");
    expect(args).toContain("--strict-mcp-config");
    expect(JSON.parse(at("--mcp-config")!)).toEqual({ mcpServers: { round: { command: "/made-up/node", args: ["--no-warnings", expect.stringMatching(/mac-exports\.ts$/), "bridge", "/made-up/round", "--data", "/made-up/data"] } } });
    expect(at("--allowedTools")).toBe("mcp__round");
    expect(at("--setting-sources")).toBe("project");
    expect(at("--permission-mode")).toBe("dontAsk");
    expect(at("-p")).toMatch(/^made-up playbook/);
  });

  // From the round of 29 December 2026: its bridge took 32.7 seconds to connect, past Claude Code's 30, and it ran without tools.
  it("is given three minutes for its bridge to connect, and the rest of the environment as it is", async () => {
    const { browser, child, ended } = await madeUpBrowser();
    try {
      await writeFile(join(folder, "plan.json"), JSON.stringify({ today: "2026-11-30", tasks: [], next: [] }));
      await writeFile(join(folder, "PLAYBOOK.md"), "made up");
      const bin = join(scratch, "made-up-claude");
      await writeFile(bin, '#!/bin/sh\nprintf "%s\\n" "$MCP_TIMEOUT" "$CLAUDE_BIN" > given.txt\n', { mode: 0o755 });
      vi.stubEnv("CLAUDE_BIN", bin);
      vi.stubEnv("MCP_TIMEOUT", undefined);
      expect(await Effect.runPromise(runRound({ id: "run-1", dataDir: scratch, folder, browser, model: "made-up", log: () => {} }))).toBe(0);
      await ended;
      expect(await readFile(join(folder, "given.txt"), "utf8")).toBe(`180000\n${bin}\n`);
    } finally {
      vi.unstubAllEnvs();
      child.kill("SIGKILL");
    }
  });
});

// The note names the site that asks (what the captain approved): a round's own word for it is none.
describe("a stop a round reports", () => {
  /** The notes sent of a tap `named`'s export waits for, with the tab at `address` (null: none could be had), the round ended once one is out; and the events it left. */
  const told = async (named: string, address: string | null, domain: string) => {
    const tab = address === null ? null : { targetId: "made-up", url: async () => address, where: async () => ({ address, domain }), ownersAsk: async () => "app", asksPassword: async () => false } as unknown as BrowserTab;
    const browser: ExportBrowser = { app: "", folder: scratch, profile: scratch, downloads: exportsFolder, port: 0, doorPort: 0 };
    const notes: string[] = [];
    let hear = () => {};
    const first = new Promise<void>((done) => (hear = done));
    await writeFile(join(folder, "events.jsonl"), "");
    const fiber = Effect.runFork(askOwner(browser, folder, { stop: "approval", platform: named, tab }, () => {})!.pipe(Effect.provideService(Notifier, { note: (_id, text) => Effect.sync(() => (notes.push(text), hear())) })));
    await Promise.race([first, Effect.runPromise(Fiber.await(fiber))]);
    await Effect.runPromise(Fiber.interrupt(fiber));
    const { events, refused } = parseEvents(await readFile(join(folder, "events.jsonl"), "utf8"));
    expect(refused).toEqual([]);
    return { notes, events };
  };

  it("is told by the site its tab is at, one of Meta's for another of theirs too, and to nobody when that is none of its platform's or there is no tab; one not finished is left as an event of its round's", async () => {
    await writeFile(join(folder, "plan.json"), JSON.stringify({ round: "made-up-round", today: "2026-11-30", tasks: [], next: [] }));
    const over = (platform: string) => [expect.objectContaining({ kind: "needs-user", platform, stop: "approval", asked: true, unfinished: true, round: "made-up-round" })];
    for (const [named, address, domain, site] of [
      ["instagram", "https://accountscenter.instagram.com/info_and_permissions/dyi/", "instagram.com", "Instagram"],
      ["instagram", "https://www.facebook.com/login/", "facebook.com", "Facebook"],
      ["messenger", "https://auth.meta.com/", "meta.com", "Meta"],
      ["discord", "https://discord.com/login", "discord.com", "Discord"],
      ["discord", "https://www.facebook.com/login/", "facebook.com", null],
      ["facebook", "https://facebook.com.elsewhere.example/", "elsewhere.example", null],
      // The round's tab could not be had.
      ["discord", null, "none", null],
    ] as const) {
      expect(await told(named, address, domain), `${named} at ${domain}`).toEqual({ notes: site ? [expect.stringMatching(new RegExp(`^${site} waits for you`))] : [], events: over(named) });
    }

    // The browser's part made up: one with no browser there never ends finished.
    f.finished = true;
    onTestFinished(() => void (f.finished = false));
    expect(await told("discord", "https://discord.com/login", "discord.com")).toEqual({ notes: [], events: [] });
  });
});
