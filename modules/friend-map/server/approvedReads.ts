// The approved read (`npm run archive -- read-messages <id ...> [--reaction <message>:<account> ...] --why <words>`):
// when the captain approves, from a request carrying their metadata, that particular messages of his chats may be read,
// exactly those and nothing more. Every id must name a message, and every --reaction a reaction its account made to
// that message, or nothing is read and nothing logged; then the read goes in the trail (the CLI does that, with the
// captain's approval as its reason) before anything is printed. What it gives is each message's text and the kind of
// each file, never the reactions on it unless one is named; a reaction named gives only its emoji.

import type { Db } from "life-archive/sdk/server.ts";

/** What one approved read asks for: messages by id, and reactions by message and the account that made them. */
export interface ApprovedRequest {
  messages: number[];
  reactions: Array<{ message: number; account: number }>;
}

export interface ApprovedMessage {
  id: number;
  platform: string;
  sentAt: number;
  fromSelf: boolean;
  sender: string | null;
  conversation: { id: number; type: string; title: string | null };
  type: string;
  text: string | null;
  unsent: boolean;
  attachments: string[];
}

export interface ApprovedReaction {
  message: number;
  account: number;
  actor: string | null;
  emoji: string;
}

/** A request that cannot be read as it stands: said before anything is read. */
export class ApprovedReadError extends Error {}

/** The request in a command's words: the ids and `<message>:<account>` pairs, each a whole number. */
export function parseApprovedRequest(ids: readonly string[], reactions: readonly string[]): ApprovedRequest {
  const whole = (word: string, what: string) => {
    if (!/^[1-9]\d*$/.test(word)) throw new ApprovedReadError(`${what} must be a whole number, not ${JSON.stringify(word)}`);
    return Number(word);
  };
  const request: ApprovedRequest = {
    messages: ids.map((id) => whole(id, "a message id")),
    reactions: reactions.map((pair) => {
      const [message, account, ...rest] = pair.split(":");
      if (account === undefined || rest.length > 0) throw new ApprovedReadError(`--reaction takes <message>:<account>, not ${JSON.stringify(pair)}`);
      return { message: whole(message, "a reaction's message id"), account: whole(account, "a reaction's account id") };
    }),
  };
  if (request.messages.length + request.reactions.length === 0) {
    throw new ApprovedReadError("read-messages takes the ids of the messages the captain approved (and --reaction <message>:<account> for a reaction)");
  }
  return request;
}

/** The ids and pairs of `request` that name nothing in the archive, read from structure alone (no content). */
export function missingFrom(db: Db, request: ApprovedRequest): string[] {
  const message = db.prepare("SELECT 1 FROM message WHERE id = ?");
  const reaction = db.prepare("SELECT 1 FROM reaction WHERE message_id = ? AND actor_account_id = ?");
  return [
    ...request.messages.filter((id) => message.get(id) === undefined).map((id) => `message ${id}`),
    ...request.reactions.filter((r) => reaction.get(r.message, r.account) === undefined).map((r) => `a reaction by account ${r.account} on message ${r.message}`),
  ];
}

/** Reads exactly what `request` names. Call it only after missingFrom found nothing and the read is in the trail. */
export function readApproved(db: Db, request: ApprovedRequest): { messages: ApprovedMessage[]; reactions: ApprovedReaction[] } {
  const message = db.prepare(
    `SELECT m.id, m.platform, m.sent_at, max(m.is_from_self, coalesce(sp.is_self, 0)) AS is_from_self, a.display_name AS sender, c.id AS conversation_id, c.type AS conversation_type,
       c.title, m.type, m.text, m.unsent
     FROM message m JOIN conversation c ON c.id = m.conversation_id LEFT JOIN import_person a ON a.id = m.sender_account_id
       LEFT JOIN person sp ON sp.id = a.person_id
     WHERE m.id = ?`,
  );
  const files = db.prepare("SELECT type FROM attachment WHERE message_id = ? ORDER BY ordinal");
  const reaction = db.prepare(
    `SELECT r.emoji, a.display_name AS actor FROM reaction r LEFT JOIN import_person a ON a.id = r.actor_account_id
     WHERE r.message_id = ? AND r.actor_account_id = ?`,
  );
  const messages = [...new Set(request.messages)].map((id) => {
    const row = message.get(id) as {
      id: number; platform: string; sent_at: number; is_from_self: number; sender: string | null; conversation_id: number;
      conversation_type: string; title: string | null; type: string; text: string | null; unsent: number;
    };
    return {
      id: row.id, platform: row.platform, sentAt: row.sent_at, fromSelf: row.is_from_self === 1, sender: row.sender,
      conversation: { id: row.conversation_id, type: row.conversation_type, title: row.title },
      type: row.type, text: row.text, unsent: row.unsent === 1,
      attachments: (files.all(id) as { type: string }[]).map((file) => file.type),
    };
  });
  // A person reacts to a message once with each emoji, so a pair may name more than one.
  const reactions = request.reactions.flatMap(({ message: id, account }) =>
    (reaction.all(id, account) as { emoji: string; actor: string | null }[]).map(({ emoji, actor }) => ({ message: id, account, actor, emoji })));
  return { messages, reactions };
}
