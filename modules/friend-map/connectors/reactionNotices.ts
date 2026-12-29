// Instagram's reaction notices: besides putting a reaction in the reactions array of the message it reacts to,
// Instagram's "Download your information" export writes a second record for each reaction someone else made to one of
// the captain's messages, a text from the reactor in Instagram's own fixed English words, sent at the reaction's
// second. It names no message: one form carries the emoji, the other (a like) not even that. Read as a message, it is
// a bubble beside the reaction already shown on its target, and a message counted to the reactor.
//
// So the importer (metaDyi.ts) and the migration that cleans what it imported before
// (server/reactionNoticesMigration.ts) both pair each notice with its reaction in the array, by the same rule:
//   - a reaction with a time (the export gives one to the second for most years) pairs with the notice its actor
//     sent within that second, the same emoji when the notice gives one: exact;
//   - a notice left after that pairs, in time order, with its sender's untimed reaction (the export gives none for
//     2017-2020 and 2025-2026) on the nearest message before it, the same emoji when it gives one: the reaction
//     itself is still exactly where it belongs, only which notice repeated it is approximate, and a repeat is all a
//     paired notice is.
// A paired notice is dropped: the reaction is already on its message. One with no reaction to pair with (a reaction
// changed or taken back later, or on a message outside the export) cannot say what it reacted to, so it is kept as a
// system line, which no count takes as a message.

/** What a notice says: the emoji it reacted with, or that it liked a message (no emoji). */
export type Notice = { emoji: string } | { like: true };

const REACTED = /^Reacted (.+) to your message\s*$/su;
const LIKED = /^Liked a message\s*$/u;

/** The notice `text` is, or null when it is anything else. */
export function reactionNotice(text: string): Notice | null {
  const reacted = REACTED.exec(text);
  if (reacted) return { emoji: reacted[1].trim() };
  return LIKED.test(text) ? { like: true } : null;
}

/** A notice in one chat, with whoever sent it (any key that names the same person the reactions' actor does). */
export interface NoticeRecord<Actor> {
  sender: Actor;
  sentAt: number;
  notice: Notice;
}

/** A reaction in the chat's own reactions arrays: on which message (sent when), by whom, which emoji, when if known. */
export interface ArrayReaction<Actor> {
  targetAt: number;
  actor: Actor;
  emoji: string;
  /** Milliseconds, a whole second (the export gives seconds); null when the export gives no time. */
  at: number | null;
}

/** The notices of one chat that a reaction of its arrays pairs with (see the top): these repeat a reaction already kept. */
export function pairedNotices<Actor, N extends NoticeRecord<Actor>>(notices: readonly N[], reactions: readonly ArrayReaction<Actor>[]): Set<N> {
  const paired = new Set<N>();
  const claimed = new Set<ArrayReaction<Actor>>();
  const inOrder = [...notices].sort((a, b) => a.sentAt - b.sentAt);
  const sameEmoji = (notice: Notice, reaction: ArrayReaction<Actor>) => "like" in notice || bare(notice.emoji) === bare(reaction.emoji);
  // Exact first: a timed reaction and the notice its actor sent within its second.
  for (const notice of inOrder) {
    const match = reactions.find((r) => !claimed.has(r) && r.at !== null && r.actor === notice.sender
      && notice.sentAt >= r.at && notice.sentAt < r.at + 1000 && sameEmoji(notice.notice, r));
    if (!match) continue;
    claimed.add(match);
    paired.add(notice);
  }
  // Then each notice left, in time order, with its sender's untimed reaction on the nearest message before it.
  for (const notice of inOrder) {
    if (paired.has(notice)) continue;
    let match: ArrayReaction<Actor> | undefined;
    for (const r of reactions) {
      if (claimed.has(r) || r.at !== null || r.actor !== notice.sender || r.targetAt > notice.sentAt || !sameEmoji(notice.notice, r)) continue;
      if (!match || r.targetAt > match.targetAt) match = r;
    }
    if (!match) continue;
    claimed.add(match);
    paired.add(notice);
  }
  return paired;
}

/** An emoji without its presentation selectors, which one copy may carry and the other not. */
function bare(emoji: string): string {
  return emoji.replace(/[︎️]/gu, "").trim();
}
