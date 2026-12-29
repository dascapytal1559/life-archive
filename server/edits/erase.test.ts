// A row taken out for good takes its record of edits with it (log.ts's erase): a made-up module's row added and edited
// through the tables' edits, then taken out by the module by itself through the calendar it was lent (as the agents'
// logbook_remove does, or Fitness's own Delete), leaves no value of it in any record row, each marked erased, none
// offering an Undo, and an Undo asked refused in one sentence before the module is called; a forget of rows the record
// holds nothing of touches nothing; a delete its owner says is final, of a row it does not forget, is blanked by the
// tables' edits alone; and after a sequence with an Undo in it, no byte of the made-up words is in any file of the
// archive's folder (the databases and their logs), which is how a test that read only the module's own file missed it.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineModule, Effect, InvalidInputError, NotFoundError, overwriting, sourceTab, transaction, UnavailableError, type CalendarRow, type EditRow, type ModuleLive, type ModuleStore, type SourceRow, type TableEditor } from "../../sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "../../sdk/testing.ts";
import { CORE_FILE } from "../archive/coreDb.ts";
import { editLine } from "./cli.ts";
import type { EditSource } from "./edits.ts";
import { EditLog } from "./log.ts";

const POND = "pond";
const KIND = "pond_jot";
const PAGE: EditSource = { surface: "app", who: null, why: null };

/** A jot's key in the calendar, and so in the record. */
const keyOf = (id: number) => ({ origin: POND, nativeId: `jot/${id}` });
const idOf = (row: Pick<EditRow, "nativeId">) => Number(/^jot\/(\d+)$/.exec(row.nativeId)?.[1] ?? Number.NaN);

const JOTS = sourceTab({
  kind: "pond-jots",
  label: "Jots",
  noun: ["jot", "jots"],
  module: POND,
  columns: [{ key: "what", label: "What", kind: "text", width: 200 }],
  sort: "what",
  edits: [{ key: "what", label: "What", input: "text" }],
  own: { add: [{ key: "what", label: "What", input: "text" }], deletes: "any jot", erases: true },
  sorts: {},
  splits: [],
  source: `SELECT e.id, e.facts ->> '$.what' AS what FROM event e WHERE e.kind = '${KIND}'`,
  filters: [],
  measures: [{ key: "jots", label: "Jots", unit: "count", expr: "count(r.id)" }],
  row: (raw: SourceRow) => ({ id: String(raw.id), cells: { what: String(raw.what) } }),
});

/**
 * A made-up module of jots, each a moment of the calendar: its editor adds, edits (its own log of what a jot was, so a
 * receipt holds no words), undoes and deletes them; a delete erases the jot for good and, unless `forgets` is false,
 * forgets it in the calendar, as the Logbook's does.
 */
