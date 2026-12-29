// The warehouse's reader of Codex's rollouts (~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl, and the
// .jsonl.zst Codex rewrites a quiet one as; ~/.codex/archived_sessions): one JSON line each, { timestamp, type, payload }.
//
// What is read of a line (a prompt's text only to classify it, markers.ts):
//   session_meta   the session: its id, cwd, cli_version, originator (the app: codex-tui, Codex Desktop, codex_exec,
//                  t3code_desktop, ...) and source (cli, exec, vscode, or { subagent: ... }, with its parent's id), and
//                  forked_from_id
//   turn_context   the model the turns after it run on
//   event_msg      item_completed with a UserMessage item: a prompt someone sent (newer Codex), its id and text parts
//                  (text, image, local_image); token_count: the session's running total_token_usage, and the
//                  last_token_usage of the call it counts
//   response_item  a message from the user (older Codex's prompts; newer Codex sends its context and instructions as
//                  these too, which are no prompt), from the assistant (a reply's words), a function or custom tool
//                  call; an agent_message to this thread from another agent (multi-agent Codex: author, recipient)
// A fork (forked_from_id) opens with its parent's history written again, whole or as a compaction left it, so what comes
// before its own first turn is the parent's, already read from the parent's rollout: ownStart.
// A prompt's turn runs until the next prompt: its reply is the assistant's messages and tool calls in it, its tokens
// what the running total grew by meanwhile. Codex keeps no id on a reply's lines, so a reply's id is the session's and
// its first line's number; a prompt's is its item's, where Codex made one no other session has: promptIdOf. A session
// Codex went on with in a further rollout has lines of the same numbers in each, so there it is the rollout's: rolloutIdOf.

import { basename } from "node:path";
import { charsOf } from "../../connectors/llm-sessions/entries.ts";
import { type Classify, markerOf, NOT_PROMPTS } from "./markers.ts";
import { eachJsonLine, type JsonLine, mostOf, msOf, NO_TOKENS, type ToolCall, type TurnWords, type SessionFacts, type Tally, type Tokens, type TurnFacts, type WarehouseSession, type WarehouseTurn } from "./types.ts";

type Line = JsonLine;
type Part = { type?: unknown; text?: unknown };

/** A running total_token_usage as tokens (input counts the cached). */
function totalOf(usage: unknown): Tokens | null {
  if (typeof usage !== "object" || usage === null) return null;
  const u = usage as Record<string, unknown>;
  const n = (k: string) => (typeof u[k] === "number" && Number.isFinite(u[k]) ? (u[k] as number) : 0);
  return { input: n("input_tokens"), output: n("output_tokens"), cacheRead: n("cached_input_tokens"), cacheWrite: n("cache_write_input_tokens") };
}

const minus = (a: Tokens, b: Tokens): Tokens => ({
  input: Math.max(0, a.input - b.input), output: Math.max(0, a.output - b.output),
  cacheRead: Math.max(0, a.cacheRead - b.cacheRead), cacheWrite: Math.max(0, a.cacheWrite - b.cacheWrite),
});

const most = (a: Tokens, b: Tokens): Tokens => ({
  input: Math.max(a.input, b.input), output: Math.max(a.output, b.output),
  cacheRead: Math.max(a.cacheRead, b.cacheRead), cacheWrite: Math.max(a.cacheWrite, b.cacheWrite),
});

const textOf = (parts: unknown): { text: string; images: number } => {
  const list = Array.isArray(parts) ? (parts as Part[]) : [];
  return {
    text: list.filter((p) => (p?.type === "text" || p?.type === "input_text" || p?.type === "output_text") && typeof p.text === "string").map((p) => p.text as string).join("\n"),
    images: list.filter((p) => p?.type === "image" || p?.type === "local_image" || p?.type === "input_image").length,
  };
};

/** What another agent's message to this thread says. */
const agentWords = (message: Record<string, unknown>) => ({ text: typeof message.content === "string" ? message.content : textOf(message.content).text, images: 0 });

