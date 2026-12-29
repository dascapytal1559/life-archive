// Whether a reply ran one of the reads of the owner's chats (sensitive: the archive's `timeline`, `search` and
// `read-messages`, or a tool of its MCP door that answers the same), by what it called: the word index leaves out the
// exchange it did it in and what comes after it (sync.ts), as either may quote them. Two signals say so:
//
//   the trail of content reads   each such read is kept there, with who read and when, before it shows anything, however
//                                it was run (a script, a subagent, a shell's variable): an exchange that holds one
//                                that the session's agent may have made (mayBeBy), from its prompt to the next
//                                exchange's, or the last to the session's end, is left out, and the whole of the next
//                                one, as a helper still running then may be answered there
//   what a reply called          its tool calls' own text: the command as npm, node or a full path runs it, as a shell's
//                                words or a list of them, with any options before the read; a command built of
//                                variables, functions or loops, or run by a helper, is not seen here, only in the trail;
//                                the exchange and the next reply are left out
//
// A read by an agent that names itself as another than it is (LIFE_ARCHIVE_READER) is seen by its calls alone. A read at
// the MCP door is by a content tool, whose name ends in `_content` as no other tool's does (the SDK's CONTENT_TOOL: today
// friend map's friend_map_messages_content, the messages he approved, and any added later; friend_map_messages_read until
// 6 December 2026, the name the trail and the transcripts keep for the reads made before): it is in the trail under the
// tool's name, its reader the key's agent, and in a reply's calls by the tool's name.

import { CONTENT_TOOL, contentReadsOf } from "life-archive/sdk/server.ts";
import type { ToolCall } from "../warehouse/types.ts";
import { ownFolders } from "./search.ts";

/** Why a turn that may quote the owner's chats has no words in the index. */
export const CHATS_LEFT_OUT = "said as his messages with other people were read (sensitive), left out";

/** Between a command's words: spaces, a list's commas, a line carried on, and the quotes round a word. */
const GAP = "[\"'`]?[\\s,\\\\]+[\"'`]?";
const VALUE = "(?:\"(?:[^\"\\\\]|\\\\.)*\"|'[^']*'|[^\\s\"'`,-][^\\s\"'`,]*)";
/** The archive's command, then its options (any number, each with a value or none, a quoted one with spaces too), then one of the reads. */
const COMMAND = new RegExp(`\\barchive(?:/(?:cli|command)\\.ts)?${GAP}(?:--${GAP})?(?:--?[\\w-]+(?:(?:=|${GAP})${VALUE})?${GAP})*(?:timeline|search|read-messages)(?![\\w-])`);
/** A tool of the MCP door that reads chats, by its name's end: a content tool's (CONTENT_TOOL, mcp__life-archive__friend_map_messages_content), or one named for such a read (a friend_map_timeline). */
const TOOL = /(?:^|[_.-])(?:timeline|read[_-]messages|messages[_-]read|search[_-]messages|messages?[_-]search|friend[_-]map[_-]search)$/;

/** Every string in what a call was given, a string that is itself JSON (Codex's arguments) opened, a list of words put together. */
function words(input: unknown): string[] {
  if (typeof input === "string") {
    if (!/^\s*[{[]/.test(input)) return [input];
    try {
      return [input, ...words(JSON.parse(input))];
    } catch {
      return [input];
    }
  }
  if (Array.isArray(input)) return [...(input.every((one) => typeof one === "string") ? [input.map((one) => (/\s/.test(one) ? JSON.stringify(one) : one)).join(" ")] : []), ...input.flatMap(words)];
  return typeof input === "object" && input !== null ? Object.values(input).flatMap(words) : [];
}

/** Whether a call's input dispatches `call_tool` to a content or chat-reading tool (with `arguments`, not an inspect). */
function dispatchedChatRead(name: string, input: unknown): boolean {
  if (!/(?:^|__)call_tool$/.test(name)) return false;
  let parsed: unknown = input;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return false;
    }
  }
  if (typeof parsed !== "object" || parsed === null) return false;
  const { name: target, arguments: args } = parsed as { name?: unknown; arguments?: unknown };
  return typeof target === "string" && args !== undefined && (CONTENT_TOOL.test(target) || TOOL.test(target));
}

/** Whether any of a reply's `calls` read the owner's chats. */
export const readChats = (calls: readonly ToolCall[]): boolean =>
  calls.some(({ name, input }) => CONTENT_TOOL.test(name) || TOOL.test(name) || dispatchedChatRead(name, input) || words(input).some((text) => COMMAND.test(text)));

/** The reads of chats the trail keeps, by what they are named there: the commands', every content tool's, and friend map's by the name its reads before 6 December 2026 keep. */
const READS = ["timeline", "search", "read-messages", "friend_map_messages_read"];
const isRead = (what: string): boolean => READS.includes(what) || CONTENT_TOOL.test(what);

/** A read of the owner's chats in the trail: who made it (as they named themselves; null when they did not), and when, its first and its last time. */
export interface ChatRead {
  readonly reader: string | null;
  readonly at: number;
  readonly lastAt: number;
}

/** The reads of chats in the trail of the archive's folder `dataDir` that showed their words to an agent (on the command line or at the MCP door; never the owner's own, on his page, nor one whose texts were lengths alone). */
export const chatReads = (dataDir: string): ChatRead[] =>
  contentReadsOf(dataDir, isRead).flatMap(({ surface, reader, at, lastAt, scope }) => ((surface === "cli" && !scope.redacted) || surface === "mcp" ? [{ reader, at, lastAt }] : []));

/** The tools whose sessions the index holds, as their sessions' origin names each. */
export const ORIGINS = ["claude-code", "codex", "grok-bot", "grok-cli", "pi"];

/**
 * Whether a read by `reader` may be of a session of `origin` that ran in `project`: by its tool's name (claude-code,
 * claude) that tool's alone; by a name the settings give folders of its own (ownConversations), a session in those; by
 * any other name, or none, any session.
 */
export function mayBeBy(reader: string | null, { origin, project }: { origin: string; project: string }, own: (reader: string) => readonly string[] = ownFolders): boolean {
  if (reader === null) return true;
  const folders = own(reader);
  if (folders.length > 0) return folders.some((folder) => project === folder || project.startsWith(`${folder}/`));
  const named = ORIGINS.filter((one) => one === reader.toLowerCase() || one.startsWith(`${reader.toLowerCase()}-`));
  return named.length === 0 || named.includes(origin);
}
