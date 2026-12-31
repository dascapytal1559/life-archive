// What the tag rules (rules.ts) know beyond the index, read fresh at each retag and only read, never changed:
//
//   T3 Code's own database (T3_CODE_STATE, .env.example; none when unset; opened read-only, in one read transaction through its
//   write-ahead log, so what is read is what T3 had committed): each thread (who made it and from where: createdBy, creationSource; the thread it is a
//   crew of, crewOf; the decision it asks, decisionOf), the provider session each of its threads runs (Claude Code's
//   session id, Codex's thread id: nativeThreadRef.nativeId), each run (its user message and when it started) and each
//   user message: who sent it and from where (createdBy user or agent; creationSource web, mobile, mcp, provider,
//   server, the last also T3's import of its older history), the thread that sent it (senderThreadId), whether it is a
//   notice (notification) or a scheduled task's (scheduledTaskId), and the device stamp T3 puts on what it accepts from a
//   client (origin: { surface, deviceType, appVersion }), when it has one; and each provider turn's own id in the tool's
//   file (nativeTurnRef: for Claude Code its reply's last entry), with the message whose run it was. Never a message's text.
//   With it, the archive's saved copy of the same tables (savedRecords.ts), which holds what T3 has deleted since.
//   An agent orchestrator's records, where the installation configures one (provenance.ts; FirstMate's, firstmate.ts,
//   by FIRSTMATE_HOME): none when it configures none.

import type { DatabaseSync } from "node:sqlite";
import { pathSetting } from "life-archive/sdk/server.ts";
import { configuredProvenance, type Orchestrator, type Provenance } from "./provenance.ts";
import { readingT3, type SavedRecords, savedRecords, type T3Files } from "./savedRecords.ts";

export interface T3Message {
  id: string;
  thread: string;
  /** When its run started: when its prompt reached the agent. */
  at: number;
  createdBy: string;
  creationSource: string;
  senderThread?: string;
  notification: boolean;
  /** Sent by one of T3's scheduled tasks. */
  scheduled?: boolean;
  /** T3's device stamp (origin.deviceType, origin.surface), when it has one. */
  deviceType?: string;
  surface?: string;
}

export interface T3Thread {
  id: string;
  createdBy: string;
  creationSource: string;
  crewOf?: string;
  decisionOf?: string;
}

export interface RuleContext {
  t3: {
    /** The thread each provider session (by its own id: a Claude Code session's, a Codex thread's) runs in. */
    threadOfSession: Map<string, string>;
    threads: Map<string, T3Thread>;
    /** Each provider session's runs' user messages (each run's own: the one that started it and those steered into it), in time order. */
    messagesOfSession: Map<string, T3Message[]>;
    /**
     * The message whose run each provider turn was, by the turn's own id in the tool's file (T3's nativeTurnRef; for a
     * Claude Code turn, its reply's last entry, which the warehouse keeps as the prompt's `replyEnd`).
     */
    messageOfTurn: Map<string, string>;
    /** Why T3's database could not be read, when it could not: the rules then run without it. */
    problem?: string;
  };
  /** The configured orchestrator's records, as the rules ask them (provenance.ts), or null when none is configured. */
  orchestrator: Orchestrator | null;
}

const noT3 = (): RuleContext["t3"] => ({ threadOfSession: new Map(), threads: new Map(), messagesOfSession: new Map(), messageOfTurn: new Map() });

export const EMPTY_CONTEXT: RuleContext = { t3: noT3(), orchestrator: null };

