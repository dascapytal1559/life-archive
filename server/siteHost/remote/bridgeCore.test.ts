// The round bridges' core (bridgeCore.ts), in this process on a temporary folder: what both bridges share and their
// own tests leave to it. Rules that name no platform's downloads (a round.json written before they were named by
// platform) refuse a download's report, the calls a transport brings at once still run one at a time, and what is said of
// a call is its name and how it went, and a sign-in's answer goes whole into the round's fills and only in part to
// the round's model. No browser.

import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { hashed, roundBridge } from "./bridgeCore.ts";
import type { Tab } from "./browser.ts";
import type { SavedLogin } from "./seal.ts";
import type { SignInAnswer, SignInOptions } from "./signIn.ts";

const folder = mkdtempSync(join(tmpdir(), "bridge-core-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const bridge = (files: Record<string, RegExp>, say: (line: string) => void = () => {}) =>
  roundBridge({
    name: "made-up-bridge",
    folder,
    rules: { pages: {}, open: [], logins: { password: "made-up-site" }, files },
    downloads: { list: async () => [], find: (name) => join(folder, name), keep: hashed, told: { downloads: "made up", report: "" } },
    tab: () => Promise.reject(new Error("no browser in this test")),
    logins: { login: () => { throw new Error("no login in this test"); } },
    say,
  });

describe("the round bridges' core", () => {
  it("refuses a download's report when its rules name no platform's downloads, and takes a report with none", async () => {
    writeFileSync(join(folder, "export-a.zip"), "made-up");
    const none = bridge({});
    await expect(none.call("report", { kind: "downloaded", platform: "instagram", files: ["export-a.zip"] })).rejects.toThrow("this round's rules name no platform's downloads");
    await none.call("report", { kind: "pending", platform: "instagram" });
    expect(JSON.parse(readFileSync(join(folder, "events.jsonl"), "utf8"))).toMatchObject({ kind: "pending", platform: "instagram" });
  });

  it("says each call by its tool's name and how it went, a refusal's words and a call's arguments never", async () => {
    const said: string[] = [];
    const one = bridge({ instagram: /^export-[a-z]+\.zip$/ }, (line) => said.push(line));
    const ask = (name: string, args: Record<string, unknown>) => one.answer({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const refused = await ask("report", { kind: "downloaded", platform: "instagram", files: ["made-up-private.txt"] });
    expect(JSON.stringify(refused)).toContain("made-up-private.txt");
    await ask("made-up-words", { made: "up" });
    await ask("plan", {});
    expect(said).toEqual(["report: refused", "a tool there is none of: refused", "plan"].map((line) => expect.stringMatching(new RegExp(`^${line}`))));
    expect(said.join("\n")).not.toMatch(/made-up/);
  });

  // The owner's words: while the page is up no agent's tool is connected. That the tab then holds nothing they typed is
  // the stop's own to see to (server/archive/stop.test.ts); the bridge's is to read nothing before it has.
  it("keeps every tool off the page while its owner finishes a stop on it, tells the round how that ended once, and reads the page only after", async () => {
    const read = vi.fn(async () => "the page");
    const list = vi.fn(async () => [{ name: "export-c.zip", bytes: 7 }]);
    let finish: (end: { finished: boolean }) => void = () => {};
    let asked = 0;
    const one = roundBridge({
      name: "made-up-bridge",
      folder,
      rules: { pages: { made: "https://example.org/up" }, open: [], logins: { password: "made-up-site" }, files: { instagram: /^export-[a-z]+\.zip$/ } },
      downloads: { list, find: (name) => join(folder, name), keep: hashed, told: { downloads: "made up", report: "" } },
      tab: async () => ({ read }) as unknown as Tab,
      logins: { login: () => { throw new Error("no login in this test"); } },
      ownerStop: ({ stop }) => (stop === "code" ? () => (asked++, new Promise((done) => (finish = done))) : null),
      say: () => {},
    });
    await one.call("report", { kind: "needs-user", platform: "instagram", stop: "code" });
    for (const [tool, args] of [["open_page", { page: "made" }], ["read_page", {}], ["click", { ref: "1" }], ["type_text", { ref: "1", text: "x" }], ["reenter_password", {}], ["enter_pin", {}]] as const) {
      await expect(one.call(tool, args), tool).rejects.toThrow("the captain is finishing what the page asked");
    }
    // The rest never ask for the tab, which has nothing here but a read.
    writeFileSync(join(folder, "export-a (1).zip"), "made-up");
    expect(list).not.toHaveBeenCalled();
    expect(await one.call("downloads", {})).toEqual({ files: [{ name: "export-c.zip", bytes: 7 }] });
    expect(list).toHaveBeenCalledOnce();
    await one.call("plan", {});
    await one.call("rename_download", { from: "export-a (1).zip", to: "export-b.zip" });
    // Reported again, while it is asked for or once it was given: not asked for a second time, nor written as a stop nobody was asked for. What needs no page still is.
    const again = () => expect(one.call("report", { kind: "needs-user", platform: "instagram", stop: "code" })).rejects.toThrow("the captain was already asked");
    const before = readFileSync(join(folder, "events.jsonl"), "utf8");
    await again();
    const waited = one.call("wait", { seconds: 60 });
    expect(read).not.toHaveBeenCalled();
    finish({ finished: true });
    expect(await waited).toMatchObject({ captain: "finished" });
    await one.call("report", { kind: "needs-user", platform: "instagram", stop: "code" });
    await one.call("report", { kind: "needs-user", platform: "instagram", stop: "download-link" });
    finish({ finished: true });
    await again();
    expect(asked).toBe(2);
    expect(readFileSync(join(folder, "events.jsonl"), "utf8").slice(before.length).trim().split("\n").map((line) => (JSON.parse(line) as { stop: string }).stop)).toEqual(["code", "download-link"]);
    expect(await one.call("wait", { seconds: 60 })).toMatchObject({ captain: "finished" });
    await one.call("read_page", {});
    expect(read).toHaveBeenCalledOnce();
    await expect(one.call("open_page", { page: "elsewhere" })).rejects.toThrow("the round opens only made");

    // A stop no page of its answers is not asked, and keeps nothing shut.
    await one.call("report", { kind: "needs-user", platform: "instagram", stop: "download-link" });
    await expect(one.call("open_page", { page: "elsewhere" })).rejects.toThrow("the round opens only made");

    // The owner is told of a stop by its site, so a name of the round's own making goes no further, nor into the events.
    await expect(one.call("report", { kind: "needs-user", platform: "Your bank", stop: "code" })).rejects.toThrow("a stop is reported with its platform, one of instagram");
    // Whoever collects the events tells the owner of the stops nobody asked them for: a round cannot say one was.
    await one.call("report", { kind: "needs-user", platform: "instagram", stop: "download-link", asked: 1 });
    const events = readFileSync(join(folder, "events.jsonl"), "utf8");
    expect(events).not.toContain("Your bank");
    expect(events.trim().split("\n").slice(-5).map((line) => (JSON.parse(line) as { asked?: unknown }).asked === true)).toEqual([true, true, false, false, false]);
  });

  it("has a stop whose page could not be had end not finished, written as one its owner is not sent to, and any other as before", async () => {
    const seen: unknown[] = [];
    const before = existsSync(join(folder, "events.jsonl")) ? readFileSync(join(folder, "events.jsonl"), "utf8") : "";
    const one = roundBridge({
      name: "made-up-bridge",
      folder,
      rules: { pages: {}, open: [], logins: {}, files: { instagram: /^export-[a-z]+\.zip$/ } },
      downloads: { list: async () => [], find: (name) => join(folder, name), keep: hashed, told: { downloads: "made up", report: "" } },
      tab: () => Promise.reject(new Error("the export browser does not answer")),
      logins: { login: () => { throw new Error("no login in this test"); } },
      ownerStop: ({ stop, tab }) => (stop === "approval" ? async () => (seen.push(tab), { finished: false }) : null),
      say: () => {},
    });
    await one.call("report", { kind: "needs-user", platform: "instagram", stop: "approval" });
    expect(await one.call("wait", { seconds: 60 })).toMatchObject({ captain: "not finished" });
    for (const stop of ["download-link", "pin"]) await one.call("report", { kind: "needs-user", platform: "instagram", stop });
    expect(seen).toEqual([null]);
    const events = readFileSync(join(folder, "events.jsonl"), "utf8").slice(before.length).trim().split("\n").map((line) => JSON.parse(line) as { stop: string; asked?: true });
    expect(events.map(({ stop, asked }) => [stop, asked === true])).toEqual([["approval", true], ["download-link", false], ["pin", false]]);
  });

  it("never lets the round back to a page that could not be cleared of what its owner typed, and tells it to end", async () => {
    const read = vi.fn(async () => "the page");
    const one = roundBridge({
      name: "made-up-bridge",
      folder,
      rules: { pages: {}, open: [], logins: {}, files: { instagram: /^export-[a-z]+\.zip$/ } },
      downloads: { list: async () => [], find: (name) => join(folder, name), keep: hashed, told: { downloads: "made up", report: "" } },
      tab: async () => ({ read }) as unknown as Tab,
      logins: { login: () => { throw new Error("no login in this test"); } },
      ownerStop: () => () => Promise.reject(new Error("the browser would not quit")),
      say: () => {},
    });
    await one.call("report", { kind: "needs-user", platform: "instagram", stop: "code" });
    for (const tool of ["wait", "read_page", "wait"]) await expect(one.call(tool, { seconds: 60 }), tool).rejects.toThrow("report `round`, and end");
    await one.call("report", { kind: "round" });
    expect(read).not.toHaveBeenCalled();
  });

  it("makes its fills as any file of the folder, which the site host's gate reads as its group, unless it is told a mode", async () => {
    await expect(bridge({}).call("reenter_password", {})).rejects.toThrow();
    writeFileSync(join(folder, "plain.txt"), "");
    const mode = (name: string) => statSync(join(folder, name)).mode & 0o777;
    expect(mode("fills.jsonl")).toBe(mode("plain.txt"));
  });

  it("keeps how a sign-in ended for the trail, and tells the round's model how and why, never what the page showed", async () => {
    const login: SavedLogin = { kind: "password", origins: ["https://example.org"], paths: [], dialog: null, username: null, secret: "made-up-password" };
    const answers: SignInAnswer[] = [
      { status: "stopped", page: "https://example.org/settings", typed: ["password"], typedOn: ["https://example.org/settings"], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice", shows: 'usable password box "Password"; it says "made-up words of the page"' },
      { status: "accepted", page: "https://example.org/settings", typed: ["password"], typedOn: ["https://example.org/settings"], why: "the page took the password and asks nothing more" },
    ];
    const asked: SignInOptions[] = [];
    const one = roundBridge({
      name: "made-up-bridge",
      folder,
      rules: { pages: {}, open: [], logins: { password: "made-up-site" }, files: {} },
      downloads: { list: async () => [], find: (name) => join(folder, name), keep: hashed, told: { downloads: "made up", report: "" } },
      tab: async () => ({ login: async (_login: SavedLogin, options: SignInOptions) => (asked.push(options), answers.shift()!) }) as unknown as Tab,
      logins: { login: () => login },
      say: () => {},
    });
    const fills = () => readFileSync(join(folder, "fills.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(await one.call("reenter_password", {})).toEqual({ status: "stopped", typed: ["password"], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice" });
    expect(fills().at(-1)).toMatchObject({ site: "made-up-site", page: "https://example.org/settings", outcome: "stopped", typed: ["password"], shows: 'usable password box "Password"; it says "made-up words of the page"' });
    expect(await one.call("reenter_password", {})).toEqual({ status: "accepted", typed: ["password"] });
    expect(fills().at(-1)).toMatchObject({ site: "made-up-site", outcome: "accepted", typed: ["password"] });
    expect(fills().at(-1)).not.toHaveProperty("why");
    // A round types only where the page asks for the password or PIN itself, never into a page asking only for a username.
    expect(asked).toEqual([{ withSecret: true }, { withSecret: true }]);
  });

  it("runs calls brought at once one at a time, in the order they came", async () => {
    // The wait's second on the test's clock, moved on once the wait has begun: the plan ends only after it.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    onTestFinished(() => void vi.useRealTimers());
    const one = bridge({ instagram: /^export-[a-z]+\.zip$/ });
    const ended: string[] = [];
    const started = Date.now();
    const both = Promise.all([one.call("wait", { seconds: 1 }).then(() => ended.push("wait")), one.call("plan", {}).then(() => ended.push("plan"))]);
    while (vi.getTimerCount() === 0) await new Promise((next) => setImmediate(next));
    await vi.advanceTimersByTimeAsync(999);
    expect(ended).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await both;
    expect(ended).toEqual(["wait", "plan"]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000);
  });
});
