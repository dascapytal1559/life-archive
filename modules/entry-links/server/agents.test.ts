// The attached links' tools at the agents' door (agents.ts), served by the door itself (server/mcp/) over a folder of
// the test's own and driven by the official MCP client: a facts key lists but never attaches; a key granted
// write:entry-links attaches links to a day and to an entry of the calendar (a made-up logbook row), each with his words
// and the page's title; the same address again is replayed and takes the words given, keeps them when none are given
// and drops them when given empty; what cannot be attached attaches
// nothing, whole; a day's list holds its entries' links, an entry moved takes its links along, and one gone keeps them
// on the day they were attached; entry_links_remove takes them out; the call log keeps no address and no words.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MCP_PATH, setClock, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { addDays, calendarDayOf, wallClock, type CalendarRow } from "life-archive/sdk/server.ts";
import entryLinksModule from "../module.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let factsKey: string;
let writerKey: string;

const today = calendarDayOf(NOW);
const yesterday = addDays(today, -1);
const before = addDays(today, -2);

/** A made-up logbook entry on the calendar, as the logbook would push one (a row of another module's, by its key): a talk watched in the evening. */
const watched: CalendarRow = {
  module: "logbook", origin: "logbook", nativeId: "entry/7", shape: "moment", kind: "logbook_entry", subkind: null,
  at: wallClock(yesterday, "22:12"), atEnd: wallClock(yesterday, "23:14"), day: yesterday, self: true, direction: null, size: null,
  hasContent: false, people: [], facts: { what: "Watched a made-up talk" }, summary: null,
};
const watchedEntry = { module: "logbook", origin: "logbook", native_id: "entry/7" };
const talk = "https://www.example.com/watch?v=made-up-moon-talk";

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  root = await mkdtemp(join(tmpdir(), "life-archive-entry-links-agents-"));
  life = await testingLifeArchive(root, entryLinksModule);
  life.archive.calendar.sink.push("logbook", [watched]);
  const door = testingDoor(life);
  factsKey = door.keys.add("tester", [], NOW);
  writerKey = door.keys.add("albert", ["write:entry-links"], NOW);
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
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
  const content = result.content as Array<{ type: string; text?: string }>;
  return { text: content.map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
}

