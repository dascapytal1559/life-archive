// The work-cause import (docs/events.md's "Which prompt caused the work"): which prompt caused which work, kept in the
// LLM warehouse by native ids so it outlives T3's own history and the orchestrator's records. Each pass of the warehouse
// (pass.ts) runs it after the sessions' import and before the retag. Never a word of content: T3's messages are read
// field by field (json_extract), never their text, and the orchestrator's records by their headers alone.
//
// What it keeps, in the module's database (../db.ts):
//   llm_t3_prompt  each user-role message T3 has (T3_CODE_STATE, read-only, as context.ts reads it): who sent it and
//                  from where (createdBy, creationSource, T3's device stamp, the sending thread, a notice, a scheduled
//                  task's), whether its thread works for another (crewOf), and for one that started a run, the
//                  provider session it ran in, when, and the warehouse prompt it became (matched below)
//   llm_t3_turn    each provider turn T3 has (one attempt of a run): its run and starting prompt, the provider session
//                  and turn by the tool's own ids, and T3's usage status for its tokens (complete, partial, unavailable,
//                  absent). Its tokens are not kept: the warehouse's are the tools' own, and one count is kept
//   llm_cause      every recorded cause: T3's causedBy on a thread an agent launched and on a message it sent, T3's
//                  delegate_task (the parent's run; its starting prompt the cause, exact only when that run had one
//                  prompt), and the orchestrator's records (provenance.ts: FirstMate's tasks, steers and notes)
// A row stays when its source forgets it (T3 deletes a thread, FirstMate tears a task down); each import brings the rows
// it finds up to date and says when it last found them (last_seen).
//
// The match (rules.ts's matchMessages, the tag rules' own): a T3 prompt became the warehouse prompt whose reply's last
// entry is T3's id for its run's provider turn (`native-turn`, `exact`), else the prompt of its provider session nearest
// its run's start, within two minutes, each once (`session-time`, `inferred`). attribution.ts follows the causes from a
// reply's prompt to the one that started the work.

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { type Db, readOnlyAddress, transaction } from "life-archive/sdk/server.ts";
import { causeRefOf, type Provenance, type RecordedCause } from "./provenance.ts";
import { matchMessages } from "./rules.ts";

/** A T3 user message as llm_t3_prompt keeps it, before the match. */
export interface T3PromptRow {
  message: string;
  thread: string;
  run: string | null;
  at: number;
  createdBy: string | null;
  creationSource: string | null;
  surface: string | null;
  deviceType: string | null;
  senderThread: string | null;
  notification: boolean;
  scheduled: boolean;
  crew: boolean;
  session: string | null;
  startedAt: number | null;
}

/** A T3 provider turn as llm_t3_turn keeps it. */
export interface T3TurnRow {
  providerTurn: string;
  thread: string;
  run: string | null;
  attempt: string | null;
  prompt: string | null;
  driver: string | null;
  session: string | null;
  nativeTurn: string | null;
  nativeStrength: string | null;
  status: string | null;
  startedAt: number | null;
  completedAt: number | null;
  usageStatus: string;
}

export interface T3CauseRecords {
  prompts: T3PromptRow[];
  turns: T3TurnRow[];
  causes: RecordedCause[];
  /** Why T3's database could not be read, when it could not. */
  problem?: string;
}

const msOf = (text: string | null): number | null => {
  const ms = text === null ? NaN : Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
};

/** T3's prompts, provider turns and causes from its database at `file` (see the top of this file); none when it is not there, and none, with why, when it cannot be read. */
export function readT3Causes(file: string): T3CauseRecords {
  if (!existsSync(file)) return { prompts: [], turns: [], causes: [] };
  try {
    const db = new DatabaseSync(readOnlyAddress(file), { readOnly: true, timeout: 5_000 });
    try {
      db.exec("BEGIN");
      const records = readFrom(db);
      db.exec("COMMIT");
      return records;
    } finally {
      db.close();
    }
  } catch (error) {
    return { prompts: [], turns: [], causes: [], problem: `T3's database (${file}) could not be read: ${(error as Error).message}` };
  }
}

