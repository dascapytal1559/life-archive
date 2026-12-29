// The captain's times in Discord's voice, as his Mac's Discord app logged them (connectors/discord-desktop-log): one
// row a session, when and in which channel, kept as the log said and never changed after. Many are a call the archive
// already has from another source, and are that call, not a second one:
//
// - A session in a chat's call (a direct or group chat's, or one whose kind the log did not say) is the call notice
//   (Discord's package, or desktop's cache) or the phone's copy of a Discord call nearest it: one in its own chat
//   that it overlaps (nobody on the call who is not in the chat), or, in no chat known, one it began within
//   COPY_WINDOW_MS before the call's start and its end (within COPY_WINDOW_MS after its start, for a session of no
//   known kind). He is on one voice connection at a time, so the time is enough. The sessions say how long he was on
//   the call, which no notice does: the call takes that as its length when it has none, or when it has the one they
//   gave it before (another session of the same call came since), and never over one the captain gave it
//   (call_length); a call the sessions gave a length and no longer are (a nearer call came since) has it taken back.
//   Which call a session is (`same_as`) is worked out again after every Discord import, so the order things come in
//   does not matter.
// - A session he logged a call for (a call of his on Discord, timed, covering at least half of it or it of the session)
//   is that logged call, at read time: what he logs is his, and can change at any time.
// - Any other session is a call of its own in the Calls tab and the calendar ("You joined", Discord, its channel): a
//   server's voice channel's, with no one named, as the log never says who else was there, or a chat's, with the
//   person a direct chat is with. It is not a call with anyone in friend map's own reading (PERSON_CALLS: closeness,
//   the person's calls), which the log cannot say.

import type { Db } from "life-archive/sdk/server.ts";
import type { VoiceSessionEvent } from "../events.ts";
import { APP_CALLS_IDS } from "../connectors/call-history/apps.ts";
import { COPY_WINDOW_MS } from "./callCopies.ts";

export const VOICE_SESSION_MIGRATION = `
  CREATE TABLE voice_session (
    id INTEGER PRIMARY KEY,
    platform TEXT NOT NULL,
    platform_session_id TEXT NOT NULL,
    connection_id TEXT NOT NULL,
    channel_id TEXT,
    chat_type TEXT CHECK (chat_type IN ('direct', 'group', 'server')),
    at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL CHECK (ended_at >= at),
    same_as TEXT,
    first_source_id INTEGER NOT NULL REFERENCES source(id),
    UNIQUE (platform, platform_session_id)
  );
  CREATE INDEX voice_session_at ON voice_session (at);
`;

/**
 * Keeps a session, once: one already here is left as it is (a session ended is over), and so is one inside a session
 * of the same connection already here, which a log that has lost a session's start reads as a session of its own.
 */
