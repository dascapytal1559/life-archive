// An agent orchestrator's provenance: what an orchestrator that runs agents' sessions (its own, its workers', its
// peers') knows of them beyond the tools' files and T3's records, for the tag rules (rules.ts). It is optional and
// configured by the installation: none unless one is named, and then the rules give only the tools' and T3's tags.
//
// It answers two things. At the import, what a prompt's text is by the orchestrator's own shapes (its launch briefs,
// doorbells and wake-ups), of which the warehouse keeps only the marker (markers.ts). At each retag, from its records
// read fresh, the narrow questions the rules ask it (Orchestrator): what one of its markers says, which sessions are
// its workers' and its own, which of a session's senders it knows, and which folders are its projects'.
//
// Two adapters, composed: FirstMate's (firstmate.ts), configured by FIRSTMATE_HOME (.env.example, in .env.local), and
// Infinitary's (infinitaryProvenance.ts), which needs no setting: its data folder is where the app keeps it
// (infinitary.ts), and it is only there when that folder is. Infinitary's answers come first: a session in its folder
// is its, whatever FirstMate's records say of the prompts in it.

import { existsSync } from "node:fs";
import { pathSetting } from "life-archive/sdk/server.ts";
import { infinitaryData } from "../infinitary.ts";
import { firstmateProvenance } from "./firstmate.ts";
import { infinitaryProvenance } from "./infinitaryProvenance.ts";
import type { SessionKind, SessionRecord } from "./rules.ts";
import { type SavedRecords, savedRecords } from "./savedRecords.ts";

/** What a prompt's marker says of who sent it and how, and whether that is a guess; null for a tool's own line, which is no prompt. */
export interface Said {
  who: string;
  channel: string;
  guess?: boolean;
}

export interface Provenance {
  /** What a prompt's text is by the orchestrator's own shapes, or null; read at the import, only the marker kept. */
  markerOf(text: string): string | null;
  /**
   * Whether a session whose prompts carry these markers (in order, undefined for none) is one of its workers', by the
   * markers alone: what the llm-sessions connector asks to leave a worker's session out, live, with no records read.
   */
  begunAsWorker(markers: ReadonlyArray<string | undefined>): boolean;
  /** Its records, read fresh for one retag, as the rules ask them. */
  read(): Orchestrator;
  /** The causes its records name for the work it started (causes.ts keeps them), read fresh at each import; none when it records none. */
  causes?(): RecordedCause[];
}

/** The T3 prompt a record names as the cause of some work: its thread, and its run and message when the record says them. */
export interface CauseRef {
  thread: string;
  run?: string;
  message?: string;
}

/** One recorded cause (a row of llm_cause, causes.ts): which work, whose record says it, and the prompt that caused it. */
export interface RecordedCause {
  /** Whose record: t3, or the orchestrator's name. */
  source: string;
  effect: "thread" | "message" | "delegation" | "task" | "steer" | "note";
  /** The work's native id in its source. */
  effectId: string;
  /** The T3 thread the work runs in, when known. */
  effectThread?: string;
  cause: CauseRef;
  /** recorded: the record names the prompt; delegation: T3's delegate_task names the parent's run, the cause its starting prompt. */
  method: "recorded" | "delegation";
  confidence: "exact" | "inferred";
  at?: number;
}

/**
 * A cause as T3 and its orchestrators write one, the JSON {"threadId", "runId"?, "messageId"} (T3's causedBy, FirstMate's
 * caused_by): the ref, or null for anything else.
 */
export function causeRefOf(value: unknown): CauseRef | null {
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof v !== "object" || v === null) return null;
  const { threadId, runId, messageId } = v as Record<string, unknown>;
  const id = (x: unknown) => typeof x === "string" && x !== "";
  if (!id(threadId) || !id(messageId) || (runId !== undefined && runId !== null && !id(runId))) return null;
  return { thread: threadId as string, message: messageId as string, ...(id(runId) ? { run: runId as string } : {}) };
}

