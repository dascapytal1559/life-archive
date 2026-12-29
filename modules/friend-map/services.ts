// The service friend map offers the other modules (docs/modules.md, "The seams"), a tag made by its key with the SDK's
// serviceKey, so another module's tag of the same key is the same service:
//
//   SentMessages  when the captain sent a message, over some spans of time: instants alone, never whose chat, in which
//                 app or a word of it, so nothing of the sensitive tier passes and no read is owed to the trail of
//                 content reads. What the sleep module reads to flag a night he was messaging in while the tracker had
//                 him asleep (modules/sleep/server/activity.ts). The calendar cannot answer it: its rows of the chats
//                 are a day's counts, not a row a message.
//
// The asker keeps its own copy of the shape (modules/sleep/services.ts), held to this one by the shipped set's tests
// (shipped/modules/sleep/services.test.ts).

import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

/** When the captain sent a message, as another module is told of it. */
export class SentMessages extends serviceKey<SentMessages, {
  /** When (ms) he sent each message of any chat from `from` to before `to` of any of `spans` (none overlapping another), oldest first; a call or a chat app's own notice is none. */
  readonly within: (spans: ReadonlyArray<{ readonly from: number; readonly to: number }>) => Effect.Effect<readonly number[]>;
}>()("life-archive/SentMessages") {}
