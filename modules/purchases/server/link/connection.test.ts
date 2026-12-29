// The Link connection's own contract, on a made-up Link: the device sign-in asks only what a purchase needs, a grant of
// more (his financial data above all) is refused and taken back, the connection is kept his alone, and its access token
// is renewed before it runs out.

import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { accessTokens, askSignIn, awaitSignIn, beginSignIn, beyondAsked, connectionFile, disconnect, keepConnection, LinkConnectionError, type LinkTokens, readConnection } from "./connection.ts";

let folder: string;
let file: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "purchases-link-"));
  file = join(folder, "link", "connection.json");
});
afterEach(() => rm(folder, { recursive: true, force: true }));

/** A made-up Link sign-in server: each call's path and form kept, each answered by `answer`. */
function madeUpLink(answer: (path: string, form: URLSearchParams) => { status: number; body: unknown }) {
  const calls: Array<{ path: string; form: URLSearchParams }> = [];
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const form = new URLSearchParams(String(init?.body ?? ""));
    calls.push({ path, form });
    const { status, body } = answer(path, form);
    return new Response(JSON.stringify(body), { status });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const granted = { access_token: "made-up-access", refresh_token: "made-up-refresh", expires_in: 3600, token_type: "Bearer", scope: "userinfo:read,payment_methods.agentic" };
const kept = (over: Partial<LinkTokens> = {}): LinkTokens => ({ access_token: "a1", refresh_token: "r1", expires_at: 10_000_000, scope: "userinfo:read payment_methods.agentic", authorization_details: [], connected_at: 1, ...over });

it("begins a sign-in asking only his name and addresses and spend requests, under the archive's own label", async () => {
  const link = madeUpLink(() => ({ status: 200, body: { device_code: "dc", user_code: "made-up-phrase", verification_uri: "https://app.link.com/device/setup", verification_uri_complete: "https://app.link.com/device/setup?code=made-up-phrase", expires_in: 600, interval: 5 } }));
  const signIn = await beginSignIn(link.fetch, 1000, "a-made-up-mac");
  expect(signIn).toEqual({ deviceCode: "dc", phrase: "made-up-phrase", url: "https://app.link.com/device/setup?code=made-up-phrase", expiresAt: 601_000, everyMs: 5000 });
  const form = link.calls[0]!.form;
  expect(link.calls[0]!.path).toBe("/device/code");
  expect(form.get("scope")).toBe("userinfo:read payment_methods.agentic");
  expect(form.get("connection_label")).toBe("Life archive on a-made-up-mac");
  expect([...form.keys()].filter((key) => key.startsWith("authorization_details"))).toEqual([]);
});

it("waits for his approval at Link's pace, slower when Link asks, and answers the tokens", async () => {
  const answers = [
    { status: 400, body: { error: "authorization_pending" } },
    { status: 400, body: { error: "slow_down" } },
    { status: 200, body: granted },
  ];
  const link = madeUpLink(() => answers.shift()!);
  const waits: number[] = [];
  const tokens = await awaitSignIn({ deviceCode: "dc", phrase: "p", url: "u", expiresAt: Number.MAX_SAFE_INTEGER, everyMs: 5000 }, link.fetch, async (ms) => void waits.push(ms), () => 2000);
  expect(waits).toEqual([5000, 5000, 10_000]);
  expect(tokens).toMatchObject({ access_token: "made-up-access", refresh_token: "made-up-refresh", expires_at: 3_602_000, connected_at: 2000 });
});

it("says why Link would not connect: declined, ran out, or his account not eligible in Link's own words", async () => {
  const refusal = async (body: unknown) => askSignIn({ deviceCode: "dc" }, madeUpLink(() => ({ status: 400, body })).fetch).then(() => null, (error: LinkConnectionError) => error);
  expect((await refusal({ error: "access_denied" }))?.code).toBe("declined");
  expect((await refusal({ error: "expired_token" }))?.code).toBe("expired");
  const eligibility = { "payment_methods.agentic": { eligible: false, ineligibility_reasons: ["unsupported_country"] } };
  const notEligible = await refusal({ error: "authorization_failed", scope_eligibility: eligibility });
  expect(notEligible?.code).toBe("not-eligible");
  expect(notEligible?.eligibility).toEqual(eligibility);
});

it("refuses and takes back at Link a grant of more than was asked, his financial data above all", async () => {
  expect(beyondAsked({ scope: "userinfo:read,payment_methods.agentic", authorization_details: [] })).toBeNull();
  expect(beyondAsked({ scope: "userinfo:read payment_methods.agentic financial_insights.transactions.read", authorization_details: [] })).toMatch(/financial_insights\.transactions\.read/);
  expect(beyondAsked({ scope: null, authorization_details: [{ type: "source", actions: ["read_balances"] }] })).toMatch(/financial data/);
  const link = madeUpLink((path) => (path === "/device/token" ? { status: 200, body: { ...granted, authorization_details: [{ type: "source", actions: ["read_link_transactions"] }] } } : { status: 200, body: {} }));
  await expect(askSignIn({ deviceCode: "dc" }, link.fetch)).rejects.toMatchObject({ code: "too-much" });
  expect(link.calls.filter((call) => call.path === "/device/revoke").map((call) => call.form.get("token"))).toEqual(["made-up-refresh", "made-up-access"]);
});

it("keeps the connection his alone, outside the archive's folder, and forgets it on disconnect after revoking it", async () => {
  expect(connectionFile({}, "/home/made-up", "darwin")).toBe("/home/made-up/Library/Application Support/LifeArchive/link/connection.json");
  expect(connectionFile({}, "/home/made-up", "linux")).toBe("/home/made-up/.local/share/life-archive/link/connection.json");
  expect(connectionFile({ LIFE_ARCHIVE_LINK_CONNECTION: "/elsewhere.json" })).toBe("/elsewhere.json");
  await keepConnection(kept(), file);
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  expect((await stat(join(folder, "link"))).mode & 0o777).toBe(0o700);
  expect(await readConnection(file)).toEqual(kept());
  const link = madeUpLink(() => ({ status: 200, body: {} }));
  expect(await disconnect(file, link.fetch)).toBe(true);
  expect(await readConnection(file)).toBeNull();
  expect(link.calls.map((call) => call.form.get("token"))).toEqual(["r1", "a1"]);
  expect(await disconnect(file, link.fetch)).toBe(false);
});

it("hands the kept access token while it lasts, renews it a minute before it runs out or on Link's 401, and keeps the renewal", async () => {
  await keepConnection(kept({ expires_at: 100_000 }), file);
  let n = 0;
  const link = madeUpLink((_path, form) => {
    expect(form.get("grant_type")).toBe("refresh_token");
    n += 1;
    return { status: 200, body: { ...granted, access_token: `a${n + 1}`, refresh_token: `r${n + 1}` } };
  });
  let now = 10_000;
  const token = accessTokens(file, link.fetch, () => now);
  expect(await token()).toBe("a1");
  now = 50_000;
  expect(await Promise.all([token(), token()])).toEqual(["a2", "a2"]);
  expect(link.calls).toHaveLength(1);
  expect(await readConnection(file)).toMatchObject({ access_token: "a2", refresh_token: "r2", connected_at: 1 });
  expect(await token({ forceRefresh: true })).toBe("a3");
});

it("takes the renewal another process kept a moment ago, when Link no longer takes the refresh token both held", async () => {
  await keepConnection(kept({ expires_at: 0 }), file);
  // The other process renews first, so Link refuses this one's refresh token.
  const raced = (async () => {
    await keepConnection(kept({ access_token: "theirs", refresh_token: "r-theirs", expires_at: 10_000_000 }), file);
    return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
  }) as unknown as typeof globalThis.fetch;
  expect(await accessTokens(file, raced, () => 10_000)()).toBe("theirs");
  await keepConnection(kept({ expires_at: 0 }), file);
  const refused = madeUpLink(() => ({ status: 400, body: { error: "invalid_grant" } }));
  await expect(accessTokens(file, refused.fetch, () => 10_000)()).rejects.toMatchObject({ code: "expired" });
});

it("refuses without a connection, and refuses a kept one that holds more than the archive asks", async () => {
  await expect(accessTokens(file)()).rejects.toMatchObject({ code: "not-connected" });
  await keepConnection(kept({ authorization_details: [{ type: "source", actions: ["read_balances"] }] }), file);
  await expect(accessTokens(file)()).rejects.toMatchObject({ code: "too-much" });
});
