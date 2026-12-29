// The logbook written by hand on the Events page (tableEditor.ts), driven through the core's one edit route as the
// page drives it (Add entry's form values as AddRow.tsx sends them, its test holding that side; a cell's or the
// drawer's edit, Delete, and the record's Undo), over a folder of the test's own: each goes through the same writes as the agents' tools (writes.ts),
// so what the page adds an agent reads with logbook_read and edits with logbook_edit, and the other way about; the
// logbook's rules refuse the same things, said back as they are; a note is never in the record or the calendar; a
// Delete (and logbook_remove, and an add undone) erases the entry for good, a trace kept that it was, no byte of its
// words left in any file of the archive's folder (the record of edits' too, even after an Undo and its undo), the
// record keeping only that each edit was, with no Undo, and logbook_remove answering no word of it; a delete from
// before erasing is still put back by its Undo; and the calendar is what a rebuild from the logbook makes, after every
// step.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EDITS_API, Effect, type EditDone, type EditsAnswer, type EditState, type Tab } from "life-archive/sdk/server.ts";
import { editsHandler, MCP_PATH, NO_FILTERS, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import logbookModule from "../module.ts";
import { COFFEE_TAB, ENTRY_TABS, LOGBOOK_TAB, MEAL_TAB } from "./tab.ts";
import { logbookTableEditor } from "./tableEditor.ts";
import { folderHolds } from "./testing.ts";

let root: string;
let life: TestingLifeArchive;
let door: Server;
let page: Server;
let mcpUrl: string;
let base: string;
let agent: Client;

const listen = async (server: Server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-table-"));
  life = await testingLifeArchive(root, logbookModule);
  const served = testingDoor(life);
  const writerKey = served.keys.add("rituals-agent", ["write:logbook"], Date.now());
  door = createServer((req, res) => void served.handler(req, res));
  mcpUrl = `${await listen(door)}${MCP_PATH}`;
  page = createServer((req, res) => void editsHandler(life.edits())(req, res));
  base = `${await listen(page)}${EDITS_API}`;
  agent = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await agent.connect(new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers: { authorization: `Bearer ${writerKey}` } } }));
}, 60_000);

afterAll(async () => {
  await agent?.close();
  door?.close();
  page?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

/** A POST to the edit route, as the page sends one; its status and what it answered. */
async function post<T = EditDone>(path: string, body: unknown): Promise<{ status: number; body: T & { error?: string } }> {
  const res = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as T & { error?: string } };
}
const get = async <T>(path: string): Promise<T> => (await (await fetch(`${base}${path}`)).json()) as T;

/**
 * Add entry's form as the page sends it (AddRow.tsx's startValues and addValues): When on the day it was opened on, the
 * rest empty, then what was typed; anything left empty is sent as null.
 */
const addForm = (day: string, typed: Record<string, string>) => {
  const form: Record<string, string> = { ...Object.fromEntries(LOGBOOK_TAB.spec.own!.add.map((field) => [field.key, ""])), when: day, ...typed };
  return { kind: "logbook", values: Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim() === "" ? null : value.trim()])) };
};

/** An agent's tool call, answered as JSON (or the refusal's words). */
async function tool(name: string, args: Record<string, unknown>): Promise<{ isError: boolean; json: Record<string, unknown>; text: string }> {
  const result = await agent.callTool({ name, arguments: args });
  const text = (result.content as Array<{ text: string }>).map((c) => c.text).join("\n");
  return { isError: result.isError === true, json: result.isError === true ? {} : (JSON.parse(text) as Record<string, unknown>), text };
}

const tableRows = () => LOGBOOK_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).rows;
/** The calendar's row id of entry `entry`: the table's id for it. */
const rowOf = (entry: number): string | null => {
  const found = life.archive.calendarDb.prepare("SELECT id FROM event WHERE module = 'logbook' AND native_id = ?").get(`entry/${entry}`) as { id: number } | undefined;
  return found ? String(found.id) : null;
};
/** Whether any file of the archive's folder holds `text` anywhere (testing.ts's folderHolds). */
const fileHolds = (text: string): Promise<boolean> => folderHolds(root, text);
/** Entry `entry` as an agent reads it whole. */
const read = async (entry: number) => (await tool("logbook_read", { entry })).json.entry as Record<string, unknown> | undefined;

