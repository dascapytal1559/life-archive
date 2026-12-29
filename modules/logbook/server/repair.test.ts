// The logbook's one-time repair (repair.ts), over a folder of the test's own: an entry added and renamed on the Events
// page and erased as logbook_remove erased before the calendar's forget blanked the record of edits, and one removed as
// logbook_remove removed before 18 November 2026 (plain deletes, its words left in the file's free pages); the next
// start blanks the record's labels and rewrites logbook.sqlite, so no word of either is in any file of the archive's
// folder, and marks both steps done; the start after does neither again. A step that cannot finish (the file locked by
// another process's write, the calendar not reachable) is said, left unmarked, and done at the next try. The meals
// logged as plain entries before meals had their own kind are moved to it at the next start, each move an edit that
// logbook_undo puts back, their calendar rows under Meals; once, so a plain "Dinner" logged after stays plain.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayKey, EDITS_API, getMeta, overwriting, type EditDone } from "life-archive/sdk/server.ts";
import { editsHandler, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import logbookModule from "../module.ts";
import { Logbook } from "./logbook.ts";
import { MEALS_MOVED, MEALS_MOVED_BY, RECORD_BLANKED, repairOnce, VACUUMED } from "./repair.ts";
import { LogbookWrites } from "./writes.ts";
import { LOGBOOK_TAB } from "./tab.ts";
import { folderHolds } from "./testing.ts";

const NOW = Date.parse("2026-12-05T01:00:00Z");

let root: string;
let life: TestingLifeArchive | null = null;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  root = await mkdtemp(join(tmpdir(), "life-archive-logbook-repair-"));
});

afterEach(async () => {
  vi.useRealTimers();
  life?.close();
  life = null;
  await rm(root, { recursive: true, force: true });
});

/** A start: the archive opened on the folder, the logbook composed with it (and its repair run). */
async function start(): Promise<TestingLifeArchive> {
  life?.close();
  life = await testingLifeArchive(root, logbookModule);
  return life;
}

