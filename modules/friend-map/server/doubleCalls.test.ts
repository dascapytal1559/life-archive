// An Apple call the Mac's call history and an iPhone backup keep under different ids is one call in the archive; two
// real calls close together, and a pair the records disagree on, stay two; stored pairs are listed, merged and put
// back (the owner's ask, December 2026). Made-up calls with the shapes the owner's had.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, transaction } from "life-archive/sdk/server.ts";
import type { CallEvent, ImportedEvent } from "../events.ts";
import { openTestArchive, type TestArchive } from "../testing/archive.ts";
import { openArchive } from "./db.ts";
import { type CallPair, findDoubleCalls, mergeDoubleCalls } from "./doubleCalls.ts";
import { dryRunCopy } from "./dryRun.ts";
import { ImportSession } from "./write.ts";

const ADA = "+61491570006";
const BRUNO = "+61491570156";
const T = Date.parse("2026-11-08T18:30:00+11:00");

let dir: string;
let db: Db;
const file = () => join(dir, "modules", "friend-map", "archive.sqlite");

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-double-calls-"));
  db = openArchive(file());
});

afterEach(async () => {
  if (db.isOpen) db.close();
  await rm(dir, { recursive: true, force: true });
});

/** A call as the connector reads it from a record whose ZDURATION is `measured`: an answered incoming one unless said. */
function call(id: string, at: number, measured: number, said: Partial<CallEvent> = {}): CallEvent {
  return {
    kind: "call", id, with: ADA, at, durationSeconds: Math.round(measured), direction: "incoming", answered: true, service: "facetime-audio",
    raw: { ZUNIQUE_ID: id, ZDURATION: measured }, ...said,
  };
}

