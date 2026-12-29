import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, transaction } from "life-archive/sdk/server.ts";
import { APP_HANDLES, writeCallHistoryFixture } from "../fixtures/call-history.ts";
import { PERSON_CALLS } from "../server/calls.ts";
import { callRows } from "../server/calendarRows.ts";
import { openArchive } from "../server/db.ts";
import { dryRunCopy } from "../server/dryRun.ts";
import { People } from "../server/people.ts";
import { ImportSession } from "../server/write.ts";
import { appCallsId, CALLING_APPS } from "./call-history/apps.ts";
import { readCallHistory } from "./call-history/read.ts";
import type { EmittedEvent, ImportedEvent } from "../events.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-app-calls-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const app = (platform: string) => CALLING_APPS.find((one) => one.platform === platform)!;

async function read(platform: string) {
  const folder = join(dir, "calls");
  await writeCallHistoryFixture(folder);
  const events: EmittedEvent[] = [];
  await readCallHistory({ sources: [folder], config: {}, mediaDir: join(dir, "media"), emit: async (event) => void events.push(event) }, app(platform));
  const of = <K extends EmittedEvent["kind"]>(kind: K) => events.filter((e): e is Extract<EmittedEvent, { kind: K }> => e.kind === kind);
  return { of, tallies: Object.fromEntries(of("tally").map((t) => [t.name, t.count])) };
}

describe("an app's calls from the phone's call history", () => {
  // D1 is as an iPhone's backup writes it, its app's Team ID before the bundle id (the owner's ask: every app's calls import).
  it("reads that app's calls alone, everyone on a group call, each marked a copy, its people named by the app only when the archive has none", async () => {
    const { of } = await read("discord");
    expect(of("call").map(({ id, with: other, alsoWith, durationSeconds, direction, answered, service, copy }) => ({ id, other, alsoWith, durationSeconds, direction, answered, service, copy }))).toEqual([
      { id: "D1", other: APP_HANDLES.adaDiscord, alsoWith: undefined, durationSeconds: 1500, direction: "incoming", answered: true, service: "voice", copy: true },
      // A server's voice channel: everyone on it, by video.
      { id: "D2", other: APP_HANDLES.adaDiscord, alsoWith: [APP_HANDLES.brunoDiscord], durationSeconds: 5400, direction: "outgoing", answered: true, service: "video", copy: true },
    ]);
    expect(of("account").map(({ key, displayName, nameSource, fallback }) => ({ key, displayName, nameSource, fallback }))).toEqual([
      { key: APP_HANDLES.adaDiscord, displayName: "Ada Sample", nameSource: "call", fallback: true },
      // The group call's name is the channel's, never a person's.
      { key: APP_HANDLES.brunoDiscord, displayName: APP_HANDLES.brunoDiscord, nameSource: "handle", fallback: true },
    ]);
    // The phone's calls say nothing of the app's chats.
    expect(of("coverage")).toEqual([]);
  });

  it("reads each app's own: Messenger's call, and none of Apple's", async () => {
    const { of } = await read("messenger");
    expect(of("call").map(({ id, with: other, answered, service }) => [id, other, answered, service])).toEqual([["M1", APP_HANDLES.brunoMessenger, false, "voice"]]);
    expect((await read("telegram")).of("call")).toEqual([]);
  });
});