type Row = Record<string, string | number | null>;
const s = (row: Row, key: string) => (typeof row[key] === "string" && row[key] !== "" ? (row[key] as string) : null);

function readFrom(db: DatabaseSync): T3CauseRecords {
  const all = (sql: string) => db.prepare(sql).all() as Row[];
  const causes: RecordedCause[] = [];
  const recorded = (effect: "thread" | "message", effectId: string, effectThread: string, raw: string | null, at: number | null) => {
    const cause = raw === null ? null : causeRefOf(raw);
    if (cause) causes.push({ source: "t3", effect, effectId, effectThread, cause, method: "recorded", confidence: "exact", ...(at !== null ? { at } : {}) });
  };

  const crew = new Set<string>();
  for (const row of all(`SELECT thread_id, json_extract(payload_json, '$.crewOf') AS crew_of, json_extract(payload_json, '$.causedBy') AS caused_by,
      json_extract(payload_json, '$.createdAt') AS created_at FROM orchestration_v2_projection_threads`)) {
    const thread = s(row, "thread_id")!;
    if (s(row, "crew_of")) crew.add(thread);
    recorded("thread", thread, thread, s(row, "caused_by"), msOf(s(row, "created_at")));
  }
  const sessionOf = new Map<string, { session: string | null; driver: string | null }>();
  for (const row of all(`SELECT provider_thread_id, driver, json_extract(payload_json, '$.nativeThreadRef.nativeId') AS native,
      json_extract(payload_json, '$.nativeThreadRef.driver') AS native_driver FROM orchestration_v2_projection_provider_threads`)) {
    sessionOf.set(s(row, "provider_thread_id")!, { session: s(row, "native"), driver: s(row, "driver") ?? s(row, "native_driver") });
  }
  /** Each run: its thread, starting prompt, provider session, start and T3's device stamp. */
  const runs = new Map<string, { thread: string; prompt: string | null; session: string | null; startedAt: number | null; surface: string | null; deviceType: string | null }>();
  const startedBy = new Map<string, string>();
  for (const row of all(`SELECT run_id, thread_id, provider_thread_id, requested_at, json_extract(payload_json, '$.startedAt') AS started_at,
      json_extract(payload_json, '$.userMessageId') AS prompt, json_extract(payload_json, '$.origin.surface') AS surface,
      json_extract(payload_json, '$.origin.deviceType') AS device_type FROM orchestration_v2_projection_runs`)) {
    const run = s(row, "run_id")!;
    const prompt = s(row, "prompt");
    const provider = s(row, "provider_thread_id");
    runs.set(run, { thread: s(row, "thread_id")!, prompt, session: provider ? sessionOf.get(provider)?.session ?? null : null, startedAt: msOf(s(row, "started_at")) ?? msOf(s(row, "requested_at")),
      surface: s(row, "surface"), deviceType: s(row, "device_type") });
    if (prompt) startedBy.set(prompt, run);
  }

  const prompts: T3PromptRow[] = [];
  const promptsOfRun = new Map<string, number>();
  for (const row of all(`SELECT message_id, thread_id, run_id, created_at,
      json_extract(payload_json, '$.createdBy') AS created_by, json_extract(payload_json, '$.creationSource') AS creation_source,
      json_extract(payload_json, '$.origin') IS NOT NULL AS stamped, json_extract(payload_json, '$.origin.surface') AS surface,
      json_extract(payload_json, '$.origin.deviceType') AS device_type, json_extract(payload_json, '$.senderThreadId') AS sender_thread, json_extract(payload_json, '$.notification') IS NOT NULL AS notification,
      json_extract(payload_json, '$.scheduledTaskId') IS NOT NULL AS scheduled, json_extract(payload_json, '$.causedBy') AS caused_by
      FROM orchestration_v2_projection_messages WHERE role = 'user'`)) {
    const message = s(row, "message_id")!;
    const thread = s(row, "thread_id")!;
    const at = msOf(s(row, "created_at"));
    if (at === null) continue;
    const run = s(row, "run_id");
    if (run) promptsOfRun.set(run, (promptsOfRun.get(run) ?? 0) + 1);
    const started = startedBy.get(message);
    const startedRun = started ? runs.get(started) : undefined;
    // The run it belongs to (its run_id: the run it started, or the one it was steered into; else the run it started),
    // whose session is its own; and whether it started that run.
    const ownRun = run ? runs.get(run) : startedRun;
    const startedOwn = started !== undefined && (run === null || started === run);
    // T3's stamp is the message's, else its run's, as the tag rules read it (context.ts), so a prompt's device and its cause agree.
    const stamp = row.stamped === 1 ? { surface: s(row, "surface"), deviceType: s(row, "device_type") } : { surface: ownRun?.surface ?? null, deviceType: ownRun?.deviceType ?? null };
    prompts.push({
      message, thread, run, at,
      createdBy: s(row, "created_by"), creationSource: s(row, "creation_source"), ...stamp,
      senderThread: s(row, "sender_thread"), notification: row.notification === 1, scheduled: row.scheduled === 1, crew: crew.has(thread),
      // It reached its session as its run started, for the one that started it; at its own time, for one steered in.
      session: ownRun?.session ?? null,
      startedAt: ownRun?.session ? (startedOwn ? ownRun.startedAt : at) : null,
    });
    recorded("message", message, thread, s(row, "caused_by"), at);
  }

  const runOfAttempt = new Map(all("SELECT attempt_id, run_id FROM orchestration_v2_projection_run_attempts").map((row) => [s(row, "attempt_id")!, s(row, "run_id")]));
  const turns: T3TurnRow[] = all(`SELECT provider_turn_id, thread_id, provider_thread_id, run_attempt_id, status, started_at, completed_at,
      json_extract(payload_json, '$.nativeTurnRef.nativeId') AS native_turn, json_extract(payload_json, '$.nativeTurnRef.strength') AS native_strength,
      json_extract(payload_json, '$.nativeTurnRef.driver') AS native_driver, json_extract(payload_json, '$.turnTokenUsage.usageStatus') AS usage_status
      FROM orchestration_v2_projection_provider_turns`).map((row) => {
    const attempt = s(row, "run_attempt_id");
    const run = attempt ? runOfAttempt.get(attempt) ?? null : null;
    const provider = sessionOf.get(s(row, "provider_thread_id")!);
    return {
      providerTurn: s(row, "provider_turn_id")!, thread: s(row, "thread_id")!, run, attempt, prompt: run ? runs.get(run)?.prompt ?? null : null,
      driver: provider?.driver ?? s(row, "native_driver"), session: provider?.session ?? null,
      nativeTurn: s(row, "native_turn"), nativeStrength: s(row, "native_strength"), status: s(row, "status"),
      startedAt: msOf(s(row, "started_at")), completedAt: msOf(s(row, "completed_at")), usageStatus: s(row, "usage_status") ?? "absent",
    };
  });

  // A thread T3's delegate_task started for an agent's run: that run's starting prompt caused it, for sure only when no other prompt joined the run.
  for (const row of all("SELECT subagent_id, thread_id, run_id, child_thread_id, started_at FROM orchestration_v2_projection_subagents WHERE origin = 'app_owned' AND child_thread_id IS NOT NULL AND run_id IS NOT NULL")) {
    const run = s(row, "run_id")!;
    const prompt = runs.get(run)?.prompt ?? null;
    const at = msOf(s(row, "started_at"));
    causes.push({
      source: "t3", effect: "delegation", effectId: s(row, "subagent_id")!, effectThread: s(row, "child_thread_id")!,
      cause: { thread: s(row, "thread_id")!, run, ...(prompt ? { message: prompt } : {}) },
      method: "delegation", confidence: prompt && (promptsOfRun.get(run) ?? 0) <= 1 ? "exact" : "inferred", ...(at !== null ? { at } : {}),
    });
  }
  return { prompts, turns, causes };
}