/**
 * An id as Codex makes one for a turn, and in its later versions for an item: a UUIDv7. A history it writes again can
 * open in a turn it made up a name for (`rollout-4`), and its versions up to 0.150 counted a session's items (`item-3`).
 */
const CODEX_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/;

/**
 * What a rollout's lines are known by: its session's id, or, for one Codex went on with the session in, its own, which
 * only its name says (`rollout-<time>-<session>_<own>.jsonl`): its session_meta has the session's alone.
 */
const rolloutIdOf = (file: string, session: string): string => /_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl/.exec(basename(file))?.[1] ?? session;

/**
 * A prompt's id in the index, which holds one row to a tool's id: its item's own, or, for one that every session has
 * (`item-1`), its rollout's (rolloutIdOf) and it, so no session's prompt is taken for another's. An item with none has
 * its line's.
 */
function promptIdOf(rollout: string, item: unknown, line: number): string {
  if (typeof item !== "string" || item === "") return `${rollout}:${line}`;
  return CODEX_ID.test(item) ? item : `${rollout}:${item}`;
}

/**
 * The line a rollout's own history starts at: 1, but for a fork, the first that names a turn begun in it, or Infinity
 * when none does. Codex stamps the parent's lines with the fork's time and goes on from the parent's running total, so
 * neither tells them apart; the turns' ids do, as they and the sessions' are UUIDv7, which sort by when they were made.
 */
function ownStart(meta: Record<string, unknown>, id: string, buffer: Buffer): number {
  if (typeof meta.forked_from_id !== "string" || meta.forked_from_id === "") return 1;
  let parents = false;
  for (const l of eachJsonLine(buffer)) {
    const turn = (l.entry.payload as { turn_id?: unknown } | undefined)?.turn_id;
    if (typeof turn !== "string" || !CODEX_ID.test(turn)) continue;
    if (turn > id) return l.line;
    parents = true;
  }
  return parents ? Infinity : 1;
}

