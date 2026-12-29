// A made-up Instagram chat in the "Download your information" format for the reaction notices
// (connectors/reactionNotices.ts): a reaction with a time and its notice within its second, one without a time (as the
// export gives them for 2025) and its like's notice after the message, a notice whose reaction the arrays no longer
// have (though Ada's own text before it carries the same emoji from her, which no notice is about), and an ordinary text
// as long as a notice at a second no reaction has. Written on demand, never committed.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { facebookJson, rec } from "./facebook-dyi.ts";
import { SELF } from "./messenger.ts";

export const NOTICES = {
  ada: "Ada Sample",
  sunday: Date.parse("2023-03-05T10:00:00+11:00"),
  rope: Date.parse("2025-06-01T09:00:00+10:00"),
};

const THREAD = "inbox/adasample_17840000000000101";

/** Writes the chat into `dir` as the export unpacks it. */
export async function writeNoticesExport(dir: string): Promise<void> {
  const { ada, sunday, rope } = NOTICES;
  const messages = [
    rec(SELF, sunday, "Climbing on Sunday?", { reactions: [{ actor: ada, reaction: "🎉", timestamp: (sunday + 60_000) / 1000 }] }),
    rec(ada, sunday + 60_400, "Reacted 🎉 to your message "),
    rec(SELF, rope, "Rope is packed", { reactions: [{ actor: ada, reaction: "❤" }] }),
    rec(ada, rope + 120_000, "Liked a message"),
    rec(ada, rope + 3_600_000, "Reacted 😮 to your message "),
    rec(ada, sunday + 61_700, "See you at the gym at 6pm!!", { reactions: [{ actor: ada, reaction: "😮" }] }),
  ];
  const folder = join(dir, "your_instagram_activity/messages", THREAD);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "message_1.json"), facebookJson({
    participants: [{ name: ada }, { name: SELF }],
    messages: [...messages].sort((a, b) => b.timestamp_ms - a.timestamp_ms),
    title: ada,
    thread_path: THREAD,
  }));
}