function pondModule({ forgets = true }: { forgets?: boolean } = {}) {
  const jot = (db: ModuleStore["db"], id: number) => db.prepare("SELECT id, what FROM jot WHERE id = ?").get(id) as { id: number; what: string } | undefined;
  const rowOf = (j: { id: number; what: string }): CalendarRow => ({
    module: POND, ...keyOf(j.id), shape: "moment", kind: KIND, subkind: null, at: Date.UTC(2026, 10, 5, 9), atEnd: null, day: "2026-11-05",
    self: true, direction: null, size: null, hasContent: false, people: [], facts: { what: j.what }, summary: null,
  });
  const all = (db: ModuleStore["db"]) => (db.prepare("SELECT id, what FROM jot ORDER BY id").all() as Array<{ id: number; what: string }>).map(rowOf);
  return defineModule({
    id: POND,
    database: { file: "pond.sqlite", migrations: ["CREATE TABLE jot (id INTEGER PRIMARY KEY AUTOINCREMENT, what TEXT NOT NULL); CREATE TABLE jot_edit (id INTEGER PRIMARY KEY, jot INTEGER NOT NULL, was TEXT NOT NULL);"] },
    events: ({ db }) => ({ labelPeople: () => ({}), detail: () => null, rows: () => all(db) }),
    tabs: [JOTS],
    edits: ({ db, calendar }: ModuleStore & ModuleLive): TableEditor[] => {
      const erase = (id: number) => {
        overwriting(db, () => transaction(db, () => db.prepare("DELETE FROM jot_edit WHERE jot = ?").run(id) && db.prepare("DELETE FROM jot WHERE id = ?").run(id)));
        if (forgets) calendar.forget([keyOf(id)]);
      };
      return [{
        table: JOTS.spec.kind,
        state: (row) => {
          const found = jot(db, idOf(row));
          return found ? { what: { value: found.what } } : null;
        },
        apply: (row, _field, value) => Effect.gen(function* () {
          const found = jot(db, idOf(row));
          if (!found) return yield* new NotFoundError("there is no such jot");
          if (typeof value !== "string") return yield* new InvalidInputError("a jot is words");
          const edit = Number(db.prepare("INSERT INTO jot_edit (jot, was) VALUES (?, ?)").run(found.id, found.what).lastInsertRowid);
          db.prepare("UPDATE jot SET what = ? WHERE id = ?").run(value, found.id);
          calendar.push([rowOf({ id: found.id, what: value })]);
          return { before: found.what, after: value, receipt: { edit } };
        }),
        undo: (row, _field, receipt) => Effect.gen(function* () {
          const found = jot(db, idOf(row));
          const was = db.prepare("SELECT was FROM jot_edit WHERE id = ?").get(receipt.edit as number) as { was: string } | undefined;
          if (!found || !was) return yield* new UnavailableError("nothing to put back");
          const edit = Number(db.prepare("INSERT INTO jot_edit (jot, was) VALUES (?, ?)").run(found.id, found.what).lastInsertRowid);
          db.prepare("UPDATE jot SET what = ? WHERE id = ?").run(was.was, found.id);
          calendar.push([rowOf({ id: found.id, what: was.was })]);
          return { before: found.what, after: was.was, receipt: { edit } };
        }),
        add: (values) => Effect.sync(() => {
          const id = Number(db.prepare("INSERT INTO jot (what) VALUES (?)").run(String(values.what)).lastInsertRowid);
          calendar.push([rowOf({ id, what: String(values.what) })]);
          return { row: { ...keyOf(id), kind: KIND }, receipt: { jot: id, present: true } };
        }),
        remove: (row) => Effect.sync(() => {
          erase(idOf(row));
          return { receipt: { jot: idOf(row), erased: true } };
        }),
        kept: () => null,
        final: (receipt) => (receipt.erased === true ? "gone for good" : null),
        undoRow: (row, receipt) => Effect.gen(function* () {
          if (receipt.present !== true) return yield* new UnavailableError("a jot erased is not put back");
          erase(idOf(row));
          return { receipt: { jot: idOf(row), erased: true } };
        }),
      }];
    },
  });
}

let root: string;
let life: TestingLifeArchive;

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

/** Adds a jot on the page; its id in the table and its key. */
async function added(what: string): Promise<{ id: string; key: { origin: string; nativeId: string } }> {
  const done = await run(life.edits().add(JOTS.spec.kind, { what }, PAGE));
  const row = life.archive.calendarDb.prepare("SELECT origin, native_id FROM event WHERE id = ?").get(Number(done.id)) as { origin: string; native_id: string };
  return { id: done.id, key: { origin: row.origin, nativeId: row.native_id } };
}

/** The record's rows of the jot `key`, as core.sqlite keeps them. */
const recordOf = (key: { origin: string; nativeId: string }) =>
  life.archive.coreDb.prepare("SELECT id, action, before_json, after_json, erased FROM table_edit WHERE module = ? AND origin = ? AND native_id = ? ORDER BY id").all(POND, key.origin, key.nativeId) as
    Array<{ id: number; action: string; before_json: string; after_json: string; erased: number }>;

/** The module taking jot `key` out by itself, as an agents' tool would: its own rows, for good, then the calendar it was lent. */
function eraseByItself(key: { origin: string; nativeId: string }): void {
  const { db, calendar } = life.module.context as ModuleStore & ModuleLive;
  overwriting(db, () => transaction(db, () => db.prepare("DELETE FROM jot_edit WHERE jot = ?").run(idOf(key)) && db.prepare("DELETE FROM jot WHERE id = ?").run(idOf(key))));
  calendar.forget([key]);
}

