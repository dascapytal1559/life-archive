import { describe, expect, it } from "vitest";
import type { ImportedEvent } from "../events.ts";
import { openArchive } from "./db.ts";
import { ImportSession } from "./write.ts";

describe("edit events", () => {
  it("change a message's text, keep the text before, and never undo a later edit or bring back an unsent message", () => {
    const db = openArchive(":memory:");
    const source = (label: string) =>
      Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('telegram', 'live', 'live', ?, 1, 'ok')")
        .run(label).lastInsertRowid);
    const first = new ImportSession(db, "telegram", source("one"), "live");
    first.apply({ kind: "account", key: "1", keyKind: "id", displayName: "Ada" });
    first.apply({ kind: "conversation", id: "user:1", type: "direct", members: ["1"] });
    for (const id of ["a", "b"]) {
      first.apply({ kind: "message", id, idKind: "platform", conversation: "user:1", sender: "1", isFromSelf: false, sentAt: 10, type: "text", text: "first", raw: {} });
    }
    // In the same source as the message, as a live batch or a history walk has it.
    first.apply({ kind: "edit", message: "a", text: "second", editedAt: 20 });
    expect(first.counts.messages).toMatchObject({ added: 2, edited: 1 });

    const later = new ImportSession(db, "telegram", source("two"), "live");
    later.apply({ kind: "edit", message: "a", text: "older", editedAt: 15 });
    later.apply({ kind: "edit", message: "a", text: "third", editedAt: 30 });
    // The message as first sent, read again, leaves the edit alone.
    later.apply({ kind: "message", id: "a", idKind: "platform", conversation: "user:1", sender: "1", isFromSelf: false, sentAt: 10, type: "text", text: "first", raw: {} });
    later.apply({ kind: "message", id: "b", idKind: "platform", conversation: "user:1", sender: "1", isFromSelf: false, sentAt: 10, type: "text", unsent: true, raw: {} });
    later.apply({ kind: "edit", message: "b", text: "back again", editedAt: 40 });
    expect(later.counts.messages).toMatchObject({ edited: 1, unchanged: 3, updated: 1 });

    const rows = db.prepare("SELECT platform_message_id AS id, text, edited_at, unsent FROM message ORDER BY id").all();
    expect(rows).toEqual([
      { id: "a", text: "third", edited_at: 30, unsent: 0 },
      { id: "b", text: null, edited_at: null, unsent: 1 },
    ]);
    expect(db.prepare("SELECT text FROM message_version ORDER BY rowid").all()).toEqual([{ text: "first" }, { text: "second" }]);
    expect(() => later.apply({ kind: "edit", message: "nope", text: "x", editedAt: 1 })).toThrow(/refers to a message that no earlier event announced/);
    db.close();
  });
});

describe("account names", () => {
  it("follow the newest source, except that a placeholder or a bare number never replaces a name a source found", () => {
    const db = openArchive(":memory:");
    const session = (label: string) => new ImportSession(db, "whatsapp", Number(
      db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('whatsapp', 'x', 'app-db', ?, 1, 'ok')").run(label).lastInsertRowid,
    ), "app-db");
    const ada = { kind: "account", key: "61491571266@s.whatsapp.net", keyKind: "id" } as const;
    const name = () => db.prepare("SELECT display_name AS name, name_source AS source, handle FROM import_person").get();

    session("import").apply({ ...ada, displayName: "Ada Sample", nameSource: "addressBook" });
    session("live").apply({ ...ada, displayName: "+61491571266", nameSource: "number", handle: "+61491571266" });
    expect(name()).toEqual({ name: "Ada Sample", source: "addressBook", handle: "+61491571266" });
    session("live").apply({ ...ada, displayName: "WhatsApp user", nameSource: "none" });
    expect(name()).toEqual({ name: "Ada Sample", source: "addressBook", handle: "+61491571266" });
    // A name found elsewhere still replaces it, and a found name replaces a stand-in.
    session("live").apply({ ...ada, displayName: "Ada S.", nameSource: "profile" });
    expect(name()).toMatchObject({ name: "Ada S.", source: "profile" });
    const bea = { kind: "account", key: "61491571491@s.whatsapp.net", keyKind: "id" } as const;
    session("live").apply({ ...bea, displayName: "+61491571491", nameSource: "number" });
    session("import").apply({ ...bea, displayName: "Bea Example", nameSource: "addressBook" });
    expect(db.prepare("SELECT display_name AS name FROM import_person WHERE key = ?").get(bea.key)).toEqual({ name: "Bea Example" });
    db.close();
  });
});

