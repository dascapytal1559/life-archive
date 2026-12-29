// The logbook's tools at the agents' door (agents.ts), served by the door itself (server/mcp/) over a folder of the
// test's own and driven by the official MCP client: a facts key is not offered them; a key granted write:logbook logs
// an entry with a time and an end past midnight, one with no time, and one over several days, each a row of the
// calendar at once (the Logbook table's, and calendar_day's), the note in neither the answer, the calendar nor the call
// log; what it cannot place logs nothing; logbook_remove takes one out of the logbook and the calendar, answering
// its number, day and time and never what it was; and the calendar is what a rebuild makes from the logbook. Its times
// follow the archive's one rule (start_here's "Times on anything you log"): none said is when he told it, marked so; one
// read from his recorded data says where.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MCP_PATH, NO_FILTERS, setClock, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { addDays, calendarDayOf, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import logbookModule from "../module.ts";
import { LOGBOOK_TAB } from "./tab.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let factsKey: string;
let writerKey: string;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-agents-"));
  life = await testingLifeArchive(root, logbookModule);
  const door = testingDoor(life);
  keys = door.keys;
  factsKey = keys.add("tester", [], NOW);
  writerKey = keys.add("rituals-agent", ["write:logbook"], NOW);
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
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

const tableRows = () => LOGBOOK_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).rows;

