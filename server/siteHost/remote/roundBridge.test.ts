// A round's bridge (roundBridge.ts), run on this Mac against temporary folders, spoken to over MCP's HTTP as a round
// speaks to it, with a made-up round's token. What needs no browser: its tools, its rules on pages and names, a report's
// event, a download locked to the receiver's key and taken out of reach, its calls one at a time, and nothing answered
// to a request without the round's token. No host, no browser, no network beyond this machine's loopback.

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newLockKeys, unlockFile } from "./lock.ts";
import { sealLogin } from "./seal.ts";

const scratch = mkdtempSync(join(tmpdir(), "round-bridge-"));
const state = join(scratch, "state");
const downloads = join(scratch, "downloads");
const locked = join(scratch, "locked");
const keys = newLockKeys();
const port = 18840 + Math.floor(Math.random() * 1000);
const handoverPort = port + 1000;
const bridgeKeys = newLockKeys();
const token = "made-up-round-token-0123456789abcdef";
let bridge: ChildProcess;

beforeAll(async () => {
  for (const folder of [state, downloads, locked]) mkdirSync(folder);
  writeFileSync(join(state, "round.json"), JSON.stringify({ pages: { practice: "https://example.org/made-up/export" }, open: ["https://example.org"], logins: { password: "made-up-site" }, files: { instagram: "^export-[a-z0-9]+\\.zip$", facebook: "^facebook-[a-z0-9]+\\.zip$" } }));
  writeFileSync(join(scratch, "bridge.key"), bridgeKeys.privateKey);
  writeFileSync(join(state, "receiver.pem"), keys.publicKey);
  writeFileSync(join(state, "plan.json"), JSON.stringify({ today: "2026-11-27", tasks: [{ platform: "instagram", do: "check" }], next: [], round: "round-0123456789ab" }));
  writeFileSync(join(state, "settings.json"), JSON.stringify({ rehearse: true }));
  bridge = spawn(process.execPath, ["--no-warnings", join(import.meta.dirname, "roundBridge.ts")], {
    stdio: "ignore",
    env: { ...process.env, ROUND_STATE: state, ROUND_DOWNLOADS: downloads, ROUND_LOCKED: locked, ROUND_PORT: String(port), ROUND_HANDOVER_PORT: String(handoverPort), SITE_BRIDGE_KEY: join(scratch, "bridge.key"), ROUND_TOKEN: token },
  });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`http://127.0.0.1:${port}/health`).then((answer) => answer.ok, () => false)) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("the bridge did not start");
});
afterAll(() => {
  bridge.kill();
  rmSync(scratch, { recursive: true, force: true });
});

let id = 0;
const post = (body: object, authorization: string | null = `Bearer ${token}`) =>
  fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", headers: { "content-type": "application/json", ...(authorization === null ? {} : { authorization }) }, body: JSON.stringify(body) });
const rpc = (method: string, params: object = {}) =>
  fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) }).then((answer) => answer.json() as Promise<{ result: { tools?: Array<{ name: string }>; isError?: boolean; content?: Array<{ text: string }>; structuredContent?: unknown } }>);
const call = async (name: string, args: object = {}) => (await rpc("tools/call", { name, arguments: args })).result;

