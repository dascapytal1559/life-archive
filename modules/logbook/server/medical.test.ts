// Medical reports (logbook.ts's kind medical_reporting), as the captain asked for them on 28 December 2026: "for medical
// reporting we don't show on calendar, but with that tag you can at least query medical recordings from a new session".
// Driven as they are used, over a folder of the test's own: filed by a key that may write at the agents' door, read by
// another session's key that may not, beside the Events page's edit route and the service other modules use. Made-up
// reports only.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { EDITS_API, Effect, type EditDone, type ModuleLive } from "life-archive/sdk/server.ts";
import { editsHandler, MCP_PATH, setClock, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import logbookModule from "../module.ts";
import { LogbookEntries } from "../services.ts";
import { logbookEntriesLayer } from "./entries.ts";
import { LOGBOOK_TAB } from "./tab.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

const WORDS = "Had a headache just before lunch today.  One yesterday evening too, with a sore neck. The first was some time in October, I felt dizzy with it.";
const REPORT = {
  kind: "medical_reporting", what: "Headaches", day: "2026-11-14", told: "2026-11-14T21:10:00+11:00", note: WORDS,
  episodes: [
    { symptoms: ["headache"], when: "just before lunch today", day: "2026-11-14" },
    { symptoms: ["headache", "sore neck"], when: "yesterday evening", day: "2026-11-13" },
    { symptoms: ["headache", "dizzy"], when: "some time in October" },
  ],
};

type Answer = Record<string, any>;
let root: string;
let life: TestingLifeArchive;
let door: Server;
let page: Server;
let pageUrl: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let writer: (name: string, args: object) => Promise<Answer>;
let reader: typeof writer;
const clients: Client[] = [];

const listen = async (server: Server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-medical-"));
  life = await testingLifeArchive(root, logbookModule);
  const served = testingDoor(life);
  keys = served.keys;
  door = createServer((req, res) => void served.handler(req, res));
  page = createServer((req, res) => void editsHandler(life.edits())(req, res));
  const url = new URL(`${await listen(door)}${MCP_PATH}`);
  pageUrl = `${await listen(page)}${EDITS_API}`;
  const session = async (key: string): Promise<typeof writer> => {
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    clients.push(client);
    return async (name, args) => {
      const result = await client.callTool({ name, arguments: { ...args } });
      const text = (result.content as Array<{ text: string }>).map((part) => part.text).join("\n");
      return result.isError === true ? { refused: text } : (JSON.parse(text) as Answer);
    };
  };
  writer = await session(keys.add("made-up-writer", ["write:logbook"], Date.now()));
  reader = await session(keys.add("made-up-reader", [], Date.now()));
}, 60_000);

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  door?.close();
  page?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

