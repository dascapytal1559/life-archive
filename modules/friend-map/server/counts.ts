// What an import of friend map's connectors counts of its own, beside what every import counts (the core's
// emptyCounts: its events by kind and the connector's tallies): the accounts, chats, messages, reactions, attachments
// and calls it added and changed, and the spans of history its source said it covered (write.ts's ImportSession counts
// them), kept in the import's record as they are, and what the import command says of them (sdk/server.ts's ModuleConnectors' `countsSaid`), after
// the core's lines for its events and before those for its tallies.

import { emptyCounts, type ImportCounts } from "life-archive/sdk/server.ts";

/** Friend map's own counts of an import. */
export interface ChatCounts {
  accounts: { added: number; updated: number };
  conversations: { added: number; updated: number };
  messages: {
    added: number;
    updated: number;
    unchanged: number;
    /** Records that repeated a message already seen in this import (the same id), collapsed into one. */
    duplicates: number;
    /** Of the added messages, those retracted by their sender. */
    unsentAdded: number;
    /** Messages the archive already had from another connector, now also known by this source's ids. */
    matched: number;
    /** Edits (edit events) that changed a message's text; the text before is kept in message_version. */
    edited: number;
  };
  reactions: { added: number };
  attachments: {
    added: number;
    updated: number;
    /** Attachment records in this import whose file was copied into the media folder... */
    stored: number;
    /** ...and those whose file the source did not have. */
    missing: number;
  };
  /** Calls (call events); one already there from an earlier copy of the history is unchanged, or updated if its record differs. */
  calls: { added: number; updated: number; unchanged: number };
  /** The spans of history the source said it covered (coverage events). */
  coverageSpans: number;
}

/**
 * An import's counts before it has counted anything, in the order its record has always kept them: friend map's groups,
 * the core's events by kind, its coverage, the core's tallies.
 */
export function emptyChatCounts(): ImportCounts<ChatCounts> {
  return {
    accounts: { added: 0, updated: 0 },
    conversations: { added: 0, updated: 0 },
    messages: { added: 0, updated: 0, unchanged: 0, duplicates: 0, unsentAdded: 0, matched: 0, edited: 0 },
    reactions: { added: 0 },
    attachments: { added: 0, updated: 0, stored: 0, missing: 0 },
    calls: { added: 0, updated: 0, unchanged: 0 },
    events: emptyCounts().events,
    coverageSpans: 0,
    tallies: emptyCounts().tallies,
  };
}

/** What an import says of its chats, a line each: its messages, its accounts and chats, its calls when any, its reactions and attachments. */
export function chatCountsSaid(counts: ImportCounts<ChatCounts>): string[] {
  const m = counts.messages;
  return [
    `Messages: ${m.added} new (${m.added - m.unsentAdded} usable, ${m.unsentAdded} unsent), ${m.updated} changed, ${m.unchanged} already had, ${m.duplicates} duplicate records collapsed.`,
    ...(m.matched > 0 ? [`  ${m.matched} were already in the archive from another connector, and are kept once.`] : []),
    ...(m.edited > 0 ? [`  ${m.edited} edited since (their earlier text is kept).`] : []),
    `Accounts: ${counts.accounts.added} new, ${counts.accounts.updated} changed. Chats: ${counts.conversations.added} new, ${counts.conversations.updated} changed.`,
    ...(counts.calls.added + counts.calls.updated + counts.calls.unchanged > 0
      ? [`Calls: ${counts.calls.added} new, ${counts.calls.updated} changed, ${counts.calls.unchanged} already had.`]
      : []),
    `Reactions: ${counts.reactions.added} new. Attachments: ${counts.attachments.added} new, ${counts.attachments.updated} changed; this source had ${counts.attachments.stored} files and lacked ${counts.attachments.missing}.`,
  ];
}
