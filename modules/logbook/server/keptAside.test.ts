// The logbook's command for the entries a Delete on the Events page kept aside before erasing came (keptAside.ts), run
// through the module's `commands` as `npm run archive -- logbook-kept-aside` runs it, over a folder of the test's own:
// two made-up entries put in the state the old Delete left them (kept aside with their words and edits, off the
// calendar, the record holding the old delete with its Undo); the dry run lists them by number, day and when deleted,
// no word of them, and changes nothing; --apply erases each as Delete does, so no word of them is left in any file of
// the archive's folder, the record keeps only that each edit was and offers no Undo, and a live entry is left alone.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EDITS_API, overwriting, type EditDone, type EditsAnswer } from "life-archive/sdk/server.ts";
import { editsHandler, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import logbookModule from "../module.ts";
import { LOGBOOK_TAB } from "./tab.ts";
import { folderHolds } from "./testing.ts";

let root: string;
let life: TestingLifeArchive;
let page: Server;
let base: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-kept-aside-"));
  life = await testingLifeArchive(root, logbookModule);
  page = createServer((req, res) => void editsHandler(life.edits())(req, res));
  page.listen(0, "127.0.0.1");
  await once(page, "listening");
  base = `http://127.0.0.1:${(page.address() as AddressInfo).port}${EDITS_API}`;
}, 60_000);

