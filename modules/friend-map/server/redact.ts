// --redacted on timeline and search (cli/chats.ts): the same answer with every text and every reaction's emoji replaced
// by how long it was (the core's redactText), so an agent can learn the shape of content without reading any. A file is
// already given only by its type, MIME type and size there, never its bytes or name.

import { redactText } from "life-archive/sdk/server.ts";
import type { SearchHit, TimelineMessage, TimelinePage } from "../contract.ts";

export { redactText };

function redactMessage<T extends TimelineMessage>(message: T): T {
  return {
    ...message,
    text: message.text === null ? null : redactText(message.text),
    callNote: message.callNote && redactText(message.callNote),
    reactions: message.reactions.map((reaction) => ({ ...reaction, emoji: redactText(reaction.emoji) })),
  };
}

export function redactPage(page: TimelinePage): TimelinePage {
  return { ...page, messages: page.messages.map(redactMessage) };
}

export function redactHits(hits: readonly SearchHit[]): SearchHit[] {
  return hits.map((hit) => ({ ...redactMessage(hit), snippet: redactText(hit.snippet) }));
}
