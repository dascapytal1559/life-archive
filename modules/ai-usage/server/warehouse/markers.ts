// What a prompt's text says it is, without keeping a word of it: the warehouse reads each prompt's text only to
// pass it through a classifier (`classifierOf`), which gives a marker, or null for words a person or an agent wrote.
// Only the marker is kept (llm_turn.facts), so the tag rules (rules.ts) can run again over the whole history without
// reading a file.
//
// The markers here are the shapes the tools give their own lines and notices, as their own code writes them:
//   - Claude Code's: a background task's notice (<task-notification>), a Stop hook's feedback, a reminder alone,
//     a slash command (<command-name>), what a local command printed, an interruption, a compacted session's summary
//   - Codex's: the context and instructions it sends as the user (<environment_context>, AGENTS.md's), a subagent's
//     notice, an aborted turn's
//   - T3 Code's, which runs Claude Code and Codex in its threads: its note after its server restarted, its word that a
//     delegated task ended, its note starting a fresh session (whatever its reason or none: the Start a new session
//     button, which the captain or an agent presses, or T3's own when the prompt cache went cold), the line it puts
//     before a message no one typed in that chat (another thread's agent's,
//     a scheduled task's, one through its tools), and the fork's notes for what the captain did on a worker's thread
//     (settled, snoozed and the rest, and his reply from the worker's box)
// An agent orchestrator's own shapes (its launch briefs, doorbells and wake-ups) are its provenance adapter's
// (provenance.ts; FirstMate's in firstmate.ts), checked first where one is configured.

import type { Provenance } from "./provenance.ts";

/** What a prompt's text can say it is, by a tool's own shapes. */
export const MARKERS = [
  "task-notification", // a background task's notice
  "stop-hook", // a Stop hook's feedback
  "reminder", // a system reminder and nothing else
  "command", // a slash command someone typed
  "command-output", // what a local command printed: the tool's, not a prompt
  "interrupted", // the tool's note that a turn was interrupted: not a prompt
  "continuation", // a compacted session's summary, carried on
  "tool-context", // the context or instructions a tool sends as the user (Codex's): not a prompt
  "subagent-notice", // a subagent's notice to its parent
  "harness-notice", // T3 Code's own notice to a thread: its restart note, a delegated task's completion
  "session-start", // T3 Code's note starting a fresh session, whatever its reason or none: T3 wrote it, so it is nobody's typing
  "t3-agent", // T3 Code's word that another thread's agent sent the message, not the user
  "t3-scheduled", // T3 Code's word that a scheduled task sent the prompt
  "t3-tools", // T3 Code's word that the message came through its tools, not from the user typing in the chat
  "thread-action", // the fork's note that the captain settled, snoozed, woke or un-settled a worker's thread: his click
  "reply-box", // the fork's note carrying the captain's reply from a worker's thread to its coordinator: his words
] as const;
export type ToolMarker = (typeof MARKERS)[number];

/** A marker as a turn's facts keep it: a tool's own, or an orchestrator's (its provenance adapter's). */
export type Marker = string;

/** How a prompt's text is classified: its marker, or null for words someone wrote. */
export type Classify = (text: string) => Marker | null;

/** The markers that are a tool's own lines, never a prompt anyone sent: their turns are left out of the prompts. */
export const NOT_PROMPTS: ReadonlySet<Marker> = new Set<ToolMarker>(["command-output", "interrupted", "tool-context"]);

/**
 * The markers of what a person did (a slash command someone typed, a worker's thread he settled or snoozed, his reply from
 * a worker's box): every other marker is a program's line. A note a program writes for a button anyone can press (T3's
 * Start a new session, which an agent presses too) is not here: the note cannot say who pressed it.
 */
export const PERSON_MARKERS: ReadonlySet<Marker> = new Set<ToolMarker>(["command", "thread-action", "reply-box"]);

/** Whether a prompt with this marker (or none: words someone wrote) is the captain's, as the event index keeps it (its `self`). */
export const sentByAPerson = (marker: Marker | null | undefined): boolean => marker == null || PERSON_MARKERS.has(marker);

const INVISIBLE =/^[⁣​‌‍﻿\s]+/;