describe("logbook", () => {
  it("is not offered to a facts key", async () => {
    const client = await connect(factsKey);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).not.toContain("logbook_add");
    expect(tools).not.toContain("logbook_remove");
    expect((await call(client, "start_here", {})).text).toContain("`logbook_add` (a write, needs `write:logbook` (or `write`)");
    await client.close();
  });

  it("logs entries timed, untimed and over several days onto the calendar at once, never their notes, and takes one out", async () => {
    const client = await connect(writerKey);
    const timed = await call(client, "logbook_add", { what: "Late film", day: "2026-11-10", time: "22:30", end: "01:05", note: "made-up note on the film", why: "log the film I saw" });
    expect(timed.isError).toBe(false);
    const answer = JSON.parse(timed.text) as { logged: { entry: number }; undo: string };
    expect(answer.logged).toEqual({ entry: 1, what: "Late film", day: "2026-11-10", time: "22:30", end: "2026-11-11 01:05", note: true });
    expect(answer.undo).toBe("logbook_remove with entry 1");
    expect(timed.text).not.toContain("made-up note");
    expect(JSON.parse((await call(client, "logbook_add", { what: "Haircut", day: "2026-11-11" })).text).logged).toEqual({ entry: 2, what: "Haircut", day: "2026-11-11", time: null, note: false });
    expect(JSON.parse((await call(client, "logbook_add", { what: "Weekend away alone", day: "2026-11-07", until: "2026-11-09" })).text).logged).toMatchObject({ entry: 3, until: "2026-11-09" });
    // The table says a row's day once, in When: no column of its own for it.
    expect(LOGBOOK_TAB.spec.columns.map((column) => column.label)).toEqual(["When", "What", "Ended", "Until", "Note"]);
    expect(tableRows().map((r) => r.cells)).toEqual([
      // An entry with no time is on its date alone, in When; its last day is written the same way.
      { when: "7 Nov 2026", day: "2026-11-07", what: "Weekend away alone", ends: null, until: "9 Nov 2026", lastDay: "2026-11-09", note: null },
      { when: Date.parse("2026-11-10T22:30:00+11:00"), day: "2026-11-10", what: "Late film", ends: Date.parse("2026-11-11T01:05:00+11:00"), until: null, lastDay: null, note: "Yes" },
      { when: "11 Nov 2026", day: "2026-11-11", what: "Haircut", ends: null, until: null, lastDay: null, note: null },
    ]);
    expect(keys.calls({ agent: "rituals-agent", last: 3 }).at(-1)).toMatchObject({ tool: "logbook_add", access: "write", ok: true, arguments: { op: "logbook_add", day: "2026-11-10", time: "22:30", end: true } });
    expect(JSON.stringify(keys.calls({ agent: "rituals-agent" }))).not.toContain("made-up note");
    // calendar_day, every key's, lists the evening's entry with the rest of the day.
    const reader = await connect(factsKey);
    const day = JSON.parse((await call(reader, "calendar_day", { day: "2026-11-10" })).text) as { tables: Array<{ table: string; rows: Array<Record<string, unknown>> }> };
    expect(day.tables.find((t) => t.table === "Logbook")?.rows).toEqual([{ When: "2026-11-10T22:30:00+11:00", What: "Late film", Ended: "2026-11-11T01:05:00+11:00", Until: null, Note: "Yes", entry: { module: "logbook", origin: "logbook", native_id: "entry/1" } }]);
    expect(JSON.stringify(day)).not.toContain("made-up note");
    // One with no time is its own date's, though its midnight is before that calendar day's 06:00.
    const next = JSON.parse((await call(reader, "calendar_day", { day: "2026-11-11" })).text) as typeof day;
    expect(next.tables.find((t) => t.table === "Logbook")).toMatchObject({ count: 1, rows: [{ When: "11 Nov 2026", What: "Haircut" }] });
    // One over several days is on each of its dates, as the calendar draws it.
    const middle = JSON.parse((await call(reader, "calendar_day", { day: "2026-11-08" })).text) as typeof day;
    expect(middle.tables.find((t) => t.table === "Logbook")).toMatchObject({ count: 1, rows: [{ When: "7 Nov 2026", What: "Weekend away alone", Until: "9 Nov 2026" }] });
    await reader.close();
    expect(life.archive.calendar.drift()).toEqual([]);
    const removed = await call(client, "logbook_remove", { entry: 2 });
    // Its number, day and time, never what it was: the answer stays in the agent's transcript.
    expect(JSON.parse(removed.text)).toEqual({ erased: { entry: 2, day: "2026-11-11", time: null } });
    expect(tableRows().map((r) => r.cells.what)).toEqual(["Weekend away alone", "Late film"]);
    expect(await call(client, "logbook_remove", { entry: 2 })).toMatchObject({ isError: true, text: "there is no logbook entry 2" });
    expect(life.archive.calendar.drift()).toEqual([]);
    await client.close();
  });

  it("logs nothing it cannot place: a day to come, an end with no start, an end before its start, both an end and a last day", async () => {
    const client = await connect(writerKey);
    const before = tableRows().length;
    const refusals = await Promise.all([
      call(client, "logbook_add", { what: "Later", day: "2999-01-01" }),
      call(client, "logbook_add", { what: "No start", day: "2026-11-10", end: "18:00" }),
      call(client, "logbook_add", { what: "Backwards", day: "2026-11-10", time: "18:00", end: "2026-11-10 17:00" }),
      call(client, "logbook_add", { what: "Both", day: "2026-11-10", time: "09:00", end: "10:00", until: "2026-11-12" }),
    ]);
    expect(refusals.map((r) => [r.isError, r.text])).toEqual([
      [true, "nothing logged: 2999-01-01 is after today: the logbook keeps what happened"],
      [true, "nothing logged: an end needs the time it started"],
      [true, "nothing logged: it ends before it starts"],
      [true, "nothing logged: give when it ended (end) or its last day (until), not both"],
    ]);
    expect(tableRows().length).toBe(before);
    await client.close();
  });

  it("places an entry by the one rule: when he told it with none said, marked so; his time; none when his words put it earlier", async () => {
    const client = await connect(writerKey);
    // His message arrived a minute ago: its archive day (06:00 to 06:00), which every answer gives, the small hours among it.
    const told = NOW - 60_000;
    const day = calendarDayOf(told);
    const add = async (args: Record<string, unknown>) => JSON.parse((await call(client, "logbook_add", { told: new Date(told).toISOString(), ...args })).text) as { logged: Record<string, unknown> & { entry: number } };
    const onCalendar = (entry: number) =>
      life.reads().calendar.prepare("SELECT at, told_at AS toldAt, time_basis AS timeBasis FROM event WHERE module = 'logbook' AND native_id = ?").get(`entry/${entry}`) as Record<string, unknown>;
    const minute = (ms: number) => Math.floor(ms / 60_000) * 60_000;

    // No time said: the arrival, as time told.
    const arrival = (await add({ what: "Made-up stretch", day })).logged;
    expect(arrival).toMatchObject({ day, time: timeOfDay(told), timeTold: true });
    expect(onCalendar(arrival.entry)).toEqual({ at: minute(told), toldAt: told, timeBasis: "message_received" });
    // His time, and "just now" (the arrival's time given as his): said.
    const said = (await add({ what: "Made-up dentist", day, time: "06:05" })).logged;
    expect(said).toEqual({ entry: said.entry, what: "Made-up dentist", day, time: "06:05", note: false });
    expect(onCalendar(said.entry)).toMatchObject({ toldAt: told, timeBasis: "user_stated" });
    const justNow = (await add({ what: "Made-up walk", day, time: timeOfDay(told) })).logged;
    expect(justNow.timeTold).toBeUndefined();
    expect(onCalendar(justNow.entry)).toMatchObject({ at: minute(told), timeBasis: "user_stated" });
    // His words put it earlier ("this morning"): none, on its day.
    const earlier = (await add({ what: "Made-up scan", day, untimed: true })).logged;
    expect(earlier).toMatchObject({ day, time: null });
    expect(onCalendar(earlier.entry)).toMatchObject({ toldAt: told, timeBasis: null });
    // A day that is not the arrival's is none by itself.
    const before = (await add({ what: "Made-up haircut", day: addDays(day, -2) })).logged;
    expect(before).toMatchObject({ day: addDays(day, -2), time: null });
    expect(await call(client, "logbook_add", { what: "Both", day, time: "09:00", untimed: true })).toEqual({ isError: true, text: "nothing logged: give a stated time or untimed, not both" });
    expect(await call(client, "logbook_add", { what: "Later", day, told: new Date(NOW + 3_600_000).toISOString() })).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: told .* is still to come/) });

    // An end needs his start: one from the arrival would make its length up.
    expect(await call(client, "logbook_add", { what: "Made-up meeting", day, end: "23:59" })).toEqual({ isError: true, text: "nothing logged: an end needs the time it began, as he said it" });
    // An edit giving an end to a start from the arrival is refused as well; one giving its start with it is kept.
    const moved = (await add({ what: "Made-up errand", day })).logged;
    expect(await call(client, "logbook_edit", { entry: moved.entry, end: "23:59" })).toEqual({ isError: true, text: "nothing changed: an end needs the time it began, as he said it" });
    expect(onCalendar(moved.entry)).toMatchObject({ timeBasis: "message_received" });
    // An edit that leaves the time, its day alone moved, keeps the time told: he never said the time.
    await call(client, "logbook_edit", { entry: moved.entry, what: "Made-up errands" });
    expect(onCalendar(moved.entry)).toMatchObject({ timeBasis: "message_received" });
    await call(client, "logbook_edit", { entry: moved.entry, day: addDays(day, -1) });
    expect(onCalendar(moved.entry)).toMatchObject({ timeBasis: "message_received" });
    await call(client, "logbook_edit", { entry: moved.entry, time: "08:00", end: "09:00" });
    expect(onCalendar(moved.entry)).toMatchObject({ timeBasis: "user_stated" });
    // A day given with a small-hours time is the archive's day: that time after its midnight, as logbook_add takes it, and answered as given.
    const night = JSON.parse((await call(client, "logbook_edit", { entry: moved.entry, day: addDays(day, -3), time: "00:15", end: "" })).text) as { edited: Record<string, unknown> };
    expect(night.edited).toMatchObject({ day: addDays(day, -3), time: "00:15" });
    expect(onCalendar(moved.entry)).toMatchObject({ at: wallClock(addDays(day, -2), "00:15") });
    // A time or a day given alone keeps the other as the entry's own, its day the archive day it is on now.
    const edit = async (args: Record<string, unknown>) => (JSON.parse((await call(client, "logbook_edit", { entry: moved.entry, ...args })).text) as { edited: Record<string, unknown> }).edited;
    expect(await edit({ time: "23:00" })).toMatchObject({ day: addDays(day, -3), time: "23:00" });
    expect(await edit({ time: "00:30" })).toMatchObject({ day: addDays(day, -3), time: "00:30" });
    expect(await edit({ day: addDays(day, -5) })).toMatchObject({ day: addDays(day, -5), time: "00:30" });
    expect(onCalendar(moved.entry)).toMatchObject({ at: wallClock(addDays(day, -4), "00:30") });
    expect(await edit({ time: "" })).toMatchObject({ day: addDays(day, -5), time: null });

    // An edit that gives the time is his word: said; its undo puts back the time told.
    const edited = JSON.parse((await call(client, "logbook_edit", { entry: arrival.entry, time: timeOfDay(told) })).text) as { edited: Record<string, unknown>; changed: string[]; edit: number };
    expect(edited.edited.timeTold).toBeUndefined();
    expect(edited.changed).toEqual(["time"]);
    expect(onCalendar(arrival.entry)).toMatchObject({ timeBasis: "user_stated" });
    await call(client, "logbook_undo", { edit: edited.edit });
    expect(onCalendar(arrival.entry)).toMatchObject({ timeBasis: "message_received" });
    // Its time cleared, so is how it was known.
    await call(client, "logbook_edit", { entry: arrival.entry, time: "" });
    expect(onCalendar(arrival.entry)).toMatchObject({ timeBasis: null });
    expect(life.archive.calendar.drift()).toEqual([]);
    for (const entry of [arrival, said, justNow, earlier, before, moved]) await call(client, "logbook_remove", { entry: entry.entry });
    await client.close();
  });

  it("takes a time read from his recorded data when he asks for it, saying where, on the calendar and in its drawer; an edit moves one to it, and its undo back", async () => {
    const client = await connect(writerKey);
    const day = addDays(calendarDayOf(NOW), -1);
    const source = "location history: reached the park 17:48, the phone's recorder";
    const onCalendar = (entry: number) =>
      life.reads().calendar.prepare("SELECT id, time_basis AS timeBasis, time_source AS timeSource FROM event WHERE module = 'logbook' AND native_id = ?").get(`entry/${entry}`) as { id: number; timeBasis: string | null; timeSource: string | null };
    const ride = (JSON.parse((await call(client, "logbook_add", { what: "Made-up ride", day, time: "17:12", timeSource: source })).text) as { logged: Record<string, unknown> & { entry: number } }).logged;
    expect(ride).toEqual({ entry: ride.entry, what: "Made-up ride", day, time: "17:12", timeSource: source, note: false });
    expect(onCalendar(ride.entry)).toMatchObject({ timeBasis: "data_recorded", timeSource: source });
    expect(LOGBOOK_TAB.detail(life.reads(), String(onCalendar(ride.entry).id)).more).toContainEqual({ label: "Its time", kind: "text", value: `From recorded data: ${source}` });
    // It needs the time it names, and says where.
    expect(await call(client, "logbook_add", { what: "Made-up ride", day, timeSource: source })).toEqual({ isError: true, text: "nothing logged: a time read from his recorded data needs that time: give `time` with `timeSource`" });

    // An entry with his time, moved to one read from his records; undone, as he said it; a time said after, said.
    const said = (JSON.parse((await call(client, "logbook_add", { what: "Made-up walk", day, time: "09:00" })).text) as { logged: { entry: number } }).logged;
    const moved = JSON.parse((await call(client, "logbook_edit", { entry: said.entry, time: "09:04", timeSource: source })).text) as { edited: Record<string, unknown>; changed: string[]; edit: number };
    expect(moved.edited).toMatchObject({ time: "09:04", timeSource: source });
    expect(moved.changed).toEqual(["time"]);
    expect(onCalendar(said.entry)).toMatchObject({ timeBasis: "data_recorded", timeSource: source });
    await call(client, "logbook_undo", { edit: moved.edit });
    expect(onCalendar(said.entry)).toMatchObject({ timeBasis: "user_stated", timeSource: null });
    await call(client, "logbook_edit", { entry: ride.entry, time: "17:15" });
    expect(onCalendar(ride.entry)).toMatchObject({ timeBasis: "user_stated", timeSource: null });
    expect(await call(client, "logbook_edit", { entry: ride.entry, timeSource: source })).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing changed: a time read from his recorded data comes with that time/) });
    expect(life.archive.calendar.drift()).toEqual([]);
    for (const entry of [ride, said]) await call(client, "logbook_remove", { entry: entry.entry });
    await client.close();
  });

  it("reads a day as the archive's: a meal at 00:20 after the evening of the 20th is the 20th's, answered so, and what it answers given back moves nothing", async () => {
    const client = await connect(writerKey);
    const reader = await connect(factsKey);
    type Read = { day: string; entries: Array<Record<string, unknown> & { entry: number }> };
    const read = async (day: string) => JSON.parse((await call(reader, "logbook_read", { day })).text) as Read;
    const add = async (args: Record<string, unknown>) => (JSON.parse((await call(client, "logbook_add", args)).text) as { logged: Record<string, unknown> & { entry: number } }).logged;
    const evening = await add({ what: "Dinner: made-up dal", kind: "meal", day: "2026-11-20", time: "19:30" });
    const late = await add({ what: "Lunch: made-up dumplings?", kind: "meal", day: "2026-11-20", time: "00:20", timeSource: "photos: first of 1, 2026-11-21 00:20" });
    const morning = await add({ what: "Breakfast: made-up toast", kind: "meal", day: "2026-11-21", time: "08:10" });
    const atOf = (entry: number) => (life.reads().calendar.prepare("SELECT at FROM event WHERE module = 'logbook' AND native_id = ?").get(`entry/${entry}`) as { at: number }).at;
    expect(atOf(late.entry)).toBe(wallClock("2026-11-21", "00:20"));

    const twentieth = await read("2026-11-20");
    expect(twentieth.entries.map(({ entry, day, time }) => ({ entry, day, time }))).toEqual([
      { entry: evening.entry, day: "2026-11-20", time: "19:30" },
      { entry: late.entry, day: "2026-11-20", time: "00:20" },
    ]);
    expect((await read("2026-11-21")).entries.map(({ entry }) => entry)).toEqual([morning.entry]);
    // Its day and time, given back as read, are where it is.
    const again = JSON.parse((await call(client, "logbook_edit", { entry: late.entry, day: twentieth.entries[1]!.day, time: twentieth.entries[1]!.time })).text) as { edited: Record<string, unknown> };
    expect(again.edited).toMatchObject({ day: "2026-11-20", time: "00:20" });
    expect(atOf(late.entry)).toBe(wallClock("2026-11-21", "00:20"));
    expect((await read("2026-11-20")).entries.map(({ entry }) => entry)).toEqual([evening.entry, late.entry]);
    for (const entry of [evening, late, morning]) await call(client, "logbook_remove", { entry: entry.entry });
    await reader.close();
    await client.close();
  });

  it("logs in its call where an entry told in the small hours went: the arrival's archive day and time, as it answers", async () => {
    const client = await connect(writerKey);
    const late = wallClock("2026-11-13", "00:30");
    const small = JSON.parse((await call(client, "logbook_add", { what: "Made-up late errand", day: "2026-11-12", told: new Date(late).toISOString() })).text) as { logged: Record<string, unknown> & { entry: number } };
    expect(small.logged).toMatchObject({ day: "2026-11-12", time: "00:30", timeTold: true });
    expect(keys.calls({ agent: "rituals-agent", last: 1 })[0]?.arguments).toMatchObject({ op: "logbook_add", day: "2026-11-12", time: "00:30" });
    await call(client, "logbook_remove", { entry: small.logged.entry });
    await client.close();
  });
});
