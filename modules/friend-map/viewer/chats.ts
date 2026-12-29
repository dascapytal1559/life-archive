// The page half's reads of friend map's chats (../wire.ts says where and what): a page of the chat behind a Messages
// row (Chat.tsx), a calendar day's chats by count, and a page of a person's or a chat's messages that day
// (DayPeople.tsx). Each asked only when the captain asks, each page of messages kept in the trail by the route that
// answers it; a refusal reads as the core's do (sdk/viewer.ts's getUrl).

import { getUrl } from "life-archive/sdk/viewer.ts";
import { chatUrl, dayChatsUrl, dayChatUrl, type ChatPage, type DayChatPage, type DayChatsAnswer } from "../wire.ts";

/** A page of the chat message `id` is in: around it, or older than `page.before`, or newer than `page.after`. */
export const fetchChat = (id: number, page: { before?: string; after?: string }, signal?: AbortSignal): Promise<ChatPage> => getUrl(chatUrl(id, page), signal);

/** A calendar day's chats by count and who is in them, never a message. */
export const fetchDayChats = (day: string, signal?: AbortSignal): Promise<DayChatsAnswer> => getUrl(dayChatsUrl(day), signal);

/** A page of a person's (`{ person }`) or a chat's (`{ chat }`) messages on a calendar day, from `after`: read only when the captain opens it, each page kept in the trail. */
export const fetchDayChat = (day: string, of: { person: number } | { chat: number }, after: string | null, signal?: AbortSignal): Promise<DayChatPage> =>
  getUrl(dayChatUrl(day, of, after), signal);