describe("attaching links", () => {
  it("is not offered to a facts key, which lists them, and start_here says how", async () => {
    const client = await connect(factsKey);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain("entry_links_list");
    expect(tools).not.toContain("entry_links_attach");
    expect(tools).not.toContain("entry_links_remove");
    const guide = (await call(client, "start_here", {})).text;
    expect(guide).toContain("`entry_links_attach` (a write, needs `write:entry-links` (or `write`)");
    expect(guide).toContain("never paste a link into an entry's note or title");
    await client.close();
  });

  it("attaches a link to an entry with the page's title, and the entry's list and its day's show it", async () => {
    const client = await connect(writerKey);
    const answer = await call(client, "entry_links_attach", { entry: watchedEntry, links: [{ url: talk, title: "A made-up talk on icy moons" }] });
    expect(answer.isError, answer.text).toBe(false);
    const { attached, undo } = JSON.parse(answer.text) as { attached: Array<Record<string, unknown>>; undo: string };
    expect(attached).toEqual([
      expect.objectContaining({ link: 1, url: talk, site: "example.com", caption: null, title: "A made-up talk on icy moons", attached_by: "albert", to: { entry: watchedEntry, kind: "logbook_entry", day: yesterday }, replayed: false }),
    ]);
    expect(undo).toBe("entry_links_remove with links [1]");
    const ofEntry = JSON.parse((await call(client, "entry_links_list", { entry: watchedEntry })).text) as { links: Array<{ link: number }> };
    expect(ofEntry.links.map((link) => link.link)).toEqual([1]);
    const ofDay = JSON.parse((await call(client, "entry_links_list", { day: yesterday })).text) as { links: Array<{ link: number }> };
    expect(ofDay.links.map((link) => link.link)).toEqual([1]);
    await client.close();
  });

  it("takes the same address again as the same link, with the words given; a day's own links come before its entries'", async () => {
    const client = await connect(writerKey);
    const again = JSON.parse((await call(client, "entry_links_attach", { entry: watchedEntry, links: [{ url: `  ${talk} `, caption: "The moons one we watched" }] })).text) as { attached: Array<Record<string, unknown>> };
    expect(again.attached).toEqual([expect.objectContaining({ link: 1, caption: "The moons one we watched", title: "A made-up talk on icy moons", replayed: true })]);
    const kept = JSON.parse((await call(client, "entry_links_attach", { entry: watchedEntry, links: [{ url: talk }] })).text) as { attached: Array<Record<string, unknown>> };
    expect(kept.attached).toEqual([expect.objectContaining({ link: 1, caption: "The moons one we watched", title: "A made-up talk on icy moons", replayed: true })]);
    const cleared = JSON.parse((await call(client, "entry_links_attach", { entry: watchedEntry, links: [{ url: talk, caption: "" }] })).text) as { attached: Array<Record<string, unknown>> };
    expect(cleared.attached).toEqual([expect.objectContaining({ link: 1, caption: null, title: "A made-up talk on icy moons", replayed: true })]);
    await call(client, "entry_links_attach", { entry: watchedEntry, links: [{ url: talk, caption: "The moons one we watched" }] });
    // The same address on the day itself is a link of its own.
    const day = JSON.parse((await call(client, "entry_links_attach", { day: yesterday, links: [{ url: talk }, { url: "https://example.org/articles/made-up-bread" }] })).text) as { attached: Array<{ link: number; replayed: boolean; to: unknown }> };
    expect(day.attached.map(({ link, replayed, to }) => ({ link, replayed, to }))).toEqual([{ link: 2, replayed: false, to: { day: yesterday } }, { link: 3, replayed: false, to: { day: yesterday } }]);
    const ofDay = JSON.parse((await call(client, "entry_links_list", { day: yesterday })).text) as { links: Array<{ link: number }> };
    expect(ofDay.links.map((link) => link.link)).toEqual([2, 3, 1]);
    await client.close();
  });

  it("attaches nothing when a link cannot be, the target is wrong, or the day has not begun", async () => {
    const client = await connect(writerKey);
    const refused = async (args: Record<string, unknown>, says: string) => {
      const answer = await call(client, "entry_links_attach", args);
      expect(answer.isError, answer.text).toBe(true);
      expect(answer.text).toContain(says);
    };
    await refused({ day: before, links: [{ url: "https://example.com/fine" }, { url: "javascript:alert(1)" }] }, "link 2: ");
    await refused({ day: before, links: [{ url: "https://someone:secret@example.com/" }] }, "name and password");
    await refused({ day: before, links: [{ url: "https://example.com/j/123?pwd=made-up" }] }, "sign-in key");
    await refused({ day: before, links: [{ url: "https://example.com/a", caption: "\u0000x" }] }, "control character");
    await refused({ day: addDays(today, 1), links: [{ url: "https://example.com/" }] }, "has not begun yet");
    await refused({ links: [{ url: "https://example.com/" }] }, "give a day or an entry, one of the two");
    await refused({ entry: { ...watchedEntry, native_id: "entry/99" }, links: [{ url: "https://example.com/" }] }, "the calendar holds no entry under that key");
    const ofBefore = JSON.parse((await call(client, "entry_links_list", { day: before })).text) as { links: unknown[] };
    expect(ofBefore.links).toEqual([]);
    await client.close();
  });

  it("follows an entry moved to another day, and keeps an entry's gone from the calendar on the day it was attached", async () => {
    const client = await connect(writerKey);
    const list = async (day: string) => (JSON.parse((await call(client, "entry_links_list", { day })).text) as { links: Array<{ link: number; to: Record<string, unknown> }> }).links;
    life.archive.calendar.sink.push("logbook", [{ ...watched, at: wallClock(before, "20:00"), atEnd: null, day: before }]);
    expect((await list(before)).map((link) => link.link)).toEqual([1]);
    expect((await list(yesterday)).map((link) => link.link)).toEqual([2, 3]);
    life.archive.calendar.sink.forget("logbook", [watched]);
    const kept = await list(yesterday);
    expect(kept.map((link) => link.link)).toEqual([2, 3, 1]);
    expect(kept[2]!.to).toEqual({ entry: watchedEntry, gone: "the calendar no longer holds this entry" });
    life.archive.calendar.sink.push("logbook", [watched]);
    await client.close();
  });

  it("removes links by number, all or nothing, and keeps no address or words in the call log", async () => {
    const client = await connect(writerKey);
    const missing = await call(client, "entry_links_remove", { links: [3, 42] });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("no link numbered 42");
    const removed = JSON.parse((await call(client, "entry_links_remove", { links: [3] })).text) as { removed: Array<{ link: number; url: string }> };
    expect(removed.removed).toEqual([expect.objectContaining({ link: 3, url: "https://example.org/articles/made-up-bread" })]);
    const ofDay = JSON.parse((await call(client, "entry_links_list", { day: yesterday })).text) as { links: Array<{ link: number }> };
    expect(ofDay.links.map((link) => link.link)).toEqual([2, 1]);
    const calls = life.archive.coreDb.prepare("SELECT tool, arguments_json FROM mcp_call WHERE tool LIKE 'entry_links_%'").all() as Array<{ tool: string; arguments_json: string }>;
    expect(calls.map((one) => one.tool)).toContain("entry_links_attach");
    for (const one of calls) expect(one.arguments_json).not.toMatch(/example\.(com|org)|moons one|icy moons/);
    await client.close();
  });
});
