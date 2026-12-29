import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MIGRATIONS, openArchive, SCHEMA_VERSION, schemaVersionOf } from "./db.ts";
import { VOICE_SESSION_MIGRATION } from "./voiceSessions.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-migrate-"));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

// The bug, as the other modules had it: the server and an archive command starting together after an update, where the
// one that waited for the lock ran the other's steps again and could not open.
it("opens the archive when another process brought it up while this one waited for the write lock", () => {
  const file = join(dir, "archive.sqlite");
  // A step that makes a table, so it cannot run twice.
  openArchive(file, { version: MIGRATIONS.indexOf(VOICE_SESSION_MIGRATION) }).close();

  // The wait for the lock is BEGIN IMMEDIATE: the other process's whole open happens inside this one's first.
  const exec = DatabaseSync.prototype.exec;
  let versionAfterWait: number | null = null;
  vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) {
    if (sql === "BEGIN IMMEDIATE" && versionAfterWait === null) {
      versionAfterWait = 0;
      openArchive(file).close();
      versionAfterWait = schemaVersionOf(file);
    }
    exec.call(this, sql);
  });

  openArchive(file).close();
  expect(versionAfterWait).toBe(SCHEMA_VERSION);
  expect(schemaVersionOf(file)).toBe(SCHEMA_VERSION);
});