export interface CauseResult {
  prompts: number;
  turns: number;
  causes: Record<string, number>;
  /** T3 prompts matched to a warehouse prompt, of those that started a run in a provider session. */
  matched: number;
  matchable: number;
  problems: string[];
}

/**
 * One import (see the top of this file): T3's records from `t3File` (none when null) and the orchestrator's causes
 * (none without one), written and matched in one transaction. A T3 that cannot be read is a problem said, not a stop.
 */
export function importCauses(db: Db, { t3File, provenance, now = Date.now }: { t3File: string | null; provenance: Provenance | null; now?: () => number }): CauseResult {
  const t3 = t3File === null ? { prompts: [], turns: [], causes: [] } : readT3Causes(t3File);
  const problems = t3.problem ? [t3.problem] : [];
  let orchestrated: RecordedCause[] = [];
  try {
    orchestrated = provenance?.causes?.() ?? [];
  } catch (error) {
    problems.push(`the orchestrator's records could not be read: ${(error as Error).message}`);
  }
  const seen = now();
  const causes = [...t3.causes, ...orchestrated];
  const result: CauseResult = { prompts: t3.prompts.length, turns: t3.turns.length, causes: {}, matched: 0, matchable: 0, problems };
  for (const c of causes) result.causes[`${c.source} ${c.effect}`] = (result.causes[`${c.source} ${c.effect}`] ?? 0) + 1;
  transaction(db, () => {
    writePrompts(db, t3.prompts, seen);
    writeTurns(db, t3.turns, seen);
    writeCauses(db, causes, seen);
    Object.assign(result, matchPrompts(db));
  });
  return result;
}