/** The keys of every row the calendar has. */
const calendarRows = () => (life.archive.calendarDb.prepare("SELECT native_id AS id FROM event ORDER BY native_id").all() as Array<{ id: string }>).map((row) => row.id);
/** The entries a new session's logbook_read of his medical reports finds. */
const found = async (args: object) => (await reader("logbook_read", { kind: "medical_reporting", ...args })).entries.map((entry: Answer) => entry.entry);
const post = async (path: string, body: object) => {
  const res = await fetch(`${pageUrl}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as EditDone & { error?: string } };
};

it("finds a report from a new session by its kind, the day told, an episode's day and a symptom, whole and in the order told", async () => {
  expect((await writer("logbook_add", REPORT)).logged).toMatchObject({ entry: 1, kind: "medical_reporting", episodes: 3 });
  await writer("logbook_add", { ...REPORT, what: "Sore knee", day: "2026-11-02", told: "2026-11-02T09:00:00+11:00", note: "My knee is sore on the stairs.", episodes: [{ symptoms: ["sore knee"] }] });
  await writer("logbook_add", { what: "Headache talk at the library", day: "2026-11-14" });

  expect((await reader("logbook_read", { kind: "medical_reporting", query: "dizz" })).entries).toEqual([
    {
      entry: 1, kind: "medical_reporting", what: "Headaches", day: "2026-11-14", time: "21:10", timeTold: true, told: "2026-11-14T21:10:00+11:00", note: WORDS, loggedBy: "made-up-writer",
      episodes: [
        { symptoms: ["headache"], when: "just before lunch today", day: "2026-11-14", time: null },
        { symptoms: ["headache", "sore neck"], when: "yesterday evening", day: "2026-11-13", time: null },
        { symptoms: ["headache", "dizzy"], when: "some time in October", day: null, time: null },
      ],
    },
  ]);
  expect(await found({})).toEqual([1, 2]);
  expect(await found({ from: "2026-11-14", to: "2026-11-14" })).toEqual([1]);
  expect(await found({ from: "2026-11-13", to: "2026-11-13" })).toEqual([1]);
  expect(await found({ to: "2026-11-12" })).toEqual([2]);
  expect(await found({ query: ["rash", "sore"] })).toEqual([1, 2]);
  expect(await found({ query: "ache" })).toEqual([]);
  expect(await found({ from: "2026-11-03", to: "2026-11-12" })).toEqual([]);
});

it("has no calendar row for a report, whether added, edited, undone or rebuilt, and leaves it out of a day's read and the service other modules use", async () => {
  await writer("logbook_add", REPORT);
  await writer("logbook_add", { what: "Haircut", day: "2026-11-14" });
  const edit = (await writer("logbook_edit", { entry: 1, what: "Three headaches" })).edit;
  expect((await reader("logbook_read", { entry: 1 })).entry).toMatchObject({ kind: "medical_reporting", what: "Three headaches" });
  expect(calendarRows()).toEqual(["entry/2"]);
  await writer("logbook_undo", { edit });
  expect((await reader("logbook_read", { entry: 1 })).entry).toMatchObject({ kind: "medical_reporting", what: "Headaches" });
  expect(calendarRows()).toEqual(["entry/2"]);
  expect(life.archive.calendar.drift()).toEqual([]);
  life.archive.calendar.rebuild();
  expect(calendarRows()).toEqual(["entry/2"]);

  expect((await reader("logbook_read", { day: "2026-11-14" })).entries.map((entry: Answer) => entry.what)).toEqual(["Haircut"]);
  const service = Effect.runSync(LogbookEntries.pipe(Effect.provide(logbookEntriesLayer(life.module.db!, life.module.context.calendar, { record: () => {} } as unknown as ModuleLive["contentLog"]))));
  const report = { module: "logbook", origin: "logbook", nativeId: "entry/1" };
  expect(Effect.runSync(service.onDays(["2026-11-14"], "test")).map((entry) => entry.what)).toEqual(["Haircut"]);
  expect(Effect.runSync(service.eraseUnchanged(report, "made-up-writer"))).toBe("kept");
  expect(Effect.runSync(service.correctUnchanged(report, { what: "Dinner" }, { by: "made-up-writer", why: "made up" }))).toBe("kept");
  expect(await found({})).toEqual([1]);
});

it("takes an entry off the calendar as it becomes a report, and puts it back by the undo with its record of edits whole", async () => {
  const added = await post("/add", { kind: "logbook", values: { what: "Headache", when: "2026-11-13T18:00", note: "It came on after work." } });
  const renamed = await post("", { kind: "logbook", id: added.body.id, field: "what", value: "Bad headache" });
  expect([added.status, renamed.status]).toEqual([200, 200]);
  const moved = await writer("logbook_edit", { entry: 1, kind: "medical_reporting", episodes: [{ symptoms: ["headache"], when: "after work" }] });
  expect(calendarRows()).toEqual([]);
  expect(await found({})).toEqual([1]);
  // The page no longer has it, so its Undo changes and erases nothing.
  expect((await post(`/${renamed.body.edit}/undo`, {})).status).not.toBe(200);
  expect((await post(`/${added.body.edit}/undo`, {})).status).not.toBe(200);
  expect(await found({ query: "bad" })).toEqual([1]);

  expect((await writer("logbook_undo", { edit: moved.edit })).edited).toMatchObject({ entry: 1, what: "Bad headache", day: "2026-11-13", time: "18:00" });
  expect(calendarRows()).toEqual(["entry/1"]);
  expect(await found({})).toEqual([]);
  expect((await post(`/${renamed.body.edit}/undo`, {})).body.state?.fields.what).toEqual({ value: "Headache" });
});

it("makes no report of an entry whose row the calendar cannot take out now, and makes it when tried again", async () => {
  await writer("logbook_add", { what: "Headache", day: "2026-11-13", note: "It came on after work." });
  const move = { entry: 1, kind: "medical_reporting", what: "Bad headache", episodes: [{ symptoms: ["headache"], when: "after work" }] };
  life.archive.calendarDb.exec("PRAGMA busy_timeout = 0");
  const other = new DatabaseSync((life.archive.calendarDb.prepare("PRAGMA database_list").get() as { file: string }).file);
  try {
    other.exec("BEGIN IMMEDIATE");
    await writer("logbook_edit", move).catch(() => null);
    other.exec("ROLLBACK");
  } finally {
    other.close();
  }
  expect((await reader("logbook_read", { entry: 1 })).entry).toMatchObject({ what: "Headache", day: "2026-11-13" });
  expect(await found({})).toEqual([]);
  expect(calendarRows()).toEqual(["entry/1"]);

  expect(await writer("logbook_edit", move)).toMatchObject({ edit: 1 });
  expect(await found({})).toEqual([1]);
  expect(calendarRows()).toEqual([]);
});

it("shows no row of a report whose move to another kind, by an edit or an undo, the logbook could not keep", async () => {
  await writer("logbook_add", REPORT);
  await writer("logbook_add", { what: "Quiet evening", day: "2026-11-13", note: "Stayed in after work." });
  const moved = (await writer("logbook_edit", { entry: 2, kind: "medical_reporting", episodes: [{ symptoms: ["headache"], when: "after work" }] })).edit;
  // A reference to nothing, checked only as the transaction commits: the commit itself fails, after every write in it.
  life.module.db!.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE made_up_parent (id INTEGER PRIMARY KEY);
    CREATE TABLE made_up_child (parent INTEGER REFERENCES made_up_parent (id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TRIGGER made_up_break AFTER INSERT ON entry_edit BEGIN INSERT INTO made_up_child VALUES (1); END;`);
  await writer("logbook_edit", { entry: 1, kind: "entry" }).catch(() => null);
  await writer("logbook_undo", { edit: moved }).catch(() => null);
  expect(await found({})).toEqual([2, 1]);
  expect(calendarRows()).toEqual([]);

  life.module.db!.exec("DROP TRIGGER made_up_break");
  await writer("logbook_edit", { entry: 1, kind: "entry" });
  await writer("logbook_undo", { edit: moved });
  expect(await found({})).toEqual([]);
  expect(calendarRows()).toEqual(["entry/1", "entry/2"]);
});

