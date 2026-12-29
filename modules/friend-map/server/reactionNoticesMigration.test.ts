// The migration that cleans Instagram reaction notices imported before the importer knew them: the made-up chat of
// fixtures/instagramNotices.ts imported as the importer used to (every notice a text from the reactor), then the
// archive opened by this code.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { getMeta, setMeta, transaction } from "life-archive/sdk/server.ts";
import { readMetaDyi } from "../connectors/metaDyi.ts";
import { INSTAGRAM } from "../connectors/instagram-dyi/read.ts";
import { NOTICES, writeNoticesExport } from "../fixtures/instagramNotices.ts";
import { SELF } from "../fixtures/messenger.ts";
import { type Db, MIGRATIONS, openArchive } from "./db.ts";
import { cleanInstagramReactionNotices, migrateInstagramReactionNotices, sameSecondLeft } from "./reactionNoticesMigration.ts";
import { ImportSession } from "./write.ts";
import type { EmittedEvent, ImportedEvent } from "../events.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-notice-migration-"));
  await writeNoticesExport(join(dir, "export"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Imports the chat as the importer did before it knew notices, into `db`. */
async function importAsBefore(db: Db): Promise<void> {
  const events: EmittedEvent[] = [];
  await readMetaDyi({ ...INSTAGRAM, reactionNotices: false }, { sources: [join(dir, "export")], config: { selfName: SELF }, mediaDir: join(dir, "media"), emit: async (e) => void events.push(e) });
  transaction(db, () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('instagram', 'instagram-dyi', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
    const session = new ImportSession(db, "instagram", source, "export");
    for (const event of events) if (event.kind !== "tally" && event.kind !== "progress") session.apply(event as ImportedEvent);
  });
}

const rows = (db: Db) =>
  (db.prepare("SELECT m.text, m.type, a.display_name AS sender FROM message m LEFT JOIN import_person a ON a.id = m.sender_account_id ORDER BY m.text").all() as
    { text: string; type: string; sender: string | null }[]).map((m) => [m.text, m.type, m.sender]);

it("drops the notices that repeat a reaction and makes the other a system line, when the archive opens", async () => {
  const file = join(dir, "archive.sqlite");
  const step = MIGRATIONS.indexOf(migrateInstagramReactionNotices);
  expect(step).toBeGreaterThan(0);
  const before = openArchive(file, { version: step });
  await importAsBefore(before);
  expect(rows(before)).toHaveLength(6);
  expect(sameSecondLeft(before)).toBe(1);
  setMeta(before, "calendar_friend_map_version", "pushed");
  before.close();

  const db = openArchive(file);
  try {
    expect(rows(db)).toEqual([
      ["Climbing on Sunday?", "text", SELF],
      ["Reacted 😮 to your message ", "system", NOTICES.ada],
      ["Rope is packed", "text", SELF],
      ["See you at the gym at 6pm!!", "text", NOTICES.ada],
    ]);
    // The reactions stay where they were, and the counts no longer take the notices as Ada's messages.
    expect((db.prepare("SELECT count(*) AS n FROM reaction").get() as { n: number }).n).toBe(3);
    expect(sameSecondLeft(db)).toBe(0);
    // Fewer messages on the notices' days: the calendar's day summaries are pushed again whole.
    expect(getMeta(db, "calendar_friend_map_version")).toBeNull();
    // Once clean, again changes nothing.
    expect(cleanInstagramReactionNotices(db)).toEqual({ dropped: 0, retyped: 0, sameSecondLeft: 0 });
  } finally {
    db.close();
  }
});

it("leaves other platforms' texts in the same words alone", async () => {
  const db = openArchive(join(dir, "archive.sqlite"));
  try {
    await importAsBefore(db);
    db.prepare("UPDATE message SET platform = 'messenger'").run();
    expect(cleanInstagramReactionNotices(db)).toMatchObject({ dropped: 0, retyped: 0 });
  } finally {
    db.close();
  }
});