const flag = (b: boolean) => (b ? 1 : 0);

function writePrompts(db: Db, prompts: T3PromptRow[], seen: number): void {
  const upsert = db.prepare(
    `INSERT INTO llm_t3_prompt (message, thread, run, at, created_by, creation_source, surface, device_type, sender_thread, notification, scheduled, crew, session, started_at, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (message) DO UPDATE SET thread = excluded.thread, run = excluded.run, at = excluded.at, created_by = excluded.created_by,
       creation_source = excluded.creation_source, surface = excluded.surface, device_type = excluded.device_type, sender_thread = excluded.sender_thread,
       notification = excluded.notification, scheduled = excluded.scheduled, crew = excluded.crew,
       session = coalesce(excluded.session, session), started_at = coalesce(excluded.started_at, started_at), last_seen = excluded.last_seen`,
  );
  for (const p of prompts) {
    upsert.run(p.message, p.thread, p.run, p.at, p.createdBy, p.creationSource, p.surface, p.deviceType, p.senderThread, flag(p.notification), flag(p.scheduled), flag(p.crew), p.session, p.startedAt, seen, seen);
  }
}

function writeTurns(db: Db, turns: T3TurnRow[], seen: number): void {
  const upsert = db.prepare(
    `INSERT INTO llm_t3_turn (provider_turn, thread, run, attempt, prompt, driver, session, native_turn, native_strength, status, started_at, completed_at, usage_status, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (provider_turn) DO UPDATE SET thread = excluded.thread, run = coalesce(excluded.run, run), attempt = coalesce(excluded.attempt, attempt),
       prompt = coalesce(excluded.prompt, prompt), driver = coalesce(excluded.driver, driver), session = coalesce(excluded.session, session),
       native_turn = excluded.native_turn, native_strength = excluded.native_strength, status = excluded.status, started_at = excluded.started_at,
       completed_at = excluded.completed_at, usage_status = excluded.usage_status, last_seen = excluded.last_seen`,
  );
  for (const t of turns) {
    upsert.run(t.providerTurn, t.thread, t.run, t.attempt, t.prompt, t.driver, t.session, t.nativeTurn, t.nativeStrength, t.status, t.startedAt, t.completedAt, t.usageStatus, seen, seen);
  }
}