/** One rollout (`file` as the index names it, `buffer` its bytes, decompressed): its session and turns, or why it is left out. */
export function readCodexSession(file: string, buffer: Buffer, { gone = false, tally, classify = markerOf, said }: { gone?: boolean; tally: Tally; classify?: Classify; said?: TurnWords }): WarehouseSession | string {
  let meta: Record<string, unknown> | undefined;
  for (const l of eachJsonLine(buffer)) {
    if (l.entry.type !== "session_meta") continue;
    meta = l.entry.payload as Record<string, unknown> | undefined;
    break;
  }
  if (!meta || typeof meta.id !== "string" || meta.id === "") return "rollouts with no session_meta, left out";
  const id = meta.id;
  const rollout = rolloutIdOf(file, id);
  const source = meta.source;
  const subagent = typeof source === "object" && source !== null && "subagent" in source ? (source as { subagent: unknown }).subagent : null;
  const spawnedBy = (subagent as { thread_spawn?: { parent_thread_id?: unknown } } | null)?.thread_spawn?.parent_thread_id;
  const parent = [meta.parent_thread_id, spawnedBy, meta.forked_from_id].find((v): v is string => typeof v === "string" && v !== "");
  const ownPath = typeof meta.agent_path === "string" ? meta.agent_path : "/root";
  // Newer Codex's prompts are its UserMessage items (so its user messages are its own context); a text naming one is
  // escaped in the JSON, so the bytes say it only for an item's own type.
  const usesItems = buffer.includes('"type":"UserMessage"');
  const own = ownStart(meta, id, buffer);

  const turns: WarehouseTurn[] = [];
  const models = new Map<string, number>();
  let model: string | undefined;
  let total: Tokens = NO_TOKENS;
  let parents: Tokens = NO_TOKENS;
  let ownCounted = false;
  let startedAt = msOf(meta.timestamp) ?? Infinity;
  let endedAt = -Infinity;
  let images = 0;
  let toolCalls = 0;
  let reply: { prompt?: WarehouseTurn; first?: Line & { at: number }; end: number; endAt: number; texts: string[]; toolCalls: number; from: Tokens; answers: string } | null = null;
  let calls: ToolCall[] = [];
  const flush = () => {
    if (reply?.first && reply.texts.length + reply.toolCalls > 0) {
      said?.(`${rollout}:${reply.first.line}`, reply.texts.join("\n\n"), calls);
      turns.push({
        kind: "llm-turn", id: `${rollout}:${reply.first.line}`, session: id, role: "reply", answers: reply.answers,
        ...(reply.prompt ? { replyTo: reply.prompt.id } : {}), at: reply.first.at, endAt: reply.endAt, ...(model ? { model } : {}),
        chars: charsOf(reply.texts.join("\n\n")), toolCalls: reply.toolCalls, line: reply.first.line, offset: reply.first.offset,
        length: reply.end - reply.first.offset, tokens: minus(total, reply.from),
      });
      if (reply.prompt && model) reply.prompt.model = model;
    }
    reply = null;
    calls = [];
  };
  const begin = (l: Line, at: number, words: { text: string; images: number }, promptId: string, source: string) => {
    const marker = classify(words.text);
    if (marker !== null && NOT_PROMPTS.has(marker)) return tally(`lines of the tool's own (${marker}), not prompts`);
    flush();
    const facts: TurnFacts = { source, ...(marker ? { marker } : {}) };
    images += words.images;
    const prompt: WarehouseTurn = { kind: "llm-turn", id: promptId, session: id, role: "prompt", at, chars: charsOf(words.text), images: words.images, line: l.line, offset: l.offset, length: l.length, facts };
    turns.push(prompt);
    said?.(promptId, words.text);
    reply = { prompt, end: 0, endAt: at, texts: [], toolCalls: 0, from: total, answers: source === "agent" ? "agent" : "human" };
  };
  for (const l of eachJsonLine(buffer)) {
    const at = msOf(l.entry.timestamp);
    if (at !== null) {
      startedAt = Math.min(startedAt, at);
      endedAt = Math.max(endedAt, at);
    }
    const p = (l.entry.payload ?? {}) as Record<string, unknown>;
    if (l.entry.type === "turn_context" && typeof p.model === "string") model = p.model;
    if (l.entry.type === "event_msg" && p.type === "token_count") {
      const info = p.info as { total_token_usage?: unknown; last_token_usage?: unknown } | null;
      const count = totalOf(info?.total_token_usage);
      if (!count) continue;
      if (l.line < own) parents = count;
      else if (own > 1 && !ownCounted && JSON.stringify(count) !== JSON.stringify(parents)) {
        // The history a fork opens with can leave out its parent's last counts, so where the fork's own begin is what
        // its first own count held before the call it counts.
        ownCounted = true;
        const last = totalOf(info?.last_token_usage);
        if (last) parents = most(parents, minus(count, last));
        if (reply) reply.from = parents;
      }
      total = count;
      continue;
    }
    if (at === null || l.line < own) continue;
    if (usesItems && l.entry.type === "event_msg" && p.type === "item_completed") {
      const item = p.item as { type?: unknown; id?: unknown; content?: unknown } | undefined;
      if (item?.type === "UserMessage") begin(l, at, textOf(item.content), promptIdOf(rollout, item.id, l.line), "user");
      continue;
    }
    if (l.entry.type !== "response_item") continue;
    if (p.type === "message" && p.role === "user") {
      if (!usesItems) begin(l, at, textOf(p.content), `${rollout}:${l.line}`, "user");
      continue;
    }
    if (p.type === "agent_message" && p.recipient === ownPath && p.author !== ownPath) {
      begin(l, at, agentWords(p), `${rollout}:${l.line}`, "agent");
      continue;
    }
    const assistant = p.type === "message" && p.role === "assistant";
    const call = p.type === "function_call" || p.type === "custom_tool_call";
    if (!assistant && !call) continue;
    if (!reply) {
      reply = { end: 0, endAt: at, texts: [], toolCalls: 0, from: total, answers: "unseen" };
    }
    reply.first ??= { ...l, at };
    reply.end = l.offset + l.length;
    reply.endAt = Math.max(reply.endAt, at);
    if (assistant) {
      const { text } = textOf(p.content);
      if (text !== "") reply.texts.push(text);
      if (model) models.set(model, (models.get(model) ?? 0) + 1);
    } else {
      if (said) calls.push({ name: String(p.name), input: p.arguments ?? p.input });
      reply.toolCalls++;
      toolCalls++;
    }
  }
  flush();
  if (turns.length === 0 && own === 1) return "rollouts with no turn, left out";
  const facts: SessionFacts = {
    account: "codex",
    ...(typeof meta.originator === "string" ? { originator: meta.originator } : {}),
    source: typeof source === "string" ? source : subagent ? "subagent" : "unknown",
    ...(parent ? { parent } : {}), ...(subagent ? { subagent: true } : {}), ...(gone ? { gone: true } : {}),
  };
  const last = buffer.lastIndexOf(0x0a) + 1;
  const sessionModel = mostOf(models) ?? model;
  return {
    origin: "codex",
    event: {
      kind: "llm-session", id, entrypoint: typeof meta.originator === "string" && meta.originator !== "" ? meta.originator : "codex", project: typeof meta.cwd === "string" && meta.cwd !== "" ? meta.cwd : "unknown", file,
      ...(typeof meta.cli_version === "string" ? { version: meta.cli_version } : {}), ...(sessionModel ? { model: sessionModel } : {}),
      startedAt, endedAt: Math.max(endedAt, startedAt), bytes: last,
    },
    turns,
    tokens: minus(total, parents),
    images,
    toolCalls,
    facts,
  };
}

