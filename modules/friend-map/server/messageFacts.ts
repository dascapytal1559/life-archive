// The facts of a person's messages over some days, for the request an agent puts to the captain before an approved read
// (approvedReads.ts; the privacy policy's sensitive tier, server/privacy/policy.ts): each message's number, app, chat,
// sender, time, type, how long its text is, what kinds of file it carries, and who reacted (each reaction's account, so a
// reaction can be asked for as `read-messages --reaction` takes one). Never a word of a message, an emoji or a file: the
// query selects none of them. What the captain approves from it is read by number (readApproved), and only that read is
// content.

import { dayKey, timeOfDay, type Db } from "life-archive/sdk/server.ts";
import { PERSON_MESSAGES } from "./content.ts";

/** One message's facts, as a request to the captain lists it. */
export interface MessageFacts {
  message: number;
  platform: string;
  conversation: { id: number; type: string; title: string | null };
  sender: string | null;
  fromSelf: boolean;
  /** When it was sent, on the archive's clocks: YYYY-MM-DD HH:MM. */
  at: string;
  type: string;
  /** How many characters its text has; 0 for none. */
  length: number;
  unsent: boolean;
  /** Its files' kinds (image, video, audio, file...), in order. */
  files: string[];
  /** Who reacted to it, by account: never with what. */
  reactions: Array<{ account: number; actor: string | null }>;
}

/** The most messages one answer lists. */
export const MOST_FACTS = 200;

/**
 * The facts of person `person`'s messages in [start, stop) (ms), oldest first, at most `limit` (MOST_FACTS at most):
 * everything in their one-to-one chats and what they said in groups, as content.ts's personBetween picks a person's
 * messages; `more` when there were more.
 */
export function messageFacts(db: Db, person: number, start: number, stop: number, limit = MOST_FACTS): { messages: MessageFacts[]; more: boolean } {
  const most = Math.max(1, Math.min(Math.floor(limit), MOST_FACTS));
  const rows = db
    .prepare(
      `SELECT m.id, m.platform, m.conversation_id, c.type AS conversation_type, c.title, m.sent_at,
              max(m.is_from_self, coalesce(sp.is_self, 0)) AS is_from_self, a.display_name AS sender, m.type,
              coalesce(length(m.text), 0) AS length, m.unsent,
              (SELECT group_concat(type, ',') FROM (SELECT type FROM attachment WHERE message_id = m.id ORDER BY ordinal)) AS files
       FROM message m
       JOIN conversation c ON c.id = m.conversation_id
       LEFT JOIN import_person a ON a.id = m.sender_account_id
       LEFT JOIN person sp ON sp.id = a.person_id
       WHERE ${PERSON_MESSAGES} AND m.sent_at >= :start AND m.sent_at < :stop
       ORDER BY m.sent_at, m.id LIMIT :limit`,
    )
    .all({ person, start, stop, limit: most + 1 }) as unknown as Array<{
      id: number; platform: string; conversation_id: number; conversation_type: string; title: string | null; sent_at: number;
      is_from_self: number; sender: string | null; type: string; length: number; unsent: number; files: string | null;
    }>;
  const reacted = db.prepare(
    `SELECT DISTINCT r.actor_account_id AS account, a.display_name AS actor FROM reaction r LEFT JOIN import_person a ON a.id = r.actor_account_id
     WHERE r.message_id = ? ORDER BY r.actor_account_id`,
  );
  return {
    messages: rows.slice(0, most).map((row) => ({
      message: row.id,
      platform: row.platform,
      conversation: { id: row.conversation_id, type: row.conversation_type, title: row.title },
      sender: row.sender,
      fromSelf: row.is_from_self === 1,
      at: `${dayKey(row.sent_at)} ${timeOfDay(row.sent_at)}`,
      type: row.type,
      length: row.length,
      unsent: row.unsent === 1,
      files: row.files ? row.files.split(",") : [],
      reactions: reacted.all(row.id) as Array<{ account: number; actor: string | null }>,
    })),
    more: rows.length > most,
  };
}