it("puts no entry back on the calendar with words written of it as a report, nor a report back with words written since", async () => {
  await writer("logbook_add", { what: "Quiet evening", day: "2026-11-13", note: "Stayed in after work." });
  const moved = (await writer("logbook_edit", { entry: 1, kind: "medical_reporting", episodes: [{ symptoms: ["headache"], when: "after work" }] })).edit;
  const renamed = (await writer("logbook_edit", { entry: 1, what: "Headache" })).edit;
  expect((await writer("logbook_undo", { edit: moved })).refused).toContain(`edit ${renamed} `);
  expect(calendarRows()).toEqual([]);
  expect((await reader("logbook_read", { entry: 1 })).entry).toMatchObject({ kind: "medical_reporting", what: "Headache" });

  await writer("logbook_undo", { edit: renamed });
  const back = (await writer("logbook_undo", { edit: moved })).edit;
  expect(life.archive.calendarDb.prepare("SELECT facts FROM event").all()).toEqual([{ facts: expect.stringContaining("Quiet evening") }]);

  await writer("logbook_edit", { entry: 1, what: "Film at home" });
  expect(await writer("logbook_undo", { edit: back })).toHaveProperty("refused");
  expect(await writer("logbook_undo", { edit: renamed })).toHaveProperty("refused");
  expect(calendarRows()).toEqual(["entry/1"]);
});