/** How many times `token`'s bytes are in each file under `folder` that holds them. */
function filesHolding(folder: string, token: string): Record<string, number> {
  const held: Record<string, number> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else {
        const count = readFileSync(path).toString("latin1").split(token).length - 1;
        if (count > 0) held[path.slice(folder.length + 1)] = count;
      }
    }
  };
  walk(folder);
  return held;
}

describe("a row taken out for good, through the calendar its module was lent", () => {
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-erase-"));
    life = await testingLifeArchive(root, pondModule());
  });
  afterEach(async () => {
    life.close();
    await rm(root, { recursive: true, force: true });
  });

  it("leaves no value of it in the record, each edit marked erased, none offering an Undo, and an Undo asked refused in one sentence", async () => {
    const { id, key } = await added("Heron-QX7");
    const renamed = await run(life.edits().edit(JOTS.spec.kind, id, "what", "Egret-QX7", PAGE));
    const undone = await run(life.edits().undo(renamed.edit!, PAGE));
    const other = await added("Kept-QX7");
    const [add] = recordOf(key).map((row) => row.id);
    expect(recordOf(key).map((row) => row.erased)).toEqual([0, 0, 0]);

    eraseByItself(key);

    // Each of its three (the add, the rename, its undo) is kept, blanked and marked; the other jot's are as they were.
    expect(recordOf(key)).toEqual([
      { id: add, action: "add", before_json: "null", after_json: "null", erased: 1 },
      { id: renamed.edit!, action: "edit", before_json: "null", after_json: "null", erased: 1 },
      { id: undone.edit!, action: "edit", before_json: "null", after_json: "null", erased: 1 },
    ]);
    expect(recordOf(other.key)).toEqual([expect.objectContaining({ action: "add", after_json: JSON.stringify({ what: "Kept-QX7" }), erased: 0 })]);

    // The record says it was erased in place of every Undo, and none of its words.
    const listed = life.edits().list({ kind: JOTS.spec.kind });
    const mine = listed.filter((edit) => edit.erased);
    expect(mine.map((edit) => [edit.action, edit.before, edit.after, edit.final])).toEqual([
      ["edit", null, null, "erased for good"],
      ["edit", null, null, "erased for good"],
      ["add", null, null, "erased for good"],
    ]);
    // As the terminal prints them (`npm run archive -- edits`), less each one's number and time: erased says so over undone.
    expect(mine.map((edit) => editLine(edit).replace(/^#\d+ {2}.+? {2}app {2}/, ""))).toEqual([
      `pond-jots  Undid #${renamed.edit}: What changed (no undo: erased for good)`,
      "pond-jots  What changed (no undo: erased for good)",
      "pond-jots  Added jot (no undo: erased for good)",
    ]);
    expect(JSON.stringify(listed)).not.toMatch(/Heron|Egret/);

    // An Undo asked anyway: refused in one sentence, and the module never asked.
    const asked = vi.spyOn(life.module.answers.editors[0]!, "undo");
    for (const edit of [add!, renamed.edit!, undone.edit!]) {
      const asking = run(life.edits().undo(edit, PAGE));
      await expect(asking).rejects.toBeInstanceOf(UnavailableError);
      await expect(asking).rejects.toThrow(`edit #${edit} cannot be undone: its jot was erased for good, and nothing of it is left to put back`);
    }
    expect(asked).not.toHaveBeenCalled();
  });

  it("touches nothing when the record holds nothing of the rows: one look, no write, no checkpoint", async () => {
    const log = new EditLog(life.archive.coreDb);
    const { key } = await added("Heron-QX7");
    const changes = () => (life.archive.coreDb.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
    const before = changes();
    const prepared = vi.spyOn(life.archive.coreDb, "prepare");
    expect(log.erase(POND, [{ origin: POND, nativeId: "jot/404" }, { origin: "elsewhere", nativeId: key.nativeId }])).toBe(0);
    expect(log.erase("another-module", [key])).toBe(0);
    expect(log.erase(POND, [])).toBe(0);
    // Only the look, by the index of a row's key: no secure_delete, no checkpoint.
    expect(prepared.mock.calls.map(([sql]) => sql)).toHaveLength(2);
    expect(prepared.mock.calls.every(([sql]) => /^SELECT e\.id FROM json_each/.test(sql))).toBe(true);
    prepared.mockRestore();
    expect(changes()).toBe(before);
    const plan = life.archive.coreDb.prepare(`EXPLAIN QUERY PLAN SELECT e.id FROM json_each(?1) AS k JOIN table_edit AS e ON e.module = ?2 AND e.origin = k.value ->> 0 AND e.native_id = k.value ->> 1 WHERE e.erased = 0`).all("[]", POND) as Array<{ detail: string }>;
    expect(plan.map((step) => step.detail).join("; ")).toContain("USING INDEX table_edit_key");
    expect(recordOf(key)).toEqual([expect.objectContaining({ erased: 0 })]);
  });

  it("is the same whether the page's Delete or the module erased it: the delete's own row marked, its second erase one look", async () => {
    const { id, key } = await added("Heron-QX7");
    await run(life.edits().edit(JOTS.spec.kind, id, "what", "Egret-QX7", PAGE));
    const erase = vi.spyOn(EditLog.prototype, "erase");
    const done = await run(life.edits().remove(JOTS.spec.kind, id, PAGE));
    expect(done.gone).toBe(true);
    expect(recordOf(key).map((row) => [row.action, row.before_json, row.after_json, row.erased])).toEqual([
      ["add", "null", "null", 1],
      ["edit", "null", "null", 1],
      ["delete", "null", "null", 1],
    ]);
    // The calendar's forget blanked the earlier two; the tables' edits' own call, after, found nothing left to do.
    expect(erase.mock.results.map((result) => result.value)).toEqual([2, 0]);
    erase.mockRestore();
    expect(editLine(life.edits().record(Number(recordOf(key)[2]!.id)))).toMatch(/ {2}pond-jots {2}Deleted jot \(no undo: erased for good\)$/);
  });

  it("leaves no byte of its words in any file of the archive's folder, after an add, a rename, its undo and its redo", async () => {
    const { id, key } = await added("Heron-QX7");
    const renamed = await run(life.edits().edit(JOTS.spec.kind, id, "what", "Egret-QX7", PAGE));
    const undone = await run(life.edits().undo(renamed.edit!, PAGE));
    await run(life.edits().undo(undone.edit!, PAGE));
    expect(Object.keys(filesHolding(root, "Egret-QX7")).length).toBeGreaterThan(0);
    eraseByItself(key);
    expect(filesHolding(root, "Heron-QX7")).toEqual({});
    expect(filesHolding(root, "Egret-QX7")).toEqual({});
    // Its folder holds the core, the calendar and the module, each with its log while open.
    expect(existsSync(join(root, `${CORE_FILE}-wal`))).toBe(true);
    life.close();
    expect(filesHolding(root, "Heron-QX7")).toEqual({});
    expect(filesHolding(root, "Egret-QX7")).toEqual({});
    life = await testingLifeArchive(root, pondModule());
  });
});