describe("the phone's copy of an app's call, and the app's own record of it", () => {
  let db: Db;
  const T = Date.parse("2026-03-13T20:00:00+11:00");

  beforeEach(() => {
    db = openArchive(join(dir, "archive.sqlite"));
  });

  afterEach(() => db.close());

  function importAs(connector: string, events: ImportedEvent[], platform = "discord", into: Db = db) {
    return transaction(into, () => {
      const source = Number(
        into.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES (?, ?, 'export', 'test', 0, 'ok')").run(platform, connector).lastInsertRowid,
      );
      const session = new ImportSession(into, platform, source, "export");
      for (const event of events) session.apply(event);
      session.finish();
      return session.counts;
    });
  }

  /** Discord's own export: a direct chat with Ada and a call notice in it, which says when, not how long. */
  const notice = (at: number, fromAda = true): ImportedEvent[] => [
    { kind: "account", key: "me", keyKind: "id", displayName: "Riley Self", isSelf: true },
    { kind: "account", key: "ada", keyKind: "id", displayName: "Ada Sample" },
    { kind: "conversation", id: "dm-ada", type: "direct", members: ["me", "ada"] },
    { kind: "message", id: "notice-1", idKind: "platform", conversation: "dm-ada", sender: fromAda ? "ada" : "me", isFromSelf: !fromAda, sentAt: at, type: "call", text: "", raw: {} },
  ];
  /** The phone's copy of the same call: Ada called, and they talked 25 minutes. */
  const copy = (at: number, direction: "incoming" | "outgoing" = "incoming"): ImportedEvent[] => [
    { kind: "account", key: APP_HANDLES.adaDiscord, keyKind: "id", displayName: "Ada Sample", nameSource: "call", fallback: true },
    { kind: "call", id: "D1", with: APP_HANDLES.adaDiscord, at, durationSeconds: 1500, direction, answered: true, service: "voice", copy: true, raw: {} },
  ];
  const COPIES = appCallsId("discord");
  const notices = () => db.prepare("SELECT id, call_seconds FROM message WHERE type = 'call'").all() as Array<{ id: number; call_seconds: number | null }>;
  const calls = () => db.prepare("SELECT platform_call_id AS id, duration_seconds AS seconds FROM call").all();
  const aliases = () => db.prepare("SELECT platform_message_id AS id, message_id FROM message_alias").all();

  it("keeps a copy of a call the app's record already holds once: an alias of the record, giving it the length", () => {
    importAs("discord-package", notice(T));
    const counts = importAs(COPIES, copy(T + 40_000));
    expect(counts.calls).toEqual({ added: 0, updated: 1, unchanged: 0 });
    expect(counts.tallies).toMatchObject({ "calls the app's own records hold, kept once": 1 });
    expect(calls()).toEqual([]);
    const [record] = notices();
    expect(record.call_seconds).toBe(1500);
    expect(aliases()).toEqual([{ id: "D1", message_id: record.id }]);
    // Again: found by its alias at once, and nothing changes.
    expect(importAs(COPIES, copy(T + 40_000)).calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect(calls()).toEqual([]);
  });

  it("gives way to the app's record that comes after it: the record takes its length and the captain's note, and its rows go", () => {
    importAs(COPIES, copy(T + 40_000));
    expect(calls()).toEqual([{ id: "D1", seconds: 1500 }]);
    db.prepare("INSERT INTO call_note (platform, platform_call_id, note, set_at) VALUES ('discord', 'D1', 'made-up words about the call', 0)").run();
    const counts = importAs("discord-package", notice(T));
    expect(counts.tallies).toMatchObject({ "calls the phone's call history kept first, now kept as the app's own record": 1 });
    expect(calls()).toEqual([]);
    const [record] = notices();
    expect(record.call_seconds).toBe(1500);
    expect(aliases()).toEqual([{ id: "D1", message_id: record.id }]);
    expect(db.prepare("SELECT message_id, platform, platform_call_id, note FROM call_note").all()).toEqual([
      { message_id: record.id, platform: null, platform_call_id: null, note: "made-up words about the call" },
    ]);
    // The copy again finds the record by its alias.
    expect(importAs(COPIES, copy(T + 40_000)).calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
  });

  /** The desktop cache's notice of a call Ada started (server/chatCalls.ts), and the package's owner it needs. */
  const owner: ImportedEvent[] = [{ kind: "account", key: "1", keyKind: "id", displayName: "Riley Self", isSelf: true }];
  const cached: ImportedEvent[] = [{ kind: "chat-call", id: "notice-2", conversation: "dm-ada", initiator: "2", participants: ["1", "2"], at: T, chatType: "direct" }];

  it("keeps a call someone else started, from the desktop cache, in no chat: it takes its copy's place, and the copy again finds it", () => {
    importAs("discord-package", owner);
    importAs(COPIES, copy(T + 40_000));
    db.prepare("INSERT INTO call_note (platform, platform_call_id, note, set_at) VALUES ('discord', 'D1', 'made-up words about the call', 0)").run();
    const counts = importAs("discord-call-cache", cached);
    expect(counts.tallies).toMatchObject({ "calls the phone's call history kept first, now kept as the app's own record": 1 });
    expect(notices()).toEqual([]);
    expect(calls()).toEqual([{ id: "notice-2", seconds: 1500 }]);
    expect(db.prepare("SELECT message_id, platform, platform_call_id FROM call_note").all()).toEqual([{ message_id: null, platform: "discord", platform_call_id: "notice-2" }]);
    expect(importAs(COPIES, copy(T + 40_000)).calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect(calls()).toEqual([{ id: "notice-2", seconds: 1500 }]);
  });

  it("lets a copy kept beside a notice of his the package could not tell was a call give way once a later import says it was one: one call", () => {
    /** The package's notice of a call he started, which it reads as neither text nor attachment. */
    const unknown: ImportedEvent[] = [
      { kind: "account", key: "1", keyKind: "id", displayName: "Riley Self", isSelf: true },
      { kind: "account", key: "2", keyKind: "id", displayName: "Ada Sample" },
      { kind: "conversation", id: "dm-ada", type: "direct", members: ["1", "2"] },
      { kind: "message", id: "notice-3", idKind: "platform", conversation: "dm-ada", sender: "1", isFromSelf: true, sentAt: T, type: "other", text: "", raw: {} },
    ];
    const saidACall: Record<string, ImportedEvent[]> = {
      "discord-call-cache": [{ kind: "chat-call", id: "notice-3", conversation: "dm-ada", initiator: "1", participants: ["1", "2"], at: T, chatType: "direct" }],
      "discord-package": unknown.map((event) => (event.kind === "message" ? { ...event, type: "call" as const } : event)),
    };
    for (const [connector, events] of Object.entries(saidACall)) {
      db.close();
      db = openArchive(join(dir, `${connector}.sqlite`));
      importAs("discord-package", unknown);
      importAs(COPIES, copy(T + 40_000, "outgoing"));
      expect(calls(), connector).toEqual([{ id: "D1", seconds: 1500 }]);
      const counts = importAs(connector, events);
      expect(counts.tallies, connector).toMatchObject({ "calls the phone's call history kept first, now kept as the app's own record": 1 });
      const [record] = notices();
      expect(notices(), connector).toEqual([{ id: record!.id, call_seconds: 1500 }]);
      expect(db.prepare("SELECT count(*) AS n FROM call WHERE platform_call_id = 'D1'").get(), connector).toEqual({ n: 0 });
      expect(aliases(), connector).toEqual([{ id: "D1", message_id: record!.id }]);
      // The copy again finds the record by its alias.
      expect(importAs(COPIES, copy(T + 40_000, "outgoing")).calls, connector).toEqual({ added: 0, updated: 0, unchanged: 1 });
    }
  });

  it("keeps apart a copy that went the other way, or began further off than two minutes", () => {
    importAs("discord-package", notice(T));
    importAs(COPIES, copy(T + 40_000, "outgoing"));
    expect(calls()).toEqual([{ id: "D1", seconds: 1500 }]);
    expect(notices()[0].call_seconds).toBeNull();
    db.prepare("DELETE FROM call").run();
    importAs(COPIES, copy(T + 3 * 60_000));
    expect(calls()).toEqual([{ id: "D1", seconds: 1500 }]);
    expect(aliases()).toEqual([]);
  });

  it("never takes a copy for another copy: a copy kept first is not adopted by a later copy of another app's connector", () => {
    importAs(COPIES, copy(T));
    importAs(COPIES, [{ ...copy(T)[1], id: "D9" } as ImportedEvent]);
    expect(calls()).toEqual([{ id: "D1", seconds: 1500 }, { id: "D9", seconds: 1500 }]);
  });

  /** Bruno's call, the phone's copy: he called a moment after Ada did. */
  const brunosCopy = (at: number): ImportedEvent[] => [
    { kind: "account", key: APP_HANDLES.brunoDiscord, keyKind: "id", displayName: "Bruno Placeholder", nameSource: "call", fallback: true },
    { kind: "call", id: "D5", with: APP_HANDLES.brunoDiscord, at, durationSeconds: 300, direction: "incoming", answered: true, service: "voice", copy: true, raw: {} },
  ];

  it("never takes one person's call for another's that began close to it, the same way, whichever came first", () => {
    importAs("discord-package", notice(T));
    importAs(COPIES, brunosCopy(T + 30_000));
    expect(calls()).toEqual([{ id: "D5", seconds: 300 }]);
    expect(notices()[0].call_seconds).toBeNull();
    expect(aliases()).toEqual([]);

    db.prepare("DELETE FROM message").run();
    const counts = importAs("discord-package", notice(T));
    expect(counts.tallies["calls the phone's call history kept first, now kept as the app's own record"]).toBeUndefined();
    expect(calls()).toEqual([{ id: "D5", seconds: 300 }]);
    expect(notices()[0].call_seconds).toBeNull();
  });

  it("takes the copy of a call with the record's own people over a nearer one with someone else", () => {
    importAs(COPIES, brunosCopy(T + 10_000));
    importAs(COPIES, copy(T + 60_000));
    importAs("discord-package", notice(T));
    expect(calls()).toEqual([{ id: "D5", seconds: 300 }]);
    expect(aliases()).toEqual([{ id: "D1", message_id: notices()[0].id }]);
    expect(notices()[0].call_seconds).toBe(1500);
  });

  it("keeps a voice session from Discord's log that is a call already here once, giving the call his time on it; a server channel's is a call of its own; again changes nothing", () => {
    importAs("discord-package", notice(T));
    const sessions: ImportedEvent[] = [
      { kind: "voice-session", id: "dm-ada:1", connection: "dm-ada", channel: "dm-ada", chatType: "direct", at: T + 15_000, endedAt: T + 25 * 60_000 },
      { kind: "voice-session", id: "server:1", connection: "server", channel: "server-channel", chatType: "server", at: T + 40 * 60_000, endedAt: T + 60 * 60_000 },
    ];
    const counts = importAs("discord-desktop-log", sessions);
    expect(counts.calls).toEqual({ added: 1, updated: 1, unchanged: 0 });
    expect(counts.tallies).toMatchObject({ "voice sessions that are a call already here": 1 });
    expect(notices().map((record) => record.call_seconds)).toEqual([1485]);
    const joined = () => callRows(db).filter((row) => row.facts.way === "joined").map((row) => [row.at, row.facts.seconds, row.people]);
    expect(joined()).toEqual([[T + 40 * 60_000, 1200, []]]);
    expect(importAs("discord-desktop-log", sessions).calls).toEqual({ added: 0, updated: 0, unchanged: 2 });
    // The package again (which says no length) leaves the call his time on it.
    importAs("discord-package", notice(T));
    expect(notices().map((record) => record.call_seconds)).toEqual([1485]);
    expect(joined()).toHaveLength(1);
    // A later package with a nearer notice in the chat: the session is that call, which takes his time from the first.
    const nearer = notice(T + 10_000).map((event) => (event.kind === "message" ? { ...event, id: "notice-2" } : event));
    importAs("discord-package", nearer);
    expect(notices().map((record) => record.call_seconds)).toEqual([null, 1485]);
  });

  describe("a WhatsApp three-way call in no group: the phone's copy, and WhatsApp's own call", () => {
    const COPY_IDS = { ada: "+61491570006", bruno: "+61491570110" };
    const JIDS = { ada: "61491570006@s.whatsapp.net", bruno: "61491570110@s.whatsapp.net" };
    const whatsappCopy: ImportedEvent[] = [
      { kind: "account", key: COPY_IDS.ada, keyKind: "id", displayName: "Ada Sample", nameSource: "call", handle: COPY_IDS.ada, fallback: true },
      { kind: "account", key: COPY_IDS.bruno, keyKind: "id", displayName: "Bruno Placeholder", nameSource: "call", handle: COPY_IDS.bruno, fallback: true },
      { kind: "call", id: "W1", with: COPY_IDS.ada, alsoWith: [COPY_IDS.bruno], at: T, durationSeconds: 600, direction: "outgoing", answered: true, service: "voice", copy: true, raw: {} },
    ];
    const whatsappsOwn = (people: Array<keyof typeof JIDS> = ["ada", "bruno"]): ImportedEvent[] => [
      { kind: "account", key: "me", keyKind: "id", displayName: "Riley Self", isSelf: true },
      { kind: "account", key: JIDS.ada, keyKind: "id", displayName: "Ada Sample", handle: COPY_IDS.ada },
      { kind: "account", key: JIDS.bruno, keyKind: "id", displayName: "Bruno Placeholder", handle: COPY_IDS.bruno },
      { kind: "call", id: "call-1", with: JIDS[people[0]], ...(people.length > 1 ? { alsoWith: people.slice(1).map((one) => JIDS[one]) } : {}), at: T + 5_000, durationSeconds: 600, direction: "outgoing", answered: true, service: "voice", raw: {} },
    ];
    const whatsappCalls = () => db.prepare("SELECT DISTINCT platform_call_id AS id FROM call WHERE platform = 'whatsapp'").all().map((row) => (row as { id: string }).id);

    it("counts it once when the copy came first: WhatsApp's call takes its place, and the copy again finds it", () => {
      importAs(appCallsId("whatsapp"), whatsappCopy, "whatsapp");
      const counts = importAs("whatsapp-db", whatsappsOwn(), "whatsapp");
      expect(counts.tallies).toMatchObject({ "calls the phone's call history kept first, now kept as the app's own record": 1 });
      expect(whatsappCalls()).toEqual(["call-1"]);
      expect(importAs(appCallsId("whatsapp"), whatsappCopy, "whatsapp").calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
      expect(whatsappCalls()).toEqual(["call-1"]);
      new People(db).runRules();
      const seconds = db
        .prepare(`SELECT p.name, sum(c.duration_seconds) AS seconds FROM (${PERSON_CALLS}) c JOIN person p ON p.id = c.person_id GROUP BY p.id ORDER BY p.name`)
        .all();
      expect(seconds).toEqual([{ name: "Ada Sample", seconds: 600 }, { name: "Bruno Placeholder", seconds: 600 }]);
    });

    it("lets WhatsApp's one call answer one copy: a second copy of a call with them a minute later is a call of its own", () => {
      const again: ImportedEvent = { ...whatsappCopy[2], id: "W2", at: T + 60_000, durationSeconds: 120 } as ImportedEvent;
      importAs(appCallsId("whatsapp"), whatsappCopy, "whatsapp");
      importAs("whatsapp-db", whatsappsOwn(), "whatsapp");
      importAs(appCallsId("whatsapp"), [...whatsappCopy, again], "whatsapp");
      expect(whatsappCalls().sort()).toEqual(["W2", "call-1"]);
      expect(importAs(appCallsId("whatsapp"), [...whatsappCopy, again], "whatsapp").calls).toEqual({ added: 0, updated: 0, unchanged: 2 });
      expect(whatsappCalls().sort()).toEqual(["W2", "call-1"]);
    });

    /** WhatsApp's own call in no chat with `people`, at `at`, as long as `seconds` when it says. */
    const ownCall = (id: string, at: number, seconds?: number): ImportedEvent => ({
      kind: "call", id, with: JIDS.ada, alsoWith: [JIDS.bruno], at, ...(seconds === undefined ? {} : { durationSeconds: seconds }), direction: "outgoing", answered: true, service: "voice", raw: {},
    });
    const callSeconds = (id: string) => (db.prepare("SELECT DISTINCT duration_seconds AS seconds FROM call WHERE platform_call_id = ?").get(id) as { seconds: number | null }).seconds;

    it("pairs each copy with the nearest record with its people, a call in no chat or a call message alike, and keeps it so", () => {
      importAs("whatsapp-db", [
        ...whatsappsOwn().slice(0, 3),
        ownCall("call-1", T),
        { kind: "conversation", id: "dm-ada", type: "direct", members: ["me", JIDS.ada] },
        { kind: "message", id: "call-message-1", idKind: "platform", conversation: "dm-ada", sender: "me", isFromSelf: true, sentAt: T + 90_000, type: "call", text: "", raw: {} },
      ], "whatsapp");
      const copies: ImportedEvent[] = [
        ...whatsappCopy,
        { kind: "call", id: "W2", with: COPY_IDS.ada, at: T + 90_000, durationSeconds: 120, direction: "outgoing", answered: true, service: "voice", copy: true, raw: {} },
      ];
      expect(importAs(appCallsId("whatsapp"), copies, "whatsapp").calls).toEqual({ added: 0, updated: 2, unchanged: 0 });
      expect(whatsappCalls()).toEqual(["call-1"]);
      expect(callSeconds("call-1")).toBe(600);
      expect(db.prepare("SELECT call_seconds FROM message WHERE platform_message_id = 'call-message-1'").get()).toEqual({ call_seconds: 120 });
      expect(aliases()).toEqual([{ id: "W2", message_id: (db.prepare("SELECT id FROM message WHERE platform_message_id = 'call-message-1'").get() as { id: number }).id }]);
      expect(importAs(appCallsId("whatsapp"), copies, "whatsapp").calls).toEqual({ added: 0, updated: 0, unchanged: 2 });
    });

    it("pairs a copy in a dry run as the archive has it, though a nearer call came after", () => {
      importAs("whatsapp-db", [...whatsappsOwn().slice(0, 3), ownCall("call-1", T, 600)], "whatsapp");
      importAs(appCallsId("whatsapp"), [whatsappCopy[0], whatsappCopy[1], { ...whatsappCopy[2], at: T + 60_000 } as ImportedEvent], "whatsapp");
      importAs("whatsapp-db", [...whatsappsOwn().slice(0, 3), ownCall("call-2", T + 90_000)], "whatsapp");
      const again = [whatsappCopy[0], whatsappCopy[1], { ...whatsappCopy[2], at: T + 60_000 } as ImportedEvent];
      const rehearsal = dryRunCopy(join(dir, "archive.sqlite"), dir, "whatsapp");
      try {
        expect(importAs(appCallsId("whatsapp"), again, "whatsapp", rehearsal).calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
      } finally {
        rehearsal.close();
      }
      expect(importAs(appCallsId("whatsapp"), again, "whatsapp").calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
      expect(callSeconds("call-2")).toBeNull();
    });

    it("keeps apart WhatsApp's call with someone else that began close to the copy", () => {
      importAs(appCallsId("whatsapp"), [whatsappCopy[0], { ...whatsappCopy[2], alsoWith: undefined } as ImportedEvent], "whatsapp");
      importAs("whatsapp-db", whatsappsOwn(["bruno"]), "whatsapp");
      expect(whatsappCalls().sort()).toEqual(["W1", "call-1"]);
    });
  });
});