it("keeps his words exactly, the space around them too, on adding and on an edit", async () => {
  const note = "  My head hurt \n";
  expect(await writer("logbook_add", { ...REPORT, note, episodes: [{ symptoms: ["headache"], when: " hurt \n" }] })).toHaveProperty("logged");
  expect((await reader("logbook_read", { entry: 1 })).entry.note).toBe(note);
  await writer("logbook_edit", { entry: 1, note: `\n${note}` });
  expect((await reader("logbook_read", { entry: 1 })).entry.note).toBe(`\n${note}`);
});

it("finds a report by the day told and its episodes' days alone, not by the day of the entry it was", async () => {
  await writer("logbook_add", { what: "Trip to the coast", day: "2026-11-05", until: "2026-11-07", told: "2026-11-10T09:00:00+11:00", note: "Dizzy on the way home on Sunday." });
  await writer("logbook_edit", { entry: 1, kind: "medical_reporting", episodes: [{ symptoms: ["dizzy"], when: "on Sunday", day: "2026-11-08" }] });
  const on = (day: string) => found({ from: day, to: day });
  expect([await on("2026-11-05"), await on("2026-11-06"), await on("2026-11-08"), await on("2026-11-10")]).toEqual([[], [], [1], [1]]);
});

it("refuses the kind on the Events page", async () => {
  const added = await post("/add", { kind: "logbook", values: { what: "Headache", when: "2026-11-13" } });
  const refused = await post("", { kind: "logbook", id: added.body.id, field: "kind", value: "medical_reporting" });
  expect(refused.status).toBe(400);
  const kind = LOGBOOK_TAB.spec.edits?.find((field) => field.key === "kind");
  expect(kind?.input === "choice" ? kind.choices?.map((choice) => choice.value) : null).toEqual(["entry", "coffee", "meal"]);
  expect(calendarRows()).toEqual(["entry/1"]);
});

it("keeps no report whose episode says a `when` that is not in his words, or that has none of his words", async () => {
  const episode = { symptoms: ["headache"], when: "on Monday morning" };
  const refusals = [
    await writer("logbook_add", { ...REPORT, episodes: [episode] }),
    await writer("logbook_add", { ...REPORT, note: " " }),
    await writer("logbook_add", { ...REPORT, episodes: [] }),
  ];
  expect(refusals.map((answer) => Object.keys(answer))).toEqual([["refused"], ["refused"], ["refused"]]);
  expect(await found({})).toEqual([]);
  await writer("logbook_add", REPORT);
  expect(await writer("logbook_edit", { entry: 1, note: "Had a few headaches." })).toHaveProperty("refused");
  expect((await reader("logbook_read", { entry: 1 })).entry.note).toBe(WORDS);
});

it("keeps in the call log that a search was made and its days, never a word of it or of a report", async () => {
  await writer("logbook_add", REPORT);
  await writer("logbook_add", { ...REPORT, episodes: [{ symptoms: ["headache"], when: "on Monday" }] });
  await writer("logbook_edit", { entry: 1, what: "Three headaches", episodes: REPORT.episodes.slice(0, 1) });
  await reader("logbook_read", { kind: "medical_reporting", from: "2026-11-01", query: ["dizzy", "neck"] });
  await reader("logbook_read", { query: "headache" });
  const calls = [...keys.calls({ agent: "made-up-writer" }), ...keys.calls({ agent: "made-up-reader" })];
  expect(calls).toHaveLength(5);
  // Newest first.
  expect(calls.at(-1)?.arguments).toEqual({ op: "logbook_read", kind: "medical_reporting", from: "2026-11-01", query: true });
  expect(JSON.stringify(calls)).not.toMatch(/headache|dizz|neck|lunch|monday/i);
});