/** What the rules ask an orchestrator, from its records. */
export interface Orchestrator {
  /** What one of its markers says, on a session's `index`th prompt; undefined for a marker not its own. */
  said(marker: string, index: number): Said | undefined;
  /** The kind its records give a session (its workers', with their task, and its own thread's), asked before anything else. */
  recordedKind(session: SessionRecord, thread: string | undefined): SessionKind | undefined;
  /** The kind where a session ran gives it (one of its peers' homes), asked after T3's decision threads and the review pipeline. */
  placedKind(session: SessionRecord): SessionKind | undefined;
  /** Its own sessions' kind, for a session run in its home (asked of a T3 thread there, and of a terminal session); undefined elsewhere. */
  homeKind(session: SessionRecord): string | undefined;
  /** Who sent a T3 message from another thread, when its records know that thread. */
  senderOf(thread: string): { who: string; guess: boolean } | undefined;
  /** Who sent a T3 message through MCP into a session of this kind (its way of steering a thread), whether that is a guess, and by which channel. */
  steererOf(kind: SessionKind): { who: string; guess: boolean; channel: string } | undefined;
  /** What a T3 message's id says of it by the orchestrator's own ways of sending (FirstMate's incident alerts); undefined when it says nothing. */
  messageSaid(messageId: string): Said | undefined;
  /** What a prompt in one of its workers' sessions is, by guess, when nothing else says (it types into their terminals too). */
  readonly workerPrompt?: Said;
  /** The project a folder of its own is (null when the folder does not say), or undefined for a folder not its own. */
  projectOf(path: string): string | null | undefined;
}

/** Several adapters as one, the first that has an answer answering (a session's kind, a marker, a sender); each one's causes together. */
export function composeProvenance(parts: readonly Provenance[]): Provenance | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  const first = <T>(ask: (part: Provenance) => T | null | undefined): T | null => {
    for (const part of parts) {
      const answer = ask(part);
      if (answer !== null && answer !== undefined) return answer;
    }
    return null;
  };
  return {
    markerOf: (text) => first((p) => p.markerOf(text)),
    begunAsWorker: (markers) => parts.some((p) => p.begunAsWorker(markers)),
    read: () => composeOrchestrators(parts.map((p) => p.read())),
    causes: () => parts.flatMap((p) => p.causes?.() ?? []),
  };
}

/** Orchestrators asked in order, the first answer standing; the workers' prompt is the first one that has one. */
function composeOrchestrators(parts: readonly Orchestrator[]): Orchestrator {
  const first = <T>(ask: (o: Orchestrator) => T | undefined): T | undefined => {
    for (const part of parts) {
      const answer = ask(part);
      if (answer !== undefined) return answer;
    }
    return undefined;
  };
  return {
    said: (marker, index) => first((o) => o.said(marker, index)),
    recordedKind: (s, thread) => first((o) => o.recordedKind(s, thread)),
    placedKind: (s) => first((o) => o.placedKind(s)),
    homeKind: (s) => first((o) => o.homeKind(s)),
    senderOf: (thread) => first((o) => o.senderOf(thread)),
    steererOf: (kind) => first((o) => o.steererOf(kind)),
    messageSaid: (id) => first((o) => o.messageSaid(id)),
    workerPrompt: parts.find((o) => o.workerPrompt)?.workerPrompt,
    projectOf: (path) => first((o) => o.projectOf(path)),
  };
}

/**
 * The provenance this installation configures: Infinitary's when its data folder is there (`infinitaryHome`, null for
 * none), composed with FirstMate's when FIRSTMATE_HOME names its home, its records read from the saved ones once there are
 * any (savedRecords.ts); null when neither.
 */
export function configuredProvenance(
  { firstmateHome = pathSetting("FIRSTMATE_HOME") ?? null, infinitaryHome = infinitaryData(), saved }: { firstmateHome?: string | null; infinitaryHome?: string | null; saved?: SavedRecords } = {},
): Provenance | null {
  return composeProvenance([
    ...(infinitaryHome !== null && existsSync(infinitaryHome) ? [infinitaryProvenance(infinitaryHome)] : []),
    ...(firstmateHome === null ? [] : [firstmateProvenance(firstmateHome, (saved ?? savedRecords()).firstmate ?? firstmateHome)]),
  ]);
}
