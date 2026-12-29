// The logbook's edits and reads, served by the door itself (server/mcp/) and its route (http.ts) over a folder of the
// test's own: logbook_edit changes an entry keeping its number, carrying a time-alone end along with its day, never
// answering the note, and the calendar follows at once; logbook_undo puts it back (itself undoable); every key reads an
// entry or a day whole with logbook_read (open), each call in the door's call log and none in the trail;
// the drawer offers "Show the note" for an entry with one, and its route answers the note, kept in the trail; removing
// an entry takes its edits with it.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Context, MCP_PATH, NO_FILTERS, serve, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import logbookModule from "../module.ts";
import { noteUrl } from "../wire.ts";
import { logbookRoute } from "./http.ts";
import { LOGBOOK_TAB } from "./tab.ts";

let root: string;
let life: TestingLifeArchive;
let door: Server;
let page: Server;
let url: string;
let pageUrl: string;
let factsKey: string;
let writerKey: string;
let keys: ReturnType<typeof testingDoor>["keys"];

const listen = async (server: Server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-edits-"));
  life = await testingLifeArchive(root, logbookModule);
  const served = testingDoor(life);
  keys = served.keys;
  factsKey = keys.add("tester", [], Date.now());
  writerKey = keys.add("rituals-agent", ["write:logbook"], Date.now());
  door = createServer((req, res) => void served.handler(req, res));
  url = `${await listen(door)}${MCP_PATH}`;
  page = createServer(serve(Context.empty(), logbookRoute(life.module.db!, life.archive.contentLog)));
  pageUrl = await listen(page);
}, 60_000);

