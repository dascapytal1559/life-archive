// The AI usage module's own kinds of event, which its connectors write (connectors/llm-sessions for Claude Code,
// connectors/grok-bot for Grok Bot) and its apply keeps (server/write.ts, through the event index's writer,
// server/events.ts): the device something happened on (`device`), one conversation with an LLM (`llm-session`) and one
// of its turns (`llm-turn`). They carry times, sizes and where the content is in the archive's copy of a session's file,
// never the content itself. Each is its type and its check, which the host runs on every event of the kind one of the
// module's connectors writes (module.ts declares them as its connectors' `kinds`, sdk/server.ts's ModuleConnectors).
// The checks are written with the core's field checkers the SDK hands on, in the core's words: they are copied from the
// core's contract (server/connectors/contract.ts), which still lists these kinds and checks them itself until it holds
// the envelope alone, and events.test.ts holds the two copies to the same answers meanwhile. A connector imports this
// file for its types alone, so its process loads none of the server half.

import { absolute, contentFree, count, type EventCheck, oneOf, optional, ordered, text, time } from "life-archive/sdk/server.ts";

export const DEVICE_KINDS = ["computer", "phone", "other"] as const;

/** The device something happened on (this Mac, the phone), announced before an event names it. */
export interface DeviceEvent {
  kind: "device";
  /** The connector's name for it, the same every import: `computer:<host name>`. */
  key: string;
  name: string;
  deviceKind: (typeof DEVICE_KINDS)[number];
}

/**
 * One conversation with an LLM, as its tool keeps it in a session file. Its
 * content stays in that file: the event says where, never what.
 */
export interface LlmSessionEvent {
  kind: "llm-session";
  /** The tool's own id for the session, the same every import. */
  id: string;
  /**
   * How it was run, in the tool's word: Claude Code's `cli` (a terminal) or `claude-desktop`; for Grok Bot, the
   * surface: `chat` (the chat window), `call` (a call's transcript) or `backstage` (the bot's talk with a call).
   */
  entrypoint: string;
  /** The device's key, from a device event. */
  device?: string;
  /** The folder it ran in, absolute; for an agent that runs in none (Grok Bot), the bot's name. */
  project: string;
  /** The archive's copy of its conversation, absolute: where its content is. */
  file: string;
  /** The tool's version, as the session last wrote it. */
  version?: string;
  /** The model most of its replies came from. */
  model?: string;
  /** Its first and last entries, in milliseconds since the epoch. */
  startedAt: number;
  endedAt: number;
  /** The bytes of the file read: its whole lines. */
  bytes: number;
}

/**
 * One turn of a session: a prompt the captain wrote, or the reply the LLM
 * gave to what started its turn (a prompt, or a notification its tool passed
 * on). Never its text: how long it is, and where in the session file its
 * lines are, so the content path can read it there.
 */
export interface LlmTurnEvent {
  kind: "llm-turn";
  /** The tool's own id for the turn's first line, the same every import. */
  id: string;
  /** The session's id, from an llm-session event. */
  session: string;
  role: "prompt" | "reply";
  /** A reply: what started its turn, in the tool's word (`human` for the captain's prompt, `task-notification`, ...). */
  answers?: string;
  /** A reply to a prompt: the prompt's id. */
  replyTo?: string;
  /**
   * A prompt whose text is a program's own known shape (the AI usage module's markers: a tool's notice or hook feedback, an
   * orchestrator's launch brief or wake-up): its marker. None for words someone wrote.
   */
  marker?: string;
  /** When it was written; a reply's first and last lines. */
  at: number;
  endAt?: number;
  /** The model that wrote the reply (for a prompt, the one that answered it). */
  model?: string;
  /** How long its text is, in characters. */
  chars: number;
  /** Pictures in a prompt. */
  images?: number;
  /** Tools a reply used on its way. */
  toolCalls?: number;
  /** Its first line in the session file, from 1, and where its lines are, in bytes. */
  line: number;
  offset: number;
  length: number;
}

/** An event of the module's own kinds, as its connectors write it and its apply reads it. */
export type AiUsageEvent = DeviceEvent | LlmSessionEvent | LlmTurnEvent;

/** Each of the module's own kinds and its check: module.ts's `connectors`, its `kinds`. */
export const AI_USAGE_KINDS: { readonly [K in AiUsageEvent["kind"]]: EventCheck } = {
  device: (e) => text(e, "key") ?? text(e, "name") ?? oneOf(e, "deviceKind", DEVICE_KINDS),
  "llm-session": (e) =>
    contentFree(e) ?? text(e, "id") ?? text(e, "entrypoint") ?? optional(e, "device", text) ?? text(e, "project") ??
    absolute(e, "file") ?? optional(e, "version", text) ?? optional(e, "model", text) ?? time(e, "startedAt") ??
    time(e, "endedAt") ?? ordered(e, "startedAt", "endedAt") ?? count(e, "bytes"),
  "llm-turn": (e) =>
    contentFree(e) ?? text(e, "id") ?? text(e, "session") ?? oneOf(e, "role", ["prompt", "reply"]) ??
    (e.role === "reply" ? text(e, "answers") : e.answers === undefined ? null : "answers is only for a reply") ??
    (e.role === "reply" ? optional(e, "replyTo", text) : e.replyTo === undefined ? null : "replyTo is only for a reply") ??
    time(e, "at") ?? optional(e, "endAt", time) ?? (e.endAt === undefined ? null : ordered(e, "at", "endAt")) ??
    optional(e, "model", text) ?? count(e, "chars") ?? optional(e, "images", count) ?? optional(e, "toolCalls", count) ??
    count(e, "line") ?? ((e.line as number) >= 1 ? null : "line counts from 1") ?? count(e, "offset") ?? count(e, "length"),
};