describe("a round's bridge", () => {
  it("offers the round its tools and no others, and gives it the plan and settings", async () => {
    expect((await rpc("tools/list")).result.tools!.map((tool) => tool.name)).toEqual(["plan", "open_page", "read_page", "click", "type_text", "reenter_password", "enter_pin", "downloads", "rename_download", "report", "wait"]);
    expect((await call("plan")).structuredContent).toEqual({ plan: expect.objectContaining({ round: "round-0123456789ab" }), settings: { rehearse: true } });
    expect(await call("shell", { command: "id" })).toMatchObject({ isError: true, content: [{ text: "there is no tool shell" }] });
  });

  it("opens only the pages its rules name, by name, and no name an object holds of its own", async () => {
    for (const page of ["https://example.org/elsewhere", "constructor", "__proto__"]) expect(await call("open_page", { page })).toMatchObject({ isError: true, content: [{ text: "the round opens only practice" }] });
  });

  it("takes no batch of messages, answering it as one bad request and running none of it", async () => {
    const answer = await post([{ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name: "report", arguments: { kind: "pending", platform: "instagram" } } }]);
    expect(await answer.json()).toEqual({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "a request is one JSON-RPC message: a batch is not taken" } });
    expect(existsSync(join(state, "events.jsonl"))).toBe(false);
  });

  it("renames a download only to a name its rules allow", async () => {
    writeFileSync(join(downloads, "messages (1).zip"), "made-up");
    expect(await call("rename_download", { from: "messages (1).zip", to: "../outside.zip" })).toMatchObject({ isError: true });
    expect(await call("rename_download", { from: "../state/plan.json", to: "export-x.zip" })).toMatchObject({ isError: true });
    expect(await call("rename_download", { from: "messages (1).zip", to: "export-abc.zip" })).toMatchObject({ structuredContent: {} });
    expect((await call("downloads")).structuredContent).toEqual({ files: [{ name: "export-abc.zip", bytes: 7, finished: true }] });
  });

  it("writes a report as one event with its id, time and round; locks each download it names and deletes the readable copy", async () => {
    writeFileSync(join(downloads, "export-def.zip"), "made-up export bytes");
    expect(await call("report", { kind: "downloaded", platform: "instagram", files: ["export-abc.zip", "export-def.zip"] })).toMatchObject({ structuredContent: { written: expect.any(String) } });
    expect(existsSync(join(downloads, "export-def.zip"))).toBe(false);
    expect(readFileSync(join(locked, "export-def.zip.locked")).includes(Buffer.from("made-up export bytes"))).toBe(false);
    await unlockFile(join(locked, "export-def.zip.locked"), join(scratch, "opened.zip"), keys.privateKey);
    expect(readFileSync(join(scratch, "opened.zip"), "utf8")).toBe("made-up export bytes");
    const event = JSON.parse(readFileSync(join(state, "events.jsonl"), "utf8").trim());
    expect(event).toMatchObject({ kind: "downloaded", platform: "instagram", round: "round-0123456789ab", files: [{ name: "export-abc.zip", bytes: 7 }, { name: "export-def.zip", bytes: 20 }] });
    expect(event.files[1].sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("locks nothing and writes no event when any download a report names is refused", async () => {
    writeFileSync(join(downloads, "export-ghi.zip"), "made-up first");
    writeFileSync(join(downloads, "messages (2).zip"), "made-up second");
    const events = () => readFileSync(join(state, "events.jsonl"), "utf8");
    const before = events();
    expect(await call("report", { kind: "downloaded", platform: "instagram", files: ["export-ghi.zip", "messages (2).zip"] })).toMatchObject({ isError: true, content: [{ text: "messages (2).zip is not a name instagram's downloads are reported by (^export-[a-z0-9]+\\.zip$): rename it first" }] });
    expect(await call("report", { kind: "downloaded", platform: "instagram", files: ["export-ghi.zip", "export-ghi.zip"] })).toMatchObject({ isError: true, content: [{ text: "export-ghi.zip is named twice" }] });
    expect(readFileSync(join(downloads, "export-ghi.zip"), "utf8")).toBe("made-up first");
    expect(existsSync(join(locked, "export-ghi.zip.locked"))).toBe(false);
    expect(events()).toBe(before);
    rmSync(join(downloads, "export-ghi.zip"));
    rmSync(join(downloads, "messages (2).zip"));
  });

  it("leaves every download readable, no locked copy and no event, when locking one of them fails", async () => {
    writeFileSync(join(downloads, "export-jkl.zip"), "made-up first");
    writeFileSync(join(downloads, "export-mno.zip"), "made-up second");
    mkdirSync(join(locked, "export-mno.zip.locked"));
    const events = () => readFileSync(join(state, "events.jsonl"), "utf8");
    const before = events();
    expect(await call("report", { kind: "downloaded", platform: "instagram", files: ["export-jkl.zip", "export-mno.zip"] })).toMatchObject({ isError: true });
    expect(readFileSync(join(downloads, "export-jkl.zip"), "utf8")).toBe("made-up first");
    expect(readFileSync(join(downloads, "export-mno.zip"), "utf8")).toBe("made-up second");
    expect(existsSync(join(locked, "export-jkl.zip.locked"))).toBe(false);
    expect(existsSync(join(locked, "export-mno.zip.locked.part"))).toBe(false);
    expect(events()).toBe(before);
    rmSync(join(locked, "export-mno.zip.locked"), { recursive: true });
    rmSync(join(downloads, "export-jkl.zip"));
    rmSync(join(downloads, "export-mno.zip"));
  });

  it("refuses a download reported as another platform's, or with no platform, writing no event", async () => {
    writeFileSync(join(downloads, "facebook-abc.zip"), "made-up facebook export");
    const before = readFileSync(join(state, "events.jsonl"), "utf8");
    expect(await call("report", { kind: "downloaded", platform: "instagram", files: ["facebook-abc.zip"] })).toMatchObject({ isError: true, content: [{ text: "facebook-abc.zip is another platform's download, not instagram's (^export-[a-z0-9]+\\.zip$)" }] });
    expect(await call("report", { kind: "downloaded", files: ["facebook-abc.zip"] })).toMatchObject({ isError: true, content: [{ text: "a download is reported with its platform, one of instagram, facebook" }] });
    expect(await call("report", { kind: "downloaded", platform: "constructor", files: ["facebook-abc.zip"] })).toMatchObject({ isError: true });
    expect(readFileSync(join(state, "events.jsonl"), "utf8")).toBe(before);
    expect(existsSync(join(downloads, "facebook-abc.zip"))).toBe(true);
    rmSync(join(downloads, "facebook-abc.zip"));
  });

  it("refuses a report with a field no event takes, and a download that is not there", async () => {
    expect(await call("report", { kind: "pending", platform: "instagram", "../x": "y" })).toMatchObject({ isError: true });
    expect(await call("report", { kind: "downloaded", platform: "instagram", files: ["export-none.zip"] })).toMatchObject({ isError: true, content: [{ text: 'there is no download "export-none.zip"' }] });
  });

  it("types no login it was not handed, and none its rules do not name, recording each refusal for the trail", async () => {
    expect(await call("reenter_password")).toMatchObject({ isError: true, content: [{ text: "no login for made-up-site was handed to this round" }] });
    expect(await call("enter_pin")).toMatchObject({ isError: true, content: [{ text: "this round has no PIN to type" }] });
    const fills = readFileSync(join(state, "fills.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(fills).toEqual([expect.objectContaining({ site: "made-up-site", outcome: "refused", why: "no login for made-up-site was handed to this round" })]);
  });

  it("takes sealed logins on its loopback hand-over, and opens one only as its own site's when it types", async () => {
    const sealed = sealLogin("made-up-site", { kind: "password", origins: ["https://example.org"], pages: [], username: null, secret: "made-up-password" }, bridgeKeys.publicKey).toString("base64");
    const answer = await fetch(`http://127.0.0.1:${handoverPort}/handover`, { method: "POST", body: `${JSON.stringify({ site: "made-up-site", sealed })}\n` });
    expect(await answer.text()).toBe("1");
    // Handed and opened: what stops it now is the browser this test has none of, never the login.
    const refused = await call("reenter_password");
    expect(refused).toMatchObject({ isError: true });
    expect(refused.content![0]!.text).not.toMatch(/no login|did not open/);
    expect(readFileSync(join(state, "fills.jsonl"), "utf8")).not.toContain("made-up-password");
  });

  it("answers no request without the round's token, doing nothing it asks", async () => {
    const asked = { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name: "report", arguments: { kind: "pending", platform: "forged" } } };
    const before = existsSync(join(state, "events.jsonl")) ? readFileSync(join(state, "events.jsonl"), "utf8") : "";
    for (const authorization of [null, "Bearer made-up-other-token-0123456789abcdef", token]) expect((await post(asked, authorization)).status).toBe(401);
    expect(existsSync(join(state, "events.jsonl")) ? readFileSync(join(state, "events.jsonl"), "utf8") : "").toBe(before);
  });

  it("runs one call at a time: a call made while another runs waits for it to end", async () => {
    const started = Date.now();
    const waiting = call("wait", { seconds: 1 });
    await new Promise((done) => setTimeout(done, 100));
    await call("plan");
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000);
    await waiting;
  });
});

describe("a round's bridge with no round's token", () => {
  it("does not start", () => {
    const ran = spawnSync(process.execPath, ["--no-warnings", join(import.meta.dirname, "roundBridge.ts")], {
      encoding: "utf8",
      timeout: 15_000,
      env: { ...process.env, ROUND_STATE: state, ROUND_DOWNLOADS: downloads, ROUND_LOCKED: locked, ROUND_PORT: String(port + 2000), ROUND_HANDOVER_PORT: String(port + 3000), SITE_BRIDGE_KEY: join(scratch, "bridge.key"), ROUND_TOKEN: "" },
    });
    expect(ran.status).toBe(2);
    expect(ran.stderr).toContain("no round's token");
  });
});
