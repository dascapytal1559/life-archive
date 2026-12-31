// Whose prompt is it: the captain's own (what he typed, on his computer or his phone, and what a button of his made),
// or a program's (a scheduled task, an incident alert, T3's cold-clear note, FirstMate's wakes, an agent's), end to end
// on made-up records: FirstMate's thread and one of his own as Claude Code writes them, read by the warehouse, and a
// T3 database of the test's own saying who sent each message; then the causes import pairs each T3 message with its
// prompt, exactly by T3's id for the turn, and the retag tags each and settles the index's `self` by its `who`.

import { cpSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMeta, type Db } from "life-archive/sdk/server.ts";
import { t3Database, type T3Insert } from "../../testing/t3Database.ts";
import { openAiUsage } from "../db.ts";
import { recordsFolder } from "../folders.ts";
import { EventWriter } from "../events.ts";
import { importCauses, readT3Causes } from "./causes.ts";
import { readClaudeSession } from "./claude.ts";
import { EMPTY_CONTEXT, readContext, readT3, type RuleContext } from "./context.ts";
import { firstmateProvenance, readFirstmate } from "./firstmate.ts";
import { infinitaryOrchestrator, infinitaryProvenance, isInfinitarySession, readInfinitary } from "./infinitaryProvenance.ts";
import { composeProvenance, configuredProvenance } from "./provenance.ts";
import { classifierOf, markerOf, sentByAPerson } from "./markers.ts";
import { tagsOf, type SessionRecord } from "./rules.ts";
import { checkedRecords, NO_RECORDS, RECORD_PARTS, savedRecords } from "./savedRecords.ts";
import { saveRecords } from "./saveRecords.ts";
import { choose, LABELS_KEY, retag, sessionRecords, settleSelf, tagByHand } from "./tags.ts";
import { indexSession } from "./warehouse.ts";

const at = (minute: number, second = 0) => new Date(Date.UTC(2026, 10, 3, 9, minute, second)).toISOString();
const MAIN = "main-sess";
const OWN = "own-sess";
const FIRSTMATE_PROJECT = "/home/sample/Projects/firstmate";

/** Each made-up prompt of a session: its text, its minute and second, and the T3 message it was (none for one T3 never sent). */
interface Made {
  text: string;
  minute: number;
  second?: number;
  message?: { id: string; createdBy: "user" | "agent"; creationSource: string; deviceType?: string; notification?: boolean; scheduled?: boolean; runStart?: [number, number]; steeredInto?: number };
}

/** FirstMate's thread, every kind of prompt in it, each with what T3 records of it. */
const MAIN_PROMPTS: Made[] = [
  { text: "Plan the garden beds.", minute: 0, message: { id: "m-desk", createdBy: "user", creationSource: "web", deviceType: "desktop" } },
  { text: "Water the tomatoes tonight?", minute: 5, message: { id: "m-phone", createdBy: "user", creationSource: "mobile", deviceType: "mobile" } },
  // A Start a new session note (T3 words it "at the user's request" whoever pressed the button: FirstMate's own checks press
  // it too), then he typed from his phone 17 seconds later. The runs' starts are set so the nearest in time would pair
  // each with the other's message: only the exact pair, by T3's id for the turn, gets them right.
  { text: "T3 started a new session for this thread at the user's request. No action needed: reply with one line.", minute: 10, second: 3,
    message: { id: "message:session-rotation:cmd-1", createdBy: "agent", creationSource: "server", notification: true, runStart: [10, 19] } },
  { text: "Now the herbs.", minute: 10, second: 20, message: { id: "m-herbs", createdBy: "user", creationSource: "mobile", deviceType: "mobile", runStart: [10, 4] } },
  { text: "T3 started a new session for this thread because the previous one's prompt cache had expired. No action needed: reply with one line.", minute: 20,
    message: { id: "message:session-rotation:cmd-2", createdBy: "agent", creationSource: "server", notification: true } },
  { text: "Morning briefing (made-up): read the garden log and say what is due.", minute: 30, message: { id: "m-briefing", createdBy: "agent", creationSource: "mcp", scheduled: true } },
  { text: "[T3 Code: this message came through T3 Code's tools, not from the user typing in this chat.]\n\nnas incident 1a2b3c4d. Take this one.", minute: 40,
    message: { id: "message:mcp:client%3Aabc:thread-send:incident-1a2b3c4d", createdBy: "agent", creationSource: "mcp" } },
  { text: "**Snoozed · Garden planner**\nkept-thread: thread-w\nthread-action: snoozed", minute: 50, message: { id: "m-snooze", createdBy: "user", creationSource: "web", deviceType: "desktop" } },
  { text: "⁣FIRSTMATE_OP: v1 status: a worker reported", minute: 55 },
  { text: "A made-up line from one of FirstMate's scripts.", minute: 57, message: { id: "m-script", createdBy: "agent", creationSource: "mcp" } },
  // T3's current note: no reason after "thread".
  { text: "T3 started a new session for this thread. This turn is your session start: if your startup summary shows anything waiting, handle it.", minute: 59,
    message: { id: "message:session-rotation:cmd-3", createdBy: "agent", creationSource: "server", notification: true } },
];

/**
 * A thread of his own: his prompt from his phone, a second prompt the tool wrote itself, which T3 never sent, and a
 * follow-up of his that T3 steered into the first prompt's run while it ran, so no run is its own.
 */
const OWN_PROMPTS: Made[] = [
  { text: "Sort the seed packets by month.", minute: 1, message: { id: "m-seeds", createdBy: "user", creationSource: "mobile", deviceType: "mobile" } },
  { text: "Carry on with the plan.", minute: 3 },
  { text: "And put the garlic first.", minute: 4, message: { id: "m-garlic", createdBy: "user", creationSource: "mobile", deviceType: "mobile", steeredInto: 0 } },
];

