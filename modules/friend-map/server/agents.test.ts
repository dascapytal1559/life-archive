// Friend map's tools at the agents' door (agents.ts), served by the door itself (server/mcp/) on made-up people and
// driven by the official MCP client: a facts key looks a person up by name but is not offered the write; a key
// granted write:friend-map logs a call by names as the owner says them, on the platform he names, from a start and an
// end past midnight, as `call add` logs one (People's addCall, a changeset that undoes it); a name that names no one
// person logs nothing and answers the candidates; and neither the answer nor the call log holds the call's note.
// Someone with no account on the platform named is logged on it with none, and anyone may be less than wholly
// involved. A hangout is logged the same way, as `catch-up add` logs one: from a start to an end (past midnight too),
// with others unnamed and anyone's involvement, or a trip over several days.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dayKey, timeOfDay, transaction, wallClock } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import friendMapModule from "../module.ts";
import { callRows, hangoutRows } from "./calendarRows.ts";
import { friendMapOf, type FriendMap } from "./friendMap.ts";
import { ImportSession } from "./write.ts";
import type { ImportedEvent } from "../events.ts";

let root: string;
let life: TestingLifeArchive;
let friendMap: FriendMap;
let server: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let factsKey: string;
let writerKey: string;

/** `events` imported from `platform`, as a connector's import would bring them. */
function importEvents(platform: string, events: ImportedEvent[]): void {
  transaction(friendMap.db, () => {
    const source = Number(friendMap.db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES (?, 'test', 'export', 'test', 0, 'ok')").run(platform).lastInsertRowid);
    const session = new ImportSession(friendMap.db, platform, source, "export");
    for (const event of events) session.apply(event);
  });
}

const account = (key: string, displayName = key, isSelf = false): ImportedEvent => ({ kind: "account", key, keyKind: "name", displayName, isSelf });
const hello = (id: string, conversation: string, sender: string): ImportedEvent => ({
  kind: "message", id, idKind: "platform", conversation, sender, isFromSelf: sender === "Me", sentAt: Date.parse("2026-10-01T09:00:00Z"), type: "text", text: "made-up hello", raw: {},
});

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-friend-map-agents-"));
  life = await testingLifeArchive(root, friendMapModule);
  friendMap = friendMapOf(life.module.context as never);
  // Sam Sample and Sam Other on Discord; Ada Example on Messenger alone.
  importEvents("discord", [
    account("Me", "Me", true), account("samsample", "Sam Sample"), account("samother", "Sam Other"),
    { kind: "conversation", id: "sam", type: "direct", members: ["Me", "samsample"] },
    { kind: "conversation", id: "other", type: "direct", members: ["Me", "samother"] },
    hello("d1", "sam", "samsample"), hello("d2", "other", "samother"),
  ]);
  importEvents("messenger", [
    account("Me", "Me", true), account("Ada Example"),
    { kind: "conversation", id: "ada", type: "direct", members: ["Me", "Ada Example"] },
    hello("m1", "ada", "Ada Example"),
  ]);
  friendMap.people.runRules();
  const door = testingDoor(life);
  keys = door.keys;
  factsKey = keys.add("tester", [], Date.now());
  writerKey = keys.add("g", ["write:friend-map"], Date.now());
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

const loggedCalls = () => (friendMap.db.prepare("SELECT count(*) AS n FROM manual_call").get() as { n: number }).n;

describe("friend_map_people", () => {
  it("is a facts key's, which is not offered the write", async () => {
    const client = await connect(factsKey);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain("friend_map_people");
    expect(tools).not.toContain("friend_map_call_add");
    const guide = await call(client, "start_here", {});
    expect(guide.text).toContain("`friend_map_call_add` (a write, needs `write:friend-map` (or `write`)");
    await client.close();
  });

  it("names the one person a whole name names, with their accounts' platforms and counts, and answers candidates for a part of one", async () => {
    const client = await connect(factsKey);
    const sam = JSON.parse((await call(client, "friend_map_people", { name: "sam sample" })).text) as { found: number | null; people: Array<Record<string, unknown>> };
    expect(sam.found).toEqual(expect.any(Number));
    expect(sam.people).toHaveLength(1);
    const samAccount = { account: expect.any(Number), platform: "discord" };
    expect(sam.people[0]).toMatchObject({ name: "Sam Sample", messages: 1, accounts: [{ platform: "discord", displayName: "Sam Sample", carriesCalls: true, messages: 1 }], calls: { answered: 0 }, callAccount: samAccount });
    expect(sam.people[0]).toMatchObject({ note: "", drafts: [] });
    // The account a call with them on a platform goes on, or why none would.
    const onDiscord = JSON.parse((await call(client, "friend_map_people", { name: "sam sample", platform: "Discord" })).text) as { people: Array<Record<string, unknown>> };
    expect(onDiscord.people[0]).toMatchObject({ callAccount: samAccount });
    const onWhatsApp = JSON.parse((await call(client, "friend_map_people", { name: "sam sample", platform: "whatsapp" })).text) as { people: Array<Record<string, unknown>> };
    expect(onWhatsApp.people[0]).toMatchObject({ callAccount: null, noCallAccount: expect.stringMatching(/^no WhatsApp account for Sam Sample \(#\d+\): a call with them is refused until the owner says which account it was, or to add one \(friend_map_account_add\)$/) });
    expect(await call(client, "friend_map_people", { name: "sam sample", platform: "skype" })).toMatchObject({ isError: true, text: expect.stringMatching(/platform skype is not a platform a call is logged on/) });
    const both = JSON.parse((await call(client, "friend_map_people", { name: "Sam" })).text) as { found: number | null; why: string; people: Array<{ name: string }> };
    expect(both).toMatchObject({ found: null, why: "partial" });
    expect(both.people.map((p) => p.name).sort()).toEqual(["Sam Other", "Sam Sample"]);
    expect(JSON.parse((await call(client, "friend_map_people", { name: "Gus Elsewhere" })).text)).toMatchObject({ found: null, why: "unknown", people: [] });
    await client.close();
  });
});

describe("friend_map_call_add", () => {
  it("logs a call by name on the platform named, from a start and an end past midnight, undone by its changeset", async () => {
    const client = await connect(writerKey);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("friend_map_call_add");
    const written = await call(client, "friend_map_call_add", {
      people: ["Sam Sample"], platform: "Discord", day: "2026-11-11", time: "21:52", end: "01:08", note: "made-up note on the call", why: "log my call with Sam",
    });
    expect(written.isError).toBe(false);
    const answer = JSON.parse(written.text) as { logged: { call: number; people: Array<{ name: string; on: string }> }; changeset: number; undo: string };
    expect(answer.logged).toMatchObject({ start: "2026-11-11 21:52", end: "2026-11-12 01:08", minutes: 196, people: [{ name: "Sam Sample", on: "Discord" }], others: 0, note: true });
    expect(answer.undo).toBe(`npm run archive -- changes undo ${answer.changeset}, or Undo on it in friend map's Changes`);
    expect(written.text).not.toContain("made-up note");
    // As `call add` logs it: one logged call, on Sam's Discord account, its note kept, a changeset with the agent and his words.
    const row = friendMap.people.manualCalls.get(answer.logged.call);
    expect(row).toMatchObject({ duration_seconds: 196 * 60, note: "made-up note on the call" });
    expect(row.account_id).toEqual(expect.any(Number));
    expect(friendMap.changes.show(answer.changeset)).toMatchObject({ action: "call add", description: "g, at the agents' door: log my call with Sam" });
    expect(keys.calls({ agent: "g", last: 1 })[0]).toMatchObject({ tool: "friend_map_call_add", access: "write", ok: true, arguments: { op: "call_add", day: "2026-11-11", time: "21:52", people: 1, platform: "Discord" } });
    expect(JSON.stringify(keys.calls({ agent: "g" }))).not.toContain("made-up note");
    friendMap.changes.undo(answer.changeset, { surface: "cli" });
    expect(loggedCalls()).toBe(0);
    await client.close();
  });

  it("logs nothing when a name names no one person, or the length is muddled", async () => {
    const client = await connect(writerKey);
    const vague = await call(client, "friend_map_call_add", { people: ["Sam"], day: "2026-11-11", time: "21:52", minutes: 30 });
    expect(vague).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: "Sam" is no one's whole name.*#\d+ Sam (Sample|Other)( \[archived\])? on discord; #\d+ Sam (Sample|Other)( \[archived\])? on discord/) });
    const both = await call(client, "friend_map_call_add", { people: ["Ada Example"], day: "2026-11-11", time: "21:52", minutes: 30, end: "22:30" });
    expect(both).toMatchObject({ isError: true, text: expect.stringMatching(/one of the two/) });
    expect(loggedCalls()).toBe(0);
    // A group call by number and name, its length as hours and minutes, on each one's own account.
    const samId = (JSON.parse((await call(client, "friend_map_people", { name: "Sam Other" })).text) as { found: number }).found;
    const group = await call(client, "friend_map_call_add", { people: [`#${samId}`, "ada example"], day: "2026-11-10", time: "8:05", minutes: "1:30" });
    expect(JSON.parse(group.text)).toMatchObject({ logged: { start: "2026-11-10 08:05", minutes: 90, people: [{ name: "Sam Other", on: "Discord" }, { name: "Ada Example", on: "Messenger" }] } });
    await client.close();
  });

  it("refuses, naming them, someone with no account on the platform named, and logs anyone's involvement on each one's account, undone by its changeset", async () => {
    const client = await connect(writerKey);
    const before = loggedCalls();
    const offAccount = await call(client, "friend_map_call_add", { people: ["Sam Sample", "Ada Example"], platform: "discord", day: "2026-11-09", time: "21:00", minutes: 60 });
    expect(offAccount).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: no Discord account for Ada Example \(#\d+\)\. A call is logged on the account it was on: ask the owner which account it was/) });
    expect(offAccount.text).not.toContain("Sam Sample");
    expect(loggedCalls()).toBe(before);
    // Found first: Ada's account, which the call is logged on by number.
    const ada = JSON.parse((await call(client, "friend_map_people", { name: "Ada Example", platform: "messenger" })).text) as { found: number; people: Array<{ callAccount: { account: number } }> };
    const written = await call(client, "friend_map_call_add", {
      people: ["Sam Sample", `#${ada.found}`], platform: "discord", accounts: [ada.people[0]!.callAccount.account], day: "2026-11-09", time: "21:00", minutes: 60, involvement: [{ person: `#${ada.found}`, involvement: 10 }],
    });
    expect(written.isError).toBe(false);
    const answer = JSON.parse(written.text) as { logged: { people: unknown[] }; changeset: number };
    expect(answer.logged.people).toEqual([
      { person: expect.any(Number), name: "Sam Sample", archived: false, on: "Discord", account: expect.any(Number), involvement: 100 },
      { person: ada.found, name: "Ada Example", archived: false, on: "Messenger", account: ada.people[0]!.callAccount.account, involvement: 10 },
    ]);
    const stray = await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: "2026-11-09", time: "21:00", minutes: 60, involvement: [{ person: "Ada Example", involvement: 10 }] });
    expect(stray).toMatchObject({ isError: true, text: expect.stringMatching(/involvement names "Ada Example", who is not among the people given/) });
    const over = await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: "2026-11-09", time: "21:00", minutes: 60, involvement: [{ person: "Sam Sample", involvement: 120 }] });
    expect(over).toMatchObject({ isError: true, text: expect.stringMatching(/whole number from 0 to 100/) });
    expect(loggedCalls()).toBe(before + 2);
    friendMap.changes.undo(answer.changeset, { surface: "cli" });
    expect(loggedCalls()).toBe(before);
    await client.close();
  });
});

const hangouts = () => (friendMap.db.prepare("SELECT count(*) AS n FROM catch_up").get() as { n: number }).n;

describe("friend_map_hangout_add", () => {
  it("logs a hangout by name from a start to an end, with others unnamed, undone by its changeset", async () => {
    const client = await connect(writerKey);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("friend_map_hangout_add");
    const before = hangouts();
    const written = await call(client, "friend_map_hangout_add", {
      people: ["ada example"], day: "2026-11-11", time: "15:45", end: "18:00", others: 4, note: "made-up note on the hangout", why: "log a hangout with Ada plus four",
    });
    expect(written.isError).toBe(false);
    const answer = JSON.parse(written.text) as { logged: { hangout: number }; changeset: number; undo: string };
    expect(answer.logged).toMatchObject({ day: "2026-11-11", time: "15:45", hours: 2.25, people: [{ name: "Ada Example" }], others: 4, note: true });
    expect(answer.undo).toBe(`npm run archive -- changes undo ${answer.changeset}, or Undo on it in friend map's Changes`);
    expect(written.text).not.toContain("made-up note");
    expect(friendMap.people.catchUps.get(answer.logged.hangout)).toMatchObject({ hours: 2.25, others: 4, note: "made-up note on the hangout", trip: null });
    expect(friendMap.changes.show(answer.changeset)).toMatchObject({ action: "catch-up add", description: "g, at the agents' door: log a hangout with Ada plus four" });
    expect(keys.calls({ agent: "g", last: 1 })[0]).toMatchObject({ tool: "friend_map_hangout_add", access: "write", ok: true, arguments: { op: "hangout_add", day: "2026-11-11", time: "15:45", people: 1 } });
    expect(JSON.stringify(keys.calls({ agent: "g" }))).not.toContain("made-up note");
    friendMap.changes.undo(answer.changeset, { surface: "cli" });
    expect(hangouts()).toBe(before);
    await client.close();
  });

  it("logs an end past midnight as the next day's, a trip over several days, and nothing for a vague name or a muddled length", async () => {
    const client = await connect(writerKey);
    const before = hangouts();
    const vague = await call(client, "friend_map_hangout_add", { people: ["Sam", "Ada Example"], day: "2026-11-10", hours: 2 });
    expect(vague).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: "Sam" is no one's whole name/) });
    const both = await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: "2026-11-10", time: "20:00", hours: 2, end: "22:00" });
    expect(both).toMatchObject({ isError: true, text: expect.stringMatching(/one of the two/) });
    const noStart = await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: "2026-11-10", end: "22:00" });
    expect(noStart).toMatchObject({ isError: true, text: expect.stringMatching(/^an end needs the time it started, as he said it/) });
    for (const length of [{ end: "18:00" }, { hours: 3 }]) {
      const tripNoStart = await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: "2026-11-07", until: "2026-11-09", ...length });
      expect(tripNoStart).toMatchObject({ isError: true, text: expect.stringMatching(/^a trip needs the time it started, as he said it: give time with until and end/) });
    }
    expect(hangouts()).toBe(before);
    const late = JSON.parse((await call(client, "friend_map_hangout_add", { people: ["Sam Sample", "Ada Example"], day: "2026-11-10", time: "22:30", end: "01:00", involvement: [{ person: "Sam Sample", involvement: 25 }] })).text);
    expect(late.logged).toMatchObject({ day: "2026-11-10", time: "22:30", hours: 2.5, people: [{ name: "Ada Example", involvement: 100 }, { name: "Sam Sample", involvement: 25 }], others: 0 });
    const trip = JSON.parse((await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: "2026-11-07", time: "09:00", until: "2026-11-09", end: "18:00" })).text);
    expect(trip.logged).toMatchObject({ day: "2026-11-07", trip: { lastDay: "2026-11-09", endTime: "18:00" } });
    expect(trip.logged.hours).toBeGreaterThan(24);
    await client.close();
  });
});

