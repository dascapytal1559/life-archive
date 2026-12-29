// Discord's private calls from the desktop app's cache (connectors/discord-call-cache): each call's attendees, on the
// notice's own id. A notice of his is a message of his (the package's, or one the cache adds to a chat it knows); a
// call someone else started is a call fact alone, a call in no chat, never a message from them: the archive's Discord
// messages are only his (docs/archive.md's "Discord"; the query writer's rules), so nothing reads it as one they sent.

import type { Db } from "life-archive/sdk/server.ts";
import type { ChatCallEvent } from "../events.ts";

export const CHAT_CALL_MIGRATION = `
  CREATE TABLE call_next (
    id INTEGER PRIMARY KEY,
    platform TEXT NOT NULL,
    platform_call_id TEXT NOT NULL,
    import_person_id INTEGER NOT NULL REFERENCES import_person(id),
    at INTEGER NOT NULL,
    duration_seconds INTEGER CHECK (duration_seconds >= 0),
    direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
    answered INTEGER NOT NULL CHECK (answered IN (0, 1)),
    service TEXT CHECK (service IN ('phone', 'facetime-audio', 'facetime-video', 'voice', 'video')),
    others INTEGER NOT NULL DEFAULT 0 CHECK (others >= 0),
    first_source_id INTEGER NOT NULL REFERENCES source(id),
    last_source_id INTEGER NOT NULL REFERENCES source(id),
    raw_json TEXT NOT NULL,
    message_id INTEGER REFERENCES message(id) ON DELETE CASCADE,
    elapsed_ended_at INTEGER,
    CHECK (message_id IS NOT NULL OR (service IS NOT NULL AND elapsed_ended_at IS NULL)),
    CHECK (elapsed_ended_at IS NULL OR elapsed_ended_at >= at),
    UNIQUE (platform, platform_call_id, import_person_id)
  );
  INSERT INTO call_next (id, platform, platform_call_id, import_person_id, at, duration_seconds, direction, answered,
    service, others, first_source_id, last_source_id, raw_json)
  SELECT id, platform, platform_call_id, import_person_id, at, duration_seconds, direction, answered,
    service, others, first_source_id, last_source_id, raw_json FROM call;
  DROP TABLE call;
  ALTER TABLE call_next RENAME TO call;
  CREATE INDEX call_import_person_at ON call(import_person_id, at);
  CREATE INDEX call_at ON call(at);
  CREATE INDEX call_message ON call(message_id) WHERE message_id IS NOT NULL;
`;

/** It is safe to attribute attendance only with an identified Discord account from the package. */
export function discordOwner(db: Db): string | null {
  const rows = db.prepare("SELECT key FROM import_person WHERE platform = 'discord' AND is_self = 1").all() as { key: string }[];
  return rows.length === 1 && /^\d+$/.test(rows[0].key) ? rows[0].key : null;
}

/**
 * The call table as CHAT_CALL_MIGRATION left it, but that a call in no chat may name no service and an elapsed end (a
 * Discord call someone else started, which the cache keeps with no message); and every call notice from someone else
 * the cache had written as a message of theirs is that call in no chat, what the captain said of it with it.
 */