function writeCauses(db: Db, causes: RecordedCause[], seen: number): void {
  const upsert = db.prepare(
    `INSERT INTO llm_cause (source, effect, effect_id, effect_thread, cause_thread, cause_run, cause_message, method, confidence, at, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source, effect, effect_id) DO UPDATE SET effect_thread = coalesce(excluded.effect_thread, effect_thread), cause_thread = excluded.cause_thread,
       cause_run = excluded.cause_run, cause_message = excluded.cause_message, method = excluded.method, confidence = excluded.confidence,
       at = coalesce(excluded.at, at), last_seen = excluded.last_seen`,
  );
  for (const c of causes) {
    upsert.run(c.source, c.effect, c.effectId, c.effectThread ?? null, c.cause.thread, c.cause.run ?? null, c.cause.message ?? null, c.method, c.confidence, c.at ?? null, seen, seen);
  }
}

/**
 * Matches every kept T3 prompt of a run in a provider session (the one that started it, and each steered into it; those
 * T3 has forgotten too) to the warehouse prompt it became, a session at a time; a prompt that matches nothing has its
 * match taken off.
 */
function matchPrompts(db: Db): { matched: number; matchable: number } {
  const t3 = db.prepare("SELECT message, session, started_at FROM llm_t3_prompt WHERE session IS NOT NULL AND started_at IS NOT NULL").all() as Array<{ message: string; session: string; started_at: number }>;
  const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  const bySession = new Map<string, Array<{ id: string; at: number }>>();
  for (const p of t3) push(bySession, p.session, { id: p.message, at: p.started_at });
  const warehouse = new Map<string, Array<{ id: number; at: number; nativeId: string; replyEnd: string | null }>>();
  for (const row of db.prepare(
    `SELECT se.native_id AS session, t.id, e.at, e.native_id, json_extract(t.facts, '$.replyEnd') AS reply_end FROM event se
     JOIN llm_turn t ON t.session_id = se.detail_id AND t.role = 'prompt'
     JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = t.id
     WHERE se.detail = 'llm_session' AND se.native_id IN (SELECT DISTINCT session FROM llm_t3_prompt WHERE session IS NOT NULL)`,
  ).all() as Array<{ session: string; id: number; at: number; native_id: string; reply_end: string | null }>) {
    push(warehouse, row.session, { id: row.id, at: row.at, nativeId: row.native_id, replyEnd: row.reply_end });
  }
  // The message whose run each provider turn was, by T3's id for the turn: a prompt whose reply ends there became it.
  const messageOfTurn = new Map((db.prepare("SELECT native_turn, prompt FROM llm_t3_turn WHERE native_turn IS NOT NULL AND prompt IS NOT NULL").all() as Array<{ native_turn: string; prompt: string }>)
    .map((row) => [row.native_turn, row.prompt]));
  db.prepare("UPDATE llm_t3_prompt SET turn = NULL, match_method = NULL, confidence = NULL WHERE turn IS NOT NULL").run();
  const set = db.prepare("UPDATE llm_t3_prompt SET turn = ?, match_method = ?, confidence = ? WHERE message = ?");
  let matched = 0;
  for (const [session, messages] of bySession) {
    const prompts = warehouse.get(session);
    if (!prompts) continue;
    const nativeOf = new Map(prompts.map((p) => [p.id, p.nativeId]));
    for (const [turnId, { message, exact }] of matchMessages(prompts, messages, (p) => (p.replyEnd ? messageOfTurn.get(p.replyEnd) : undefined))) {
      set.run(nativeOf.get(turnId)!, exact ? "native-turn" : "session-time", exact ? "exact" : "inferred", message.id);
      matched++;
    }
  }
  return { matched, matchable: t3.length };
}