afterAll(async () => {
  door?.close();
  page?.close();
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
const trail = () => life.archive.contentLog.list().map(({ surface, reader, what, scope }) => ({ surface, reader, what, scope }));

describe("the logbook's edits and reads", () => {
  it("edits an entry keeping its number, its end moving with it, the note never answered; and undoes the edit, the undo itself undoable", async () => {
    const client = await connect(writerKey);
    const logged = JSON.parse((await call(client, "logbook_add", { what: "Dentist", day: "2026-11-03", time: "15:30", end: "16:15", note: "made-up first note" })).text) as { logged: { entry: number } };
    const entry = logged.logged.entry;
    const edited = await call(client, "logbook_edit", { entry, day: "2026-11-04", time: "09:00", note: "made-up second note", why: "it was Wednesday morning" });
    expect(edited.isError).toBe(false);
    const answer = JSON.parse(edited.text) as { edited: Record<string, unknown>; changed: string[]; edit: number; undo: string };
    // Moved with no end given, it keeps its 45 minutes: 09:00 to 09:45 on the new day.
    expect(answer.edited).toEqual({ entry, what: "Dentist", day: "2026-11-04", time: "09:00", end: "2026-11-04 09:45", note: true });
    expect(answer.changed).toEqual(["day", "time", "end", "note"]);
    expect(answer.undo).toBe(`logbook_undo with edit ${answer.edit}`);
    expect(edited.text).not.toContain("made-up");
    expect(tableRows().map((r) => r.cells)).toEqual([{ when: Date.parse("2026-11-04T09:00:00+11:00"), day: "2026-11-04", what: "Dentist", ends: Date.parse("2026-11-04T09:45:00+11:00"), until: null, lastDay: null, note: "Yes" }]);
    expect(life.archive.calendar.drift()).toEqual([]);

    // A change to over several days, then the same again, which changes nothing.
    const away = JSON.parse((await call(client, "logbook_edit", { entry, what: "Away", time: "", end: "", until: "2026-11-06" })).text) as typeof answer;
    expect(away.edited).toEqual({ entry, what: "Away", day: "2026-11-04", time: null, until: "2026-11-06", note: true });
    expect(await call(client, "logbook_edit", { entry, what: "Away" })).toEqual({ isError: true, text: "nothing changed: that is how it is already" });
    expect(await call(client, "logbook_edit", { entry, end: "18:00" })).toEqual({ isError: true, text: "nothing changed: an end needs the time it started" });
    expect(await call(client, "logbook_edit", { entry: 99, what: "Nothing" })).toEqual({ isError: true, text: "there is no logbook entry 99" });

    // Undo puts back the edit before, the undo is an edit of its own.
    const undone = JSON.parse((await call(client, "logbook_undo", { edit: away.edit })).text) as typeof answer;
    expect(undone.edited).toEqual(answer.edited);
    const redone = JSON.parse((await call(client, "logbook_undo", { edit: undone.edit })).text) as typeof answer;
    expect(redone.edited).toMatchObject({ what: "Away", until: "2026-11-06" });
    expect(life.archive.calendar.drift()).toEqual([]);
    await client.close();
  });

  it("undoes an edit that is not the latest by what it changed alone, and refuses while a later edit changed the same", async () => {
    const client = await connect(writerKey);
    const json = async (name: string, args: Record<string, unknown>) => JSON.parse((await call(client, name, args)).text) as { logged: { entry: number }; edited: Record<string, unknown>; edit: number };
    const { entry } = (await json("logbook_add", { what: "Flight", day: "2026-11-08", time: "22:30", end: "23:50", note: "made-up seat note" })).logged;
    // Moving it over midnight keeps its 80 minutes, ending the next day.
    const moved = await json("logbook_edit", { entry, time: "23:30" });
    expect(moved.edited).toMatchObject({ time: "23:30", end: "2026-11-09 00:50" });
    const noted = await json("logbook_edit", { entry, note: "made-up gate note" });
    // Undoing the move leaves the later note as it is.
    const unmoved = await json("logbook_undo", { edit: moved.edit });
    expect(unmoved.edited).toEqual({ entry, what: "Flight", day: "2026-11-08", time: "22:30", end: "2026-11-08 23:50", note: true });
    const renamed = await json("logbook_edit", { entry, what: "Flew home" });
    await json("logbook_edit", { entry, what: "Flew back" });
    expect(await call(client, "logbook_undo", { edit: moved.edit })).toEqual({ isError: true, text: `nothing undone: edit ${unmoved.edit} changed its time, end since: undo that first` });
    expect(await call(client, "logbook_undo", { edit: renamed.edit })).toEqual({ isError: true, text: `nothing undone: edit ${renamed.edit + 1} changed its what since: undo that first` });
    expect(noted.edit).toBe(moved.edit + 1);
    await call(client, "logbook_remove", { entry });
    await client.close();
  });

  it("refuses to undo a move of day while a later edit set its end, so the end is never stretched over a day", async () => {
    const client = await connect(writerKey);
    const json = async (name: string, args: Record<string, unknown>) => JSON.parse((await call(client, name, args)).text) as { logged: { entry: number }; edited: Record<string, unknown>; edit: number };
    const { entry } = (await json("logbook_add", { what: "Haircut", day: "2026-11-03", time: "15:30" })).logged;
    const moved = await json("logbook_edit", { entry, day: "2026-11-04" });
    const ended = await json("logbook_edit", { entry, end: "16:15" });
    expect(ended.edited).toMatchObject({ day: "2026-11-04", time: "15:30", end: "2026-11-04 16:15" });
    // Putting back only its day would leave it running 2026-11-03 15:30 to 2026-11-04 16:15.
    expect(await call(client, "logbook_undo", { edit: moved.edit })).toEqual({ isError: true, text: `nothing undone: edit ${ended.edit} changed its end since: undo that first` });
    await json("logbook_undo", { edit: ended.edit });
    const back = await json("logbook_undo", { edit: moved.edit });
    expect(back.edited).toEqual({ entry, what: "Haircut", day: "2026-11-03", time: "15:30", note: false });
    await call(client, "logbook_remove", { entry });
    await client.close();
  });

  it("refuses a day or a time not on the calendar, and a time with a last day", async () => {
    const client = await connect(writerKey);
    expect(await call(client, "logbook_add", { what: "Dentist", day: "2026-02-31" })).toEqual({ isError: true, text: "nothing logged: 2026-02-31 is no day of the calendar" });
    expect(await call(client, "logbook_add", { what: "Dentist", day: "2026-11-03", time: "15:30", end: "24:30" })).toEqual({ isError: true, text: 'nothing logged: end is a time ("18:00") or a day and a time ("2026-11-12 01:00"), not "24:30"' });
    expect(await call(client, "logbook_add", { what: "Dentist", day: "2026-11-03", time: "15:30", end: "18:75" })).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: end is a time/) });
    expect(await call(client, "logbook_add", { what: "Dentist", day: "2026-11-03", time: "15:30", end: "2026-02-30 16:00" })).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: end is a time/) });
    expect(await call(client, "logbook_add", { what: "Away", day: "2026-11-03", until: "2026-11-31" })).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: until is a day of the calendar/) });
    expect(await call(client, "logbook_add", { what: "Away", day: "2026-11-03", time: "09:00", until: "2026-11-05" })).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: something over whole days \(until\) has no time/) });
    expect(tableRows().filter((r) => r.cells.day === "2026-11-03")).toEqual([]);
    await client.close();
  });

  it("reads an entry or a day whole for every key (open), each call in the call log and none in the trail", async () => {
    const reader = await connect(factsKey);
    expect((await reader.listTools()).tools.map((t) => t.name)).toContain("logbook_read");
    const one = JSON.parse((await call(reader, "logbook_read", { entry: 1 })).text) as { entry: Record<string, unknown> };
    expect(one.entry).toMatchObject({ entry: 1, what: "Away", note: "made-up second note", loggedBy: "rituals-agent" });
    // An entry over several days is a day's on each of its dates.
    const day = JSON.parse((await call(reader, "logbook_read", { day: "2026-11-05" })).text) as { entries: Array<{ what: string }> };
    expect(day.entries.map((e) => e.what)).toEqual(["Away"]);
    expect(await call(reader, "logbook_read", {})).toEqual({ isError: true, text: "give an entry's number (entry), a day (day) or kind medical_reporting, one of them" });
    // Newest first; the call refused is kept too.
    expect(keys.calls({ agent: "tester", last: 3 }).map((c) => [c.tool, c.access, c.arguments])).toEqual([
      ["logbook_read", "facts", { op: "logbook_read" }],
      ["logbook_read", "facts", { op: "logbook_read", day: "2026-11-05" }],
      ["logbook_read", "facts", { op: "logbook_read", entry: 1 }],
    ]);
    expect(trail().filter((r) => r.what === "logbook_read")).toEqual([]);
    await reader.close();
  });

  it("offers the note in the entry's drawer, read through its route into the trail, and none for an entry without one", async () => {
    const [row] = tableRows();
    expect(LOGBOOK_TAB.detail(life.reads(), row!.id).read).toEqual({ label: "Show the note", url: noteUrl(1) });
    const answer = await fetch(`${pageUrl}${noteUrl(1)}`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ title: "Away", subtitle: "2026-11-04 – 2026-11-06", text: "made-up second note" });
    expect(trail().filter((r) => r.what === "logbook-note")).toEqual([{ surface: "viewer", reader: null, what: "logbook-note", scope: { entry: 1 } }]);
    // Another site's page is refused.
    expect((await fetch(`${pageUrl}${noteUrl(1)}`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);

    const client = await connect(writerKey);
    await call(client, "logbook_add", { what: "Haircut", day: "2026-11-05" });
    const haircut = tableRows().find((r) => r.cells.what === "Haircut")!;
    expect(LOGBOOK_TAB.detail(life.reads(), haircut.id).read).toBeUndefined();
    expect((await fetch(`${pageUrl}${noteUrl(2)}`)).status).toBe(404);

    // Removing an entry takes its edits with it: an undo of one of them finds nothing.
    await call(client, "logbook_remove", { entry: 1 });
    expect(await call(client, "logbook_undo", { edit: 1 })).toEqual({ isError: true, text: "there is no logbook edit 1 (or its entry was removed)" });
    expect((life.module.db!.prepare("SELECT count(*) AS n FROM entry_edit").get() as { n: number }).n).toBe(0);
    await client.close();
  });
});
