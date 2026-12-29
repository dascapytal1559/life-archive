// Migration 5 (personRecordMigration.ts) on an archive written at schema version 4: one whose people came from person
// files is refused, as this code no longer moves them in, and left as it was; one without is rebuilt. Made-up people in
// a fresh temporary folder.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openArchive, schemaVersionOf } from "./db.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-person-migration-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** An archive at schema version 4 with Ada's account and her person, kept in a person file when `fromFile` names one. */
function atVersion4(file: string, fromFile: string | null): void {
  const db = openArchive(file, { version: 4 });
  const account = Number(db.prepare("INSERT INTO account (platform, key, key_kind, display_name) VALUES ('whatsapp', '1', 'id', 'Ada Sample')").run().lastInsertRowid);
  db.prepare("INSERT INTO person (display_name, file_id, seed_account_id, created_at) VALUES ('Ada Sample', ?, ?, 0)").run(fromFile, account);
  db.close();
}

describe("migration 5", () => {
  it("refuses an archive whose people came from person files, and leaves it at schema version 4", () => {
    const file = join(dir, "archive.sqlite");
    atVersion4(file, "ada-sample");
    expect(() => openArchive(file)).toThrow(/1 people kept in person files.*before 25 November 2026/);
    expect(schemaVersionOf(file)).toBe(4);
    const db = openArchive(file, { version: 4 });
    expect(db.prepare("SELECT display_name AS name, file_id AS fileId FROM person").all().map((row) => ({ ...row }))).toEqual([{ name: "Ada Sample", fileId: "ada-sample" }]);
    db.close();
  });

  it("rebuilds an archive whose people came from its imports alone", () => {
    const file = join(dir, "archive.sqlite");
    atVersion4(file, null);
    const db = openArchive(file);
    expect((db.prepare("SELECT name FROM person WHERE is_self = 0").all() as { name: string }[]).map((row) => row.name)).toEqual(["Ada Sample"]);
    db.close();
  });
});