afterAll(async () => {
  page?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

async function post(path: string, body: unknown): Promise<{ status: number; body: EditDone & { error?: string } }> {
  const res = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as EditDone & { error?: string } };
}
const record = async (): Promise<EditsAnswer["edits"]> => ((await (await fetch(`${base}?kind=logbook&limit=50`)).json()) as EditsAnswer).edits;

/** Add entry's form as the page sends it, every field it asks for, null where nothing was typed. */
const addForm = (typed: Record<string, string>) => ({
  kind: "logbook",
  values: Object.fromEntries(LOGBOOK_TAB.spec.own!.add.map((field) => [field.key, typed[field.key] ?? null])),
});

/** An entry added on the page; its number and its calendar row's id. */
async function added(typed: Record<string, string>): Promise<{ entry: number; id: string; edit: number }> {
  const done = await post("/add", addForm(typed));
  expect(done.status).toBe(200);
  const native = (life.archive.calendarDb.prepare("SELECT native_id FROM event WHERE id = ?").get(Number(done.body.id)) as { native_id: string }).native_id;
  return { entry: Number(native.replace("entry/", "")), id: done.body.id!, edit: done.body.edit! };
}

/**
 * Entry `entry` as the Delete before erasing left it (the code of 18 November 2026's first sixteen hours): kept aside
 * with its words and edits, its calendar row forgotten for good (the sink's, overwritten: the forget of then, which did
 * not reach the record), and the record holding the delete with the entry's values before it and its receipt
 * { entry, present: false }.
 */
function keptAsideAsBefore(entry: number, deletedAt: number, before: Record<string, unknown>): number {
  life.module.db!.prepare("UPDATE entry SET deleted_at = ? WHERE id = ?").run(deletedAt, entry);
  const calendar = life.archive.calendarDb;
  overwriting(calendar, () => calendar.prepare("DELETE FROM event WHERE module = 'logbook' AND native_id = ?").run(`entry/${entry}`));
  const id = (life.archive.coreDb.prepare("SELECT coalesce(max(id), 0) + 1 AS id FROM table_edit").get() as { id: number }).id;
  life.archive.coreDb
    .prepare(`INSERT INTO table_edit (id, action, at, surface, who, kind, module, origin, native_id, row_kind, field, before_json, after_json, receipt, undoes)
      VALUES (?, 'delete', ?, 'app', NULL, 'logbook', 'logbook', 'logbook', ?, 'logbook_entry', '', ?, 'null', ?, NULL)`)
    .run(id, deletedAt, `entry/${entry}`, JSON.stringify(before), JSON.stringify({ entry, present: false }));
  return id;
}

/** The command run as `npm run archive -- logbook-kept-aside` runs it (server/archive/cli.ts), with what it prints. */
async function command(values: Record<string, unknown>): Promise<string[]> {
  const printed: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((line: string) => void printed.push(line));
  try {
    const backup = () => Promise.reject(new Error("the command takes no backup"));
    await logbookModule.commands!.run("logbook-kept-aside", [], values, { ...life.module.context, db: life.module.db!, backup });
  } finally {
    log.mockRestore();
  }
  return printed;
}

const WORDS = ["Dentist RT4", "Flight RT4", "Flew home RT4", "made-up note RT4a", "made-up note RT4b"];

describe("the logbook's entries kept aside before erasing came", () => {
  it("says there are none when there are none", async () => {
    expect(await command({})).toEqual(["No logbook entry deleted on the Events page before erasing came is kept aside: nothing to erase."]);
  });

  it("lists them by number, day and when deleted, never a word of them, and with --apply erases each as Delete does", async () => {
    const dentist = await added({ what: "Dentist RT4", when: "2026-11-03T15:30", note: "made-up note RT4a" });
    const flight = await added({ what: "Flight RT4", when: "2026-11-04", note: "made-up note RT4b" });
    const renamed = await post("", { kind: "logbook", id: flight.id, field: "what", value: "Flew home RT4" });
    expect(renamed.status).toBe(200);
    const walk = await added({ what: "Walk RT4", when: "2026-11-05" });
    const oldDeletes = [
      keptAsideAsBefore(dentist.entry, Date.parse("2026-11-18T09:40:00+11:00"), { what: "Dentist RT4", when: "2026-11-03T15:30", ends: null, until: null }),
      keptAsideAsBefore(flight.entry, Date.parse("2026-11-18T14:05:00+11:00"), { what: "Flew home RT4", when: "2026-11-04", ends: null, until: null }),
    ];
    // As promised then, the record still offers each old delete's Undo, and every word is kept.
    expect((await record()).filter((e) => oldDeletes.includes(e.id)).map((e) => e.final)).toEqual([null, null]);
    for (const words of WORDS) expect(await folderHolds(root, words), words).toBe(true);

    const listed = await command({});
    expect(listed).toEqual([
      "2 entries deleted on the Events page before erasing came (18 November 2026) are still kept aside, with their words and edits; the record of edits' Undo still puts each back:",
      `  entry ${dentist.entry}, of 2026-11-03 15:30, deleted 2026-11-18 09:40`,
      `  entry ${flight.entry}, of 2026-11-04, deleted 2026-11-18 14:05`,
      "npm run archive -- logbook-kept-aside --apply erases them for good, as Delete on the Events page does.",
    ]);
    for (const words of [...WORDS, "RT4"]) expect(listed.join("\n")).not.toContain(words);
    // The dry run changes nothing.
    expect(life.module.db!.prepare("SELECT count(*) AS n FROM entry WHERE deleted_at IS NOT NULL").get()).toEqual({ n: 2 });

    expect(await command({ apply: true })).toEqual([`Erased 2 entries kept aside for good (${dentist.entry}, ${flight.entry}): a trace kept that each was, nothing of what it said.`]);
    for (const words of WORDS) expect(await folderHolds(root, words), words).toBe(false);
    const db = life.module.db!;
    expect(db.prepare("SELECT id, day, time FROM erased_entry ORDER BY id").all().map((row) => ({ ...row }))).toEqual([
      { id: dentist.entry, day: "2026-11-03", time: "15:30" },
      { id: flight.entry, day: "2026-11-04", time: null },
    ]);
    expect(db.prepare("SELECT id FROM entry").all().map((row) => ({ ...row }))).toEqual([{ id: walk.entry }]);
    expect(db.prepare("SELECT count(*) AS n FROM entry_edit").get()).toEqual({ n: 0 });
    // The record keeps that each edit of them was, none of its values, and offers no Undo: the old deletes' neither.
    const theirs = (await record()).filter((e) => e.id !== walk.edit);
    expect(theirs.map((e) => e.id).sort((a, b) => a - b)).toEqual([dentist.edit, flight.edit, renamed.body.edit, ...oldDeletes]);
    for (const e of theirs) expect(e).toMatchObject({ erased: true, final: "erased for good", before: null, after: null });
    for (const id of oldDeletes) expect(await post(`/${id}/undo`, {})).toMatchObject({ status: 409, body: { error: expect.stringContaining("erased for good") } });
    // The live entry is left as it was, and nothing is kept aside now.
    expect(await folderHolds(root, "Walk RT4")).toBe(true);
    expect(await command({})).toEqual(["No logbook entry deleted on the Events page before erasing came is kept aside: nothing to erase."]);
    expect(life.archive.calendar.drift()).toEqual([]);
  });
});