/** A turn read again: its id, its words, a prompt's pictures by count, and its words and calls in order. */
export interface CodexTurn {
  id: string;
  text: string;
  images: number;
  said: Array<string | ToolCall>;
}

/**
 * A turn read again from its own lines alone (`entries`, the first of them the rollout `file`'s line `line`), as
 * readCodexSession read it in the rollout of `session`, or null when they are no such turn's. Its id is made as it was
 * there, so a turn at the same place in another of the session's rollouts is told from it.
 */
export function codexTurn(file: string, session: string, role: "prompt" | "reply", line: number, entries: ReadonlyArray<Record<string, unknown>>): CodexTurn | null {
  const rollout = rolloutIdOf(file, session);
  const [first] = entries;
  const p = (first?.payload ?? {}) as Record<string, unknown>;
  if (role === "prompt") {
    const item = (first?.type === "event_msg" && p.type === "item_completed" ? p.item : undefined) as { type?: unknown; id?: unknown; content?: unknown } | undefined;
    const response = first?.type === "response_item";
    const words = item?.type === "UserMessage" ? textOf(item.content)
      : response && p.type === "message" && p.role === "user" ? textOf(p.content)
      : response && p.type === "agent_message" ? agentWords(p)
      : null;
    return words && { id: promptIdOf(rollout, item?.id, line), ...words, said: [words.text] };
  }
  const said = entries.flatMap(({ type, payload }): Array<string | ToolCall> => {
    if (type !== "response_item") return [];
    const part = (payload ?? {}) as Record<string, unknown>;
    if (part.type === "function_call" || part.type === "custom_tool_call") return [{ name: String(part.name), input: part.arguments ?? part.input }];
    const text = part.type === "message" && part.role === "assistant" ? textOf(part.content).text : "";
    return text === "" ? [] : [text];
  });
  return { id: `${rollout}:${line}`, text: said.filter((part) => typeof part === "string").join("\n\n"), images: 0, said };
}