describe("a message's kind", () => {
  it("is learned from a newer source when an older one could not tell it, with its sender, and never lost again", () => {
    const db = openArchive(":memory:");
    const session = (label: string) => new ImportSession(db, "whatsapp", Number(
      db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('whatsapp', 'x', 'app-db', ?, 1, 'ok')").run(label).lastInsertRowid,
    ), "app-db");
    const call = { kind: "message", id: "CA110000000000000000000000000001", idKind: "platform", conversation: "61491571266@s.whatsapp.net", sentAt: 10, raw: {} } as const;
    const older = session("older");
    older.apply({ kind: "account", key: "me", keyKind: "id", displayName: "Me", isSelf: true });
    older.apply({ kind: "account", key: "61491571266@s.whatsapp.net", keyKind: "id", displayName: "Ada Sample" });
    older.apply({ kind: "conversation", id: "61491571266@s.whatsapp.net", type: "direct", members: ["me", "61491571266@s.whatsapp.net"] });
    // An older reader kept an unknown kind as from whoever sent it.
    older.apply({ ...call, sender: "me", isFromSelf: true, type: "other" });
    const row = () => db.prepare("SELECT type, call_seconds AS seconds, (SELECT key FROM import_person WHERE id = sender_account_id) AS sender, is_from_self AS fromSelf FROM message").get();

    const newer = session("newer");
    newer.apply({ ...call, sender: "61491571266@s.whatsapp.net", isFromSelf: false, type: "call", callSeconds: 2460 });
    expect(newer.counts.messages).toMatchObject({ updated: 1 });
    expect(row()).toEqual({ type: "call", seconds: 2460, sender: "61491571266@s.whatsapp.net", fromSelf: 0 });

    // A source that cannot tell takes nothing away: the kind and its sender stay.
    const unsure = session("unsure");
    unsure.apply({ ...call, sender: "me", isFromSelf: true, type: "other", callSeconds: 2460 });
    expect(unsure.counts.messages).toMatchObject({ unchanged: 1 });
    expect(row()).toEqual({ type: "call", seconds: 2460, sender: "61491571266@s.whatsapp.net", fromSelf: 0 });
    db.close();
  });
});

// A source read whole at each import (the Mac's Messages, every 15 minutes) is applied under the lock the live bridges
// write with, so only what the archive does not hold is to reach `apply` (31 December 2026's import held it for minutes).
describe("what an import already holds", () => {
  it("is every message, reaction and attachment applying would leave as it is, and nothing that would change or follows a change", () => {
    const db = openArchive(":memory:");
    const session = (connector: string) => new ImportSession(db, "imessage", Number(
      db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('imessage', ?, 'app-db', 'mac', 1, 'ok')").run(connector).lastInsertRowid,
    ), "app-db");
    const message = (id: string, sentAt: number, more: Partial<Extract<ImportedEvent, { kind: "message" }>> = {}): ImportedEvent =>
      ({ kind: "message", id, idKind: "platform", conversation: "+61491570006", sender: "+61491570006", isFromSelf: false, sentAt, type: "text", text: "see you there", raw: {}, ...more });
    const photo = (id: string, filename: string): ImportedEvent => ({ kind: "attachment", message: id, ordinal: 0, type: "image", filename, mime: "image/jpeg" });
    const heart = (id: string): ImportedEvent => ({ kind: "reaction", message: id, actor: "+61491570006", emoji: "❤️" });
    const chat: ImportedEvent[] = [
      { kind: "account", key: "+61491570006", keyKind: "id", displayName: "Ada Sample" },
      { kind: "conversation", id: "+61491570006", type: "direct", members: ["+61491570006"] },
    ];
    const before = session("imessage-db");
    for (const event of [
      ...chat, message("same", 10), photo("same", "IMG_0001.jpg"), heart("same"), message("edited", 20, { text: "see you at 7", editedAt: 25 }),
      message("unsent", 30, { text: undefined, unsent: true }), message("to-edit", 40), photo("to-edit", "IMG_0002.jpg"), heart("to-edit"),
      message("renamed-photo", 50), photo("renamed-photo", "IMG_0003.jpg"),
    ]) before.apply(event);
    session("other-copy").apply(message("under-another-id", 60));
    const matched = session("imessage-db");
    matched.apply(message("own-id", 60));
    expect(matched.counts.messages.matched).toBe(1);

    const read: ImportedEvent[] = [
      ...chat,
      message("same", 10), photo("same", "IMG_0001.jpg"), heart("same"), message("same", 10),
      // As each was before it was edited or retracted.
      message("edited", 20, { text: "see you at 6" }), message("unsent", 30),
      // Edited since, so what follows about it waits for that too.
      message("to-edit", 40, { text: "see you soon", editedAt: 45 }), photo("to-edit", "IMG_0002.jpg"), heart("to-edit"),
      // The photo renamed, then as it was: the later one is the last word.
      message("renamed-photo", 50), photo("renamed-photo", "IMG_0009.jpg"), photo("renamed-photo", "IMG_0003.jpg"),
      // Kept under another connector's record, which what follows about it must find through the message.
      message("own-id", 60), heart("own-id"),
      message("new", 70), heart("new"),
      { kind: "coverage", from: 10, to: 70 },
    ];
    const look = session("imessage-db");
    const rest = read.filter((event) => !look.holds(event));
    const about = (event: ImportedEvent) => `${event.kind}${event.kind === "message" ? ` ${event.id}` : "message" in event ? ` ${event.message}` : ""}`;
    expect(rest.map(about)).toEqual([
      "account", "conversation", "message to-edit", "attachment to-edit", "reaction to-edit", "attachment renamed-photo", "attachment renamed-photo",
      "message own-id", "reaction own-id", "message new", "reaction new", "coverage",
    ]);
    expect(look.counts.messages).toEqual({ added: 0, updated: 0, unchanged: 4, duplicates: 1, unsentAdded: 0, matched: 0, edited: 0 });
    expect(look.counts.attachments).toEqual({ added: 0, updated: 0, stored: 0, missing: 1 });

    const after = session("imessage-db");
    for (const event of rest) after.apply(event);
    expect(after.counts.messages).toEqual({ added: 1, updated: 1, unchanged: 1, duplicates: 0, unsentAdded: 0, matched: 0, edited: 0 });
    expect(after.counts.reactions).toEqual({ added: 2 });
    expect(db.prepare("SELECT filename FROM attachment ORDER BY id").all().map((row) => row.filename)).toEqual(["IMG_0001.jpg", "IMG_0002.jpg", "IMG_0003.jpg"]);
    db.close();
  });
});
