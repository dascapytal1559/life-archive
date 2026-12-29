// When the captain sent a message, as the Sleep page asks it (sentMessages.ts) to flag a night he was messaging in: his
// own messages alone. Someone else's message arriving while he sleeps, or a call that rang, counted as his would flag
// nights he slept soundly through ("flag nights his own activity falls inside sleep", the captain's option A of the
// call on how the Sleep page reads a night). Made-up people only.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { transaction } from "life-archive/sdk/server.ts";
import type { ImportedEvent } from "../events.ts";
import { openTestArchive } from "../testing/archive.ts";
import { sentWithin } from "./sentMessages.ts";
import { ImportSession } from "./write.ts";

const at = (time: string) => Date.parse(`2026-11-07T${time}:00+11:00`);
const SELF = "Riley Self";
const FRIEND = "Mia Wong";

it("answers when he sent a message from any account of his, never another's, a call's or a time outside the spans", async () => {
  const dir = await mkdtemp(join(tmpdir(), "life-archive-sent-messages-"));
  const archive = await openTestArchive(join(dir, "data"));
  try {
    const message = (sender: string, time: string, type: "text" | "media" | "call" | "system" = "text"): ImportedEvent => ({
      kind: "message", id: `${sender} ${time} ${type}`, idKind: "platform", conversation: "direct:Mia", sender, isFromSelf: sender === SELF, sentAt: at(time), type, text: "made-up line", raw: {},
    });
    const events: ImportedEvent[] = [
      { kind: "account", key: SELF, keyKind: "name", displayName: SELF, isSelf: true },
      { kind: "account", key: FRIEND, keyKind: "name", displayName: FRIEND },
      { kind: "conversation", id: "direct:Mia", type: "direct", title: FRIEND, members: [SELF, FRIEND] },
      message(SELF, "02:00"),
      message(FRIEND, "02:01"),
      message(SELF, "02:02", "call"),
      message(SELF, "02:03", "system"),
      message(SELF, "02:04", "media"),
      message(SELF, "12:00"),
    ];
    transaction(archive.db, () => {
      for (const platform of ["messenger", "whatsapp"]) {
        const source = Number(archive.db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES (?, 'test', 'export', 'test', 0, 'ok')").run(platform).lastInsertRowid);
        const session = new ImportSession(archive.db, platform, source, "export");
        // The second app has one message of his alone, from his account there.
        for (const event of platform === "messenger" ? events : [...events.slice(0, 3), message(SELF, "03:00")]) session.apply(event);
      }
    });
    expect(sentWithin(archive.db, [{ from: at("01:00"), to: at("02:30") }, { from: at("03:00"), to: at("04:00") }])).toEqual([at("02:00"), at("02:04"), at("03:00")]);
  } finally {
    archive.close();
    await rm(dir, { recursive: true, force: true });
  }
});