describe("times on a call or hangout logged at the door (start_here's \"Times on anything you log\")", () => {
  /** His made-up message's arrival, on 12 November 2026: the told time each takes, and the time of one with none said. */
  const TOLD = "2026-11-12T20:15:00+11:00";
  const told = Date.parse(TOLD);
  const logged = (text: string) => JSON.parse(text) as { logged: Record<string, unknown> & { call?: number; hangout?: number }; changeset: number };
  const callRow = (id: number) => callRows(friendMap.db).find((row) => row.nativeId === `logged:${friendMap.people.manualCalls.get(id).call_group}`)!;
  const hangoutRow = (id: number) => hangoutRows(friendMap.db).find((row) => row.nativeId === String(id))!;

  it("ends a call with no start said at his message's arrival, as time told, and keeps a start he said as his", async () => {
    const client = await connect(writerKey);
    const before = loggedCalls();
    // Told at 20:15 that it lasted 20 minutes: it ended then, so it began at 19:55 (the captain: "the end").
    const began = told - 20 * 60_000;
    const arrival = logged((await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: dayKey(told), minutes: 20, told: TOLD })).text);
    expect(arrival.logged).toMatchObject({ start: `${dayKey(told)} 19:55`, end: `${dayKey(told)} ${timeOfDay(told)}`, timeBasis: "message_received", told: `${dayKey(told)} ${timeOfDay(told)}`, minutes: 20 });
    expect(keys.calls({ agent: "g", last: 1 })[0]?.arguments).toMatchObject({ op: "call_add", day: dayKey(told), time: "19:55" });
    const first = friendMap.db.prepare("SELECT at, time_basis, untimed, created_at FROM manual_call WHERE id = ?").get(arrival.logged.call!);
    expect({ ...first }).toEqual({ at: began, time_basis: "message_received", untimed: 0, created_at: told });
    expect(callRow(arrival.logged.call!)).toMatchObject({ at: began, toldAt: told, timeBasis: "message_received" });
    expect(callRow(arrival.logged.call!).facts.untimed).toBeUndefined();

    const said = logged((await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: dayKey(told), time: "19:05", minutes: 20, told: TOLD })).text);
    expect(said.logged).toMatchObject({ start: `${dayKey(told)} 19:05`, timeBasis: "user_stated" });
    expect(callRow(said.logged.call!)).toMatchObject({ at: wallClock(dayKey(told), "19:05"), toldAt: told, timeBasis: "user_stated" });
    // Told in the small hours with no start said, for the day before: ending at the arrival, and the call's log says
    // where it went, on the archive's day it was logged for; an hour's hangout told then began the evening before.
    const late = wallClock("2026-11-13", "00:30");
    const small = logged((await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: "2026-11-12", minutes: 10, told: new Date(late).toISOString() })).text);
    expect({ ...friendMap.db.prepare("SELECT at, time_basis FROM manual_call WHERE id = ?").get(small.logged.call!) }).toEqual({ at: late - 10 * 60_000, time_basis: "message_received" });
    expect(keys.calls({ agent: "g", last: 1 })[0]?.arguments).toMatchObject({ op: "call_add", day: "2026-11-12", time: "00:20" });
    const hangout = logged((await call(client, "friend_map_hangout_add", { people: ["Sam Sample"], day: "2026-11-12", hours: 1, told: new Date(late).toISOString() })).text);
    expect(hangout.logged).toMatchObject({ day: "2026-11-12", time: "23:30", hours: 1, timeBasis: "message_received" });
    expect(keys.calls({ agent: "g", last: 1 })[0]?.arguments).toMatchObject({ op: "hangout_add", day: "2026-11-12", time: "23:30" });
    // A time he states in the small hours, logged for the evening before, is that time after its midnight.
    const stated = logged((await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: "2026-11-12", time: "00:15", minutes: 10, told: new Date(late).toISOString() })).text);
    expect(stated.logged).toMatchObject({ start: "2026-11-13 00:15", timeBasis: "user_stated" });
    for (const { changeset } of [stated, hangout, small, said, arrival]) friendMap.changes.undo(changeset, { surface: "cli" });
    expect(loggedCalls()).toBe(before);
    await client.close();
  });

  it("keeps a call his words put earlier on its day with no time, and one for another day than the arrival's by itself", async () => {
    const client = await connect(writerKey);
    const before = loggedCalls();
    const earlier = logged((await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: dayKey(told), untimed: true, minutes: 30, told: TOLD })).text);
    expect(earlier.logged).toMatchObject({ day: dayKey(told), time: null, timeBasis: null, minutes: 30 });
    const kept = friendMap.db.prepare("SELECT at, time_basis, untimed, day, created_at FROM manual_call WHERE id = ?").get(earlier.logged.call!);
    expect({ ...kept }).toEqual({ at: wallClock(dayKey(told), "00:00"), time_basis: null, untimed: 1, day: dayKey(told), created_at: told });
    const row = callRow(earlier.logged.call!);
    expect(row).toMatchObject({ at: wallClock(dayKey(told), "00:00"), atEnd: null, toldAt: told, facts: { untimed: true } });
    expect(row.timeBasis).toBeUndefined();
    // On its date's calendar day, though kept at its midnight, before that day's 06:00.
    const onDay = JSON.parse((await call(client, "calendar_day", { day: dayKey(told) })).text) as { tables: Array<{ table: string; count: number }> };
    expect(onDay.tables.find((table) => table.table === "Calls")?.count).toBe(1);
    const yesterday = logged((await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: "2026-11-11", minutes: 30, told: TOLD })).text);
    expect(yesterday.logged).toMatchObject({ day: "2026-11-11", time: null, timeBasis: null });
    // An end needs a start he said; a stated start with untimed is refused.
    expect(await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: dayKey(told), end: "21:00", told: TOLD })).toMatchObject({ isError: true, text: expect.stringMatching(/^an end needs the time it started/) });
    expect(await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: dayKey(told), time: "19:00", untimed: true, minutes: 5 })).toMatchObject({ isError: true, text: expect.stringMatching(/not both/) });
    // The owner's own change of its start on his page makes it timed, his stated one; one that keeps it keeps it untimed.
    const group = friendMap.people.manualCalls.loggedCall(earlier.logged.call!);
    const asPage = (time: string) => ({ people: group.people.map((p) => ({ personId: p.person.id, accountId: p.accountId })), day: dayKey(told), time, minutes: 45, note: "" });
    friendMap.people.changeCall(earlier.logged.call!, asPage("00:00"));
    expect({ ...friendMap.db.prepare("SELECT untimed, time_basis, duration_seconds FROM manual_call WHERE id = ?").get(earlier.logged.call!) }).toEqual({ untimed: 1, time_basis: null, duration_seconds: 45 * 60 });
    // Moved to another day by its date alone (the page's midnight for one with no time), it still has none.
    friendMap.people.changeCall(earlier.logged.call!, { ...asPage("00:00"), day: "2026-11-10" });
    expect({ ...friendMap.db.prepare("SELECT at, untimed, time_basis, day FROM manual_call WHERE id = ?").get(earlier.logged.call!) }).toEqual({ at: wallClock("2026-11-10", "00:00"), untimed: 1, time_basis: null, day: "2026-11-10" });
    expect(callRow(earlier.logged.call!)).toMatchObject({ day: "2026-11-10", facts: { untimed: true } });
    friendMap.people.changeCall(earlier.logged.call!, asPage("00:00"));
    const timed = friendMap.changes.record({ surface: "cli", action: "call change", description: "made-up page edit" }, () => friendMap.people.changeCall(earlier.logged.call!, asPage("18:00")));
    const now = () => ({ ...friendMap.db.prepare("SELECT untimed, time_basis FROM manual_call WHERE id = ?").get(earlier.logged.call!) });
    expect(now()).toEqual({ untimed: 0, time_basis: "user_stated" });
    expect({ ...friendMap.db.prepare("SELECT day FROM manual_call WHERE id = ?").get(earlier.logged.call!) }).toEqual({ day: null });
    // Its undo puts it back with no time, as it was.
    friendMap.changes.undo(timed.changeset!, { surface: "cli" });
    expect(now()).toEqual({ untimed: 1, time_basis: null });
    friendMap.changes.undo(yesterday.changeset, { surface: "cli" });
    friendMap.people.deleteCall(earlier.logged.call!);
    expect(loggedCalls()).toBe(before);
    await client.close();
  });

  it("keeps a start read from his recorded data with where, an end from it, for a call and a hangout; a time he changes is his, with none", async () => {
    const client = await connect(writerKey);
    const [calls, before] = [loggedCalls(), hangouts()];
    const source = "location history: reached the park 18:40, the phone's recorder";
    const recorded = logged((await call(client, "friend_map_call_add", { people: ["Sam Sample"], day: dayKey(told), time: "18:40", timeSource: source, end: "19:00", told: TOLD })).text);
    expect(recorded.logged).toMatchObject({ start: `${dayKey(told)} 18:40`, end: `${dayKey(told)} 19:00`, timeBasis: "data_recorded", timeSource: source });
    expect({ ...friendMap.db.prepare("SELECT time_basis, time_source FROM manual_call WHERE id = ?").get(recorded.logged.call!) }).toEqual({ time_basis: "data_recorded", time_source: source });
    expect(callRow(recorded.logged.call!)).toMatchObject({ timeBasis: "data_recorded", timeSource: source });
    const hangout = logged((await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: dayKey(told), time: "12:30", timeSource: source, end: "14:00", told: TOLD })).text);
    expect(hangout.logged).toMatchObject({ time: "12:30", hours: 1.5, timeBasis: "data_recorded", timeSource: source });
    expect(hangoutRow(hangout.logged.hangout!)).toMatchObject({ timeBasis: "data_recorded", timeSource: source });
    const { id: _id, people, ...kept } = friendMap.people.catchUps.get(hangout.logged.hangout!);
    friendMap.people.changeCatchUp(hangout.logged.hangout!, { ...kept, time: "12:45", personIds: people.map((p) => p.id) });
    expect(hangoutRow(hangout.logged.hangout!)).toMatchObject({ timeBasis: "user_stated" });
    expect(hangoutRow(hangout.logged.hangout!).timeSource).toBeUndefined();
    friendMap.people.deleteCatchUp(hangout.logged.hangout!);
    friendMap.changes.undo(recorded.changeset, { surface: "cli" });
    expect([loggedCalls(), hangouts()]).toEqual([calls, before]);
    await client.close();
  });

  it("ends a hangout with no start said at the arrival, keeps one his words put earlier or another day on its day, and a start he said as his", async () => {
    const client = await connect(writerKey);
    const before = hangouts();
    const arrival = logged((await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: dayKey(told), hours: 2, told: TOLD })).text);
    // Two hours, told at 20:15: it began at 18:15.
    expect(arrival.logged).toMatchObject({ day: dayKey(told), time: "18:15", hours: 2, timeBasis: "message_received", told: `${dayKey(told)} ${timeOfDay(told)}` });
    expect(hangoutRow(arrival.logged.hangout!)).toMatchObject({ at: told - 2 * 3_600_000, atEnd: told, toldAt: told, timeBasis: "message_received" });
    const earlier = logged((await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: dayKey(told), untimed: true, told: TOLD })).text);
    expect(earlier.logged).toMatchObject({ day: dayKey(told), time: null, timeBasis: null });
    expect(hangoutRow(earlier.logged.hangout!)).toMatchObject({ atEnd: null, toldAt: told });
    expect(hangoutRow(earlier.logged.hangout!).timeBasis).toBeUndefined();
    const yesterday = logged((await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: "2026-11-11", told: TOLD })).text);
    expect(yesterday.logged).toMatchObject({ day: "2026-11-11", time: null, timeBasis: null });
    const said = logged((await call(client, "friend_map_hangout_add", { people: ["Ada Example"], day: dayKey(told), time: "12:30", told: TOLD })).text);
    expect(said.logged).toMatchObject({ time: "12:30", timeBasis: "user_stated" });
    expect({ ...friendMap.db.prepare("SELECT time_basis, created_at FROM catch_up WHERE id = ?").get(said.logged.hangout!) }).toEqual({ time_basis: "user_stated", created_at: told });
    // The owner's own change of its time on his page is his stated one.
    const { id: _id, people, ...kept } = friendMap.people.catchUps.get(arrival.logged.hangout!);
    friendMap.people.changeCatchUp(arrival.logged.hangout!, { ...kept, time: "21:00", personIds: people.map((p) => p.id) });
    expect(hangoutRow(arrival.logged.hangout!)).toMatchObject({ timeBasis: "user_stated" });
    for (const { changeset } of [said, yesterday, earlier]) friendMap.changes.undo(changeset, { surface: "cli" });
    friendMap.people.deleteCatchUp(arrival.logged.hangout!);
    expect(hangouts()).toBe(before);
    await client.close();
  });
});

