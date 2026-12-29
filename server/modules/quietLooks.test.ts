// What could still write to the archive's folder while work that nothing may write beside runs (quietLooks.ts), the
// work held while anything is: on made-up archive folders in a temporary folder, the server's record, an open database and a
// pass's lock each made up by this process (a running one) or naming a process that has ended.

import { existsSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stopServerCommand } from "../machine.ts";
import { LEFT_BEHIND_MS, quietLooks } from "./quietLooks.ts";

/** A process number no process has (above any the system gives). */
const ENDED = 999_999_999;
const NOW = Date.UTC(2026, 10, 18, 9, 0, 0);

let folder: string;
const open: DatabaseSync[] = [];
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-quiet-looks-"));
  // A place the work looks in beside the module's folder, as the made-up keeper's sessions/ at the archive's root.
  await mkdir(join(folder, "sessions", "bot"), { recursive: true });
  await writeFile(join(folder, "sessions", "bot", "s.jsonl"), "made-up frames");
});
afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  await rm(folder, { recursive: true, force: true });
});

const lines = (now = NOW) => quietLooks(folder, { modules: [join(folder, "modules", "keeper")], places: [join(folder, "sessions")] }, now).map(({ held, line }) => `${held ? "held" : "free"}: ${line}`);

/** A made-up core.sqlite in WAL mode, as the server keeps it, with `owner` as its live_owner when given; closed unless `keepOpen`. */
function core(owner?: { pid: number; beat: number }, { keepOpen = false } = {}): DatabaseSync {
  const db = new DatabaseSync(join(folder, "core.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
  if (owner) db.prepare("INSERT INTO meta (key, value) VALUES ('live_owner', ?)").run(JSON.stringify({ id: "made-up", since: owner.beat, ...owner }));
  if (keepOpen) open.push(db);
  else db.close();
  return db;
}

describe("the looks before work nothing may write beside", () => {
  it("find nothing in a quiet folder, and say where they looked", () => {
    core();
    expect(lines()).toEqual([
      "free: The archive's server: not running on this folder (core.sqlite names no process running its live connectors).",
      "free: The archive's databases: no other process has one open.",
      "free: Locks: none held (no file named .lock, lock or .importing in sessions/ names a running process).",
    ]);
    // Opened for writing and closed: no log of its own left behind.
    expect(existsSync(join(folder, "core.sqlite-wal"))).toBe(false);
  });

  it("say a folder no server has run on as such", () => {
    expect(lines()[0]).toBe("free: The archive's server: none has run on this folder (it has no core.sqlite).");
  });

  it("hold the work while the server's record names a running process heard from lately, and not once it has ended or long gone quiet", () => {
    // Another running process: the one that started this test's.
    const other = process.ppid;
    core({ pid: other, beat: NOW - 8_000 });
    expect(lines()[0]).toBe(`held: The archive's server: running on this folder, as process ${other} (heard from 8 seconds ago), and its live connectors write here. Stop it first (as a service: ${stopServerCommand()}), then run this again.`);
    expect(lines(NOW + LEFT_BEHIND_MS)[0]).toBe(`free: The archive's server: not running on this folder (core.sqlite names process ${other}, heard from 10 minutes ago: a record left behind, which holds nothing).`);
    rmCore();
    core({ pid: ENDED, beat: NOW });
    expect(lines()[0]).toBe(`free: The archive's server: not running on this folder (core.sqlite names process ${ENDED}, which has ended without letting it go: it holds nothing).`);
  });

  it("take a record naming the process looking as its own, which holds nothing against it", () => {
    core({ pid: process.pid, beat: NOW - 8_000 });
    expect(lines()[0]).toMatch(/^free: The archive's server: this process/);
  });

  it("hold the work while another connection has a database open, the core's or the module's, and not for a log a reader left", async () => {
    core(undefined, { keepOpen: true });
    expect(lines()[1]).toBe("held: The archive's databases: another process has core.sqlite open (its log, core.sqlite-wal, stayed after this command opened and closed it): the server, a command (npm run archive, npm run module, check-data) or the NAS run. Stop it, then run this again.");
    open.splice(0).forEach((db) => db.close());

    await mkdir(join(folder, "modules", "keeper"), { recursive: true });
    const module = new DatabaseSync(join(folder, "modules", "keeper", "keeper.sqlite"));
    module.exec("PRAGMA journal_mode = WAL; CREATE TABLE seen (at TEXT)");
    open.push(module);
    expect(lines().filter((line) => line.startsWith("held"))).toEqual([expect.stringMatching(/^held: The archive's databases: another process has modules\/keeper\/keeper.sqlite open/)]);
    open.splice(0).forEach((db) => db.close());

    // A read-only reader closing last leaves the log behind; the look clears it, and nothing holds the work.
    const reader = new DatabaseSync(join(folder, "modules", "keeper", "keeper.sqlite"), { readOnly: true });
    reader.prepare("SELECT count(*) FROM seen").get();
    reader.close();
    expect(existsSync(join(folder, "modules", "keeper", "keeper.sqlite-wal"))).toBe(true);
    expect(lines().filter((line) => line.startsWith("held"))).toEqual([]);
    expect(existsSync(join(folder, "modules", "keeper", "keeper.sqlite-wal"))).toBe(false);
  });

  it("hold the work while a lock in backups/, the module's folder or another place given names a running process, and not one that has ended", async () => {
    await mkdir(join(folder, "backups", "nas"), { recursive: true });
    await writeFile(join(folder, "backups", "nas", ".lock"), String(process.pid));
    await mkdir(join(folder, "modules", "keeper", "staging", "pass"), { recursive: true });
    await writeFile(join(folder, "modules", "keeper", "staging", "pass", ".lock"), String(ENDED));
    await writeFile(join(folder, "sessions", "bot", ".importing"), `${process.pid}\n`);
    await mkdir(join(folder, "backups", "jobs"), { recursive: true });
    await writeFile(join(folder, "backups", "jobs", "lock"), "");
    // Deeper than the looks go, and another module's: not looked at.
    await mkdir(join(folder, "backups", "a", "b", "c", "d"), { recursive: true });
    await writeFile(join(folder, "backups", "a", "b", "c", "d", ".lock"), String(process.pid));
    await mkdir(join(folder, "modules", "other"), { recursive: true });
    await writeFile(join(folder, "modules", "other", ".lock"), String(process.pid));
    expect(lines().slice(2)).toEqual([
      "free: Locks: backups/jobs/lock names no process: it holds nothing.",
      `held: Locks: backups/nas/.lock is held by process ${process.pid}, which is running (a NAS run, a module's pass or an import holds its lock while it works). Let it finish or stop it, then run this again; should process ${process.pid} be something else (ps -p ${process.pid} says what it is), delete backups/nas/.lock and run this again.`,
      `free: Locks: modules/keeper/staging/pass/.lock names process ${ENDED}, which has ended: it holds nothing (the next run of its kind takes it over).`,
      expect.stringMatching(/^held: Locks: sessions\/bot\/.importing is held by process \d+, which is running/),
    ]);
    await rm(join(folder, "backups", "nas", ".lock"));
    await rm(join(folder, "sessions", "bot", ".importing"));
    expect(lines().slice(2)).toEqual([
      "free: Locks: backups/jobs/lock names no process: it holds nothing.",
      `free: Locks: modules/keeper/staging/pass/.lock names process ${ENDED}, which has ended: it holds nothing (the next run of its kind takes it over).`,
      "free: Locks: none held (no file named .lock, lock or .importing in backups/, modules/keeper/ or sessions/ names a running process).",
    ]);
  });
});

/** The made-up core.sqlite gone, with its log. */
function rmCore(): void {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(folder, `core.sqlite${suffix}`), { force: true });
}