/** A Claude Code session file run by T3: each prompt, then its reply in two entries (the last T3's id for the turn). */
function sessionFile(id: string, cwd: string, prompts: Made[]): Buffer {
  const base = { sessionId: id, cwd, entrypoint: "sdk-ts", version: "2.1.300" };
  return Buffer.from(prompts.flatMap((p, i) => [
    { ...base, type: "user", uuid: `${id}-u${i}`, timestamp: at(p.minute, p.second ?? 0), promptSource: "sdk", message: { role: "user", content: p.text } },
    { ...base, type: "assistant", uuid: `${id}-a${i}-first`, timestamp: at(p.minute, (p.second ?? 0) + 5), message: { id: `${id}-m${i}`, model: "claude-opus-5-5", content: [{ type: "tool_use", id: `tool-${i}`, name: "Bash", input: {} }], usage: { input_tokens: 10, output_tokens: 5 } } },
    { ...base, type: "assistant", uuid: `${id}-a${i}`, timestamp: at(p.minute, (p.second ?? 0) + 9), message: { id: `${id}-m${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: "Done." }], usage: { input_tokens: 10, output_tokens: 5 } } },
  ]).map((e) => JSON.stringify(e)).join("\n") + "\n");
}

/** T3's records of a session's prompts: its thread, and for each message its run, the run's attempt and its provider turn, named by the reply's last entry. */
function t3Of(insert: T3Insert, thread: string, session: string, prompts: Made[]): void {
  insert("provider_threads", { provider_thread_id: `pt-${session}`, thread_id: thread, driver: "claudeAgent", payload_json: { nativeThreadRef: { driver: "claudeAgent", nativeId: session } } });
  prompts.forEach((p, i) => {
    const m = p.message;
    if (!m) return;
    const run = `run-${session}-${m.steeredInto ?? i}`;
    const [minute, second] = m.runStart ?? [p.minute, (p.second ?? 0) + 1];
    insert("messages", {
      message_id: m.id, thread_id: thread, run_id: run, role: "user", created_at: at(p.minute, p.second ?? 0),
      payload_json: {
        id: m.id, text: p.text, createdBy: m.createdBy, creationSource: m.creationSource,
        ...(m.deviceType ? { origin: { surface: m.creationSource, deviceType: m.deviceType } } : {}),
        ...(m.notification ? { notification: { source: { kind: "system" }, outcome: "updated", summary: "T3 started a new session" } } : {}),
        ...(m.scheduled ? { scheduledTaskId: "task-briefing" } : {}),
      },
    });
    if (m.steeredInto !== undefined) return;
    insert("runs", { run_id: run, thread_id: thread, provider_thread_id: `pt-${session}`, requested_at: at(minute, second), payload_json: { userMessageId: m.id, startedAt: at(minute, second) } });
    insert("run_attempts", { attempt_id: `att-${run}`, run_id: run });
    insert("provider_turns", { provider_turn_id: `ptn-${run}`, thread_id: thread, provider_thread_id: `pt-${session}`, run_attempt_id: `att-${run}`, status: "completed",
      started_at: at(minute, second), completed_at: at(minute, second + 30), payload_json: { nativeTurnRef: { driver: "claudeAgent", nativeId: `${session}-a${i}`, strength: "weak" } } });
  });
}

let root: string;
let db: Db;
let t3File: string;
let fmHome: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "llm-who-sent-"));
  db = openAiUsage(join(root, "ai-usage.sqlite"));
  fmHome = join(root, "firstmate");
  mkdirSync(join(fmHome, "state"), { recursive: true });
  writeFileSync(join(fmHome, "state", "t3-main-thread"), "thread-main\n");
  const provenance = firstmateProvenance(fmHome);
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('llm', 'llm-warehouse', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
  const writer = new EventWriter(db, "claude-code", source, {}, root);
  writer.device({ kind: "device", key: "computer:test", name: "test", deviceKind: "computer" });
  for (const [id, cwd, prompts] of [[MAIN, FIRSTMATE_PROJECT, MAIN_PROMPTS], [OWN, "/home/sample/Projects/garden-planner", OWN_PROMPTS]] as const) {
    const session = readClaudeSession(`${id}.jsonl`, sessionFile(id, cwd, [...prompts]), { account: "claude", tally: () => {}, classify: classifierOf(provenance) });
    if (typeof session === "string") throw new Error(session);
    indexSession(db, writer, session, "computer:test");
  }
  t3File = join(root, "t3.sqlite");
  t3Database(t3File, (insert) => {
    insert("threads", { thread_id: "thread-main", payload_json: { id: "thread-main", createdBy: "user", creationSource: "web", createdAt: at(0) } });
    insert("threads", { thread_id: "thread-own", payload_json: { id: "thread-own", createdBy: "user", creationSource: "mobile", createdAt: at(0) } });
    t3Of(insert, "thread-main", MAIN, MAIN_PROMPTS);
    t3Of(insert, "thread-own", OWN, OWN_PROMPTS);
  });
});

afterAll(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

/** A prompt's chosen tags and `self`, by its session and place. */
function labelOf(session: string, index: number): { who: string | null; channel: string | null; device: string | null; self: number } {
  const row = db.prepare(
    `SELECT e.self,
       (SELECT value FROM llm_tag WHERE target = 'turn' AND target_id = e.detail_id AND family = 'who' AND chosen = 1) AS who,
       (SELECT value FROM llm_tag WHERE target = 'turn' AND target_id = e.detail_id AND family = 'channel' AND chosen = 1) AS channel,
       (SELECT value FROM llm_tag WHERE target = 'turn' AND target_id = e.detail_id AND family = 'device' AND chosen = 1) AS device
     FROM event e WHERE e.native_id = ?`,
  ).get(`${session}-u${index}`) as { self: number; who: string | null; channel: string | null; device: string | null };
  return { who: row.who, channel: row.channel, device: row.device, self: row.self };
}

describe("whose prompt it is", () => {
  it("is nobody's before the retag, for a prompt the warehouse brought", () => {
    expect(labelOf(MAIN, 0).self).toBe(0);
  });

  it("pairs each T3 message with its prompt exactly, by T3's id for the turn, where the nearest in time would cross them", () => {
    importCauses(db, { t3File, provenance: null });
    const pairs = db.prepare("SELECT message, turn, match_method, confidence FROM llm_t3_prompt WHERE message IN ('message:session-rotation:cmd-1', 'm-herbs') ORDER BY message").all();
    expect(pairs).toEqual([
      { message: "m-herbs", turn: `${MAIN}-u3`, match_method: "native-turn", confidence: "exact" },
      { message: "message:session-rotation:cmd-1", turn: `${MAIN}-u2`, match_method: "native-turn", confidence: "exact" },
    ]);
  });

  it("tags each prompt by T3's record of it, and the index's self follows the tags", () => {
    const result = retag(db, readContext({ t3File, provenance: firstmateProvenance(fmHome) }), 1_000);
    expect(result.self).toBeGreaterThan(0);
    expect(MAIN_PROMPTS.map((_, i) => labelOf(MAIN, i))).toEqual([
      { who: "human", channel: "typed", device: "desktop", self: 1 },
      { who: "human", channel: "typed", device: "phone", self: 1 },
      // A session start "at the user's request" is T3's own note: nobody's typing, whoever pressed the button.
      { who: "system", channel: "notification", device: null, self: 0 },
      { who: "human", channel: "typed", device: "phone", self: 1 },
      { who: "system", channel: "notification", device: null, self: 0 },
      { who: "system", channel: "scheduled", device: null, self: 0 },
      { who: "system", channel: "incident", device: null, self: 0 },
      { who: "human", channel: "button", device: "desktop", self: 1 },
      { who: "system", channel: "wake-up", device: null, self: 0 },
      { who: "system", channel: "wake-up", device: null, self: 0 },
      // A session start with no reason, T3's current wording, is not his either.
      { who: "system", channel: "notification", device: null, self: 0 },
    ]);
    expect(OWN_PROMPTS.map((_, i) => labelOf(OWN, i))).toEqual([
      { who: "human", channel: "typed", device: "phone", self: 1 },
      // In a session T3 runs, a prompt no T3 message became was never typed in T3: never his, nor from a terminal.
      { who: "agent", channel: null, device: null, self: 0 },
      // His follow-up steered into a run it did not start is his message all the same, by its run_id.
      { who: "human", channel: "typed", device: "phone", self: 1 },
    ]);
    expect(getMeta(db, LABELS_KEY)).toBe("1000");
  });

  it("changes nothing when it runs again, and follows the captain's own tag", () => {
    expect(retag(db, readContext({ t3File, provenance: firstmateProvenance(fmHome) }), 2_000)).toMatchObject({ added: 0, removed: 0, self: 0 });
    expect(settleSelf(db)).toBe(0);
    const event = (db.prepare("SELECT id FROM event WHERE native_id = ?").get(`${OWN}-u1`) as { id: number }).id;
    tagByHand(db, event, "who", "human", "that was me", 3_000);
    expect(labelOf(OWN, 1)).toMatchObject({ who: "human", self: 1 });
    expect(getMeta(db, LABELS_KEY)).toBe("3000");
  });

  it("keeps a connector's word from before the first retag only until the tags say otherwise", () => {
    // A connector reading FirstMate's thread again leaves the retag's answer: the scheduled task stays not his.
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('claude-code', 'llm-sessions', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
    const writer = new EventWriter(db, "claude-code", source, {}, root);
    const session = readClaudeSession(`${MAIN}.jsonl`, sessionFile(MAIN, FIRSTMATE_PROJECT, MAIN_PROMPTS), { account: "claude", tally: () => {} });
    if (typeof session === "string") throw new Error(session);
    for (const turn of session.turns) writer.llmTurn(turn.facts?.marker ? { ...turn, marker: turn.facts.marker } : turn);
    expect(labelOf(MAIN, 5)).toMatchObject({ who: "system", self: 0 });
    expect(labelOf(MAIN, 0)).toMatchObject({ who: "human", self: 1 });
  });

  it("leaves a connector's prompt no retag has tagged yet as the connector said, when the captain tags another by hand", () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('claude-code', 'llm-sessions', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
    const writer = new EventWriter(db, "claude-code", source, {}, root);
    writer.device({ kind: "device", key: "computer:test", name: "test", deviceKind: "computer" });
    const late = "late-sess";
    const session = readClaudeSession(`${late}.jsonl`, sessionFile(late, "/home/sample/Projects/garden-planner", [{ text: "Plant the beans next.", minute: 58 }]), { account: "claude", tally: () => {} });
    if (typeof session === "string") throw new Error(session);
    indexSession(db, writer, session, "computer:test");
    expect(labelOf(late, 0)).toMatchObject({ who: null, self: 1 });
    const event = (db.prepare("SELECT id FROM event WHERE native_id = ?").get(`${OWN}-u0`) as { id: number }).id;
    tagByHand(db, event, "who", "human", "mine too", 4_000);
    expect(labelOf(late, 0)).toMatchObject({ who: null, self: 1 });
  });
});

// The archive keeps every AI usage label once FirstMate's threads are deleted from T3 and its home from the disk: from then
// on the saved records are the labels' only source, and a retag that does not find one takes its labels off and says nothing.
describe("the records saved in the archive", () => {
  const BRIEFED = Date.UTC(2026, 10, 2, 8, 30);
  const tags = () => db.prepare("SELECT target, target_id, family, value, rule, guess, chosen FROM llm_tag ORDER BY 1, 2, 3, 4, 5").all();
  const brief = (data: string, task: string, project: string) => {
    const file = join(data, task, "launch-brief.md");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `You are in a disposable git worktree of ${project}, at a detached HEAD.\n`);
    utimesSync(file, BRIEFED / 1000, BRIEFED / 1000);
  };

  it("keep every label once T3 has deleted its threads and FirstMate's home is gone, saved again after that or not", () => {
    const elsewhere = join(root, "briefs-elsewhere");
    brief(join(fmHome, "data"), "garden-frost", "garden-planner");
    brief(elsewhere, "recipe-scale", "recipe-box");
    retag(db, readContext({ t3File, saved: NO_RECORDS, provenance: firstmateProvenance(fmHome) }), 5_000);
    // A first save cut short: some of FirstMate's files copied, and nothing yet says they are all of them. Its home is still what is read.
    brief(join(recordsFolder(root), RECORD_PARTS.firstmate, "data"), "garden-frost", "garden-planner");
    expect(savedRecords(root)).toEqual(NO_RECORDS);
    expect(() => checkedRecords(db, root, join(root, "no-home"))).toThrow(/cut short, and its home is gone/);
    saveRecords({ dataDir: root, t3File, firstmateHome: fmHome, briefs: elsewhere });

    // What T3's purge of a deleted thread leaves: the thread without its title, and none of its runs or messages.
    const t3 = new DatabaseSync(t3File);
    t3.exec(`UPDATE orchestration_v2_projection_threads SET deleted_at = '${at(59)}' WHERE thread_id = 'thread-main';
      DELETE FROM orchestration_v2_projection_runs WHERE thread_id = 'thread-main'; DELETE FROM orchestration_v2_projection_messages WHERE thread_id = 'thread-main'`);
    // And a thread it still has, one message of it changed since the save: the live row is the one both readers take.
    t3.exec(`UPDATE orchestration_v2_projection_messages SET payload_json = json_set(payload_json, '$.origin.deviceType', 'desktop') WHERE message_id = 'm-seeds'`);
    t3.close();
    rmSync(fmHome, { recursive: true });

    const again = (now: number) => {
      const saved = checkedRecords(db, root, fmHome);
      const provenance = configuredProvenance({ firstmateHome: fmHome, infinitaryHome: null, saved });
      importCauses(db, { t3File, savedT3: saved.t3, provenance, now: () => now });
      return retag(db, readContext({ t3File, saved, provenance }), now);
    };
    const causeRow = (message: string) => db.prepare("SELECT device_type, last_seen FROM llm_t3_prompt WHERE message = ?").get(message);
    const before = tags() as Array<{ family: string; value: string }>;
    expect(labelOf(OWN, 0).device).toBe("phone");
    // The one label that changes is the changed message's; the deleted thread's prompts are still found, by both readers.
    expect(again(6_000)).toMatchObject({ added: 1, removed: 1 });
    expect(labelOf(OWN, 0).device).toBe("desktop");
    expect(causeRow("m-seeds")).toEqual({ device_type: "desktop", last_seen: 6_000 });
    expect(causeRow("m-phone")).toEqual({ device_type: "mobile", last_seen: 6_000 });
    const after = tags() as typeof before;
    expect(after.filter((tag) => tag.family !== "device")).toEqual(before.filter((tag) => tag.family !== "device"));
    // Saved again with FIRSTMATE_HOME still naming the home that is gone, as it must to know the sessions run there.
    expect(saveRecords({ dataDir: root, t3File, firstmateHome: fmHome })).toMatchObject({ homeGone: true, files: { written: 0, held: 3 } });
    expect(again(7_000)).toMatchObject({ added: 0, removed: 0 });
    // With T3's database gone too, the record answers alone.
    rmSync(t3File);
    expect(again(8_000)).toMatchObject({ added: 0, removed: 0 });
    expect(causeRow("m-phone")).toEqual({ device_type: "mobile", last_seen: 8_000 });
    expect(tags()).toEqual(after);
    // A brief's time is what names its task's session, and a brief is often only in the copy kept elsewhere.
    expect(readFirstmate(fmHome, savedRecords(root).firstmate!).briefs.sort((a, b) => a.task.localeCompare(b.task))).toEqual([
      { task: "garden-frost", project: "garden-planner", at: BRIEFED },
      { task: "recipe-scale", project: "recipe-box", at: BRIEFED },
    ]);
  });

  /** An archive of its own whose records a save has finished and a pass has read, and what a pass makes of them now. */
  const savedArchive = () => {
    const dir = mkdtempSync(join(root, "saved-"));
    const [home, live, own] = [join(dir, "firstmate"), join(dir, "t3.sqlite"), openAiUsage(join(dir, "ai-usage.sqlite"))];
    mkdirSync(join(home, "state"), { recursive: true });
    writeFileSync(join(home, "state", "t3-main-thread"), "thread-main\n");
    brief(join(home, "data"), "garden-frost", "garden-planner");
    t3Database(live, (insert) => {
      insert("threads", { thread_id: "thread-own", payload_json: { id: "thread-own", createdBy: "user", creationSource: "mobile", createdAt: at(0) } });
      t3Of(insert, "thread-own", OWN, OWN_PROMPTS);
    });
    saveRecords({ dataDir: dir, t3File: live, firstmateHome: home });
    const pass = (firstmateHome: string | null = home) => checkedRecords(own, dir, firstmateHome);
    pass();
    return { dir, home, live, pass, folder: recordsFolder(dir), close: () => own.close() };
  };

  it("stop a pass, and a save, that finds them not as they were saved", () => {
    const { dir, home, live, pass, folder, close } = savedArchive();
    try {
      expect(() => pass(null)).toThrow(/FIRSTMATE_HOME does not say where its home was/);
      // From here on the home is gone, so nothing lost can be written again from it.
      rmSync(home, { recursive: true });
      const save = () => saveRecords({ dataDir: dir, t3File: live, firstmateHome: home });
      /** Both refuse once `harm` is done to `path` of the records, and neither once it is put back. */
      const harmed = (path: string, harm: (file: string) => void, says: RegExp) => {
        const file = join(folder, path);
        const aside = join(dir, "aside");
        cpSync(file, aside, { recursive: true, preserveTimestamps: true });
        harm(file);
        expect(pass, path).toThrow(says);
        expect(save, path).toThrow(says);
        rmSync(file, { recursive: true, force: true });
        renameSync(aside, file);
        expect(pass, path).not.toThrow();
      };
      const written = "firstmate/data/garden-frost/launch-brief.md";
      const sql = (text: string) => (file: string) => {
        const record = new DatabaseSync(file);
        record.exec(text);
        record.close();
      };
      harmed("firstmate/state", (file) => rmSync(file, { recursive: true }), /not whole \(firstmate\/state\/t3-main-thread gone/);
      // As many files as before, and the task's name lost all the same.
      harmed(written, (file) => renameSync(file, `${file}.bak`), /launch-brief\.md gone/);
      // What else is in the folder is no record, though a save finds it there: taking it away stops nothing.
      save();
      pass();
      rmSync(join(folder, `${written}.bak`));
      expect(pass).not.toThrow();
      expect(save).not.toThrow();
      harmed(written, (file) => (truncateSync(file), utimesSync(file, BRIEFED / 1000, BRIEFED / 1000)), /launch-brief\.md changed/);
      harmed(written, (file) => utimesSync(file, BRIEFED / 1000 + 3_600, BRIEFED / 1000 + 3_600), /launch-brief\.md changed/);
      harmed("t3.sqlite", (file) => rmSync(file), /t3\.sqlite is gone/);
      harmed("t3.sqlite", sql("DELETE FROM orchestration_v2_projection_messages WHERE message_id = 'm-seeds'"), /orchestration_v2_projection_messages: 1 of 2/);
      harmed("t3.sqlite", sql("DROP TABLE orchestration_v2_projection_messages"), /has no message_id, .* in orchestration_v2_projection_messages/);
      harmed("t3.sqlite", (file) => {
        sql("ALTER TABLE orchestration_v2_projection_messages DROP COLUMN role")(file);
        // T3's live database is there and well, and its rows alone never pass for all there ever were.
        expect(() => readT3({ live, saved: file })).toThrow(/has no role in orchestration_v2_projection_messages/);
        expect(() => readT3Causes({ live, saved: file })).toThrow(/has no role in orchestration_v2_projection_messages/);
      }, /has no role in orchestration_v2_projection_messages/);
      // The whole folder lost and saved anew from what T3 still has: its own list is whole, and what passes read before was more.
      rmSync(folder, { recursive: true });
      saveRecords({ dataDir: dir, t3File: live, firstmateHome: null });
      expect(pass).toThrow(/not whole \(firstmate: 0 of 2\)/);
    } finally {
      close();
    }
  });

  it("are made whole again by a save that a cut-short one left between the two, while the home is there", () => {
    const { dir, home, live, pass, folder, close } = savedArchive();
    try {
      // The home's main thread changed, and a save copied it and got no further.
      for (const state of [join(home, "state"), join(folder, "firstmate", "state")]) writeFileSync(join(state, "t3-main-thread"), "thread-main-2\n");
      expect(pass).toThrow(/t3-main-thread changed/);
      saveRecords({ dataDir: dir, t3File: live, firstmateHome: home });
      expect(pass).not.toThrow();
    } finally {
      close();
    }
  });

  // Another program reads the saved work list by itself, once T3's is gone; T3 keeps its newest changes in the log beside it.
  it("hold T3's work list with what was only in its write-ahead log, in one file", () => {
    const dir = mkdtempSync(join(root, "work-"));
    const t3 = join(dir, "userdata");
    mkdirSync(t3);
    t3Database(join(t3, "statev2.sqlite"), () => {});
    const work = new DatabaseSync(join(t3, "work.sqlite"));
    try {
      work.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE work_items (id TEXT PRIMARY KEY, title TEXT NOT NULL); PRAGMA wal_checkpoint(TRUNCATE)");
      work.exec("INSERT INTO work_items VALUES ('w-1', 'Repot the basil')");
      expect(statSync(join(t3, "work.sqlite-wal")).size).toBeGreaterThan(0);
      saveRecords({ dataDir: dir, t3File: join(t3, "statev2.sqlite"), firstmateHome: null });
    } finally {
      work.close();
    }
    rmSync(t3, { recursive: true });
    expect(readdirSync(recordsFolder(dir)).sort()).toEqual(["saved.json", "t3.sqlite", "work.sqlite"]);
    const saved = new DatabaseSync(join(recordsFolder(dir), "work.sqlite"), { readOnly: true });
    expect(saved.prepare("SELECT id, title FROM work_items").all()).toEqual([{ id: "w-1", title: "Repot the basil" }]);
    saved.close();
  });
});

describe("the shapes T3 and the fork give their own lines", () => {
  it("are known by their first lines", () => {
    // A session start is T3's whatever its reason, or none: the note cannot say who pressed the button.
    expect(markerOf("T3 started a new session for this thread at the user's request. This turn is your session start.")).toBe("session-start");
    expect(markerOf("T3 started a new session for this thread because the previous one's prompt cache had expired. Then reply briefly.")).toBe("session-start");
    expect(markerOf("T3 started a new session for this thread. This turn is your session start: if your startup summary shows anything waiting, handle it.")).toBe("session-start");
    // The connector's prompts have no tags: its `self` is the marker's word, which is not a person's for any of these.
    expect(sentByAPerson("session-start")).toBe(false);
    expect(sentByAPerson(markerOf("T3 started a new session for this thread. Reply."))).toBe(false);
    expect(sentByAPerson(markerOf("Plant the beans next."))).toBe(true);
    expect(markerOf("The T3 server restarted at 2026-11-17T17:56:21.036Z.\nNo restart request was found. It may have crashed.")).toBe("harness-notice");
    expect(markerOf('[T3 Code: the agent in T3 thread "thread-w" sent this message, not the user.]\n\nDone.')).toBe("t3-agent");
    expect(markerOf('[T3 Code: the agent in T3 thread "thread-w" on linked environment "env-1" sent this message, not the user.]')).toBe("t3-agent");
    expect(markerOf('[T3 Code: scheduled task "task-briefing" sent this prompt, not the user typing in this chat.]\n\nMorning briefing.')).toBe("t3-scheduled");
    expect(markerOf("[T3 Code: this message came through T3 Code's tools, not from the user typing in this chat.]")).toBe("t3-tools");
    expect(markerOf("**Un-settled · Garden planner**\nkept-thread: thread-w\nthread-action: unsettled")).toBe("thread-action");
    expect(markerOf("**Reply · Garden planner**\nkept-thread: thread-w\n\nShip it.")).toBe("reply-box");
    // Words that only begin like one are someone's.
    expect(markerOf("**Snoozed** the alarm again, sorry")).toBeNull();
    expect(markerOf("T3 started a new session for this, I think")).toBeNull();
  });
});

describe("the guesses where T3 says nothing", () => {
  const record = (more: Partial<SessionRecord>): SessionRecord => ({ id: 1, origin: "claude-code", nativeId: "s", entrypoint: "cli", project: "/home/sample", at: 0, facts: {}, prompts: [], ...more });
  const who = (s: SessionRecord) => tagsOf(s, EMPTY_CONTEXT).filter((t) => t.family === "who" || t.family === "channel").map((t) => [t.family, t.value, t.rule]);

  it("take G's call agent passing his words to the bot for an agent's relay, not his voice", () => {
    expect(who(record({ origin: "grok-bot", entrypoint: "backstage", prompts: [{ id: 1, at: 0, facts: {} }] }))).toEqual([["who", "agent", "tool-record"], ["channel", "relay", "tool-record"]]);
    expect(who(record({ origin: "grok-bot", entrypoint: "call", prompts: [{ id: 1, at: 0, facts: {} }] }))).toEqual([["who", "human", "tool-record"], ["channel", "voice", "tool-record"]]);
  });

  it("take a worker's message into the main thread, which T3 marks as another thread's agent's, for the worker's", () => {
    const thread = (id: string, crewOf?: string) => [id, { id, createdBy: "agent", creationSource: "mcp", ...(crewOf ? { crewOf } : {}) }] as const;
    const context: RuleContext = {
      ...EMPTY_CONTEXT,
      t3: {
        threadOfSession: new Map([["s", "thread-main"]]),
        threads: new Map([thread("thread-main"), thread("thread-w", "thread-main")]),
        messagesOfSession: new Map([["s", [{ id: "m-w", thread: "thread-main", at: 0, createdBy: "agent", creationSource: "mcp", senderThread: "thread-w", notification: false }]]]),
        messageOfTurn: new Map([["s-a0", "m-w"]]),
      },
    };
    const s = record({ entrypoint: "sdk-ts", prompts: [{ id: 1, at: 0, facts: { marker: "t3-agent", replyEnd: "s-a0" } }] });
    const said = tagsOf(s, context).filter((t) => t.family === "who").map((t) => [t.value, t.rule, t.guess]);
    expect(said).toContainEqual(["worker", "t3-message", true]);
    expect(said).toContainEqual(["agent", "prompt-marker", true]);
    expect(said.filter(([, , guess]) => !guess)).toEqual([]);
  });

  it("take a slash command in a run nobody sits at for the program's", () => {
    const tags = who(record({ entrypoint: "sdk-cli", prompts: [{ id: 1, at: 0, facts: { marker: "command" } }] }));
    expect(tags).toContainEqual(["who", "system", "prompt-marker"]);
    expect(tags.find(([family]) => family === "who")).toEqual(["who", "system", "prompt-marker"]);
    expect(who(record({ entrypoint: "cli", prompts: [{ id: 1, at: 0, facts: { marker: "command" } }] }))).toContainEqual(["who", "human", "prompt-marker"]);
  });
});

// The bug: on 14 Dec, 503 prompts in Infinitary's crewmates' sessions were counted as the captain's typing, because their
// entrypoint was missing from the headless list (Claude Code ones) and Pi's record says entrypoint pi and source user.
describe("an Infinitary session is never the captain's typing", () => {
  const DATA = "/home/sample/Library/Application Support/infinitary";
  const record = (more: Partial<SessionRecord>): SessionRecord => ({ id: 1, origin: "claude-code", nativeId: "s", entrypoint: "infinitary", project: `${DATA}/worktrees/3a4b5c6d`, at: 0, facts: {}, prompts: [], ...more });
  const prompt = (facts = {}) => ({ id: 1, at: 0, facts: { source: "user", ...facts } });
  const who = (s: SessionRecord, context: RuleContext = EMPTY_CONTEXT) => tagsOf(s, context).filter((t) => t.family === "who" && t.target === "turn").map((t) => [t.value, t.rule, t.guess]);

  it("is told by its entrypoint, its account, or its file or folder under Infinitary's data folder", () => {
    expect(isInfinitarySession({ entrypoint: "infinitary", project: "/home/sample", facts: {} })).toBe(true);
    expect(isInfinitarySession({ entrypoint: "cli", project: "/home/sample", facts: { account: "infinitary-aa11bb22" } })).toBe(true);
    expect(isInfinitarySession({ entrypoint: "pi", project: "/home/sample", facts: { account: "infinitary" } })).toBe(true);
    expect(isInfinitarySession({ entrypoint: "pi", project: "/home/sample", file: `${DATA}/crewmates/3a4b5c6d/sessions/x.jsonl`, facts: {} }, DATA)).toBe(true);
    expect(isInfinitarySession({ entrypoint: "cli", project: `${DATA}/firstmate/home`, facts: {} }, DATA)).toBe(true);
    // Not the captain's own Pi or Claude, nor a folder that only begins like the data folder.
    expect(isInfinitarySession({ entrypoint: "pi", project: "/home/sample/Projects/infinitary", facts: { account: "pi" } }, DATA)).toBe(false);
    expect(isInfinitarySession({ entrypoint: "cli", project: `${DATA}-notes/x`, facts: { account: "claude" } }, DATA)).toBe(false);
  });

  it("takes a crewmate's prompt that looks typed for an agent's, whichever tool wrote it", () => {
    expect(who(record({ prompts: [prompt()] }))).toContainEqual(["agent", "tool-record", true]);
    // Pi's record: entrypoint pi, source user, which AT would seat at a terminal.
    const pi = who(record({ origin: "pi", entrypoint: "pi", facts: { account: "infinitary" }, prompts: [prompt()] }));
    expect(pi).toEqual([["agent", "tool-record", true]]);
    // A helper an Infinitary Pi session started is not seated at a terminal either.
    expect(who(record({ origin: "pi", entrypoint: "pi", facts: { account: "infinitary", subagent: true }, prompts: [prompt()] }))).toEqual([["agent", "tool-record", true]]);
    expect(who(record({ origin: "pi", entrypoint: "pi", facts: { account: "pi" }, project: "/home/sample/Projects/garden", prompts: [prompt()] }))).toEqual([["human", "tool-record", false]]);
  });

  it("takes the first mate's and a crewmate's sessions apart by where they live, and a task by firstmate.db", () => {
    const data = mkdtempSync(join(tmpdir(), "infinitary-data-"));
    try {
      const fm = new DatabaseSync(join(data, "firstmate.db"));
      fm.exec(`CREATE TABLE tasks (id TEXT PRIMARY KEY, "key" TEXT); INSERT INTO tasks VALUES ('3a4b5c6d', 'GRD-12'), ('9f8e7d6c', NULL)`);
      fm.close();
      const records = readInfinitary(data);
      const orchestrator = infinitaryOrchestrator(records);
      const kindOf = (s: Partial<SessionRecord>) => orchestrator.recordedKind(record({ ...s }), undefined);
      expect(kindOf({ project: join(data, "worktrees", "3a4b5c6d") })).toEqual({ kind: "worker", task: "GRD-12", guess: false, app: "infinitary" });
      expect(kindOf({ origin: "pi", entrypoint: "pi", facts: { account: "infinitary" }, file: join(data, "crewmates", "9f8e7d6c", "sessions", "x.jsonl"), project: "/elsewhere" })).toEqual({ kind: "worker", task: "9f8e7d6c", guess: false, app: "infinitary" });
      expect(kindOf({ project: join(data, "firstmate", "home") })).toEqual({ kind: "firstmate-main", guess: false, app: "infinitary" });
      // One that ran on another computer names that computer's folders, and the archive's copy its own: the task is still found.
      const elsewhere = "/home/other/Library/Application Support/infinitary/work/worktrees/3a4b5c6d";
      expect(kindOf({ project: elsewhere })).toEqual({ kind: "worker", task: "GRD-12", guess: false, app: "infinitary" });
      expect(kindOf({ project: "/elsewhere", file: "transcripts/infinitary/crewmates/3a4b5c6d/sessions/x.jsonl.zst" })).toEqual({ kind: "worker", task: "GRD-12", guess: false, app: "infinitary" });
      // An Infinitary session placed in neither is a worker by guess, never his own.
      expect(kindOf({ project: "/home/sample/Projects/garden" })).toEqual({ kind: "worker", guess: true, app: "infinitary" });
      // Not Infinitary's: nothing to say.
      expect(orchestrator.recordedKind(record({ entrypoint: "cli", project: "/home/sample/Projects/garden" }), undefined)).toBeUndefined();
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  });

  it("tags its sessions app infinitary and its prompts as nobody's typing, and settles self 0, through the retag", () => {
    const root2 = mkdtempSync(join(tmpdir(), "llm-infinitary-"));
    const data = join(root2, "infinitary");
    const db2 = openAiUsage(join(root2, "ai-usage.sqlite"));
    try {
      mkdirSync(data, { recursive: true });
      const fm = new DatabaseSync(join(data, "firstmate.db"));
      fm.exec(`CREATE TABLE tasks (id TEXT PRIMARY KEY, "key" TEXT); INSERT INTO tasks VALUES ('3a4b5c6d', 'GRD-12')`);
      fm.close();
      const source = Number(db2.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('llm', 'llm-warehouse', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
      const writer = new EventWriter(db2, "claude-code", source, {}, root2);
      writer.device({ kind: "device", key: "computer:test", name: "test", deviceKind: "computer" });
      /** A session as Infinitary's Claude account writes one: a prompt typed-looking (no promptSource), then its reply. */
      const made = (id: string, cwd: string, entrypoint: string, texts: string[], account = "infinitary-aa11bb22") => {
        const base = { sessionId: id, cwd, entrypoint, version: "2.1.300" };
        const lines = texts.flatMap((text, i) => [
          { ...base, type: "user", uuid: `${id}-u${i}`, timestamp: at(i), message: { role: "user", content: text } },
          { ...base, type: "assistant", uuid: `${id}-a${i}`, timestamp: at(i, 9), message: { id: `${id}-m${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: "Done." }], usage: { input_tokens: 10, output_tokens: 5 } } },
        ]);
        const session = readClaudeSession(`${id}.jsonl`, Buffer.from(lines.map((l) => JSON.stringify(l)).join("\n") + "\n"), { account, tally: () => {}, classify: classifierOf(null) });
        if (typeof session === "string") throw new Error(session);
        indexSession(db2, writer, session, "computer:test");
      };
      made("crew-1", join(data, "worktrees", "3a4b5c6d"), "infinitary", ["Background job finished: the tests passed.", "Launch brief (made up): water the plants."]);
      made("mate-1", join(data, "firstmate", "home"), "infinitary", ["\u2063FIRSTMATE_OP: v1 context: made-up envelope"]);
      // A session nothing links to anyone: an entrypoint no tool says an interactive person sits at.
      made("loose-1", "/home/sample/Projects/garden", "sdk-py-next", ["Tidy the beds."], "claude");
      retag(db2, { ...EMPTY_CONTEXT, orchestrator: composeProvenance([infinitaryProvenance(data)])!.read() }, 1_000);
      const tag = (native: string, family: string) => (db2.prepare(`SELECT value FROM llm_tag t JOIN event e ON e.detail = CASE WHEN t.target = 'turn' THEN 'llm_turn' ELSE 'llm_session' END AND e.detail_id = t.target_id WHERE e.native_id = ? AND t.family = ? AND t.chosen = 1`).get(native, family) as { value: string } | undefined)?.value;
      expect(["app", "session", "task"].map((f) => tag("crew-1", f))).toEqual(["infinitary", "worker", "GRD-12"]);
      expect(["app", "session"].map((f) => tag("mate-1", f))).toEqual(["infinitary", "firstmate-main"]);
      expect(["crew-1-u0", "crew-1-u1", "mate-1-u0", "loose-1-u0"].map((n) => tag(n, "who"))).toEqual(["agent", "agent", "system", "unknown"]);
      expect(db2.prepare("SELECT count(*) AS n FROM event WHERE kind = 'llm_prompt' AND self = 1").get()).toEqual({ n: 0 });
    } finally {
      db2.close();
      rmSync(root2, { recursive: true, force: true });
    }
  });

  it("does not settle self 1 on a guessed human in a session nobody sits at, and does in one someone does", () => {
    const root2 = mkdtempSync(join(tmpdir(), "llm-settle-"));
    const db2 = openAiUsage(join(root2, "ai-usage.sqlite"));
    try {
      const source = Number(db2.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('llm', 'llm-warehouse', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
      const writer = new EventWriter(db2, "claude-code", source, {}, root2);
      writer.device({ kind: "device", key: "computer:test", name: "test", deviceKind: "computer" });
      for (const id of ["prog-1", "term-1"]) {
        const session = readClaudeSession(`${id}.jsonl`, sessionFile(id, "/home/sample/Projects/garden", [{ text: "Hello there.", minute: 0 }]), { account: "claude", tally: () => {}, classify: classifierOf(null) });
        if (typeof session === "string") throw new Error(session);
        indexSession(db2, writer, session, "computer:test");
      }
      const idOf = (native: string, detail: string) => (db2.prepare("SELECT detail_id AS id FROM event WHERE native_id = ? AND detail = ?").get(native, detail) as { id: number }).id;
      const tagRow = db2.prepare("INSERT INTO llm_tag (target, target_id, family, value, rule, guess, at) VALUES (?, ?, ?, ?, 'test', ?, 0)");
      tagRow.run("session", idOf("prog-1", "llm_session"), "app", "program", 0);
      tagRow.run("session", idOf("term-1", "llm_session"), "app", "terminal", 0);
      for (const id of ["prog-1", "term-1"]) tagRow.run("turn", idOf(`${id}-u0`, "llm_turn"), "who", "human", 1);
      choose(db2);
      expect(settleSelf(db2)).toBe(1);
      expect(["prog-1-u0", "term-1-u0"].map((n) => (db2.prepare("SELECT self FROM event WHERE native_id = ?").get(n) as { self: number }).self)).toEqual([0, 1]);
      expect(sessionRecords(db2).find((r) => r.nativeId === "prog-1")?.file).toMatch(/prog-1\.jsonl$/);
    } finally {
      db2.close();
      rmSync(root2, { recursive: true, force: true });
    }
  });
});