const everyone = () => (friendMap.db.prepare("SELECT count(*) AS n FROM person").get() as { n: number }).n;

describe("friend_map_person_add", () => {
  it("adds someone new as `person new` does, then a hangout with them logs by name, and the changeset undoes it", async () => {
    const client = await connect(writerKey);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("friend_map_person_add");
    const before = everyone();
    const written = await call(client, "friend_map_person_add", { name: "Noor Placeholder", location: "Brisbane", tags: ["climbing"], note: "made-up note on Noor", why: "met Noor at the gym" });
    expect(written.isError).toBe(false);
    const answer = JSON.parse(written.text) as { added: { person: number }; changeset: number; undo: string };
    expect(answer.added).toMatchObject({ name: "Noor Placeholder", location: "Brisbane", tags: ["climbing"], note: true });
    expect(written.text).not.toContain("made-up note");
    expect(friendMap.changes.show(answer.changeset)).toMatchObject({ action: "person new", description: "g, at the agents' door: met Noor at the gym" });
    expect(keys.calls({ agent: "g", last: 1 })[0]).toMatchObject({ tool: "friend_map_person_add", access: "write", ok: true, arguments: { op: "person_new", location: true, tags: 1 } });
    const hangout = await call(client, "friend_map_hangout_add", { people: ["Noor Placeholder"], day: "2026-11-11", hours: 1 });
    expect(JSON.parse(hangout.text)).toMatchObject({ logged: { people: [{ person: answer.added.person, name: "Noor Placeholder" }] } });
    friendMap.changes.undo(JSON.parse(hangout.text).changeset, { surface: "cli" });
    friendMap.changes.undo(answer.changeset, { surface: "cli" });
    expect(everyone()).toBe(before);
    await client.close();
  });

  it("refuses a name someone already has, naming them, unless anyway; a facts key is not offered it", async () => {
    const writer = await connect(writerKey);
    const before = everyone();
    const taken = await call(writer, "friend_map_person_add", { name: "ada example" });
    expect(taken).toMatchObject({ isError: true, text: expect.stringMatching(/^nobody added: someone already has the name or alias "ada example" \(#\d+ Ada Example\)/) });
    expect(everyone()).toBe(before);
    const second = JSON.parse((await call(writer, "friend_map_person_add", { name: "Ada Example", anyway: true })).text) as { added: { person: number }; changeset: number };
    expect(everyone()).toBe(before + 1);
    friendMap.changes.undo(second.changeset, { surface: "cli" });
    await writer.close();
    const reader = await connect(factsKey);
    expect((await reader.listTools()).tools.map((t) => t.name)).not.toContain("friend_map_person_add");
    await reader.close();
  });
});

describe("friend_map_account_add", () => {
  it("identifies first: a call refused for want of an account, the account added on his word, then the call logged on it", async () => {
    const client = await connect(writerKey);
    const before = loggedCalls();
    const ada = JSON.parse((await call(client, "friend_map_people", { name: "Ada Example", platform: "whatsapp" })).text) as { found: number; people: Array<Record<string, unknown>> };
    expect(ada.people[0]).toMatchObject({ callAccount: null, noCallAccount: expect.stringMatching(/^no WhatsApp account for Ada Example .*or to add one \(friend_map_account_add\)$/) });
    const refused = await call(client, "friend_map_call_add", { people: [`#${ada.found}`], platform: "whatsapp", day: "2026-11-09", time: "21:00", minutes: 20 });
    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/no WhatsApp account for Ada Example .*whether to add one \(friend_map_account_add/) });
    const added = await call(client, "friend_map_account_add", { person: ada.found, platform: "WhatsApp", handle: "+61 491 570 006", why: "yes, add Ada's WhatsApp" });
    expect(added.isError).toBe(false);
    const answer = JSON.parse(added.text) as { added: { account: number }; changeset: number; undo: string };
    expect(answer.added).toMatchObject({ platform: "whatsapp", handle: "+61491570006", person: ada.found, name: "Ada Example" });
    expect(friendMap.changes.show(answer.changeset)).toMatchObject({ action: "person account-add", description: "g, at the agents' door: yes, add Ada's WhatsApp" });
    expect(keys.calls({ agent: "g", last: 1 })[0]).toMatchObject({ tool: "friend_map_account_add", ok: true, arguments: { op: "account_add", person: ada.found, platform: "WhatsApp" } });
    // Twice is refused, naming whose it is.
    expect(await call(client, "friend_map_account_add", { person: ada.found, platform: "whatsapp", handle: "+61491570006" }))
      .toMatchObject({ isError: true, text: `that WhatsApp account is here already: account ${answer.added.account}, theirs already` });
    const logged = JSON.parse((await call(client, "friend_map_call_add", { people: [`#${ada.found}`], platform: "whatsapp", day: "2026-11-09", time: "21:00", minutes: 20 })).text) as { changeset: number; logged: { people: unknown[] } };
    expect(logged.logged.people).toEqual([expect.objectContaining({ person: ada.found, on: "WhatsApp", account: answer.added.account })]);
    friendMap.changes.undo(logged.changeset, { surface: "cli" });
    friendMap.changes.undo(answer.changeset, { surface: "cli" });
    expect(loggedCalls()).toBe(before);
    expect(JSON.parse((await call(client, "friend_map_people", { name: `#${ada.found}`, platform: "whatsapp" })).text)).toMatchObject({ people: [{ callAccount: null }] });
    await client.close();
  });
});