const parse = (text: string | null): Record<string, unknown> => {
  try {
    const value = JSON.parse(text ?? "") as unknown;
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const str = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/**
 * T3's threads, sessions, runs and messages from its database and its saved record (see the top of this file); none when
 * neither is there, and why the live one could not be read, when it could not (readingT3). Opened read-only, through its
 * write-ahead log, as T3 keeps writing it: a consistent read of what T3 has committed.
 */
export function readT3(files: T3Files): RuleContext["t3"] {
  const { records, problem } = readingT3(files, t3From);
  return { ...(records ?? noT3()), ...(problem ? { problem } : {}) };
}

/**
 * The provider sessions T3 runs or ran (each its tool's own id: a Claude Code session's), read as readT3 reads them; none
 * when neither file is there, or the live one cannot be read and none is saved. What the llm-sessions connector asks of a session
 * run through the Agent SDK: T3 runs its threads so, and someone is at them.
 */
export function t3Sessions(files: T3Files): Set<string> {
  const { records } = readingT3(files, (db) => {
    const sessions = new Set<string>();
    for (const row of db.prepare("SELECT payload_json FROM orchestration_v2_projection_provider_threads").all() as Array<{ payload_json: string }>) {
      const native = str((parse(row.payload_json).nativeThreadRef as { nativeId?: unknown } | undefined)?.nativeId);
      if (native) sessions.add(native);
    }
    return sessions;
  });
  return records ?? new Set();
}

function t3From(db: DatabaseSync): RuleContext["t3"] {
  const t3 = noT3();
  for (const row of db.prepare("SELECT thread_id, payload_json FROM orchestration_v2_projection_threads").all() as Array<{ thread_id: string; payload_json: string }>) {
    const p = parse(row.payload_json);
    t3.threads.set(row.thread_id, {
      id: row.thread_id, createdBy: str(p.createdBy) ?? "unknown", creationSource: str(p.creationSource) ?? "unknown",
      ...(str(p.crewOf) ? { crewOf: str(p.crewOf) } : {}), ...(str(p.decisionOf) ? { decisionOf: str(p.decisionOf) } : {}),
    });
  }
  const sessionOfProvider = new Map<string, string>();
  for (const row of db.prepare("SELECT provider_thread_id, thread_id, payload_json FROM orchestration_v2_projection_provider_threads").all() as Array<{ provider_thread_id: string; thread_id: string; payload_json: string }>) {
    const native = str((parse(row.payload_json).nativeThreadRef as { nativeId?: unknown } | undefined)?.nativeId);
    if (!native) continue;
    sessionOfProvider.set(row.provider_thread_id, native);
    t3.threadOfSession.set(native, row.thread_id);
  }
  // Each run: its thread, its provider session, when it started and its stamp. A user message belongs to the run its
  // own run_id names, which T3 sets for the message that started the run and for each it steered into the run while
  // it ran (or queued and promoted into it); the run's userMessageId names only the one that started it now. One with
  // no run_id belongs to the run it started.
  const runs = new Map<string, { thread: string; session: string | undefined; at: number; startedBy: string | undefined; origin: unknown }>();
  const startedBy = new Map<string, string>();
  const runStartedBy = new Map<string, string>();
  for (const row of db.prepare("SELECT run_id, thread_id, provider_thread_id, payload_json FROM orchestration_v2_projection_runs").all() as Array<{ run_id: string; thread_id: string; provider_thread_id: string | null; payload_json: string }>) {
    const run = parse(row.payload_json);
    if (str(run.userMessageId)) {
      startedBy.set(row.run_id, run.userMessageId as string);
      runStartedBy.set(run.userMessageId as string, row.run_id);
    }
    runs.set(row.run_id, {
      thread: row.thread_id, session: row.provider_thread_id ? sessionOfProvider.get(row.provider_thread_id) : undefined,
      at: Date.parse(str(run.startedAt) ?? str(run.requestedAt) ?? ""), startedBy: str(run.userMessageId), origin: run.origin,
    });
  }
  for (const row of db.prepare("SELECT message_id, run_id, created_at, payload_json FROM orchestration_v2_projection_messages WHERE role = 'user'").all() as Array<{ message_id: string; run_id: string | null; created_at: string; payload_json: string }>) {
    const runId = row.run_id ?? runStartedBy.get(row.message_id);
    const run = runId === undefined ? undefined : runs.get(runId);
    const message = parse(row.payload_json);
    // The message that started its run is at the run's start, as the tool's file has it; one steered in, at its own time.
    const at = run?.startedBy === row.message_id ? run.at : Date.parse(row.created_at);
    if (!run?.session || !Number.isFinite(at)) continue;
    const origin = (message.origin ?? run.origin) as { deviceType?: unknown; surface?: unknown } | undefined;
    const list = t3.messagesOfSession.get(run.session) ?? [];
    list.push({
      id: row.message_id, thread: run.thread, at,
      createdBy: str(message.createdBy) ?? "unknown", creationSource: str(message.creationSource) ?? "unknown",
      ...(str(message.senderThreadId) ? { senderThread: str(message.senderThreadId) } : {}),
      notification: message.notification !== undefined && message.notification !== null,
      ...(str(message.scheduledTaskId) ? { scheduled: true } : {}),
      ...(str(origin?.deviceType) ? { deviceType: str(origin?.deviceType) } : {}),
      ...(str(origin?.surface) ? { surface: str(origin?.surface) } : {}),
    });
    t3.messagesOfSession.set(run.session, list);
  }
  for (const list of t3.messagesOfSession.values()) list.sort((a, b) => a.at - b.at);
  for (const row of db.prepare(
    `SELECT a.run_id, json_extract(t.payload_json, '$.nativeTurnRef.nativeId') AS native FROM orchestration_v2_projection_provider_turns t
     JOIN orchestration_v2_projection_run_attempts a ON a.attempt_id = t.run_attempt_id`,
  ).all() as Array<{ run_id: string; native: string | null }>) {
    const message = startedBy.get(row.run_id);
    if (row.native && message) t3.messageOfTurn.set(row.native, message);
  }
  return t3;
}

/**
 * The context on this machine: T3 Code's database (T3_CODE_STATE, as ../transcripts.ts takes it; none unless named) with
 * its saved record, and the configured orchestrator's records (provenance.ts: FirstMate's when FIRSTMATE_HOME names its
 * home), none unless one is configured.
 */
export function readContext(
  { t3File = pathSetting("T3_CODE_STATE") ?? null, saved = savedRecords(), provenance = configuredProvenance({ saved }) }: { t3File?: string | null; saved?: SavedRecords; provenance?: Provenance | null } = {},
): RuleContext {
  return { t3: readT3({ live: t3File, saved: saved.t3 }), orchestrator: provenance?.read() ?? null };
}