function importCalls(calls: CallEvent[], into: Db = db) {
  return transaction(into, () => {
    const source = Number(into.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('phone', 'call-history', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
    const session = new ImportSession(into, "phone", source, "export");
    const accounts = [ADA, BRUNO].map((key): ImportedEvent => ({ kind: "account", key, keyKind: "id", displayName: key, handle: key }));
    for (const event of [...accounts, ...calls]) session.apply(event);
    return session.counts;
  });
}

const stored = () => db.prepare("SELECT platform_call_id AS id, duration_seconds AS seconds FROM call ORDER BY id").all();

describe("importing the Mac's calls and an iPhone's", () => {
  // Answered on the phone, so the Mac's record says no length.
  const mac = call("MAC-1", T, 0);
  const phone = call("PHONE-1", T + 420, 8040.71204);

  it.each([["the Mac's first", [mac, phone]], ["the iPhone's first", [phone, mac]]])("keeps one call with its length, %s, and importing both again changes nothing", (_, [first, second]) => {
    importCalls([first]);
    expect(importCalls([second]).calls.added).toBe(0);
    expect(stored()).toEqual([{ id: first.id, seconds: 8041 }]);
    expect(importCalls([mac]).calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect(importCalls([phone]).calls).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect(stored()).toEqual([{ id: first.id, seconds: 8041 }]);
  });

  it("keeps one call whose two records are dated over a minute apart with the same exact length, and a dry run counts it so", () => {
    importCalls([call("MAC-2", T, 312.41822)]);
    const later = call("PHONE-2", T + 75_000, 312.41822);
    const copy = dryRunCopy(file(), dir, "phone");
    expect(importCalls([later], copy).calls.added).toBe(0);
    copy.close();
    expect(importCalls([later]).calls.added).toBe(0);
    expect(stored()).toEqual([{ id: "MAC-2", seconds: 312 }]);
  });

  it.each<[string, CallEvent, CallEvent]>([
    ["two redials 3 seconds apart", call("A", T, 0, { direction: "outgoing", answered: false }), call("B", T + 3_000, 0, { direction: "outgoing", answered: false })],
    ["each rang the other at the same moment", call("A", T, 0, { answered: false }), call("B", T + 8, 0, { direction: "outgoing", answered: false })],
    ["two lengths at the same moment", call("A", T, 40.25), call("B", T + 300, 200.5)],
    ["missed and answered at the same moment", call("A", T, 0, { answered: false }), call("B", T + 300, 0)],
    ["a phone call and a FaceTime call at the same moment", call("A", T, 40.25), call("B", T + 300, 40.25, { service: "phone" })],
    ["two people at the same moment", call("A", T, 0), call("B", T + 300, 0, { with: BRUNO })],
    ["a minute each, only to the second, a minute apart", call("A", T, 60), call("B", T + 75_000, 60)],
  ])("keeps two calls: %s", (_, a, b) => {
    importCalls([a]);
    expect(importCalls([b]).calls.added).toBe(1);
    expect(stored().map((row) => row.id)).toEqual(["A", "B"]);
  });
});

describe("the pairs already stored", () => {
  let archive: TestArchive;

  beforeEach(async () => {
    db.close();
    archive = await openTestArchive(dir);
    db = archive.db;
  });

  afterEach(() => archive.close());

  const TABLES = ["call", "call_copy", "call_note", "call_answered"];
  const rows = () => Object.fromEntries(TABLES.map((table) => [table, db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all() as Array<Record<string, unknown>>]));
  /** Stores `event` as an import before December 2026 did: a call of its own, whatever is there. */
  const storeBeside = (event: CallEvent) => {
    db.prepare(
      `INSERT INTO call (platform, platform_call_id, import_person_id, at, duration_seconds, direction, answered, service, first_source_id, last_source_id, raw_json)
       SELECT 'phone', ?, id, ?, ?, ?, ?, ?, (SELECT max(id) FROM source), (SELECT max(id) FROM source), ? FROM import_person WHERE platform = 'phone' AND key = ?`,
    ).run(event.id, event.at, event.durationSeconds!, event.direction, event.answered ? 1 : 0, event.service, JSON.stringify(event.raw), event.with);
  };
  const note = (callId: string, words: string) => db.prepare("INSERT INTO call_note (platform, platform_call_id, note, set_at) VALUES ('phone', ?, ?, 0)").run(callId, words);
  const ids = (pairs: CallPair[]) => pairs.map(({ kept, other }) => [kept.callId, other.callId]);

  it("are found, merged as one changeset with the captain's note and the length, the doubtful ones left, and undo puts every row back", () => {
    importCalls([call("MAC-1", T, 0), call("MAC-2", T + 3_600_000, 250.75), call("MAC-3", T + 7_200_000, 60.5)]);
    storeBeside(call("PHONE-1", T + 420, 8040.71204));
    note("PHONE-1", "made-up words about the move");
    // The other way at the same moment.
    storeBeside(call("PHONE-2", T + 3_600_008, 0, { direction: "outgoing", answered: false }));
    // One call, but with a note of his on each: merging would lose one.
    storeBeside(call("PHONE-3", T + 7_200_100, 60.5));
    note("MAC-3", "made-up words");
    note("PHONE-3", "other made-up words");
    archive.runRules();
    const before = rows();

    const found = findDoubleCalls(db);
    expect(ids(found.same)).toEqual([["MAC-1", "PHONE-1"]]);
    expect(ids(found.doubtful)).toEqual([["MAC-2", "PHONE-2"], ["MAC-3", "PHONE-3"]]);

    const { changeset } = archive.changes.record({ surface: "cli", action: "double-calls" }, () => mergeDoubleCalls(db, found.same));
    const after = rows();
    expect(after.call!.map((row) => [row.platform_call_id, row.duration_seconds])).toEqual([["MAC-1", 8041], ["MAC-2", 251], ["MAC-3", 61], ["PHONE-2", 0], ["PHONE-3", 61]]);
    expect(after.call_note!.map((row) => [row.platform_call_id, row.note])).toEqual([["MAC-1", "made-up words about the move"], ["MAC-3", "made-up words"], ["PHONE-3", "other made-up words"]]);
    expect(archive.changes.show(changeset!).people.map((person) => person.changes.map((line) => [line.what, line.before, line.after]))).toEqual([[
      ["call length, 8 Nov 2026, 6:30 pm", "", "2 h 14 min"], ["call, 8 Nov 2026, 6:30 pm", "kept twice", "once"],
    ]]);
    // The Events calendar shows the call once, with its length.
    expect(archive.calendar.drift()).toEqual([]);

    // Both ids are the call's now: importing either history again adds nothing and takes no length away.
    expect(importCalls([call("MAC-1", T, 0), call("PHONE-1", T + 420, 8040.71204)]).calls).toEqual({ added: 0, updated: 0, unchanged: 2 });

    archive.changes.undo(changeset!, { surface: "cli" });
    expect(rows()).toEqual(before);
    expect(archive.calendar.drift()).toEqual([]);
  });
});