describe("a delete its owner says is final, of a row it does not forget in the calendar", () => {
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-erase-final-"));
    life = await testingLifeArchive(root, pondModule({ forgets: false }));
  });
  afterEach(async () => {
    life.close();
    await rm(root, { recursive: true, force: true });
  });

  it("is blanked by the tables' edits' own call, and the Undo of an add likewise", async () => {
    const first = await added("Heron-QX7");
    await run(life.edits().edit(JOTS.spec.kind, first.id, "what", "Egret-QX7", PAGE));
    await run(life.edits().remove(JOTS.spec.kind, first.id, PAGE));
    expect(recordOf(first.key).map((row) => [row.action, row.before_json, row.after_json, row.erased])).toEqual([
      ["add", "null", "null", 1],
      ["edit", "null", "null", 1],
      ["delete", "null", "null", 1],
    ]);
    const second = await added("Bittern-QX7");
    const add = recordOf(second.key)[0]!.id;
    await run(life.edits().undo(add, PAGE));
    expect(recordOf(second.key).map((row) => [row.action, row.before_json, row.after_json, row.erased])).toEqual([
      ["add", "null", "null", 1],
      ["add", "null", "null", 1],
    ]);
    life.archive.coreDb.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    for (const token of ["Heron-QX7", "Egret-QX7", "Bittern-QX7"]) expect(filesHolding(root, token)[CORE_FILE]).toBeUndefined();
  });
});