export function keepVoiceSession(db: Db, platform: string, session: VoiceSessionEvent, sourceId: number): "added" | "unchanged" {
  const held = db.prepare(
    `SELECT 1 FROM voice_session WHERE platform = ? AND (platform_session_id = ? OR (connection_id = ? AND at <= ? AND ended_at > ?))`,
  ).get(platform, session.id, session.connection, session.at, session.at);
  if (held) return "unchanged";
  db.prepare(
    `INSERT INTO voice_session (platform, platform_session_id, connection_id, channel_id, chat_type, at, ended_at, first_source_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(platform, session.id, session.connection, session.channel ?? null, session.chatType ?? null, session.at, session.endedAt, sourceId);
  return "added";
}

/** A logged call of his on Discord (manual_call `mc`, its account `ma`) that is voice session `v` (see the top). */
export const LOGGED_SESSION = `EXISTS (
  SELECT 1 FROM manual_call mc LEFT JOIN import_person ma ON ma.id = mc.account_id
  WHERE coalesce(ma.platform, mc.app) = v.platform AND mc.untimed = 0
    AND 2 * (min(mc.at + mc.duration_seconds * 1000, v.ended_at) - max(mc.at, v.at)) >= min(mc.duration_seconds * 1000, v.ended_at - v.at))`;

/**
 * Discord's calls, each once whichever table holds it: when, when it is known to have ended (a notice's end, or the
 * phone's copy's start and length; never a length these sessions gave it), who was on it (a call record's people) or the
 * chat it is in (a call notice's), and the first import that brought it.
 */
const DISCORD_CALLS = `
  SELECT c.platform_call_id AS id, min(c.at) AS at,
    coalesce(max(c.elapsed_ended_at), max(CASE WHEN s.connector IN (SELECT value FROM json_each('${JSON.stringify([...APP_CALLS_IDS])}'))
      THEN c.at + c.duration_seconds * 1000 END)) AS ended,
    json_group_array(c.import_person_id) AS people, NULL AS chat, min(c.first_source_id) AS source
  FROM call c JOIN source s ON s.id = c.first_source_id WHERE c.platform = ? GROUP BY c.platform_call_id
  UNION ALL
  SELECT m.platform_message_id, m.sent_at, NULL, NULL, m.conversation_id, m.first_source_id
  FROM message m WHERE m.platform = ? AND m.type = 'call' AND m.unsent = 0
    AND NOT EXISTS (SELECT 1 FROM call c WHERE c.message_id = m.id)`;

interface Candidate {
  id: string;
  at: number;
  ended: number | null;
}

interface DiscordCall extends Candidate {
  people: number[] | null;
  chat: number | null;
  source: number;
}

/** `platform`'s calls (DISCORD_CALLS), read once for a match. */
function discordCalls(db: Db, platform: string): DiscordCall[] {
  const rows = db.prepare(DISCORD_CALLS).all(platform, platform) as Array<Omit<DiscordCall, "people"> & { people: string | null }>;
  return rows.map((row) => ({ ...row, people: row.people === null ? null : (JSON.parse(row.people) as number[]) }));
}

/**
 * Each of `platform`'s sessions in a chat's call (all but `leaving`'s, an import's own), with the calls of `calls` it may
 * be (see the top; those `leaving` brought left out too), nearest first: one it overlaps in its own chat, or one in no
 * chat it began near.
 */
function candidates(db: Db, platform: string, calls: readonly DiscordCall[], leaving: number | null): Array<{ id: number; at: number; ended_at: number; calls: Candidate[] }> {
  const sessions = db.prepare(
    `SELECT v.id, v.at, v.ended_at, v.chat_type, (SELECT c.id FROM conversation c WHERE c.platform = v.platform
       AND c.platform_conversation_id = coalesce(v.channel_id, v.connection_id)) AS chat
     FROM voice_session v WHERE v.platform = ? AND coalesce(v.chat_type, '') <> 'server' AND v.first_source_id IS NOT ? ORDER BY v.at`,
  ).all(platform, leaving) as Array<{ id: number; at: number; ended_at: number; chat_type: string | null; chat: number | null }>;
  const members = db.prepare("SELECT account_id FROM conversation_member WHERE conversation_id = ?");
  const membersOf = new Map<number, Set<number>>();
  const inChat = (call: DiscordCall, chat: number): boolean => {
    if (call.people === null) return call.chat === chat;
    if (!membersOf.has(chat)) membersOf.set(chat, new Set((members.all(chat) as Array<{ account_id: number }>).map((member) => member.account_id)));
    return call.people.every((person) => membersOf.get(chat)!.has(person));
  };
  const kept = calls.filter((call) => call.source !== leaving);
  return sessions.map(({ chat_type, chat, ...session }) => ({
    ...session,
    calls: kept
      .filter((call) => {
        const until = call.ended ?? call.at + COPY_WINDOW_MS;
        const alone = chat !== null && inChat(call, chat);
        return (alone && session.at <= until && session.ended_at >= call.at)
          || (session.at >= call.at - COPY_WINDOW_MS && session.at <= until && (chat === null || alone) && (chat_type !== null || session.at <= call.at + COPY_WINDOW_MS));
      })
      .sort((a, b) => Math.abs(a.at - session.at) - Math.abs(b.at - session.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(({ id, at, ended }) => ({ id, at, ended })),
  }));
}

/**
 * How long he was on each call, in whole seconds, from `sessions`: of a call known to have ended, the time each session
 * overlapping it was on from two minutes before its start (one session can span two calls in one chat); of any other,
 * the whole of each session that is it.
 */
function lengths(sessions: ReturnType<typeof candidates>): Map<string, number> {
  const ms = new Map<string, number>();
  for (const session of sessions) {
    for (const [n, call] of session.calls.entries()) {
      const on = call.ended === null
        ? (n === 0 ? session.ended_at - session.at : 0)
        : Math.min(session.ended_at, call.ended) - Math.max(session.at, call.at - COPY_WINDOW_MS);
      if (on > 0) ms.set(call.id, (ms.get(call.id) ?? 0) + on);
    }
  }
  return new Map([...ms].map(([id, total]) => [id, Math.round(total / 1000)]));
}

/**
 * Works out again which call each of `platform`'s sessions is (see the top), and gives calls their lengths when they
 * may: as import `sourceId` leaves them, over none or over what they were without it; a call the sessions gave a length
 * without it and give none now has it taken back. How many calls' lengths changed. Inside the import's transaction.
 */
export function matchVoiceSessions(db: Db, platform: string, sourceId: number): number {
  const calls = discordCalls(db, platform);
  const before = lengths(candidates(db, platform, calls, sourceId));
  const sessions = candidates(db, platform, calls, null);
  db.prepare("UPDATE voice_session SET same_as = NULL WHERE platform = ?").run(platform);
  const same = db.prepare("UPDATE voice_session SET same_as = ? WHERE id = ?");
  for (const session of sessions) if (session.calls[0]) same.run(session.calls[0].id, session.id);
  const now = lengths(sessions);
  let changed = 0;
  for (const id of new Set([...before.keys(), ...now.keys()])) {
    const had = before.get(id) ?? null;
    const seconds = now.get(id) ?? null;
    const lengthOf = (column: string) => `(${column} IS NULL OR ${column} IS ${had ?? "NULL"}) AND ${column} IS NOT ${seconds ?? "NULL"}`;
    const message = Number(db.prepare(
      `UPDATE message SET call_seconds = ?, last_source_id = ? WHERE platform = ? AND platform_message_id = ? AND type = 'call'
         AND ${lengthOf("call_seconds")} AND NOT EXISTS (SELECT 1 FROM call_length cl WHERE cl.message_id = message.id)`,
    ).run(seconds, sourceId, platform, id).changes);
    const changedCalls = Number(db.prepare(
      `UPDATE call SET duration_seconds = ?, last_source_id = ? WHERE platform = ? AND platform_call_id = ? AND ${lengthOf("duration_seconds")}
         AND NOT EXISTS (SELECT 1 FROM call_length cl WHERE cl.message_id = call.message_id)`,
    ).run(seconds, sourceId, platform, id).changes);
    if (message + changedCalls > 0) changed++;
  }
  return changed;
}

/** What an import `sourceId` did with the sessions it brought: those that are a call already here, and those he logged. */
export function sessionsKept(db: Db, sourceId: number): { added: number; merged: number; logged: number } {
  return db.prepare(
    `SELECT coalesce(sum(same_as IS NULL AND NOT ${LOGGED_SESSION}), 0) AS added, coalesce(sum(same_as IS NOT NULL), 0) AS merged,
       coalesce(sum(same_as IS NULL AND ${LOGGED_SESSION}), 0) AS logged
     FROM voice_session v WHERE first_source_id = ?`,
  ).get(sourceId) as { added: number; merged: number; logged: number };
}

/**
 * Each session that is a call of its own (see the top), with CALLS_SOURCE's columns (calendarRows.ts) and its place:
 * the channel's chat's title ("General, Sample Server" for a server's channel, as Discord's package names them),
 * else the server's name from another of its channels' titles. Answered, but one of no more than five minutes in a
 * chat may have been his call ringing out.
 */
export const VOICE_CALLS = `
  SELECT 'voice:' || v.id AS id, v.at, v.platform, v.platform AS app, 'voice' AS service, NULL AS direction, 'joined' AS way,
    CASE WHEN coalesce(v.chat_type, '') <> 'server' AND v.ended_at - v.at <= 300000 THEN NULL ELSE 1 END AS answered,
    CASE WHEN coalesce(v.chat_type, '') <> 'server' AND v.ended_at - v.at <= 300000 THEN 'unknown' ELSE 'yes' END AS answered_word,
    (v.ended_at - v.at + 500) / 1000 AS seconds, NULL AS elapsed_end, 'mac' AS origin,
    (SELECT json_group_array(DISTINCT ip.person_id) FROM conversation c JOIN conversation_member cm ON cm.conversation_id = c.id
      JOIN import_person ip ON ip.id = cm.account_id JOIN person p ON p.id = ip.person_id AND p.is_self = 0
      WHERE c.platform = v.platform AND c.platform_conversation_id = coalesce(v.channel_id, v.connection_id) AND c.type = 'direct' AND ip.is_self = 0) AS person_ids,
    0 AS others, NULL AS involvement, 'known' AS caller,
    coalesce(
      (SELECT c.title FROM conversation c WHERE c.platform = v.platform AND c.platform_conversation_id = v.channel_id AND v.chat_type = 'server'),
      (SELECT substr(c.title, instr(c.title, ', ') + 2) FROM voice_session o JOIN conversation c ON c.platform = o.platform AND c.platform_conversation_id = o.channel_id
        WHERE o.platform = v.platform AND o.connection_id = v.connection_id AND o.chat_type = 'server' AND instr(c.title, ', ') > 0 ORDER BY o.at DESC LIMIT 1)
    ) AS place
  FROM voice_session v WHERE v.same_as IS NULL AND NOT ${LOGGED_SESSION}`;