/** A prompt's text without the invisible characters and spaces some programs put before their shapes. */
export const visible = (text: string) => text.replace(INVISIBLE, "");

/**
 * T3 Code's note to a coordinator thread after its server restarted (CoordinatorRestartNote.ts), its first two lines:
 * the crew's roster, or first its word that no restart was asked for.
 */
const T3_RESTART = /^The T3 server restarted at \S+\.\n(None of your crew threads|These crew threads|No restart request was found)/;
/** T3 Code's note starting a fresh session on FirstMate's thread (ColdClear.ts' SESSION_ROTATION_NOTE), its first words: older ones go on with a reason ("at the user's request.", "because the previous one's prompt cache had expired."), the current one with none. */
const T3_SESSION = "T3 started a new session for this thread";
/** The line T3 Code puts before a message nobody typed in that chat (contracts' orchestrationV2.ts, the provider's text). */
const T3_FROM_AGENT = /^\[T3 Code: the agent in T3 thread "[^"\n]*"(?: on linked environment "[^"\n]*")? sent this message, not the user\.\]/;
const T3_FROM_SCHEDULE = /^\[T3 Code: scheduled task "[^"\n]*" sent this prompt, not the user typing in this chat\.\]/;
const T3_FROM_TOOLS = "[T3 Code: this message came through T3 Code's tools, not from the user typing in this chat.]";
/** The fork's notes to a worker's coordinator (its README's "Settling or snoozing a worker tells FirstMate", "Reply box goes to FirstMate"). */
const THREAD_ACTION = /^\*\*(?:Settled|Un-settled|Snoozed|Un-snoozed) · [^\n]*\*\*\nkept-thread: \S+\nthread-action: /;
const REPLY_BOX = /^\*\*Reply · [^\n]*\*\*\nkept-thread: \S+\n/;
/** T3 Code's word that delegated tasks ended (Orchestrator.ts' completion wake, ProviderContinuationService.ts), its first line. */
const T3_DELEGATED = /^Delegated tasks? \S+(?:, \S+)*(?: \([^\n]*\))?(?: \[[\w-]+\]| reached (?:a terminal state|terminal states))/;

/** What `text` (a prompt's, whole) says it is by a tool's own shapes, or null. */
export function markerOf(text: string): ToolMarker | null {
  const t = visible(text);
  if (t.startsWith("<task-notification>")) return "task-notification";
  if (t.startsWith("Stop hook feedback:")) return "stop-hook";
  if (t.startsWith("<command-name>") || t.startsWith("<command-message>") || t.startsWith("<bash-input>")) return "command";
  if (t.startsWith("<local-command-") || t.startsWith("<bash-stdout>") || t.startsWith("<bash-stderr>")) return "command-output";
  if (t.startsWith("[Request interrupted by user")) return "interrupted";
  if (t.startsWith("This session is being continued from a previous conversation")) return "continuation";
  if (t.startsWith("<environment_context>") || t.startsWith("<user_instructions>") || t.startsWith("# AGENTS.md instructions") || t.startsWith("<permissions instructions>") || t.startsWith("<turn_aborted>") || t.startsWith("<user_shell_command>") || t.startsWith("<recommended_plugins>")) {
    return "tool-context";
  }
  if (t.startsWith("<subagent_notification>")) return "subagent-notice";
  if (T3_RESTART.test(t) || T3_DELEGATED.test(t)) return "harness-notice";
  if (t.startsWith(T3_SESSION)) return "session-start";
  if (T3_FROM_AGENT.test(t)) return "t3-agent";
  if (T3_FROM_SCHEDULE.test(t)) return "t3-scheduled";
  if (t.startsWith(T3_FROM_TOOLS)) return "t3-tools";
  if (THREAD_ACTION.test(t)) return "thread-action";
  if (REPLY_BOX.test(t)) return "reply-box";
  if (t.startsWith("<system-reminder>") && t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim() === "") return "reminder";
  return null;
}

/** The classifier: the orchestrator's shapes first, where one is configured, then the tools' own. */
export const classifierOf = (provenance: Provenance | null): Classify =>
  provenance ? (text) => provenance.markerOf(text) ?? markerOf(text) : markerOf;
