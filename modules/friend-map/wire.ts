// What the Events pages and friend map's server half say to each other about its chats, at the addresses the core had
// for them before the module drew them, under the core's CONTENT_API (the module's mount: server/chat.ts and
// server/dayChats.ts answer them): the chat a Messages row's drawer opens ("Show the chat", viewer/Chat.tsx), and a
// calendar day's chats beside the Events calendar's day (viewer/DayPeople.tsx). Each page of messages is read only as the
// captain asks for it, and kept in the trail of content reads before it is answered; a day's chats by count are
// metadata. The messages are friend-map's contract's (TimelineMessage, contract.ts). Both halves import this file,
// and it imports the core through sdk/wire.ts alone, so it stays importable by both. Beside them, the module's own id,
// which the calendar keys its rows by.
//
//   GET CHATS_API/:id/chat?before=|after=             -> ChatPage       (logged: conversation; viewer/Chat.tsx)
//   GET CHATS_API/days/:day                           -> DayChatsAnswer (metadata; viewer/DayPeople.tsx)
//   GET CHATS_API/days/:day/people/:id?after=         -> DayChatPage    (logged: day of a person)
//   GET CHATS_API/days/:day/chats/:id?after=          -> DayChatPage    (logged: day of a chat)

import type { TimelineMessage } from "./contract.ts";
import { CONTENT_API } from "life-archive/sdk/wire.ts";

/** Friend map's id, its folder's name: the calendar keys its rows by it, and its tables name it as their owner. */
export const FRIEND_MAP = "friend-map";

/** Where the chats are read, under the address every row's content is read at (the core's CONTENT_API), for the Messages table. */
export const CHATS_API = `${CONTENT_API}/messages`;

/** A page of the chat message `id` is in: around it, or older than `page.before`, or newer than `page.after`. */
export function chatUrl(id: number, page: { before?: string; after?: string }): string {
  const params = new URLSearchParams();
  if (page.before) params.set("before", page.before);
  if (page.after) params.set("after", page.after);
  const query = params.toString();
  return `${CHATS_API}/${id}/chat${query ? `?${query}` : ""}`;
}

/** A calendar day's chats by count and who is in them, never a message. */
export const dayChatsUrl = (day: string): string => `${CHATS_API}/days/${day}`;

/** A page of a person's (`{ person }`) or a chat's (`{ chat }`) messages on a calendar day, from `after`. */
export function dayChatUrl(day: string, of: { person: number } | { chat: number }, after: string | null): string {
  const which = "person" in of ? `people/${of.person}` : `chats/${of.chat}`;
  return `${CHATS_API}/days/${day}/${which}${after ? `?${new URLSearchParams({ after })}` : ""}`;
}

/**
 * A page of the chat a message is in, oldest first (GET CHATS_API/:id/chat): around the message at first, then older
 * (`before=`) or newer (`after=`) pages, each read kept in the trail of content reads.
 */
export interface ChatPage {
  /** Its app by name (Messenger), and its title: a one-to-one chat's is its person's name. */
  conversation: { id: number; platform: string; app: string; type: "direct" | "group"; title: string | null };
  messages: TimelineMessage[];
  /** Passed as `before` for the page just older; null at the chat's first message, and on a newer page. */
  before: string | null;
  /** Passed as `after` for the page just newer; null at its last, and on an older page. */
  after: string | null;
  /** The message it was opened at, on the first page. */
  focus: number | null;
}

/**
 * A chat with messages on one of the Events calendar's days (from 06:00; GET CHATS_API/days/:day): how many, when, and
 * who; never a message.
 */
export interface DayChat {
  id: number;
  type: "direct" | "group";
  /** Its app by name (Messenger). */
  app: string;
  /** A group's own title; null for a one-to-one chat and an untitled group. */
  title: string | null;
  /** Everyone in it that day but the captain: a one-to-one chat's other person; whoever wrote in a group. */
  people: number[];
  messages: number;
  first: number;
  last: number;
}

/**
 * A calendar day's chats (GET CHATS_API/days/:day): every chat with messages that day, the most first, adding up to the
 * day's count, and the names of everyone they name.
 */
export interface DayChatsAnswer {
  day: string;
  chats: DayChat[];
  people: Record<number, string>;
}

/**
 * A page of one person's or one chat's messages on a calendar day, oldest first (GET CHATS_API/days/:day/people/:id, or
 * /chats/:id, ?after=), each read kept in the trail of content reads.
 */
export interface DayChatPage {
  messages: TimelineMessage[];
  /** Passed as `after` for the next page; null at the day's last message. */
  after: string | null;
}

/** What the module's server half tells its page (module.ts's `viewerSettings`): its settings' `calendar`, as far as they say. */
export interface FriendMapViewerSettings {
  readonly hideCallsUpToMinutes?: number;
}