describe("the logbook written on the Events page", () => {
  it("declares the Logbook table's rows the owner's own, to add, edit and delete", () => {
    expect(LOGBOOK_TAB.spec.own).toMatchObject({ deletes: "any entry" });
    expect(LOGBOOK_TAB.spec.own!.add.map((field) => field.key)).toEqual(["what", "when", "ends", "until", "note"]);
    expect(LOGBOOK_TAB.spec.edits!.map((field) => field.key)).toEqual(["what", "when", "ends", "until", "note", "kind"]);
    // The coffees' and the meals' tables are the same, each one's Add keeping one of its kind.
    expect(COFFEE_TAB.spec.own).toMatchObject({ deletes: "any coffee" });
    expect(COFFEE_TAB.spec.edits).toEqual(LOGBOOK_TAB.spec.edits);
    expect(MEAL_TAB.spec.own).toMatchObject({ deletes: "any meal" });
    expect(MEAL_TAB.spec.edits).toEqual(LOGBOOK_TAB.spec.edits);
    expect(MEAL_TAB.spec.label).toBe("Meals");
    expect(life.edits().tables()).toEqual(["logbook", "coffee", "meal"]);
  });

  it("adds an entry from Add's form through the agents' own writes: on the calendar at once, read whole by an agent, its note never in the record", async () => {
    const added = await post("/add", addForm("2026-11-03", { what: "Dentist", when: "2026-11-03T15:30", ends: "2026-11-03T16:15", note: "made-up note on the filling" }));
    expect(added.status).toBe(200);
    expect(added.body.state?.fields).toEqual({
      kind: { value: "entry" },
      what: { value: "Dentist" },
      when: { value: "2026-11-03T15:30" },
      ends: { value: "2026-11-03T16:15" },
      until: { value: null, locked: "only something over whole days has a last day: clear When's time first, or give when it ended (Ended)" },
      note: { value: null, has: true },
    });
    expect(added.body.state?.delete).toEqual({});
    const row = tableRows().find((r) => r.id === added.body.id)!;
    expect(row.cells).toEqual({ when: Date.parse("2026-11-03T15:30:00+11:00"), day: "2026-11-03", what: "Dentist", ends: Date.parse("2026-11-03T16:15:00+11:00"), until: null, lastDay: null, note: "Yes" });

    // An agent reads it as one it logged itself would be, by the owner, with his note.
    const entry = Number(/^entry\/(\d+)$/.exec((life.archive.calendarDb.prepare("SELECT native_id FROM event WHERE id = ?").get(Number(added.body.id)) as { native_id: string }).native_id)![1]);
    expect(await read(entry)).toEqual({ entry, what: "Dentist", day: "2026-11-03", time: "15:30", end: "2026-11-03 16:15", note: "made-up note on the filling", loggedBy: "owner" });

    // The record says what was added, never the note's words.
    const record = await get<EditsAnswer>(`?kind=logbook&id=${added.body.id}&limit=5`);
    expect(record.edits.map((e) => [e.action, e.label, e.after])).toEqual([["add", "entry", "Dentist · 3 Nov 2026 3:30 pm · 3 Nov 2026 4:15 pm"]]);
    expect(JSON.stringify(record)).not.toContain("made-up");
    expect(life.archive.calendar.drift()).toEqual([]);

    // Something over whole days: a date alone, and its last day.
    const away = await post("/add", addForm("2026-11-07", { what: "Weekend away alone", until: "2026-11-09" }));
    expect(away.status).toBe(200);
    expect(away.body.state?.fields.until).toEqual({ value: "2026-11-09" });
    expect(away.body.state?.fields.ends).toMatchObject({ value: null, locked: expect.stringContaining("an end needs the time it began") });
    expect(tableRows().find((r) => r.id === away.body.id)?.cells).toMatchObject({ when: "7 Nov 2026", day: "2026-11-07", until: "9 Nov 2026", lastDay: "2026-11-09", ends: null, note: null });
  });

  it("refuses what the agents' tools refuse, in the logbook's own words, and keeps nothing", async () => {
    const before = tableRows().length;
    const refused = async (typed: Record<string, string>) => {
      const answer = await post("/add", addForm("2026-11-04", typed));
      return [answer.status, answer.body.error];
    };
    expect(await refused({ what: "" })).toEqual([400, "What cannot be left empty"]);
    expect(await refused({ what: "Haircut", when: "2026-11-04", ends: "2026-11-04T18:00" })).toEqual([400, "an end needs the time it started"]);
    expect(await refused({ what: "Haircut", when: "2026-11-04T17:00", ends: "2026-11-04T16:00" })).toEqual([400, "it ends before it starts"]);
    expect(await refused({ what: "Haircut", when: "2026-11-04T17:00", until: "2026-11-05" })).toEqual([400, "something over whole days (until) has no time: give when it ended (end) instead, or no time"]);
    expect(await refused({ what: "Haircut", when: "2026-11-04", until: "2026-11-05T10:00" })).toEqual([400, "Until is a last day, with no time: for when it ended, use Ended"]);
    expect(await refused({ what: "Haircut", when: "2999-01-01" })).toEqual([400, "2999-01-01 is after today: the logbook keeps what happened"]);
    expect(tableRows()).toHaveLength(before);
  });

  it("edits an entry in its cells or drawer as logbook_edit does, its end moving with it, and undoes each edit from the record", async () => {
    const { json } = await tool("logbook_add", { what: "Flight", day: "2026-11-08", time: "22:30", end: "23:50", note: "made-up seat note" });
    const entry = (json.logged as { entry: number }).entry;
    const id = rowOf(entry)!;
    const edit = (field: string, value: unknown) => post("", { kind: "logbook", id, field, value });

    // Moved later, it keeps its 80 minutes, ending the next day, as an agent's move does.
    const moved = await edit("when", "2026-11-08T23:30");
    expect(moved.status).toBe(200);
    expect(moved.body.state?.fields.ends).toEqual({ value: "2026-11-09T00:50" });
    expect(await read(entry)).toMatchObject({ time: "23:30", end: "2026-11-09 00:50", loggedBy: "rituals-agent" });
    const renamed = await edit("what", "Flew home");
    expect(renamed.body.state?.fields.what).toEqual({ value: "Flew home" });
    // The note: its words through the trail to edit them, new words kept, never in the record.
    expect(await get<{ note: string }>(`/note?kind=logbook&id=${id}&field=note`)).toEqual({ note: "made-up seat note" });
    const noted = await edit("note", "made-up gate note");
    expect(noted.status).toBe(200);
    expect((await read(entry))?.note).toBe("made-up gate note");
    // The same words again change nothing, and the record keeps nothing of it.
    expect((await edit("note", "made-up gate note")).body.edit).toBeNull();
    // Its end taken away, then a last day refused while it has a time.
    expect((await edit("ends", null)).body.state?.fields.ends).toEqual({ value: null });
    expect(await edit("until", "2026-11-10")).toMatchObject({ status: 403, body: { error: expect.stringContaining("only something over whole days has a last day") } });
    expect(life.archive.calendar.drift()).toEqual([]);

    // Undo puts back the move alone, leaving the later name; refused while a later edit changed the same.
    const record = await get<EditsAnswer>(`?kind=logbook&id=${id}&limit=10`);
    expect(record.edits.map((e) => [e.label, e.before, e.after])).toEqual([
      ["Ended", "9 Nov 2026 12:50 am", "none"],
      ["Note", null, null],
      ["What", "Flight", "Flew home"],
      ["When", "8 Nov 2026 10:30 pm", "8 Nov 2026 11:30 pm"],
    ]);
    expect(JSON.stringify(record)).not.toContain("made-up");
    expect(await post(`/${moved.body.edit}/undo`, {})).toMatchObject({ status: 409, body: { error: expect.stringContaining("changed its end since: undo that first") } });
    const ended = record.edits[0]!.id;
    expect((await post(`/${ended}/undo`, {})).body.state?.fields.ends).toEqual({ value: "2026-11-09T00:50" });
    const unmoved = await post(`/${moved.body.edit}/undo`, {});
    expect(unmoved.status).toBe(200);
    expect(await read(entry)).toMatchObject({ what: "Flew home", time: "22:30", end: "2026-11-08 23:50", note: "made-up gate note" });

    // An agent's edit of it after the page's is undone by the agent as ever.
    const agentEdit = await tool("logbook_edit", { entry, what: "Flew back" });
    expect(agentEdit.json.changed).toEqual(["what"]);
    expect((await post("", { kind: "logbook", id, field: "what", value: "Flew back" })).body.edit).toBeNull();
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("erases an entry on Delete, keeping a trace that it was and never its words, with nothing for Undo to put back; an add undone is erased alike", async () => {
    const added = await post("/add", addForm("2026-11-05", { what: "Haircut", when: "2026-11-05T10:00", note: "made-up note on the cut" }));
    const id = added.body.id;
    const native = (life.archive.calendarDb.prepare("SELECT native_id FROM event WHERE id = ?").get(Number(id)) as { native_id: string }).native_id;
    const entry = Number(native.replace("entry/", ""));
    const renamed = await post("", { kind: "logbook", id, field: "what", value: "Barber" });
    expect(renamed.status).toBe(200);
    expect(LOGBOOK_TAB.spec.own?.erases).toBe(true);
    expect(await fileHolds("Haircut")).toBe(true);

    const deleted = await post("/delete", { kind: "logbook", id });
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({ gone: true, state: null });
    expect(rowOf(entry)).toBeNull();
    expect(tableRows().some((r) => r.cells.what === "Barber")).toBe(false);
    expect(await tool("logbook_read", { entry })).toMatchObject({ isError: true, text: `there is no logbook entry ${entry}` });
    expect(await tool("logbook_edit", { entry, what: "Nothing" })).toMatchObject({ isError: true, text: `there is no logbook entry ${entry}` });
    expect(await tool("logbook_remove", { entry })).toMatchObject({ isError: true, text: `there is no logbook entry ${entry}` });
    // Its words and its edits (each with the entry as it was, its note among it) are gone; the trace says only that it was.
    const db = life.module.db!;
    expect(db.prepare("SELECT count(*) AS n FROM entry WHERE id = ?").get(entry)).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) AS n FROM entry_edit WHERE entry = ?").get(entry)).toEqual({ n: 0 });
    expect({ ...(db.prepare("SELECT * FROM erased_entry WHERE id = ?").get(entry) as object) }).toEqual({
      id: entry, day: "2026-11-05", time: "10:00", end_day: null, end_time: null, logged_by: "owner", logged_at: expect.any(Number), erased_at: expect.any(Number),
    });
    expect(await fileHolds("made-up note on the cut")).toBe(false);
    expect(await fileHolds("Barber")).toBe(false);
    expect(life.archive.calendar.drift()).toEqual([]);

    // The record keeps that each edit of it was, none of its values, each marked erased and saying so in place of its
    // Undo, which is refused.
    const record = await get<EditsAnswer>("?kind=logbook&limit=3");
    expect(record.edits[0]).toMatchObject({ action: "delete", label: "entry", final: "erased for good" });
    expect(record.edits.map((e) => [e.id, e.action, e.before, e.after, e.erased, e.final])).toEqual([
      [deleted.body.edit, "delete", null, null, true, "erased for good"], [renamed.body.edit, "edit", null, null, true, "erased for good"], [added.body.edit, "add", null, null, true, "erased for good"],
    ]);
    for (const words of ["Haircut", "Barber"]) expect(await fileHolds(words)).toBe(false);
    expect(await post(`/${deleted.body.edit}/undo`, {})).toMatchObject({ status: 409, body: { error: expect.stringContaining("erased for good") } });
    expect(await post(`/${renamed.body.edit}/undo`, {})).toMatchObject({ status: 409, body: { error: expect.stringContaining("erased for good") } });

    // An add undone erases it the same, and that undo has nothing to put back.
    const other = await post("/add", addForm("2026-11-06", { what: "Lunch out", note: "made-up note on lunch" }));
    const unadded = await post(`/${other.body.edit}/undo`, {});
    expect(unadded.status).toBe(200);
    expect(unadded.body.gone).toBe(true);
    expect((await get<EditsAnswer>("?kind=logbook&limit=1")).edits[0]).toMatchObject({ action: "add", undoes: other.body.edit, final: "erased for good" });
    expect(await post(`/${unadded.body.edit}/undo`, {})).toMatchObject({ status: 409 });
    expect(await fileHolds("made-up note on lunch")).toBe(false);
    expect((await get<EditsAnswer>("?kind=logbook&limit=2")).edits.map((e) => [e.before, e.after])).toEqual([[null, null], [null, null]]);
    expect(await fileHolds("Lunch out")).toBe(false);

    // An entry erased last never gives its number to the next: the record names each entry by it.
    const lunch = Number((db.prepare("SELECT max(id) AS id FROM erased_entry").get() as { id: number }).id);
    const next = await tool("logbook_add", { what: "Walk", day: "2026-11-06" });
    expect((next.json.logged as { entry: number }).entry).toBe(lunch + 1);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("erases on logbook_remove as on Delete", async () => {
    const { json } = await tool("logbook_add", { what: "Lost keys", day: "2026-11-07", note: "made-up note on the keys" });
    const entry = (json.logged as { entry: number }).entry;
    await tool("logbook_edit", { entry, what: "Found keys" });
    const removed = await tool("logbook_remove", { entry });
    expect(removed).toMatchObject({ isError: false, json: { erased: { entry, day: "2026-11-07", time: null } } });
    expect(removed.text).not.toContain("keys");
    expect(rowOf(entry)).toBeNull();
    expect(life.module.db!.prepare("SELECT day, logged_by FROM erased_entry WHERE id = ?").get(entry)).toEqual({ day: "2026-11-07", logged_by: "rituals-agent" });
    expect(life.module.db!.prepare("SELECT count(*) AS n FROM entry_edit WHERE entry = ?").get(entry)).toEqual({ n: 0 });
    for (const words of ["made-up note on the keys", "Lost keys", "Found keys"]) expect(await fileHolds(words)).toBe(false);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  // The honest test of bytes: an entry added on the page, renamed, the rename undone and done again (each a row of the
  // record with the label in it), then erased, and every file of the archive's folder read for its words.
  for (const [ending, token] of [["logbook_remove", "QX7"], ["Delete on the page", "ZP9"]] as const) {
    it(`leaves no word of an entry edited on the page and erased by ${ending} in any file of the archive's folder`, async () => {
      const words = [`Haircut ${token}`, `Barber ${token}`, `made-up note ${token}`];
      const added = await post("/add", addForm("2026-11-05", { what: words[0]!, when: "2026-11-05T10:00", note: words[2]! }));
      const id = added.body.id;
      const entry = Number((life.archive.calendarDb.prepare("SELECT native_id FROM event WHERE id = ?").get(Number(id)) as { native_id: string }).native_id.replace("entry/", ""));
      const renamed = await post("", { kind: "logbook", id, field: "what", value: words[1] });
      const undone = await post(`/${renamed.body.edit}/undo`, {});
      expect(undone.body.state?.fields.what).toEqual({ value: words[0] });
      const redone = await post(`/${undone.body.edit}/undo`, {});
      expect(redone.body.state?.fields.what).toEqual({ value: words[1] });
      expect(await get<{ note: string }>(`/note?kind=logbook&id=${id}&field=note`)).toEqual({ note: words[2] });
      for (const w of words.slice(0, 2)) expect(await fileHolds(w)).toBe(true);

      const edits = [added.body.edit, renamed.body.edit, undone.body.edit, redone.body.edit];
      if (ending === "logbook_remove") {
        const removed = await tool("logbook_remove", { entry });
        expect(removed.json).toEqual({ erased: { entry, day: "2026-11-05", time: "10:00" } });
        for (const w of words) expect(removed.text).not.toContain(w);
      } else {
        const deleted = await post("/delete", { kind: "logbook", id });
        expect(deleted.status).toBe(200);
        edits.push(deleted.body.edit);
      }
      for (const w of words) expect(await fileHolds(w), w).toBe(false);
      // The record keeps that each was, marked erased, none of its values, and offers no Undo of any.
      const record = (await get<EditsAnswer>("?kind=logbook&limit=10")).edits.filter((e) => edits.includes(e.id));
      expect(record).toHaveLength(edits.length);
      for (const e of record) expect(e).toMatchObject({ erased: true, final: "erased for good", before: null, after: null });
      expect(life.archive.calendar.drift()).toEqual([]);
    });
  }

  it("still puts back an entry a delete from before erasing kept aside, by that delete's Undo", async () => {
    const { json } = await tool("logbook_add", { what: "Old delete", day: "2026-11-08", note: "made-up kept-aside note" });
    const entry = (json.logged as { entry: number }).entry;
    const db = life.module.db!;
    // As the delete before erasing left it: kept aside, off the calendar; its record's receipt { entry, present: false }.
    db.prepare("UPDATE entry SET deleted_at = ? WHERE id = ?").run(Date.now(), entry);
    life.module.context.calendar.forget([{ origin: "logbook", nativeId: `entry/${entry}` }]);
    const editor = logbookTableEditor({ ...life.module, ...life.module.context, db }, ENTRY_TABS[0]);
    const row = { module: "logbook", origin: "logbook", nativeId: `entry/${entry}`, kind: "logbook_entry" };
    expect(editor.final?.({ entry, present: false })).toBeNull();
    expect(await Effect.runPromise(editor.undoRow!(row, { entry, present: false }, { surface: "app", who: null, why: null, edit: 0 }))).toEqual({ receipt: { entry, present: true } });
    expect(await read(entry)).toMatchObject({ entry, what: "Old delete", note: "made-up kept-aside note" });
    expect(rowOf(entry)).not.toBeNull();
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("says the row's fields as they stand for the drawer", async () => {
    const { json } = await tool("logbook_add", { what: "Day off", day: "2026-11-02" });
    const id = rowOf((json.logged as { entry: number }).entry)!;
    expect(await get<EditState>(`/row?kind=logbook&id=${id}`)).toMatchObject({
      fields: { what: { value: "Day off" }, when: { value: "2026-11-02" }, until: { value: null }, note: { value: null, has: false } },
      people: {},
      delete: {},
    });
  });

  it("keeps a coffee as its own kind: logged by an agent in one call, in the Coffee table alone, moved between the tables by its kind and back by an undo", async () => {
    const rows = (tab: Tab) => tab.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).rows;
    const logged = await tool("logbook_add", { kind: "coffee", what: "Last coffee", day: "2026-11-05", time: "13:30", why: "made-up words asking" });
    expect(logged.json.logged).toMatchObject({ kind: "coffee", what: "Last coffee", day: "2026-11-05", time: "13:30" });
    const entry = (logged.json.logged as { entry: number }).entry;
    const id = rowOf(entry)!;
    expect(rows(COFFEE_TAB).map((r) => r.id)).toContain(id);
    expect(rows(LOGBOOK_TAB).map((r) => r.id)).not.toContain(id);
    expect(life.archive.calendar.drift()).toEqual([]);

    // An agent moves it to a plain entry, and its undo puts it back a coffee.
    const moved = await tool("logbook_edit", { entry, kind: "entry" });
    expect(moved.json).toMatchObject({ changed: ["kind"] });
    expect(moved.json.edited).not.toHaveProperty("kind");
    expect(rows(LOGBOOK_TAB).map((r) => r.id)).toContain(id);
    expect(rows(COFFEE_TAB).map((r) => r.id)).not.toContain(id);
    await tool("logbook_undo", { edit: moved.json.edit });
    expect(await read(entry)).toMatchObject({ entry, kind: "coffee" });
    expect(rows(COFFEE_TAB).map((r) => r.id)).toContain(id);
    expect(life.archive.calendar.drift()).toEqual([]);

    // On the page: the Coffee table's Add keeps a coffee, its drawer's Kind moves it, and the record's Undo brings it back.
    const added = await post("/add", { ...addForm("2026-11-06", { what: "Last coffee", when: "2026-11-06T09:15" }), kind: "coffee" });
    expect(added.status).toBe(200);
    expect(added.body.state?.fields.kind).toEqual({ value: "coffee" });
    expect(rows(COFFEE_TAB).map((r) => r.id)).toContain(added.body.id);
    const kindEdit = await post("", { kind: "coffee", id: added.body.id, field: "kind", value: "entry" });
    expect(kindEdit.status).toBe(200);
    expect(rows(LOGBOOK_TAB).map((r) => r.id)).toContain(added.body.id);
    expect((await post(`/${kindEdit.body.edit}/undo`, {})).status).toBe(200);
    expect(rows(COFFEE_TAB).map((r) => r.id)).toContain(added.body.id);
    expect(life.archive.calendar.drift()).toEqual([]);

    // A kind there is not is refused, by the tool and the page alike.
    expect((await tool("logbook_edit", { entry, kind: "tea" })).isError).toBe(true);
    expect((await post("", { kind: "coffee", id, field: "kind", value: "tea" })).status).toBe(400);
  });

  it("keeps a meal as its own kind: logged by an agent in one call, in the Meals table alone, its Add keeping a meal and a coffee's Kind moving it there", async () => {
    const rows = (tab: Tab) => tab.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).rows;
    const logged = await tool("logbook_add", { kind: "meal", what: "Dinner", day: "2026-11-05", time: "19:00", note: "A made-up note: miso salmon.", why: "made-up words asking" });
    expect(logged.json.logged).toMatchObject({ kind: "meal", what: "Dinner", day: "2026-11-05", time: "19:00", note: true });
    const id = rowOf((logged.json.logged as { entry: number }).entry)!;
    expect(rows(MEAL_TAB).map((r) => r.id)).toEqual([id]);
    expect(rows(LOGBOOK_TAB).map((r) => r.id)).not.toContain(id);
    expect(rows(MEAL_TAB)[0]!.cells).toMatchObject({ what: "Dinner", note: "Yes" });

    const added = await post("/add", { ...addForm("2026-11-06", { what: "Lunch: noodle soup", when: "2026-11-06T12:30" }), kind: "meal" });
    expect(added.body.state?.fields.kind).toEqual({ value: "meal" });
    const coffee = await post("/add", { ...addForm("2026-11-06", { what: "Afternoon snack", when: "2026-11-06T15:30" }), kind: "coffee" });
    expect((await post("", { kind: "coffee", id: coffee.body.id, field: "kind", value: "meal" })).status).toBe(200);
    expect(rows(MEAL_TAB).map((r) => r.id)).toEqual([id, added.body.id, coffee.body.id]);
    expect(rows(COFFEE_TAB).map((r) => r.id)).not.toContain(coffee.body.id);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("says an entry moved by its kind has gone from its old table, with its Undo, and the old table no longer reads or edits it", async () => {
    const added = await post("/add", { ...addForm("2026-11-07", { what: "Flat white", when: "2026-11-07T08:00", note: "made-up cup note" }), kind: "coffee" });
    const id = added.body.id;
    const status = async (path: string) => (await fetch(`${base}${path}`)).status;

    const moved = await post("", { kind: "coffee", id, field: "kind", value: "entry" });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ id, gone: true, state: null });
    expect(typeof moved.body.edit).toBe("number");
    expect(await status(`/row?kind=coffee&id=${id}`)).toBe(404);
    expect(await status(`/note?kind=coffee&id=${id}&field=note`)).toBe(404);
    expect((await post("", { kind: "coffee", id, field: "what", value: "Long black" })).status).toBe(404);
    expect((await post("/delete", { kind: "coffee", id })).status).toBe(404);
    expect(await get<EditState>(`/row?kind=logbook&id=${id}`)).toMatchObject({ fields: { kind: { value: "entry" }, what: { value: "Flat white" } } });

    const undone = await post(`/${moved.body.edit}/undo`, {});
    expect(undone.status).toBe(200);
    expect(undone.body).toMatchObject({ id, gone: false, state: { fields: { kind: { value: "coffee" } } } });
    expect(await status(`/row?kind=logbook&id=${id}`)).toBe(404);
    expect(await get<{ note: string }>(`/note?kind=coffee&id=${id}&field=note`)).toEqual({ note: "made-up cup note" });
  });
});
