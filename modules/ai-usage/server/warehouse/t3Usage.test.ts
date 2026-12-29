// T3's usage records filed in the archive, on made-up records: a line read, the window each night takes (a record open
// too long no longer holding it), the window's records filed call by call (so a second night changes nothing), a call
// T3 names by its id one row wherever it moves, a record T3 no longer has kept as filed, the records that may be one
// call filed twice, and the
// export read from a stand-in for T3's command, with its failures, a hung one stopped; and the limits log's readings
// kept once each, a line still being written left for the next night.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it as effectIt } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "life-archive/sdk/server.ts";
import { openAiUsage } from "../db.ts";
import { fileLimits, limitsFolder, readLimitLine } from "./t3Limits.ts";
import { t3Pass, t3PassLines } from "./t3Pass.ts";
import { fileWorkSettings, memberHidden, readWork, readWorkSettings, settingsFile, workSettings, type T3WorkSettings } from "./t3Work.ts";
import { annotations, annotationsFile, fileAnnotations, readAnnotations } from "./t3Annotations.ts";
import { exportUsage, fileUsage, FIRST_DAY, importUsage, possibleDoubles, possibleDoublesLine, readUsageLine, t3Command, T3UsageError, usageImportedAt, usageWindow, type T3Command, type T3UsageRecord } from "./t3Usage.ts";