export function discordCallsInNoChatMigration(db: Db): void {
  db.exec(`
    CREATE TABLE call_next (
      id INTEGER PRIMARY KEY,
      platform TEXT NOT NULL,
      platform_call_id TEXT NOT NULL,
      import_person_id INTEGER NOT NULL REFERENCES import_person(id),
      at INTEGER NOT NULL,
      duration_seconds INTEGER CHECK (duration_seconds >= 0),
      direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
      answered INTEGER NOT NULL CHECK (answered IN (0, 1)),
      service TEXT CHECK (service IN ('phone', 'facetime-audio', 'facetime-video', 'voice', 'video')),
      others INTEGER NOT NULL DEFAULT 0 CHECK (others >= 0),
      first_source_id INTEGER NOT NULL REFERENCES source(id),
      last_source_id INTEGER NOT NULL REFERENCES source(id),
      raw_json TEXT NOT NULL,
      message_id INTEGER REFERENCES message(id) ON DELETE CASCADE,
      elapsed_ended_at INTEGER,
      CHECK (elapsed_ended_at IS NULL OR elapsed_ended_at >= at),
      UNIQUE (platform, platform_call_id, import_person_id)
    );
    INSERT INTO call_next SELECT id, platform, platform_call_id, import_person_id, at, duration_seconds, direction, answered,
      service, others, first_source_id, last_source_id, raw_json, message_id, elapsed_ended_at FROM call;
    DROP TABLE call;
    ALTER TABLE call_next RENAME TO call;
    CREATE INDEX call_import_person_at ON call(import_person_id, at);
    CREATE INDEX call_at ON call(at);
    CREATE INDEX call_message ON call(message_id) WHERE message_id IS NOT NULL;
  `);
  const notices = db.prepare(`
    SELECT m.id, m.platform_message_id AS call_id, coalesce(m.call_seconds, cl.seconds) AS seconds FROM message m
    JOIN source s ON s.id = m.first_source_id AND s.connector = 'discord-call-cache'
    LEFT JOIN import_person sender ON sender.id = m.sender_account_id
    LEFT JOIN call_length cl ON cl.message_id = m.id
    WHERE m.platform = 'discord' AND m.type = 'call' AND m.is_from_self = 0 AND coalesce(sender.is_self, 0) = 0`).all() as
    Array<{ id: number; call_id: string; seconds: number | null }>;
  for (const notice of notices) {
    db.prepare("UPDATE call SET message_id = NULL, duration_seconds = coalesce(duration_seconds, ?) WHERE message_id = ?").run(notice.seconds, notice.id);
    for (const table of ["call_note", "call_answered"]) {
      db.prepare(`UPDATE OR IGNORE ${table} SET message_id = NULL, platform = 'discord', platform_call_id = ? WHERE message_id = ?`).run(notice.call_id, notice.id);
      db.prepare(`DELETE FROM ${table} WHERE message_id = ?`).run(notice.id);
    }
    for (const table of ["call_length", "message_alias", "message_version"]) db.prepare(`DELETE FROM ${table} WHERE message_id = ?`).run(notice.id);
    db.prepare("DELETE FROM message WHERE id = ?").run(notice.id);
  }
}

/**
 * Each attendee already has an account. Keeps the current roster on the call's stable id: on its message `messageId`,
 * or, with null, as a call in no chat.
 */
export function writeChatCall(
  db: Db, sourceId: number, messageId: number | null, call: ChatCallEvent, outgoing: boolean, accounts: number[],
): "added" | "updated" | "unchanged" {
  const old = db.prepare(
    "SELECT elapsed_ended_at FROM call WHERE platform = 'discord' AND platform_call_id = ? LIMIT 1",
  ).get(call.id) as { elapsed_ended_at: number | null } | undefined;
  if (old?.elapsed_ended_at != null && (call.endedAt ?? -1) < old.elapsed_ended_at) return "unchanged";
  const save = db.prepare(`
    INSERT INTO call (platform, platform_call_id, import_person_id, at, direction, answered, raw_json,
      first_source_id, last_source_id, message_id, elapsed_ended_at)
    VALUES ('discord', ?, ?, ?, ?, 1, '{}', ?, ?, ?, ?)
    ON CONFLICT (platform, platform_call_id, import_person_id) DO UPDATE SET
      at = excluded.at, direction = excluded.direction, message_id = excluded.message_id,
      elapsed_ended_at = excluded.elapsed_ended_at, last_source_id = excluded.last_source_id
    WHERE call.at IS NOT excluded.at OR call.direction IS NOT excluded.direction OR call.message_id IS NOT excluded.message_id
      OR call.elapsed_ended_at IS NOT excluded.elapsed_ended_at`);
  let changed = 0;
  for (const account of accounts) {
    changed += Number(save.run(call.id, account, call.at, outgoing ? "outgoing" : "incoming", sourceId, sourceId, messageId, call.endedAt ?? null).changes);
  }
  changed += Number(db.prepare(`
    DELETE FROM call WHERE platform = 'discord' AND platform_call_id = ? AND import_person_id NOT IN (SELECT value FROM json_each(?))
  `).run(call.id, JSON.stringify(accounts)).changes);
  return !old ? "added" : changed ? "updated" : "unchanged";
}
