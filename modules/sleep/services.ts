// The service the sleep module asks for (docs/modules.md, "The seams"), a tag made by its key with the SDK's serviceKey,
// so it is the same service as the offerer's tag of that key.
//
//   SentMessages  friend map's (modules/friend-map/services.ts), which the Sleep page's route asks for optionally
//                 (server/activity.ts): when he sent a message, instants alone, so a night he was messaging in while the
//                 tracker had him asleep is flagged. With friend map off, his prompts and workouts alone flag one.
//
// Its shape is a copy of its offerer's, since a module imports only the SDK and its own files; the shipped set's tests
// hold it the same as its original (shipped/modules/sleep/services.test.ts).

import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

/** When the captain sent a message, as another module is told of it. */
export class SentMessages extends serviceKey<SentMessages, {
  /** When (ms) he sent each message of any chat from `from` to before `to` of any of `spans` (none overlapping another), oldest first; a call or a chat app's own notice is none. */
  readonly within: (spans: ReadonlyArray<{ readonly from: number; readonly to: number }>) => Effect.Effect<readonly number[]>;
}>()("life-archive/SentMessages") {}