const root = mkdtempSync(join(tmpdir(), "t3-usage-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A made-up record at `iso`, as the export writes it. */
const line = (iso: string, extra: Partial<Record<string, unknown>> = {}) =>
  JSON.stringify({
    at: iso, provider: "claude", model: "claude-opus-5-5", sessionId: "made-up-session",
    tokens: { input: 3, cacheRead: 1000, cacheWrite: 50, output: 20 }, costUsd: 0.01,
    origin: { device: "phone", started: "orchestrated", via: "agent", basis: "stamp", reason: "inherited" }, final: true, ...extra,
  });
const record = (iso: string, extra: Partial<Record<string, unknown>> = {}) => readUsageLine(line(iso, extra)) as T3UsageRecord;

let db: Db;
beforeEach(() => {
  db = openAiUsage(":memory:");
});

describe("a line of T3's export", () => {
  it("is read as a record, the uncached input and the label whole", () => {
    expect(record("2026-11-10T09:14:02.511Z")).toEqual({
      at: Date.parse("2026-11-10T09:14:02.511Z"), provider: "claude", model: "claude-opus-5-5", session: "made-up-session", callId: null,
      input: 3, cacheRead: 1000, cacheWrite: 50, output: 20, costUsd: 0.01,
      origin: { device: "phone", started: "orchestrated", via: "agent", basis: "stamp", reason: "inherited" }, final: true, work: null, member: null,
    });
  });

  it("keeps no price or label as none, and says why a line is no record", () => {
    expect(record("2026-11-10T09:00:00Z", { costUsd: null, origin: null, final: false })).toMatchObject({ costUsd: null, origin: null, final: false });
    expect(readUsageLine("{")).toBe("not JSON");
    expect(readUsageLine(line("yesterday"))).toBe("no time");
    expect(readUsageLine(line("2026-11-10T09:00:00Z", { sessionId: "" }))).toBe("no session");
    expect(readUsageLine(line("2026-11-10T09:00:00Z", { tokens: { input: 1 } }))).toBe("tokens missing");
  });

  it("keeps T3's id for the call, none when the line has none", () => {
    expect(record("2026-11-10T09:00:00Z", { callId: "msg_made_up:req_made_up" }).callId).toBe("msg_made_up:req_made_up");
    expect(record("2026-11-10T09:00:00Z", { callId: null }).callId).toBeNull();
    expect(record("2026-11-10T09:00:00Z", { callId: "" }).callId).toBeNull();
  });

  it("keeps the kind of work T3 counts the call to, and files it with the call", () => {
    expect(record("2026-11-10T09:00:00Z", { group: "Tooling" }).work).toBe("Tooling");
    expect(record("2026-11-10T09:00:00Z", { group: null }).work).toBeNull();
    expect(record("2026-11-10T09:00:00Z", { group: "" }).work).toBeNull();
    fileUsage(db, [record("2026-11-10T09:00:00Z", { group: "Tooling", sessionId: "A" }), record("2026-11-10T10:00:00Z", { sessionId: "B" })], { since: "2026-11-10", until: "2026-11-10" });
    expect(db.prepare("SELECT session, work FROM llm_t3_usage ORDER BY session").all()).toEqual([{ session: "A", work: "Tooling" }, { session: "B", work: null }]);
  });

  it("keeps the member T3 placed the call in, its name as the latest export gives it; a T3 that names none gives none", () => {
    const member = (extra: Partial<Record<string, unknown>>) => record("2026-11-10T09:00:00Z", { group: "Tooling", ...extra }).member;
    expect(member({ member: { key: "project-lantern", name: "Lantern" } })).toEqual({ key: "project-lantern", name: "Lantern" });
    // T3 says whether it shows from its settings (t3Work.ts), so the record's own word is not kept.
    expect(member({ member: { key: "folder:~/work/scripts", name: "scripts", hidden: true } })).toEqual({ key: "folder:~/work/scripts", name: "scripts" });
    expect(member({})).toBeNull();
    expect(member({ member: null })).toBeNull();
    expect(member({ member: { key: "", name: "Lantern" } })).toBeNull();
    expect(member({ member: "project-lantern" })).toBeNull();
    expect(record("2026-11-10T09:00:00Z", { group: null, member: { key: "project-lantern", name: "Lantern" } }).member).toBeNull();
    const window = { since: "2026-11-10", until: "2026-11-10" };
    const named = (name: string) => [
      record("2026-11-10T09:00:00Z", { group: "Tooling", sessionId: "A", member: { key: "project-lantern", name } }),
      record("2026-11-10T10:00:00Z", { group: "Tooling", sessionId: "B" }),
    ];
    fileUsage(db, named("Lantern"), window);
    fileUsage(db, named("Lantern app"), window);
    expect(db.prepare("SELECT session, work, member FROM llm_t3_usage ORDER BY session").all()).toEqual([
      { session: "A", work: "Tooling", member: "project-lantern" },
      { session: "B", work: "Tooling", member: null },
    ]);
    expect(db.prepare("SELECT work, key, name FROM llm_t3_member").all()).toEqual([{ work: "Tooling", key: "project-lantern", name: "Lantern app" }]);
  });
});

describe("filing the usage", () => {
  // Melbourne, the tests' zone: 13:00 UTC on the 9th is midnight starting the 10th.
  const window = { since: "2026-11-10", until: "2026-11-11" };

  it("takes everything the first night, then from the first day not final since T3 began closing days", () => {
    expect(usageWindow(db, "2026-11-17")).toEqual({ since: FIRST_DAY, until: "2026-11-17" });
    fileUsage(db, [
      record("2026-10-01T01:00:00Z", { final: false }), // before T3 closed any day: never final
      record("2026-11-12T01:00:00Z"),
      record("2026-11-13T01:00:00Z"),
      record("2026-11-13T05:00:00Z", { final: false }),
      record("2026-11-14T01:00:00Z", { final: false }),
    ], { since: FIRST_DAY, until: "2026-11-14" });
    expect(usageWindow(db, "2026-11-17")).toEqual({ since: "2026-11-13", until: "2026-11-17" });
  });

  it("from the last day filed when every record is final", () => {
    fileUsage(db, [record("2026-11-12T01:00:00Z")], { since: FIRST_DAY, until: "2026-11-12" });
    expect(usageWindow(db, "2026-11-17")).toEqual({ since: "2026-11-12", until: "2026-11-17" });
  });

  it("from a day still open behind a later closed one", () => {
    fileUsage(db, [
      record("2026-11-12T01:00:00Z"),
      record("2026-11-13T01:00:00Z", { final: false }),
      record("2026-11-14T01:00:00Z"),
    ], { since: FIRST_DAY, until: "2026-11-14" });
    expect(usageWindow(db, "2026-11-17")).toEqual({ since: "2026-11-13", until: "2026-11-17" });
  });

  it("from the last day filed while T3 has closed no day, not the whole history again", () => {
    fileUsage(db, [record("2026-10-01T01:00:00Z", { final: false }), record("2026-11-14T01:00:00Z", { final: false })], { since: FIRST_DAY, until: "2026-11-14" });
    expect(usageWindow(db, "2026-11-17")).toEqual({ since: "2026-11-14", until: "2026-11-17" });
  });

  const rows = () => db.prepare("SELECT day, final FROM llm_t3_usage ORDER BY at").all();

  it("files the export call by call: again changes nothing, the days around are kept", () => {
    const night = [record("2026-11-09T14:00:00Z"), record("2026-11-10T20:00:00Z", { final: false })];
    fileUsage(db, [record("2026-11-08T01:00:00Z")], { since: "2026-11-08", until: "2026-11-08" });
    expect(fileUsage(db, night, window, { now: 1 })).toMatchObject({ replaced: 0, added: 2, final: 1, kept: [], outside: 0 });
    expect(fileUsage(db, night, window, { now: 2 })).toMatchObject({ replaced: 2, added: 2, kept: [] });
    const closed = [night[0]!, record("2026-11-10T20:00:00Z"), record("2026-11-10T21:00:00Z"), record("2026-11-12T01:00:00Z")];
    expect(fileUsage(db, closed, window, { now: 3 })).toMatchObject({ replaced: 2, added: 3, final: 3, kept: [], outside: 1 });
    expect(rows()).toEqual([{ day: "2026-11-08", final: 1 }, { day: "2026-11-10", final: 1 }, { day: "2026-11-11", final: 1 }, { day: "2026-11-11", final: 1 }]);
    expect(usageImportedAt(db)).toBe(3);
  });

  it("never drops a filed record, closed or open, the export no longer has", () => {
    fileUsage(db, [
      record("2026-11-09T14:00:00Z"), record("2026-11-09T15:00:00Z"),
      record("2026-11-10T20:00:00Z", { final: false }), record("2026-11-10T21:00:00Z", { final: false }),
    ], window);
    const pruned = fileUsage(db, [record("2026-11-09T14:00:00Z")], window);
    expect(pruned).toMatchObject({ replaced: 1, added: 1, kept: ["2026-11-10", "2026-11-11"], closed: [] });
    expect(rows()).toEqual([{ day: "2026-11-10", final: 1 }, { day: "2026-11-10", final: 1 }, { day: "2026-11-11", final: 0 }, { day: "2026-11-11", final: 0 }]);
  });

  it("an open day kept with fewer records, then closed by T3, does not hold the window open", () => {
    fileUsage(db, [
      record("2026-11-11T01:00:00Z"),
      record("2026-11-12T01:00:00Z", { final: false }), record("2026-11-12T02:00:00Z", { final: false }), record("2026-11-12T03:00:00Z", { final: false }),
      record("2026-11-13T01:00:00Z", { final: false }), record("2026-11-13T02:00:00Z", { final: false }),
    ], { since: FIRST_DAY, until: "2026-11-13" });
    expect(usageWindow(db, "2026-11-15")).toEqual({ since: "2026-11-12", until: "2026-11-15" });
    // T3 closes the 12th and the 14th with fewer of the 12th's records, none of the 13th's (their sessions deleted).
    const night = fileUsage(db, [record("2026-11-12T01:00:00Z"), record("2026-11-12T02:00:00Z"), record("2026-11-14T01:00:00Z")], usageWindow(db, "2026-11-15"));
    expect(night).toMatchObject({ kept: ["2026-11-12", "2026-11-13"], closed: ["2026-11-12", "2026-11-13"] });
    const byDay = db.prepare("SELECT day, count(*) AS n, min(final) AS final FROM llm_t3_usage GROUP BY day ORDER BY day").all();
    expect(byDay).toEqual([
      { day: "2026-11-11", n: 1, final: 1 },
      { day: "2026-11-12", n: 3, final: 1 },
      { day: "2026-11-13", n: 2, final: 1 },
      { day: "2026-11-14", n: 1, final: 1 },
    ]);
    expect(usageWindow(db, "2026-11-16")).toEqual({ since: "2026-11-14", until: "2026-11-16" });
  });

  it("leaves a kept day open while T3 still has one of its records open, or has closed no day after it", () => {
    fileUsage(db, [
      record("2026-11-11T01:00:00Z"),
      record("2026-11-12T01:00:00Z", { final: false }), record("2026-11-12T02:00:00Z", { final: false }),
      record("2026-11-13T01:00:00Z", { final: false }), record("2026-11-13T02:00:00Z", { final: false }),
    ], { since: FIRST_DAY, until: "2026-11-13" });
    fileUsage(db, [record("2026-11-12T01:00:00Z", { final: false })], usageWindow(db, "2026-11-14"));
    expect(usageWindow(db, "2026-11-14")).toEqual({ since: "2026-11-12", until: "2026-11-14" });
    fileUsage(db, [record("2026-11-12T01:00:00Z")], usageWindow(db, "2026-11-14"));
    expect(usageWindow(db, "2026-11-14")).toEqual({ since: "2026-11-13", until: "2026-11-14" });
  });

  describe("call by call", () => {
    const D = "2026-11-12";
    const of = (session: string, hour: number, extra: Partial<Record<string, unknown>> = {}) =>
      record(`2026-11-12T0${hour}:00:00Z`, { sessionId: session, ...extra });
    const calls = () =>
      db.prepare("SELECT u.session, u.final, o.device FROM llm_t3_usage u LEFT JOIN llm_t3_origin o ON o.id = u.origin WHERE u.day = ? ORDER BY u.session, u.at").all(D);
    const sessionsOf = () => Object.fromEntries((db.prepare("SELECT session, count(*) AS n FROM llm_t3_usage WHERE day = ? GROUP BY session").all(D) as Array<{ session: string; n: number }>).map((r) => [r.session, r.n]));
    const closedBefore = () => fileUsage(db, [record("2026-11-11T01:00:00Z")], { since: "2026-11-11", until: "2026-11-11" });

    it("takes T3's closed records of the calls it still has, labelled, and closes the one it no longer has unlabelled", () => {
      closedBefore();
      fileUsage(db, [of("A", 1, { final: false, origin: null }), of("A", 2, { final: false, origin: null }), of("B", 3, { final: false, origin: null })], { since: D, until: D });
      const night = [of("A", 1), of("A", 2)];
      const asked = { since: D, until: "2026-11-13" };
      expect(fileUsage(db, night, asked, { dryRun: true })).toMatchObject({ replaced: 2, added: 2, kept: [D], closed: [D] });
      expect(calls()).toEqual([{ session: "A", final: 0, device: null }, { session: "A", final: 0, device: null }, { session: "B", final: 0, device: null }]);
      fileUsage(db, night, asked);
      expect(calls()).toEqual([{ session: "A", final: 1, device: "phone" }, { session: "A", final: 1, device: "phone" }, { session: "B", final: 1, device: null }]);
    });

    it("keeps a deleted session's records beside a late one's, however the counts compare", () => {
      fileUsage(db, [of("A", 1), of("A", 2), of("A", 3), of("B", 4), of("B", 5)], { since: D, until: D });
      expect(fileUsage(db, [of("A", 1), of("A", 2), of("A", 3), of("P", 6)], { since: D, until: D })).toMatchObject({ replaced: 3, added: 4, kept: [D] });
      expect(sessionsOf()).toEqual({ A: 3, B: 2, P: 1 });
    });

    it("keeps a deleted session's records when a late session has more", () => {
      fileUsage(db, [1, 2, 3, 4, 5].map((h) => of("A", h)), { since: D, until: D });
      expect(fileUsage(db, [0, 1, 2, 3, 4, 5].map((h) => of("P", h, { at: `2026-11-12T0${h}:30:00Z` })), { since: D, until: D })).toMatchObject({ replaced: 0, added: 6, kept: [D] });
      expect(sessionsOf()).toEqual({ A: 5, P: 6 });
    });

    it("leaves the days before T3 began closing open when taken again from a day (--since), so the window stays where it was", () => {
      fileUsage(db, [record("2026-10-01T01:00:00Z", { final: false }), record("2026-10-02T01:00:00Z", { final: false })], { since: FIRST_DAY, until: "2026-10-31" });
      fileUsage(db, [record("2026-11-01T01:00:00Z")], { since: "2026-11-01", until: "2026-11-01" });
      // T3 no longer has the 1st of October's session, still exports the 2nd's as open, and has closed the 1st and 2nd of November.
      const night = fileUsage(db, [record("2026-10-02T01:00:00Z", { final: false }), record("2026-11-01T01:00:00Z"), record("2026-11-02T01:00:00Z")], { since: "2026-10-01", until: "2026-11-05" });
      expect(night).toMatchObject({ kept: ["2026-10-01"], closed: [] });
      expect(db.prepare("SELECT day, final FROM llm_t3_usage WHERE day < '2026-11-01' ORDER BY day").all()).toEqual([{ day: "2026-10-01", final: 0 }, { day: "2026-10-02", final: 0 }]);
      expect(usageWindow(db, "2026-11-05")).toEqual({ since: "2026-11-02", until: "2026-11-05" });
    });
  });

  describe("a call known by T3's id", () => {
    const D = "2026-11-12", NEXT = "2026-11-13";
    const day = { since: D, until: D };
    /** A call of `session` at `iso` with T3's id `callId`. */
    const call = (iso: string, session: string, callId: string | null, extra: Partial<Record<string, unknown>> = {}) => record(iso, { sessionId: session, callId, ...extra });
    const filed = () => db.prepare("SELECT day, session, at, call_id AS callId, final FROM llm_t3_usage ORDER BY at, call_id").all();

    it("is one row when T3 times it again, at the new time", () => {
      fileUsage(db, [call(`${D}T01:00:00.000Z`, "A", "c-1", { final: false })], day);
      expect(fileUsage(db, [call(`${D}T01:00:00.400Z`, "A", "c-1")], day)).toMatchObject({ replaced: 1, added: 1, kept: [] });
      expect(filed()).toEqual([{ day: D, session: "A", at: Date.parse(`${D}T01:00:00.400Z`), callId: "c-1", final: 1 }]);
    });

    it("is one row when T3 reads it from another session's copy, under the new session", () => {
      fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1", { final: false }), call(`${D}T02:00:00Z`, "A", "c-2", { final: false })], day);
      expect(fileUsage(db, [call(`${D}T01:00:00Z`, "B", "c-1"), call(`${D}T02:00:00Z`, "A", "c-2")], day)).toMatchObject({ replaced: 2, added: 2, kept: [], closed: [] });
      expect(filed()).toEqual([
        { day: D, session: "B", at: Date.parse(`${D}T01:00:00Z`), callId: "c-1", final: 1 },
        { day: D, session: "A", at: Date.parse(`${D}T02:00:00Z`), callId: "c-2", final: 1 },
      ]);
    });

    it("is one row when taken again from a day (--since) on another day, wherever it was filed", () => {
      fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1")], day);
      // The window asked for holds only the new day, not the one the call was filed on.
      expect(fileUsage(db, [call(`${NEXT}T01:00:00Z`, "B", "c-1")], { since: NEXT, until: NEXT })).toMatchObject({ replaced: 1, added: 1, kept: [] });
      expect(filed()).toEqual([{ day: NEXT, session: "B", at: Date.parse(`${NEXT}T01:00:00Z`), callId: "c-1", final: 1 }]);
    });

    it("gives an old row without an id its call's id, the first time T3 exports one, and is never doubled", () => {
      fileUsage(db, [call(`${D}T01:00:00Z`, "A", null, { final: false }), call(`${D}T02:00:00Z`, "A", null, { final: false })], day);
      expect(fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1", { final: false }), call(`${D}T02:00:00Z`, "A", "c-2", { final: false })], day)).toMatchObject({ replaced: 2, added: 2, kept: [] });
      expect(filed()).toMatchObject([{ session: "A", callId: "c-1" }, { session: "A", callId: "c-2" }]);
      // Then the call moves to another session's copy: matched by the id it took.
      expect(fileUsage(db, [call(`${D}T01:00:00Z`, "B", "c-1"), call(`${D}T02:00:00Z`, "A", "c-2")], day)).toMatchObject({ replaced: 2, added: 2, kept: [] });
      expect(filed()).toMatchObject([{ session: "B", callId: "c-1", final: 1 }, { session: "A", callId: "c-2", final: 1 }]);
    });

    it("keeps its id when T3 exports it once without one, so a later move to another time is still one row", () => {
      fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1", { final: false })], day);
      expect(fileUsage(db, [call(`${D}T01:00:00Z`, "A", null, { final: false })], day)).toMatchObject({ replaced: 1, added: 1 });
      expect(filed()).toMatchObject([{ session: "A", at: Date.parse(`${D}T01:00:00Z`), callId: "c-1" }]);
      expect(fileUsage(db, [call(`${D}T01:00:00.400Z`, "A", "c-1")], day)).toMatchObject({ replaced: 1, added: 1, kept: [] });
      expect(filed()).toEqual([{ day: D, session: "A", at: Date.parse(`${D}T01:00:00.400Z`), callId: "c-1", final: 1 }]);
    });

    it("keeps two calls of one session and time with two ids as two rows", () => {
      const two = [call(`${D}T01:00:00Z`, "A", "c-1"), call(`${D}T01:00:00Z`, "A", "c-2")];
      expect(fileUsage(db, two, day)).toMatchObject({ replaced: 0, added: 2 });
      expect(fileUsage(db, two, day)).toMatchObject({ replaced: 2, added: 2, kept: [] });
      expect(filed()).toMatchObject([{ callId: "c-1" }, { callId: "c-2" }]);
      // One of them no longer exported, another at its time: the one with another id is kept beside it, not taken for it.
      expect(fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1"), call(`${D}T01:00:00Z`, "A", "c-3")], day)).toMatchObject({ replaced: 1, added: 2, kept: [D] });
      expect(filed()).toMatchObject([{ callId: "c-1" }, { callId: "c-2" }, { callId: "c-3" }]);
    });

    it("says in a dry run what the run does, a call moved included", () => {
      fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1", { final: false }), call(`${D}T02:00:00Z`, "A", null, { final: false })], day);
      const night = [call(`${NEXT}T01:00:00Z`, "B", "c-1"), call(`${D}T02:00:00Z`, "A", "c-2")];
      const asked = { since: D, until: NEXT };
      const said = fileUsage(db, night, asked, { dryRun: true });
      expect(filed()).toHaveLength(2);
      expect(fileUsage(db, night, asked)).toEqual(said);
      expect(said).toMatchObject({ replaced: 2, added: 2, kept: [] });
      expect(filed()).toHaveLength(2);
    });

    it("refuses an export that lists one call id twice, filing nothing", () => {
      expect(() => fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1"), call(`${D}T02:00:00Z`, "B", "c-1")], day)).toThrow("T3's export lists claude's call c-1 twice, so nothing was filed");
      expect(filed()).toEqual([]);
      // The same id under two providers is two calls.
      expect(fileUsage(db, [call(`${D}T01:00:00Z`, "A", "c-1"), call(`${D}T02:00:00Z`, "B", "c-1", { provider: "codex" })], day)).toMatchObject({ added: 2 });
    });
  });

  it("lets a record still open no longer hold the window two weeks after its day", () => {
    // T3 closed October; a call it read again from another copy on the 20th stays open for good.
    fileUsage(db, [
      record("2026-10-01T01:00:00Z"),
      record("2026-10-20T01:00:00Z", { final: false }),
      record("2026-10-21T01:00:00Z"),
      record("2026-10-30T01:00:00Z"),
    ], { since: FIRST_DAY, until: "2026-10-30" });
    expect(usageWindow(db, "2026-11-03")).toEqual({ since: "2026-10-20", until: "2026-11-03" });
    expect(usageWindow(db, "2026-11-04")).toEqual({ since: "2026-10-30", until: "2026-11-04" });
    // Kept as filed, and --since still reaches it.
    expect(db.prepare("SELECT final FROM llm_t3_usage WHERE day = '2026-10-20'").get()).toEqual({ final: 0 });
    expect(fileUsage(db, [record("2026-10-20T01:00:00Z")], { since: "2026-10-20", until: "2026-10-20" })).toMatchObject({ replaced: 1, final: 1 });
    expect(db.prepare("SELECT final FROM llm_t3_usage WHERE day = '2026-10-20'").get()).toEqual({ final: 1 });
  });

  describe("records that may be one call filed twice", () => {
    const D = "2026-11-12";
    const alike = (iso: string, session: string, extra: Partial<Record<string, unknown>> = {}) => record(iso, { sessionId: session, ...extra });

    it("are listed a day a line, alike in provider, model and tokens under another session or time", () => {
      fileUsage(db, [
        // A call filed under A, then again under B: a set of two.
        alike(`${D}T01:00:00Z`, "A"), alike(`${D}T01:00:00Z`, "B"),
        // Three alike at three times: a set of three.
        alike(`${D}T02:00:00Z`, "A", { tokens: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 }, costUsd: 0.03 }),
        alike(`${D}T02:00:01Z`, "A", { tokens: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 }, costUsd: 0.03 }),
        alike(`${D}T02:00:02Z`, "A", { tokens: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 }, costUsd: 0.03 }),
        // Not alike: another model, other tokens, another day.
        alike(`${D}T03:00:00Z`, "C", { model: "claude-sonnet-5-5" }),
        alike(`${D}T04:00:00Z`, "C", { tokens: { input: 3, cacheRead: 1000, cacheWrite: 50, output: 21 } }),
        alike("2026-11-13T01:00:00Z", "D"),
      ], { since: D, until: "2026-11-13" });
      const days = possibleDoubles(db);
      expect(days).toEqual([{ day: D, records: 5, sets: 2, tokens: 2 * 1073 + 3 * 10, costUsd: expect.closeTo(0.11, 9), extra: 3, extraTokens: 1073 + 2 * 10, extraCostUsd: expect.closeTo(0.07, 9) }]);
      expect(possibleDoublesLine(days[0]!, "en-AU")).toBe(`${D}: 5 records in 2 sets alike but for session or time, 2,176 tokens, $0.11; 3 beyond one call a set, 1,093 tokens, $0.07`);
    });

    it("leave out what T3 names as different calls, and are none when nothing is alike", () => {
      expect(possibleDoubles(db)).toEqual([]);
      fileUsage(db, [alike(`${D}T01:00:00Z`, "A", { callId: "c-1" }), alike(`${D}T01:00:00Z`, "B", { callId: "c-2" })], { since: D, until: D });
      expect(possibleDoubles(db)).toEqual([]);
      // One filed without an id beside them (before T3 gave ids) may be either's double: one too many at most.
      db.prepare("INSERT INTO llm_t3_usage (at, day, provider, model, session, input, cache_read, cache_write, output, cost_usd, final, imported_at) VALUES (?, ?, 'claude', 'claude-opus-5-5', 'C', 3, 1000, 50, 20, 0.01, 1, 1)").run(Date.parse(`${D}T05:00:00Z`), D);
      expect(possibleDoubles(db)).toMatchObject([{ day: D, records: 3, sets: 1, extra: 1 }]);
    });
  });

  it("keeps each label once, and says what a dry run would do without writing", () => {
    const three = [record("2026-11-10T01:00:00Z"), record("2026-11-10T02:00:00Z"), record("2026-11-10T03:00:00Z", { origin: { device: "computer", started: "direct" } })];
    fileUsage(db, three, window);
    expect(db.prepare("SELECT device, started FROM llm_t3_origin ORDER BY id").all()).toEqual([{ device: "phone", started: "orchestrated" }, { device: "computer", started: "direct" }]);
    expect(fileUsage(db, [...three, record("2026-11-10T04:00:00Z")], window, { dryRun: true })).toMatchObject({ replaced: 3, added: 4, kept: [] });
    expect(fileUsage(db, three.slice(1), window, { dryRun: true })).toMatchObject({ replaced: 2, added: 2, kept: ["2026-11-10"] });
    expect((db.prepare("SELECT count(*) AS n FROM llm_t3_usage").get() as { n: number }).n).toBe(3);
  });
});

describe("T3's command", () => {
  it("runs a macOS app's executable as Node on its server, with T3's home beside its state", () => {
    expect(t3Command("/Applications/Sample T3.app", "/home/sample/.t3/userdata/statev2.sqlite")).toEqual({
      program: "/Applications/Sample T3.app/Contents/MacOS/Sample T3",
      args: ["/Applications/Sample T3.app/Contents/Resources/app.asar/apps/server/dist/bin.mjs"],
      env: { ELECTRON_RUN_AS_NODE: "1" },
      home: "/home/sample/.t3",
    });
    expect(t3Command("/usr/local/bin/t3", "/home/sample/.t3/userdata/statev2.sqlite")).toMatchObject({ program: "/usr/local/bin/t3", args: [], env: {} });
    expect(t3Command("", "/home/sample/.t3/userdata/statev2.sqlite")).toBeNull();
  });

  /** A stand-in for T3's command: prints `out`, writes `err` and exits `code`, after checking what it was asked. */
  const standIn = (out: string, code = 0, err = ""): T3Command => {
    const script = join(root, `t3-${Math.random().toString(36).slice(2)}.mjs`);
    writeFileSync(script, `const a = process.argv.slice(2);
if (a[0] !== "usage" || a[1] !== "export" || !a.includes("--since") || !a.includes("--time-zone")) { console.error("asked " + a.join(" ")); process.exit(9); }
process.stdout.write(${JSON.stringify(out)}); process.stderr.write(${JSON.stringify(err)}); process.exit(${code});`);
    return { program: process.execPath, args: [script], env: {}, home: join(root, "home") };
  };

  it("reads the export line by line, counting the lines that are no record", async () => {
    const out = `${line("2026-11-10T01:00:00Z")}\n\nnot a line\n${line("2026-11-10T02:00:00Z")}`;
    const { records, problems } = await Effect.runPromise(exportUsage(standIn(out), { since: "2026-11-10", until: "2026-11-10" }));
    expect(records).toHaveLength(2);
    expect(problems).toEqual({ "not JSON": 1 });
  });

  // Its time on the test's clock, moved on once the export is surely running (it has written its pid): a moment short
  // of it, it is still waited for; at it, stopped.
  effectIt.effect("stops an export that does not finish in its time, and fails", () =>
    Effect.gen(function* () {
      const pidFile = join(root, `hung-${Math.random().toString(36).slice(2)}.pid`);
      const script = join(root, `t3-hung-${Math.random().toString(36).slice(2)}.mjs`);
      writeFileSync(script, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 60_000);`);
      const hung: T3Command = { program: process.execPath, args: [script], env: {}, home: join(root, "home") };
      const exporting = yield* Effect.forkChild(Effect.flip(exportUsage(hung, { since: "2026-11-10", until: "2026-11-10" }, "2 seconds")), { startImmediately: true });
      while (!existsSync(pidFile) || readFileSync(pidFile, "utf8") === "") yield* Effect.promise(() => new Promise((later) => setTimeout(later, 10)));
      const pid = Number(readFileSync(pidFile, "utf8"));
      yield* TestClock.adjust("1999 millis");
      expect(exporting.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust("1 millis");
      const error = yield* Fiber.join(exporting);
      expect(error).toBeInstanceOf(T3UsageError);
      expect(error.message).toBe("T3's export did not finish in 2s: stopped it, filed nothing");
      expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
    }),
  );

  it("fails as T3's, not as a crash, when the core cannot be read for tonight's window", async () => {
    const bare = new DatabaseSync(":memory:");
    const error = await Effect.runPromise(Effect.flip(importUsage(bare, standIn(""), { today: "2026-11-17" })));
    bare.close();
    expect(error).toBeInstanceOf(T3UsageError);
    expect(error.message).toMatch(/no such table: llm_t3_usage/);
  });

  it("keeps a day the archive holds more of when taken again from a day (--since)", async () => {
    const coreFile = join(root, "since", "core.sqlite");
    mkdirSync(join(root, "since"), { recursive: true });
    const core = openAiUsage(coreFile);
    fileUsage(core, [record("2026-11-10T01:00:00Z"), record("2026-11-10T02:00:00Z")], { since: "2026-11-10", until: "2026-11-10" });
    core.close();
    const result = await Effect.runPromise(t3Pass({ dataDir: root, coreFile, command: standIn(`${line("2026-11-10T01:00:00Z")}\n`), since: "2026-11-10" }));
    expect(result.usage).toMatchObject({ added: 1, replaced: 1, kept: ["2026-11-10"] });
    const after = openAiUsage(coreFile);
    expect((after.prepare("SELECT count(*) AS n FROM llm_t3_usage WHERE day = '2026-11-10'").get() as { n: number }).n).toBe(2);
    after.close();
  });

  it("fails with what T3 said when it exits with an error", async () => {
    const error = await Effect.runPromise(Effect.flip(exportUsage(standIn("", 1, "no server is running"), { since: "2026-11-10", until: "2026-11-10" })));
    expect(error.message).toBe("T3's export exited 1: no server is running");
  });

  it("is a night's pass with the limits log and the kinds of work, each part said, on a core of its own", async () => {
    const command = standIn(`${line("2026-11-10T01:00:00Z")}\n`);
    mkdirSync(limitsFolder(command.home), { recursive: true });
    writeFileSync(join(limitsFolder(command.home), "2026-11.jsonl"), `${limitLine("2026-11-10T01:00:00Z", 12)}\n`);
    const coreFile = join(root, "pass", "core.sqlite");
    const result = await Effect.runPromise(t3Pass({ dataDir: root, coreFile, command, since: "2026-11-10" }));
    // No settings file in the stand-in's home: T3 has saved no setting, so there are no groups, and nothing fails.
    expect(t3PassLines(result).map((l) => [l.text, l.failed])).toEqual([
      [expect.stringMatching(/^T3 usage, 2026-11-10 to \d{4}-\d\d-\d\d: filed 1 records \(1 final\), in place of 0 of them filed before$/), false],
      ["T3 limits: 1 readings in 1 file, added 2 windows, 0 already kept", false],
      ["T3 kinds of work: kept 0 groups, Other not shared", false],
      ["T3 chart annotations: kept 0", false],
    ]);
    mkdirSync(join(command.home, "userdata"), { recursive: true });
    writeFileSync(settingsFile(command.home), "{ not json");
    const unreadable = await Effect.runPromise(t3Pass({ dataDir: root, coreFile, command, since: "2026-11-10" }));
    expect(t3PassLines(unreadable).at(-2)).toEqual({ text: expect.stringMatching(/^T3 kinds of work: .*not JSON$/), failed: true });
    writeFileSync(settingsFile(command.home), JSON.stringify({ usageWorkGroups: [{ name: "Tooling", projectIds: ["made-up"] }, { name: "Upkeep", projectIds: [], shared: true }], usageWorkShareOther: true }));
    const again = await Effect.runPromise(t3Pass({ dataDir: root, coreFile, command, since: "2026-11-10" }));
    expect(t3PassLines(again).at(-2)).toEqual({ text: "T3 kinds of work: kept 2 groups (1 shared), Other shared", failed: false });
    const none = await Effect.runPromise(t3Pass({ dataDir: root, coreFile, command: null }));
    expect(t3PassLines(none).every((l) => !l.failed)).toBe(true);
  });

  // The page shows T3's kinds of work as they are now, so calls filed under old ones move.
  it("takes usage again from the first day filed, once, when T3's kinds of work change", async () => {
    const command = standIn(`${line("2026-11-10T01:00:00Z")}\n`);
    const coreFile = join(root, "refile", "core.sqlite");
    mkdirSync(join(root, "refile"), { recursive: true });
    const core = openAiUsage(coreFile);
    fileUsage(core, [record("2026-11-02T01:00:00Z", { final: true }), record("2026-11-10T01:00:00Z", { final: true })], { since: "2026-11-02", until: "2026-11-10" });
    core.close();
    const settings = (name: string) => {
      mkdirSync(join(command.home, "userdata"), { recursive: true });
      writeFileSync(settingsFile(command.home), JSON.stringify({ usageWorkGroups: [{ name, projectIds: [], default: true }] }));
    };
    const since = async () => {
      const { usage } = await Effect.runPromise(t3Pass({ dataDir: root, coreFile, command }));
      return "error" in usage ? usage.error : usage.window.since;
    };
    settings("Tooling");
    expect(await since()).toBe("2026-11-02");
    expect(await since()).toBe("2026-11-10");
    settings("Upkeep");
    expect(await since()).toBe("2026-11-02");
    expect(await since()).toBe("2026-11-10");
  });
});

/** A made-up reading of a made-up account's limits, as T3 logs it. */
const limitLine = (iso: string, used: number) =>
  JSON.stringify({
    v: 1, at: iso, provider: "claudeAgent", instanceId: "claude", account: "riley@example.com",
    windows: [
      { id: "five_hour", kind: "session", label: "Session", usedPercent: used, resetsAt: "2026-11-10T05:00:00.000Z", windowDurationMins: 300 },
      { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: used / 2, resetsAt: "2026-11-14T04:00:00.499Z", windowDurationMins: 10080 },
    ],
  });

describe("the limits log", () => {
  it("is read a row a window, a source's reading by its label", () => {
    expect(readLimitLine(limitLine("2026-11-10T01:00:00Z", 40))).toEqual([
      { at: Date.parse("2026-11-10T01:00:00Z"), provider: "claudeAgent", instance: "claude", account: "riley@example.com", window: "five_hour", kind: "session", label: "Session", usedPercent: 40, resetsAt: Date.parse("2026-11-10T05:00:00Z"), windowMinutes: 300 },
      { at: Date.parse("2026-11-10T01:00:00Z"), provider: "claudeAgent", instance: "claude", account: "riley@example.com", window: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 20, resetsAt: Date.parse("2026-11-14T04:00:00.499Z"), windowMinutes: 10080 },
    ]);
    const viaSource = JSON.parse(limitLine("2026-11-10T01:00:00Z", 40)) as Record<string, unknown>;
    delete viaSource.instanceId;
    expect((readLimitLine(JSON.stringify({ ...viaSource, source: "Sample source" })) as Array<{ instance: string }>)[0]!.instance).toBe("Sample source");
    expect(readLimitLine(JSON.stringify({ ...viaSource, v: 2 }))).toBe("version 2");
  });

  it("keeps each reading once, however often it is read, and leaves a line still being written", () => {
    const folder = join(root, "limits");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "2026-10.jsonl"), `${limitLine("2026-10-31T01:00:00Z", 10)}\nbroken\n${limitLine("2026-10-31T02:00:00Z", 12)}\n`);
    writeFileSync(join(folder, "2026-11.jsonl"), `${limitLine("2026-11-10T01:00:00Z", 30)}\n{"v":1,"at":"2026-11-10T02:`);
    writeFileSync(join(folder, "notes.txt"), "not a month");
    expect(fileLimits(db, folder, { dryRun: true })).toEqual({ files: 2, readings: 3, added: 6, kept: 0, problems: { "not JSON": 1 } });
    expect(fileLimits(db, folder)).toMatchObject({ added: 6, kept: 0 });
    expect(fileLimits(db, folder)).toMatchObject({ added: 0, kept: 6 });
    expect(fileLimits(db, join(root, "no-such-folder"))).toEqual({ files: 0, readings: 0, added: 0, kept: 0, problems: {} });
  });

  it("says in a dry run the rows it would add, a reading repeated in two files once, as the real run adds them", () => {
    const folder = join(root, "limits-twice");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "2026-10.jsonl"), `${limitLine("2026-10-31T23:59:00Z", 10)}
`);
    writeFileSync(join(folder, "2026-11.jsonl"), `${limitLine("2026-10-31T23:59:00Z", 10)}
`);
    expect(fileLimits(db, folder, { dryRun: true })).toMatchObject({ readings: 2, added: 2, kept: 2 });
    expect(fileLimits(db, folder)).toMatchObject({ added: 2, kept: 2 });
  });
});

describe("T3's kinds of work", () => {
  it("are read from its settings: the groups in order, their own colours and which are shared, and whether Other is", () => {
    const settings = JSON.stringify({
      usageWorkGroups: [
        { name: "Tooling", projectIds: ["made-up-a"], color: "#1B4ED8" },
        { name: "Upkeep", projectIds: [], folders: ["/made/up"], shared: true },
        { name: "Tooling", projectIds: ["made-up-b"], color: "#000000" },
        { name: "Writing", projectIds: [], color: "blue", default: true },
      ],
      usageWorkShareOther: true,
      somethingElse: { token: "not read" },
    });
    const opening = { opens: true, shown: null, hidden: [], memberColours: {}, isDefault: false, projectIds: [], folders: [] };
    expect(readWorkSettings(settings)).toEqual({
      groups: [
        { name: "Tooling", colour: "#1b4ed8", shared: false, ...opening, projectIds: ["made-up-a"] },
        { name: "Upkeep", colour: null, shared: true, ...opening, opens: false, folders: [{ entry: "/made/up", folder: "/made/up" }] },
        { name: "Writing", colour: null, shared: false, ...opening, isDefault: true },
      ],
      shareOther: true,
      projects: [],
    });
    expect(readWorkSettings("{}")).toEqual({ groups: [], shareOther: false, projects: [] });
    expect(readWorkSettings("{")).toBe("not JSON");
  });

  it("say which open into their members, which members show, and the colours he gave them, by T3's keys", () => {
    const settings = JSON.stringify({
      usageWorkGroups: [
        { name: "Tooling", projectIds: ["made-up-a"], shownMembers: ["made-up-a", "folder:~/work"], memberColors: { "made-up-a": "#2F9E8F", "folder:~/work": "teal" } },
        { name: "Writing", projectIds: [], hiddenMembers: ["made-up-b", 7] },
        { name: "Upkeep", projectIds: [], opensIntoMembers: false, hiddenMembers: ["made-up-c"] },
      ],
    });
    const [tooling, writing, upkeep] = (readWorkSettings(settings) as T3WorkSettings).groups;
    expect(tooling).toEqual({ name: "Tooling", colour: null, shared: false, opens: true, shown: ["made-up-a", "folder:~/work"], hidden: [], memberColours: { "made-up-a": "#2f9e8f" }, isDefault: false, projectIds: ["made-up-a"], folders: [] });
    expect(writing!.hidden).toEqual(["made-up-b"]);
    expect(upkeep!.opens).toBe(false);
    // A group lists the members to show (the rest are hidden), or else the ones to hide.
    expect([memberHidden(tooling!, "made-up-a"), memberHidden(tooling!, "made-up-z")]).toEqual([false, true]);
    expect([memberHidden(writing!, "made-up-b"), memberHidden(writing!, "made-up-z")]).toEqual([true, false]);
    expect(readWorkSettings(JSON.stringify({ usageWorkGroups: [{ projectIds: [] }] }))).toBe("a group with no name");
  });

  it("are kept whole in place of the last night's", () => {
    const home = join(root, "work-home");
    mkdirSync(join(home, "userdata"), { recursive: true });
    expect(workSettings(db)).toEqual({ groups: [], shareOther: false, projects: [] });
    writeFileSync(settingsFile(home), JSON.stringify({ usageWorkGroups: [{ name: "Tooling", projectIds: [] }] }));
    fileWorkSettings(db, readWork(home));
    expect(workSettings(db)).toEqual({ groups: [{ name: "Tooling", colour: null, shared: false, opens: true, shown: null, hidden: [], memberColours: {}, isDefault: false, projectIds: [], folders: [] }], shareOther: false, projects: [] });
    writeFileSync(settingsFile(home), JSON.stringify({ usageWorkGroups: [], usageWorkShareOther: true }));
    fileWorkSettings(db, readWork(home));
    expect(workSettings(db)).toEqual({ groups: [], shareOther: true, projects: [] });
  });
});

describe("T3's chart annotations", () => {
  it("are read whole, oldest first, a label trimmed and T3's logo kept, or not at all", () => {
    const text = JSON.stringify([{ date: "2026-11-20", label: " Made-up launch +", logo: "t3" }, { date: "2026-10-02", label: "Made-up start" }]);
    expect(readAnnotations(text)).toEqual([{ date: "2026-10-02", label: "Made-up start" }, { date: "2026-11-20", label: "Made-up launch +", logo: "t3" }]);
    // The same note twice is one note (the chart draws each once); the same label on another day, or with T3's logo, is another.
    const twice = JSON.stringify([{ date: "2026-10-02", label: "Made-up start" }, { date: "2026-10-02", label: "Made-up start " }, { date: "2026-10-02", label: "Made-up start", logo: "t3" }, { date: "2026-10-03", label: "Made-up start" }]);
    expect(readAnnotations(twice)).toEqual([{ date: "2026-10-02", label: "Made-up start" }, { date: "2026-10-02", label: "Made-up start", logo: "t3" }, { date: "2026-10-03", label: "Made-up start" }]);
    expect(readAnnotations("{}")).toBe("not a list");
    expect(readAnnotations(JSON.stringify([{ date: "2 Oct", label: "Made-up start" }]))).toBe("a note with no day (YYYY-MM-DD)");
    expect(readAnnotations(JSON.stringify([{ date: "2026-10-02", label: "  " }]))).toBe("a note with no label");
    expect(readAnnotations(JSON.stringify([{ date: "2026-10-02", label: "x", logo: "claude" }]))).toBe('a logo T3 does not draw ("claude")');
  });

  it("are kept in place of the last night's; no file is none, and a broken one keeps the last", () => {
    const home = join(root, "notes-home");
    mkdirSync(join(home, "userdata"), { recursive: true });
    expect(fileAnnotations(db, annotationsFile(home))).toEqual([]);
    writeFileSync(annotationsFile(home), JSON.stringify([{ date: "2026-10-02", label: "Made-up start" }]));
    fileAnnotations(db, annotationsFile(home), { dryRun: true });
    expect(annotations(db)).toEqual([]);
    fileAnnotations(db, annotationsFile(home));
    expect(annotations(db)).toEqual([{ date: "2026-10-02", label: "Made-up start" }]);
    writeFileSync(annotationsFile(home), "[{");
    expect(() => fileAnnotations(db, annotationsFile(home))).toThrow(/not JSON/);
    expect(annotations(db)).toEqual([{ date: "2026-10-02", label: "Made-up start" }]);
  });
});
