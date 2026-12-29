import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, crc32, gzipSync, zstdCompressSync } from "node:zlib";
import { expect, it } from "vitest";
import { openTestArchive } from "../../testing/archive.ts";
import { CHANNELS, DISCORD_ADA, DISCORD_DEV, DISCORD_ESME, DISCORD_SELF, MESSAGES, discordAt, snowflake, writeDiscordPackageFolder } from "../../fixtures/discord-package.ts";
import type { EmittedEvent } from "../../events.ts";
import { listCalls, callDays, setCallLength, setCallAnswered } from "../../server/calls.ts";
import { callRows } from "../../server/calendarRows.ts";
import { broughtChats } from "../../server/brought.ts";
import { dryRunLines } from "../../server/dryRun.ts";
import { openForQuery } from "../../server/sqlRead.ts";
import { readDiscordCallCache } from "./read.ts";

const AT = discordAt(2, 15);
const END = AT + 185_000;
const groupId = snowflake(AT, 59);

function notice(id: string, channel: string, participants: string[], end: number | null = END, author = DISCORD_SELF.id) {
  return {
    id, type: 3, channel_id: channel, timestamp: new Date(AT).toISOString(),
    call: { participants, ended_timestamp: end === null ? null : new Date(end).toISOString() },
    author: { id: author, username: "made-up username" },
    content: "made-up private text", attachments: [{ filename: "made-up attachment" }],
  };
}

const ENCODE = { gzip: gzipSync, br: brotliCompressSync, zstd: zstdCompressSync, identity: (text: string) => Buffer.from(text) };

function cacheFile(endpoint: string, payload: unknown, corrupted = false, encoding: keyof typeof ENCODE = "gzip"): Buffer {
  const key = Buffer.from(`1/0/https://discord.com/api/v9/${endpoint}`);
  const header = Buffer.alloc(24);
  header.writeBigUInt64LE(0xfcfb6d1ba7725c30n);
  header.writeUInt32LE(5, 8);
  header.writeUInt32LE(key.length, 12);
  const body = ENCODE[encoding](JSON.stringify(payload));
  const footer = Buffer.alloc(24);
  footer.writeBigUInt64LE(0xf4fa6f45970d41d8n);
  footer.writeUInt32LE(1, 8);
  footer.writeUInt32LE(corrupted ? crc32(body) ^ 1 : crc32(body), 12);
  const last = Buffer.alloc(24);
  last.writeBigUInt64LE(0xf4fa6f45970d41d8n);
  return Buffer.concat([header, key, body, footer, last]);
}

