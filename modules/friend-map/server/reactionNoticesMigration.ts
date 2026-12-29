// The migration that cleans the Instagram reaction notices imported before the importer knew them
// (connectors/reactionNotices.ts): the same rule over what the archive holds, chat by chat. A notice that repeats a
// reaction of its chat goes (the reaction stays on its message); one with no reaction to pair with becomes a system
// line, keeping its sender as the importer does. Code reads the texts here, on the captain's machine, to know a notice
// by its words; nothing prints them.
//
// What it counts is returned too, so a run on a copy can be checked without reading any text: how many went, how many
// became system lines, and how many texts from someone at a reaction's second by them are left (each one there is a
// notice the rule missed, or a message that happened to fall in that second).

import { bumpMeta, type Db } from "life-archive/sdk/server.ts";
import { type ArrayReaction, type NoticeRecord, pairedNotices, reactionNotice } from "../connectors/reactionNotices.ts";
import { forgetPushedDaySummaries } from "./calendarPush.ts";

export interface NoticeCleanup {
  dropped: number;
  retyped: number;
  /** Texts from others still at the second of a timed reaction by their sender in the same chat, after the cleanup. */
  sameSecondLeft: number;
}

/** The migration (db.ts): the cleanup, said in the log as counts. */
export function migrateInstagramReactionNotices(db: Db): void {
  const { dropped, retyped, sameSecondLeft } = cleanInstagramReactionNotices(db);
  if (dropped + retyped === 0) return;
  console.log(`Instagram's reaction notices: ${dropped} dropped (their reaction is on its message), ${retyped} kept as system lines; ${sameSecondLeft} texts left at a reaction's second by their sender.`);
}

/** Drops or retypes the Instagram reaction notices `db` holds; see the top. */
export function cleanInstagramReactionNotices(db: Db): NoticeCleanup {
  const candidates = db
    .prepare(
      `SELECT m.id, m.conversation_id, m.sender_account_id AS sender, m.sent_at, m.text FROM message m
       WHERE m.platform = 'instagram' AND m.type = 'text' AND m.is_from_self = 0 AND m.unsent = 0
         AND m.sender_account_id IS NOT NULL AND m.text IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM attachment a WHERE a.message_id = m.id)
         AND NOT EXISTS (SELECT 1 FROM reaction r WHERE r.message_id = m.id)`,
    )
    .all() as { id: number; conversation_id: number; sender: number; sent_at: number; text: string }[];
  const byChat = new Map<number, Array<NoticeRecord<number> & { id: number }>>();
  for (const { id, conversation_id, sender, sent_at, text } of candidates) {
    const notice = reactionNotice(text);
    if (!notice) continue;
    byChat.set(conversation_id, [...(byChat.get(conversation_id) ?? []), { id, sender, sentAt: sent_at, notice }]);
  }

  const reactionsOf = db.prepare(
    `SELECT t.sent_at AS targetAt, r.actor_account_id AS actor, r.emoji, r.added_at AS at
     FROM reaction r JOIN message t ON t.id = r.message_id WHERE t.conversation_id = ? AND t.is_from_self = 1`,
  );
  const drop = ["message_version", "message_alias", "message"].map((table) =>
    db.prepare(`DELETE FROM ${table} WHERE ${table === "message" ? "id" : "message_id"} = ?`));
  const toSystem = db.prepare("UPDATE message SET type = 'system' WHERE id = ?");
  let dropped = 0;
  let retyped = 0;
  for (const [conversation, notices] of byChat) {
    const paired = pairedNotices(notices, reactionsOf.all(conversation) as unknown as ArrayReaction<number>[]);
    for (const notice of notices) {
      if (paired.has(notice)) {
        for (const statement of drop) statement.run(notice.id);
        dropped++;
      } else {
        toSystem.run(notice.id);
        retyped++;
      }
    }
  }
  // Fewer messages from some people: every open view works its counts and closeness out again, and the calendar's day
  // summaries are pushed again whole at the next afterPeople.
  if (dropped + retyped > 0) bumpMeta(db, "people_version");
  if (dropped > 0) forgetPushedDaySummaries(db);
  return { dropped, retyped, sameSecondLeft: sameSecondLeft(db) };
}

/** Instagram texts from others sent within the second of a timed reaction by their sender, in the same chat. */
export function sameSecondLeft(db: Db): number {
  return (db
    .prepare(
      `SELECT count(DISTINCT m.id) AS n FROM reaction r JOIN message t ON t.id = r.message_id
       JOIN message m ON m.conversation_id = t.conversation_id AND m.sender_account_id = r.actor_account_id
         AND m.sent_at >= r.added_at AND m.sent_at < r.added_at + 1000 AND m.id != t.id
       WHERE t.platform = 'instagram' AND r.added_at IS NOT NULL AND m.type = 'text' AND m.is_from_self = 0`,
    )
    .get() as { n: number }).n;
}
