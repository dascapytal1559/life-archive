// The words of the captain's calls with Infinitary's first mate (calls.ts), found by looking back. What is asked, in his
// words: that a call's words be "warehoused in the same way we warehouse our text transcriptions on our OpenSuperWhisper"
// (27 December 2026): found by a phrase of either side, kept once Infinitary deletes them, and never counted as prompts.
// On a made-up firstmate.db in Infinitary's own schema of its table call_words. Every word is made up.

import { mkdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setMeta } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import aiUsage from "../../module.ts";
import { takeCalls } from "./calls.ts";
import { CHATS_LEFT_OUT } from "./chatReads.ts";
import { openWords, withWords, wordsFile } from "./db.ts";
import { lookBackRead, lookBackSearch } from "./lookBack.ts";
import { syncWords } from "./sync.ts";

const GARDEN = "0f3c1c52-garden";
const SHED = "7be2d9a4-shed";
const at = (time: string) => Date.parse(`${time}+11:00`);
const NOW = at("2027-01-02T12:00:00");

describe("the words of Infinitary's calls", () => {
  let dir: string;
  let life: TestingLifeArchive;
  let folder: string;
  let data: string;
  let infinitary: DatabaseSync;

  const keep = (call: string, started: string, lengthMs: number, pieces: Array<[who: "captain" | "voice", atMs: number, words: string]>) =>
    pieces.forEach(([who, atMs, words], n) =>
      infinitary.prepare("INSERT INTO call_words VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)").run(call, `${who}-${n}`, at(started), lengthMs, atMs, n + 1, who, `turn-${n >> 1}`, words));
  /** The night's two steps: the words taken, then the word index brought up to date with every session and call. */
  const night = (now = NOW) => {
    const taken = takeCalls(folder, data, now);
    withWords(folder, (words) => syncWords(life.module.db!, words, folder, { kept: () => new Map() }));
    return taken;
  };
  const search = (words: string) => lookBackSearch(folder, life.module.context.contentLog, { surface: "mcp", who: "someone", own: [] }, { words }, NOW);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "life-archive-calls-"));
    life = await testingLifeArchive(join(dir, "data"), aiUsage);
    folder = life.module.context.folder;
    data = join(dir, "infinitary");
    mkdirSync(data);
    infinitary = new DatabaseSync(join(data, "firstmate.db"));
    infinitary.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE call_words (
        call_id TEXT NOT NULL, piece TEXT NOT NULL, started_at INTEGER NOT NULL, length_ms INTEGER NOT NULL,
        at_ms INTEGER NOT NULL, seq INTEGER NOT NULL, who TEXT NOT NULL, call_turn TEXT NOT NULL, words TEXT NOT NULL,
        cut INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (call_id, piece)) WITHOUT ROWID;
    `);
    keep(GARDEN, "2027-01-01T09:00:00", 60_000, [
      ["captain", 2_000, "Where did we leave the irrigation timer?"],
      ["voice", 6_000, "It waits on the solenoid valve you ordered on Tuesday."],
      ["captain", 20_000, "Then start on the trellis instead."],
      ["voice", 24_000, "Started: a crewmate has the trellis now."],
    ]);
    keep(SHED, "2027-01-01T15:00:00", 30_000, [
      ["captain", 1_000, "Is the shed roof sealed?"],
      ["voice", 5_000, "Yes, with two coats of bitumen."],
    ]);
  });

  afterEach(async () => {
    infinitary.close();
    life.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("are found by a phrase of either side, naming the call, who said it and when, and are no prompt of the event index's", () => {
    const counted = () => life.module.db!.prepare("SELECT (SELECT count(*) FROM event) AS events, (SELECT count(*) FROM llm_turn) AS turns, (SELECT count(*) FROM llm_human_sent) AS sent").get();
    const before = counted();
    expect(night()).toEqual({ calls: 2, changed: 2, gone: 0 });
    const call = { id: GARDEN, startedAt: "2027-01-01T09:00:00+11:00" };
    const his = search("irrigation timer").hits;
    expect(his).toEqual([expect.objectContaining({ call, who: "captain", at: "2027-01-01T09:00:02+11:00", words: "Where did we leave the [irrigation] [timer]?" })]);
    expect(search("solenoid valve").hits).toEqual([expect.objectContaining({ call, who: "voice", at: "2027-01-01T09:00:06+11:00", words: "It waits on the [solenoid] [valve] you ordered on Tuesday." })]);
    const read = lookBackRead(folder, life.module.context.contentLog, { surface: "mcp", who: "someone" }, { turn: his[0].turn, around: 1 });
    expect(read.session.call).toEqual(call);
    expect(read.turns.map(({ who, text }) => [who, text])).toEqual([["captain", "Where did we leave the irrigation timer?"], ["voice", "It waits on the solenoid valve you ordered on Tuesday."]]);
    expect(counted()).toEqual(before);
  });

  it("are kept once Infinitary deletes the call, marked gone, when the word index is made again too", () => {
    night();
    const { turn } = search("solenoid").hits[0];
    infinitary.prepare("DELETE FROM call_words WHERE call_id = ?").run(GARDEN);
    expect(night()).toEqual({ calls: 1, changed: 0, gone: 1 });
    const gone = { id: GARDEN, startedAt: "2027-01-01T09:00:00+11:00", gone: "2027-01-02T12:00:00+11:00" };
    expect(search("solenoid").hits).toEqual([expect.objectContaining({ turn, call: gone })]);
    // An index of other rules is emptied as it is opened.
    const words = openWords(wordsFile(folder));
    setMeta(words, "rules", "1");
    words.close();
    expect(night(NOW + 86_400_000)).toEqual({ calls: 1, changed: 0, gone: 0 });
    expect(search("solenoid").hits).toEqual([expect.objectContaining({ turn, call: gone })]);
    // The other call goes on being there, and is not marked when Infinitary's folder, or the table, is not to be read.
    infinitary.exec("DROP TABLE call_words");
    expect(night()).toBeNull();
    expect(search("bitumen").hits[0].call).toEqual({ id: SHED, startedAt: "2027-01-01T15:00:00+11:00" });
  });

  it("follow a call that was going on when it was first taken", () => {
    night();
    infinitary.prepare("UPDATE call_words SET words = 'Is the shed roof watertight?' WHERE call_id = ? AND who = 'captain'").run(SHED);
    infinitary.prepare("DELETE FROM call_words WHERE call_id = ? AND who = 'voice'").run(SHED);
    keep(SHED, "2027-01-01T15:00:00", 90_000, [["voice", 45_000, "It is, and the gutter is next."]]);
    expect(night()).toEqual({ calls: 2, changed: 1, gone: 0 });
    expect(search("sealed bitumen").matched).toBe(0);
    expect(search("watertight gutter").matched).toBe(2);
  });

  it("are left out from the exchange in which his messages with other people were read, to the call's end", () => {
    // Under a tool's name that is not the index's name for a call: the first mate runs on any of them.
    life.archive.contentLog.record({ surface: "cli", reader: "claude-code", what: "timeline", scope: { person: 3 } }, at("2027-01-01T09:00:22"));
    night();
    expect(search("trellis").matched).toBe(0);
    expect(search("solenoid").matched).toBe(1);
    expect(search("bitumen").matched).toBe(1);
    expect(withWords(folder, (words) => words.prepare("SELECT position, text FROM said WHERE unread = ? ORDER BY at").all(CHATS_LEFT_OUT))).toEqual([{ position: 2, text: null }, { position: 3, text: null }]);
  });
});
