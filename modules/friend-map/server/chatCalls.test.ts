// The migration that makes every call notice from someone else the Discord call cache had written as a message of
// theirs a call in no chat: a made-up group call Dev started, kept as the cache used to keep it, then the archive
// opened by this code.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { transaction } from "life-archive/sdk/server.ts";
import { MIGRATIONS, openArchive } from "./db.ts";
import { discordCallsInNoChatMigration } from "./chatCalls.ts";
import { ImportSession } from "./write.ts";
import type { ImportedEvent } from "../events.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-chat-calls-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it("makes a call notice from someone else, which the cache kept as their message, a call in no chat with what he said of it", () => {
  const file = join(dir, "archive.sqlite");
  const step = MIGRATIONS.indexOf(discordCallsInNoChatMigration);
  expect(step).toBeGreaterThan(0);
  const before = openArchive(file, { version: step });
  const at = Date.parse("2026-03-13T20:00:00+11:00");
  transaction(before, () => {
    const source = Number(before.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('discord', 'discord-call-cache', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
    const session = new ImportSession(before, "discord", source, "app-db");
    const events: ImportedEvent[] = [
      { kind: "account", key: "1", keyKind: "id", displayName: "Riley Self", isSelf: true },
      { kind: "account", key: "5", keyKind: "id", displayName: "Dev Testington" },
      { kind: "account", key: "6", keyKind: "id", displayName: "Esme Sample" },
      { kind: "conversation", id: "group-1", type: "group", members: ["1", "5", "6"] },
      { kind: "message", id: "notice-1", idKind: "platform", conversation: "group-1", sender: "5", isFromSelf: false, sentAt: at, type: "call", raw: {} },
      { kind: "message", id: "notice-2", idKind: "platform", conversation: "group-1", sender: "1", isFromSelf: true, sentAt: at + 60_000, type: "call", raw: {} },
    ];
    for (const event of events) session.apply(event);
    const message = (id: string) => (before.prepare("SELECT id FROM message WHERE platform_message_id = ?").get(id) as { id: number }).id;
    const account = (key: string) => (before.prepare("SELECT id FROM import_person WHERE key = ?").get(key) as { id: number }).id;
    const call = before.prepare(`INSERT INTO call (platform, platform_call_id, import_person_id, at, direction, answered, raw_json, first_source_id, last_source_id, message_id, elapsed_ended_at)
      VALUES ('discord', ?, ?, ?, ?, 1, '{}', ?, ?, ?, ?)`);
    call.run("notice-1", account("5"), at, "incoming", source, source, message("notice-1"), at + 185_000);
    call.run("notice-1", account("6"), at, "incoming", source, source, message("notice-1"), at + 185_000);
    call.run("notice-2", account("5"), at + 60_000, "outgoing", source, source, message("notice-2"), null);
    before.prepare("INSERT INTO call_length (message_id, seconds, set_at) VALUES (?, 600, 0)").run(message("notice-1"));
    before.prepare("INSERT INTO call_note (message_id, note, set_at) VALUES (?, 'made-up words about the call', 0)").run(message("notice-1"));
  });
  before.close();

  const db = openArchive(file);
  try {
    expect(db.prepare("SELECT platform_message_id AS id FROM message").all()).toEqual([{ id: "notice-2" }]);
    expect(db.prepare("SELECT platform_call_id AS id, message_id IS NOT NULL AS chat, duration_seconds AS seconds, elapsed_ended_at - at AS elapsed FROM call ORDER BY id").all()).toEqual([
      { id: "notice-1", chat: 0, seconds: 600, elapsed: 185_000 },
      { id: "notice-1", chat: 0, seconds: 600, elapsed: 185_000 },
      { id: "notice-2", chat: 1, seconds: null, elapsed: null },
    ]);
    expect(db.prepare("SELECT message_id, platform, platform_call_id, note FROM call_note").all()).toEqual([
      { message_id: null, platform: "discord", platform_call_id: "notice-1", note: "made-up words about the call" },
    ]);
    expect(db.prepare("SELECT count(*) AS n FROM call_length").get()).toEqual({ n: 0 });
  } finally {
    db.close();
  }
});