/** An entry added and renamed on the Events page, through the core's edit route as the page sends them; its number. */
async function addedAndRenamedOnThePage(started: TestingLifeArchive, what: string, renamed: string): Promise<number> {
  const page: Server = createServer((req, res) => void editsHandler(started.edits())(req, res));
  page.listen(0, "127.0.0.1");
  await once(page, "listening");
  const base = `http://127.0.0.1:${(page.address() as AddressInfo).port}${EDITS_API}`;
  const post = async (path: string, body: unknown) =>
    (await (await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as EditDone;
  try {
    const values = Object.fromEntries(LOGBOOK_TAB.spec.own!.add.map((field) => [field.key, null as string | null]));
    const added = await post("/add", { kind: "logbook", values: { ...values, what, when: "2026-11-05T10:00", note: `made-up note of ${what}` } });
    await post("", { kind: "logbook", id: added.id, field: "what", value: renamed });
    const native = (started.archive.calendarDb.prepare("SELECT native_id FROM event WHERE id = ?").get(Number(added.id)) as { native_id: string }).native_id;
    return Number(native.replace("entry/", ""));
  } finally {
    page.close();
  }
}

/**
 * Entry `entry` erased as logbook_remove erased before the forget blanked the record: the logbook's erase, and its
 * calendar row forgotten for good (the sink's, overwritten), the record untouched.
 */
function erasedAsBefore(started: TestingLifeArchive, entry: number): void {
  new Logbook(started.module.db!).erase(entry, NOW);
  const calendar = started.archive.calendarDb;
  overwriting(calendar, () => calendar.prepare("DELETE FROM event WHERE module = 'logbook' AND native_id = ?").run(`entry/${entry}`));
}

/** An entry removed as logbook_remove removed one before 18 November 2026: plain deletes, secure_delete off, the WAL checkpointed. */
function removedAsBeforeErasing(db: DatabaseSync, what: string): void {
  const entry = new Logbook(db).add({ what, day: "2026-11-01", time: null, endDay: null, endTime: null, note: `made-up note of ${what}`, loggedBy: "garden-agent", why: null, now: NOW });
  db.exec("PRAGMA secure_delete = OFF");
  db.exec("BEGIN");
  db.prepare("DELETE FROM entry_edit WHERE entry = ?").run(entry.id);
  db.prepare("DELETE FROM entry WHERE id = ?").run(entry.id);
  db.exec("COMMIT");
  db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
}

const unmark = (db: DatabaseSync) => db.prepare("DELETE FROM meta WHERE key IN (?, ?)").run(RECORD_BLANKED, VACUUMED);
const freePages = (db: DatabaseSync) => (db.prepare("PRAGMA freelist_count").get() as { freelist_count: number }).freelist_count;

describe("the logbook's one-time repair", () => {
  it("blanks what the record kept of entries erased before, rewrites the file once, and does neither at the next start", async () => {
    // A new archive is repaired at its first start: there is nothing to do, and both steps are marked done.
    let started = await start();
    const db = () => life!.module.db!;
    expect([getMeta(db(), RECORD_BLANKED), getMeta(db(), VACUUMED)]).toEqual([dayKey(NOW), dayKey(NOW)]);

    const erased = await addedAndRenamedOnThePage(started, "Haircut WX2", "Barber WX2");
    erasedAsBefore(started, erased);
    removedAsBeforeErasing(db(), "Flight OLD7");
    // What the repair is for: the record's labels, and the old removal's words in the file's free pages.
    for (const words of ["Haircut WX2", "Barber WX2", "made-up note of Flight OLD7", "Flight OLD7"]) expect(await folderHolds(root, words), words).toBe(true);
    expect(await folderHolds(root, "made-up note of Haircut WX2")).toBe(false);
    unmark(db());

    started = await start();
    for (const words of ["Haircut WX2", "Barber WX2", "made-up note of Flight OLD7", "Flight OLD7"]) expect(await folderHolds(root, words), words).toBe(false);
    expect(started.archive.coreDb.prepare("SELECT erased, before_json, after_json FROM table_edit WHERE native_id = ? ORDER BY id").all(`entry/${erased}`).map((row) => ({ ...row }))).toEqual([
      { erased: 1, before_json: "null", after_json: "null" },
      { erased: 1, before_json: "null", after_json: "null" },
    ]);
    expect(freePages(db())).toBe(0);
    expect([getMeta(db(), RECORD_BLANKED), getMeta(db(), VACUUMED)]).toEqual([dayKey(NOW), dayKey(NOW)]);

    // Done once: the start after neither forgets nor rewrites, so what an old removal left now stays.
    removedAsBeforeErasing(db(), "Flight OLD8");
    started = await start();
    expect(await folderHolds(root, "made-up note of Flight OLD8")).toBe(true);
    let forgotten = 0;
    const said: string[] = [];
    const notPushed = () => {
      throw new Error("nothing is pushed by a repair done");
    };
    repairOnce({ db: db(), calendar: { forget: () => void forgotten++, push: notPushed } }, NOW, (line) => said.push(line));
    expect([forgotten, said, await folderHolds(root, "made-up note of Flight OLD8")]).toEqual([0, [], true]);
  });

  it("says a step it cannot finish, leaves it unmarked, and finishes it at the next try", async () => {
    const started = await start();
    const db = started.module.db!;
    const erased = await addedAndRenamedOnThePage(started, "Haircut WX3", "Barber WX3");
    erasedAsBefore(started, erased);
    unmark(db);
    const said: string[] = [];
    const say = (line: string) => void said.push(line);

    // The calendar not reachable (the archive not open), and the file locked by another process's write.
    const other = new DatabaseSync(join(root, "modules", "logbook", "logbook.sqlite"));
    other.exec("BEGIN IMMEDIATE");
    const notOpen = () => {
      throw new Error("the archive is not available");
    };
    repairOnce({ db, calendar: { forget: notOpen, push: notOpen } }, NOW, say);
    expect(said).toEqual([
      "The logbook could not blank what the record of edits keeps of its erased entries, and tries again at the next start: the archive is not available",
      "The logbook could not rewrite logbook.sqlite (VACUUM) to clear what entries removed before 18 November 2026 left in it, and tries again at the next start: database is locked",
    ]);
    expect([getMeta(db, RECORD_BLANKED), getMeta(db, VACUUMED)]).toEqual([null, null]);
    expect(await folderHolds(root, "Barber WX3")).toBe(true);
    // It waited for nobody: the connection's own wait for a lock is as it was.
    expect(db.prepare("PRAGMA busy_timeout").get()).toEqual({ timeout: 10_000 });

    other.exec("ROLLBACK");
    other.close();
    said.length = 0;
    repairOnce({ db, calendar: started.module.context.calendar }, NOW, say);
    expect(said).toEqual([]);
    expect([getMeta(db, RECORD_BLANKED), getMeta(db, VACUUMED)]).toEqual([dayKey(NOW), dayKey(NOW)]);
    expect(await folderHolds(root, "Barber WX3")).toBe(false);
  });

  it("moves the meals logged as plain entries to their own kind once, each move an edit undo puts back, their rows under Meals", async () => {
    let started = await start();
    expect(getMeta(started.module.db!, MEALS_MOVED)).toBe(dayKey(NOW));
    const by = { by: "garden-agent", why: null, now: NOW };
    const writes = () => new LogbookWrites(new Logbook(life!.module.db!), life!.module.context.calendar);
    const logged = [
      writes().add({ what: "Dinner", day: "2026-11-30", time: "19:00" }, by),
      writes().add({ what: "Lunch: noodle soup", day: "2026-11-29", note: "A made-up note." }, by),
      writes().add({ what: "Dentist", day: "2026-11-28", time: "10:00" }, by),
      writes().add({ kind: "coffee", what: "Coffee after dinner", day: "2026-11-27", time: "20:30" }, by),
      writes().add({ what: "Dinnerware shopping", day: "2026-11-26" }, by),
    ];
    started.module.db!.prepare("DELETE FROM meta WHERE key = ?").run(MEALS_MOVED);

    started = await start();
    const logbook = new Logbook(started.module.db!);
    expect(logged.map((entry) => [entry.what, logbook.get(entry.id)!.kind])).toEqual([
      ["Dinner", "meal"], ["Lunch: noodle soup", "meal"], ["Dentist", "entry"], ["Coffee after dinner", "coffee"], ["Dinnerware shopping", "entry"],
    ]);
    const rows = started.archive.calendarDb.prepare("SELECT native_id, subkind FROM event WHERE module = 'logbook' ORDER BY native_id").all().map((row) => ({ ...row }));
    expect(rows).toEqual(logged.map((entry) => ({ native_id: `entry/${entry.id}`, subkind: ["Dinner", "Lunch: noodle soup"].includes(entry.what) ? "meal" : entry.kind === "coffee" ? "coffee" : null })));
    const edits = started.module.db!.prepare("SELECT id, entry, edited_by, why FROM entry_edit ORDER BY id").all().map((row) => ({ ...row }));
    expect(edits).toEqual([logged[0]!, logged[1]!].map((entry, i) => ({ id: i + 1, entry: entry.id, edited_by: MEALS_MOVED_BY.editedBy, why: MEALS_MOVED_BY.why })));
    expect(writes().undo(1, { ...by, now: NOW })!.entry).toMatchObject({ what: "Dinner", kind: "entry" });

    // Once: the start after moves nothing, so the dinner put back, and one logged plain since, stay plain.
    const since = writes().add({ what: "Dinner", day: "2026-11-30", time: "20:00" }, by);
    started = await start();
    expect([logged[0]!.id, since.id].map((id) => new Logbook(started.module.db!).get(id)!.kind)).toEqual(["entry", "entry"]);
  });
});
