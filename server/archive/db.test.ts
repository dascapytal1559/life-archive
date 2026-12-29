// overwriting (db.ts): deletes for good, their bytes overwritten and the WAL emptied after; a checkpoint another
// connection keeps from finishing (one holding an older snapshot, whose pages stay in the WAL) is tried again, then
// said once on standard error, never thrown, as the delete itself is made. And the core's database and the calendar,
// each opened by two processes at once (migrateSteps).

import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALENDAR_SCHEMA_VERSION, openCalendar } from "../calendar/db.ts";
import { CORE_SCHEMA_VERSION, openCore } from "./coreDb.ts";
import { CHECKPOINT_TRIES, overwriting, schemaVersion, transaction } from "./db.ts";

let folder: string;
let file: string;
let db: DatabaseSync;

const holds = (path: string, token: string) => {
  try {
    return readFileSync(path).toString("latin1").includes(token);
  } catch {
    return false;
  }
};

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-overwriting-"));
  file = join(folder, "made-up.sqlite");
  db = new DatabaseSync(file, { timeout: 10_000 });
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE note (id INTEGER PRIMARY KEY, words TEXT NOT NULL)");
});

afterEach(async () => {
  vi.restoreAllMocks();
  db.close();
  await rm(folder, { recursive: true, force: true });
});

describe("overwriting", () => {
  it("leaves no byte of what it deleted in the database or its log, and says nothing, when nothing else has it open", () => {
    db.prepare("INSERT INTO note (words) VALUES (?)").run("Plover-QX7");
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(overwriting(db, () => transaction(db, () => db.prepare("DELETE FROM note").run().changes))).toBe(1);
    expect(holds(file, "Plover-QX7")).toBe(false);
    expect(holds(`${file}-wal`, "Plover-QX7")).toBe(false);
    expect(said).not.toHaveBeenCalled();
    // It leaves the connection as it found it: secure_delete off again, its own wait for a lock.
    expect(db.prepare("PRAGMA secure_delete").get()).toEqual({ secure_delete: 0 });
    expect(db.prepare("PRAGMA busy_timeout").get()).toEqual({ timeout: 10_000 });
  });

  it("tries a checkpoint held busy by another connection again, then says so once, and never throws", () => {
    db.prepare("INSERT INTO note (words) VALUES (?)").run("Plover-QX7");
    // Another connection reading the snapshot that still holds it, as the server's reads would.
    const reader = new DatabaseSync(file, { timeout: 10_000 });
    try {
      reader.exec("BEGIN");
      reader.prepare("SELECT * FROM note").all();
      const said = vi.spyOn(console, "error").mockImplementation(() => {});
      // The busy timeout in force at each try: a moment, never the connection's own ten seconds, which the reader would
      // make each try wait whole. (Read as each try is prepared, not timed: a busy machine stretches any wait.)
      const prepare = db.prepare.bind(db);
      const waits: number[] = [];
      vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
        if (sql.includes("wal_checkpoint")) waits.push((prepare("PRAGMA busy_timeout").get() as { timeout: number }).timeout);
        return prepare(sql);
      });
      expect(overwriting(db, () => transaction(db, () => db.prepare("DELETE FROM note").run().changes))).toBe(1);
      expect(waits).toHaveLength(CHECKPOINT_TRIES);
      expect(Math.max(...waits)).toBeLessThan(1_000);
      expect(said).toHaveBeenCalledTimes(1);
      expect(String(said.mock.calls[0]![0])).toMatch(
        new RegExp(`^What was just deleted for good from .*made-up\\.sqlite is overwritten there, but its old pages may still be in .*made-up\\.sqlite-wal: its checkpoint could not finish after ${CHECKPOINT_TRIES} tries \\(another connection is reading or writing it, and \\d+ pages are still in the log\\)\\. The next delete for good there, or the last connection to it closing, empties the log\\.$`),
      );
      expect(db.prepare("PRAGMA busy_timeout").get()).toEqual({ timeout: 10_000 });
      // The delete is made all the same; once the reader is done, the next checkpoint empties the log.
      expect(db.prepare("SELECT count(*) AS n FROM note").get()).toEqual({ n: 0 });
      reader.exec("COMMIT");
      said.mockClear();
      overwriting(db, () => undefined);
      expect(said).not.toHaveBeenCalled();
      expect(holds(`${file}-wal`, "Plover-QX7")).toBe(false);
      expect(holds(file, "Plover-QX7")).toBe(false);
    } finally {
      reader.close();
    }
  });
});

// The bug, the modules' own race met in the core's stores: the server and an archive command starting
// together after an update, where the one that waited for the lock ran the other's steps again and could not open.
describe("migrateSteps", () => {
  it.each([
    { store: "the core's database", open: openCore, latest: CORE_SCHEMA_VERSION },
    { store: "the calendar", open: openCalendar, latest: CALENDAR_SCHEMA_VERSION },
  ])("opens $store, running no step, when another process brought it up while this one waited for the write lock", ({ open, latest }) => {
    const shared = join(folder, "shared.sqlite");
    // The wait for the lock is BEGIN IMMEDIATE: the other process's whole open happens inside this one's first.
    const exec = DatabaseSync.prototype.exec;
    let other: "to come" | "opening" | "done" = "to come";
    const stepsAfterWait: string[] = [];
    vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) {
      if (sql === "BEGIN IMMEDIATE" && other === "to come") {
        other = "opening";
        open(shared).close();
        other = "done";
      } else if (other === "done" && sql.startsWith("PRAGMA user_version =")) stepsAfterWait.push(sql);
      exec.call(this, sql);
    });

    const waited = open(shared);
    expect(other).toBe("done");
    expect(schemaVersion(waited)).toBe(latest);
    expect(stepsAfterWait).toEqual([]);
    waited.close();
  });
});