it("reads a body however the server encoded it, as the cache keeps it: gzip, brotli, zstd or none", async () => {
  const folder = await mkdtemp(join(tmpdir(), "discord-cache-encodings-"));
  try {
    const participants = [DISCORD_SELF.id, DISCORD_ADA.id];
    const path = `channels/${CHANNELS.ada}/messages`;
    const ids = { gzip: "410", br: "420", zstd: "430", identity: "440" } as const;
    let n = 1;
    for (const [encoding, id] of Object.entries(ids) as Array<[keyof typeof ids, string]>) {
      await writeFile(join(folder, `000000000000000${n++}_0`), cacheFile(path, [notice(id, CHANNELS.ada, participants)], false, encoding));
    }
    const events: EmittedEvent[] = [];
    await readDiscordCallCache({ sources: [folder], config: {}, mediaDir: folder, emit: async (event) => { events.push(event); } });
    expect(events.flatMap((event) => (event.kind === "chat-call" ? [event.id] : [])).toSorted()).toEqual(Object.values(ids).toSorted());
    expect(events.some((event) => event.kind === "tally" && event.name === "unreadable cache entries")).toBe(false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("reads only call facts, prefers a completed copy, and skips corrupt cache records", async () => {
  const folder = await mkdtemp(join(tmpdir(), "discord-cache-reader-"));
  try {
    const participants = [DISCORD_SELF.id, DISCORD_ADA.id];
    const path = `channels/${CHANNELS.ada}/messages`;
    const made = notice(MESSAGES.adaCall, CHANNELS.ada, participants);
    await writeFile(join(folder, "0000000000000001_0"), cacheFile(path, [made, { ...made, id: "100", type: 0 }]));
    await writeFile(join(folder, "0000000000000002_0"), cacheFile(`${path}?limit=50`, [notice(made.id, CHANNELS.ada, participants, null), notice("200", CHANNELS.ada, participants, AT - 1)]));
    await writeFile(join(folder, "0000000000000003_0"), cacheFile(path, [notice("300", CHANNELS.ada, participants)], true));
    await writeFile(join(folder, "0000000000000004_0"), cacheFile("users/@me/channels", [{ id: CHANNELS.ada, type: 1 }]));
    const events: EmittedEvent[] = [];
    await readDiscordCallCache({ sources: [folder], config: {}, mediaDir: folder, emit: async (event) => { events.push(event); } });
    expect(events).toHaveLength(3);
    expect(events).toContainEqual({
      kind: "chat-call", id: MESSAGES.adaCall, conversation: CHANNELS.ada, initiator: DISCORD_SELF.id,
      at: AT, participants: participants.toSorted(), endedAt: END, chatType: "direct",
    });
    expect(events).toContainEqual({
      kind: "chat-call", id: "200", conversation: CHANNELS.ada, initiator: DISCORD_SELF.id,
      at: AT, participants: participants.toSorted(), chatType: "direct",
    });
    expect(events).toContainEqual({ kind: "tally", name: "unreadable cache entries", count: 1 });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("links existing notices, uses just the attendees, books no connected time and updates the roster once", async () => {
  const folder = await mkdtemp(join(tmpdir(), "discord-cache-import-"));
  try {
    const source = join(folder, "package");
    const cache = join(folder, "cache");
    await writeDiscordPackageFolder(source);
    await mkdir(cache);
    const dm = join(cache, "0000000000000001_0");
    const group = join(cache, "0000000000000002_0");
    const archive = await openTestArchive(join(folder, "archive"));
    try {
      await archive.host.setEnabled("discord-package", true);
      await archive.host.setEnabled("discord-call-cache", true);
      await expect(archive.importHistory("discord-call-cache", cache)).rejects.toThrow(/one owner account/);
      await archive.importHistory("discord-package", source);
      const kept = () => archive.db.prepare("SELECT type, raw_json FROM message WHERE platform = 'discord' AND platform_message_id = ?").get(MESSAGES.adaCall) as { type: string; raw_json: string };
      const packaged = kept();
      expect(packaged.type).toBe("other");
      await writeFile(dm, cacheFile(`channels/${CHANNELS.ada}/messages`, [
        notice(MESSAGES.adaCall, CHANNELS.ada, [DISCORD_SELF.id, DISCORD_ADA.id]),
        notice("100", CHANNELS.ada, [DISCORD_ADA.id]),
      ]));
      const saveGroup = (participants: string[], end?: number | null) => writeFile(group, cacheFile(
        `channels/${CHANNELS.smallGroup}/messages`, [notice(groupId, CHANNELS.smallGroup, [DISCORD_SELF.id, ...participants], end)],
      ));
      await saveGroup([DISCORD_DEV.id, DISCORD_ESME.id], null);
      const first = await archive.importHistory("discord-call-cache", cache);
      expect(first.counts.calls).toMatchObject({ added: 2 });
      expect(first.counts.tallies["call notices without the owner and another participant"]).toBe(1);
      expect(dryRunLines(archive.db, first.sourceId)).toContain("Matching a Discord package notice: 1.");
      expect(kept()).toEqual({ type: "call", raw_json: packaged.raw_json });
      const before = listCalls(archive.db);
      expect(before).toHaveLength(2);
      const direct = before.find((call) => "elapsedSeconds" in call);
      const grouped = before.find((call) => call.people.length === 2);
      expect(direct).toMatchObject({ ref: { kind: "record" }, answered: true, durationSeconds: null, elapsedSeconds: 185 });
      expect(grouped).toMatchObject({ ref: { kind: "record" }, answered: true, durationSeconds: null });
      expect(callRows(archive.db)).toHaveLength(2);
      expect(callRows(archive.db).find((row) => row.atEnd === END)?.facts).toMatchObject({ elapsedSeconds: 185, seconds: null });
      expect(archive.calendarDb.prepare("SELECT count(*) AS n FROM event WHERE kind = 'call' AND origin = 'discord'").get()).toEqual({ n: 2 });
      expect(broughtChats(archive.db).filter((row) => row.connector === "discord-call-cache"))
        .toEqual([{ connector: "discord-call-cache", kind: "call", count: 2 }]);
      expect(callDays(archive.db)).toEqual([]);
      await archive.importHistory("discord-package", source);
      const rerun = await archive.importHistory("discord-call-cache", cache);
      expect(rerun.counts.calls).toMatchObject({ added: 0, updated: 0, unchanged: 2 });
      expect(listCalls(archive.db)).toEqual(before);
      await saveGroup([DISCORD_DEV.id]);
      const changed = await archive.importHistory("discord-call-cache", cache);
      expect(changed.counts.calls).toMatchObject({ added: 0, updated: 1 });
      const updated = listCalls(archive.db).find((call) => call.ref.id === grouped?.ref.id);
      expect(updated).toMatchObject({ elapsedSeconds: 185, people: [expect.any(Number)] });
      expect(listCalls(archive.db)).toHaveLength(2);
      expect(callDays(archive.db)).toEqual([]);
      const given = archive.changes.record({ surface: "app", action: "call length" }, () => setCallLength(archive.db, updated!.ref.id, 2));
      expect(callDays(archive.db)).toMatchObject([{ seconds: 120 }]);
      expect(archive.changes.show(given.changeset!).people.map((person) => person.id)).toEqual(updated!.people);
      expect(setCallAnswered(archive.db, updated!.ref, "answered")).toMatchObject({ answered: true, answeredSet: false });
    } finally {
      archive.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("counts among the calls to add none the archive held before, though a later copy names one more attendee", async () => {
  const folder = await mkdtemp(join(tmpdir(), "discord-cache-roster-"));
  try {
    const source = join(folder, "package");
    const cache = join(folder, "cache");
    await writeDiscordPackageFolder(source);
    await mkdir(cache);
    const group = join(cache, "0000000000000001_0");
    const saveGroup = (participants: string[], end: number | null) => writeFile(group, cacheFile(
      `channels/${CHANNELS.smallGroup}/messages`, [notice(groupId, CHANNELS.smallGroup, [DISCORD_SELF.id, ...participants], end)],
    ));
    const archive = await openTestArchive(join(folder, "archive"));
    try {
      await archive.host.setEnabled("discord-package", true);
      await archive.host.setEnabled("discord-call-cache", true);
      await archive.importHistory("discord-package", source);
      await saveGroup([DISCORD_DEV.id], null);
      const first = await archive.importHistory("discord-call-cache", cache);
      expect(first.counts.calls).toMatchObject({ added: 1 });
      expect(dryRunLines(archive.db, first.sourceId)).toContain("Discord calls to add: 1, including 0 with elapsed length.");
      await saveGroup([DISCORD_DEV.id, DISCORD_ESME.id], END);
      const later = await archive.importHistory("discord-call-cache", cache);
      expect(later.counts.calls).toMatchObject({ added: 0, updated: 1 });
      expect(dryRunLines(archive.db, later.sourceId)).toEqual(expect.arrayContaining([
        "Discord calls to add: 0, including 0 with elapsed length.",
        "Matching a Discord package notice: 0.",
      ]));
      const query = openForQuery(archive.db.location()!);
      try {
        const rows = query.prepare("SELECT platform, call_id IS NOT NULL AS call, message_id IS NOT NULL AS message, call_group IS NOT NULL AS grouped, people, answered, duration_seconds, service FROM person_call").all();
        expect(rows.map((row) => ({ ...row }))).toEqual([1, 2].map(() => ({ platform: "discord", call: 1, message: 1, grouped: 1, people: 2, answered: 1, duration_seconds: null, service: null })));
      } finally {
        query.close();
      }
    } finally {
      archive.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("keeps a call someone else started as a call alone, never a message from them, and never guesses a chat's kind", async () => {
  const folder = await mkdtemp(join(tmpdir(), "discord-cache-others-"));
  try {
    const source = join(folder, "package");
    const cache = join(folder, "cache");
    await writeDiscordPackageFolder(source);
    await mkdir(cache);
    const archive = await openTestArchive(join(folder, "archive"));
    try {
      await archive.host.setEnabled("discord-package", true);
      await archive.host.setEnabled("discord-call-cache", true);
      await archive.importHistory("discord-package", source);
      const both = [DISCORD_SELF.id, DISCORD_DEV.id];
      // Dev called the group and, in a DM the package does not have, him; he called Dev back there. The cache names no kind for that DM.
      await writeFile(join(cache, "0000000000000001_0"), cacheFile(`channels/${CHANNELS.smallGroup}/messages`, [notice(groupId, CHANNELS.smallGroup, both, END, DISCORD_DEV.id)]));
      await writeFile(join(cache, "0000000000000002_0"), cacheFile(`channels/${CHANNELS.newerDm}/messages`, [
        notice(snowflake(AT, 61), CHANNELS.newerDm, both, END, DISCORD_DEV.id),
        notice(snowflake(AT, 62), CHANNELS.newerDm, both),
      ]));
      const fromOthers = () => archive.db.prepare(`SELECT count(*) AS n FROM message m LEFT JOIN import_person a ON a.id = m.sender_account_id
        WHERE m.platform = 'discord' AND m.is_from_self = 0 AND coalesce(a.is_self, 0) = 0`).get();
      const dm = () => archive.db.prepare("SELECT type FROM conversation WHERE platform = 'discord' AND platform_conversation_id = ?").get(CHANNELS.newerDm);
      const first = await archive.importHistory("discord-call-cache", cache);
      expect(first.counts.calls).toMatchObject({ added: 3 });
      expect(fromOthers()).toEqual({ n: 0 });
      expect(dm()).toBeUndefined();
      expect(listCalls(archive.db).map((call) => call.ref.kind)).toEqual(["call", "call", "call"]);
      expect(dryRunLines(archive.db, first.sourceId)).toContain("Discord calls to add: 3, including 3 with elapsed length.");
      // A later read that names the DM's kind makes the chat, as one-to-one, and changes no call.
      await writeFile(join(cache, "0000000000000003_0"), cacheFile("users/@me/channels", [{ id: CHANNELS.newerDm, type: 1 }]));
      const again = await archive.importHistory("discord-call-cache", cache);
      expect(again.counts.calls).toMatchObject({ added: 0, updated: 0, unchanged: 3 });
      expect(dm()).toEqual({ type: "direct" });
      expect(fromOthers()).toEqual({ n: 0 });
      expect(listCalls(archive.db)).toHaveLength(3);
    } finally {
      archive.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
