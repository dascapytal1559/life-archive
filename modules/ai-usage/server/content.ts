// The content path for the event index's LLM events (the privacy policy's held back): the text of a prompt or a reply, or of a
// whole session, read back from the session's file, never from the module's database, which holds none of it. A session
// a connector keeps is in the archive's own copy in llm/ (llm_session.file, folders.ts), never the agent's own store,
// which deletes its sessions; one the LLM warehouse keeps is in its tool's file, or the archive's copy in transcripts/
// once the tool deleted it, and may be in several (sessionFiles.ts): a turn is read from whichever holds it. Its
// callers, `npm run archive -- event-content` (commands.ts) and the session's pages a drawer opens (http.ts, a page of a
// session's turns at a time, with each reply's tool calls), keep every read in the core's trail of content reads. Both
// open it through openLlmContent, which first brings back a session's copy that has left for the NAS (awayFiles.ts); it
// then stays until the next night's work removes it again.
//
// Each origin reads its files its own way (READERS): Claude Code's and Codex's turns from their lines where the index
// says they are (llm_turn), Grok Bot's by reading the bot's chat again. What it reads must be what was imported: a
// Claude Code turn's first line must be the entry the index names, a Codex turn's must make its id and be of its time, a
// Grok Bot turn must be in its chat, and each turn's text must be as long as the index says. A turn none of its
// session's files holds so (gone, moved, or its lines no longer where they were) is refused, saying to import again,
// rather than read wrong. A copy is only ever added to (connectors/sessionCopies.ts), so a session that went on still
// reads.

import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { basename } from "node:path";
import { Effect } from "effect";
import { type Db, dayKey } from "life-archive/sdk/server.ts";
import { logLines, sessionsOf } from "../connectors/grok-bot/entries.ts";
import { charsOf, type Entry, joinReply, promptText, replyParts, timeOf } from "../connectors/llm-sessions/entries.ts";
import { AwayCopies, bringBack, type FromNas } from "./awayFiles.ts";
import { sessionFileAt } from "./folders.ts";
import { filesToRead, severalFiles, turnsInOrder } from "./sessionFiles.ts";
import { storedSession } from "./transcripts.ts";
import { codexTurn } from "./warehouse/codex.ts";
import { keptCopyOf } from "./warehouse/sources.ts";
import { msOf, type ToolCall, WAREHOUSE_CONNECTOR } from "./warehouse/types.ts";

export interface LlmTurnContent {
  /** The turn's event. */
  event: number;
  role: "prompt" | "reply";
  at: number;
  model: string | null;
  text: string;
  /** Pictures in a prompt, given by count only. */
  images: number;
  /** Asked for (LlmPage's parts): the turn in order, its words and each tool the model called, by name and what it was given. */
  parts?: LlmPart[];
}

/** A turn's words, or a tool call in a reply (its input as the tool's main argument, or JSON, cut at TOOL_INPUT_CHARS). */
export type LlmPart = { type: "text"; text: string } | { type: "tool"; name: string; input: string };

/** A turn as it is read back: its words, its pictures by count, and of a reply its parts and the tools it called, where its origin keeps them. */
export interface TurnRead {
  text: string;
  images: number;
  parts?: LlmPart[];
  calls?: ToolCall[];
}

/** How much of a tool call's input a part keeps. */
export const TOOL_INPUT_CHARS = 2000;

/** Which of a session's turns to read (from `offset`, `limit` of them), and whether with their parts. */
export interface LlmPage {
  offset?: number;
  limit?: number;
  parts?: boolean;
}

/** What an LLM event's content is: its session, and its turn's text, or every turn's for a session. */
export interface LlmContent {
  event: number;
  kind: string;
  session: { event: number; project: string; file: string };
  /** How many turns the event has in all (a session's, or 1), of which `turns` are those from `offset`. */
  total: number;
  offset: number;
  turns: LlmTurnContent[];
}

/** No file of the session has a turn as it was imported: the first and its others, where they were looked for. */
export class ContentMovedError extends Error {
  readonly files: readonly string[];
  constructor(message: string, files: readonly string[]) {
    super(message);
    this.files = files;
  }
}

/** A turn's file has left this Mac for the NAS, which did not give it back. */
export class ContentAwayError extends Error {}

/**
 * readLlmContent, for whoever opens a conversation: a session whose turns are in no file here, and whose copy has left
 * for the NAS, is read again once `nas` has brought it back. A ContentAwayError says why it could not be.
 */
export const openLlmContent = (db: Db, dataDir: string, eventId: number, { nas, page = {} }: { nas: FromNas; page?: LlmPage }): Effect.Effect<LlmContent | null, Error> =>
  Effect.gen(function* () {
    const read = Effect.try({ try: () => readLlmContent(db, dataDir, eventId, page), catch: (error) => error as Error });
    return yield* read.pipe(
      Effect.catch((moved) => Effect.gen(function* () {
        if (!(moved instanceof ContentMovedError)) return yield* Effect.fail(moved);
        const away = new AwayCopies(dataDir);
        const wanted = moved.files.flatMap((file) => away.needs(file));
        if (wanted.length === 0) return yield* Effect.fail(moved);
        const [why] = (yield* bringBack({ dataDir, nas, wanted })).values();
        // Read again even when one did not come: another of the session's files may hold the turns.
        return yield* read.pipe(Effect.mapError((error) => (why !== undefined && error instanceof ContentMovedError
          ? new ContentAwayError(`This conversation left this Mac for the NAS on ${dayKey(Date.parse(wanted[0]!.left.leftAt))}, and could not be brought back: ${why}`)
          : error)));
      })),
    );
  });

/**
 * The content behind an LLM event (llm_session, llm_prompt or llm_reply), or null when there is no such event;
 * `dataDir` is the archive's folder, which the index names a session's file relative to. A session's turns can be
 * read a page at a time (`page`), in the order they were said: only those turns are read from its files.
 */
export function readLlmContent(db: Db, dataDir: string, eventId: number, page: LlmPage = {}): LlmContent | null {
  const event = db.prepare("SELECT id, origin, kind, detail, detail_id FROM event WHERE id = ?").get(eventId) as
    { id: number; origin: string; kind: string; detail: string; detail_id: number } | undefined;
  if (!event) return null;
  if (event.detail !== "llm_session" && event.detail !== "llm_turn") throw new Error(`event ${eventId} is a ${event.kind}: event-content reads an LLM's sessions, prompts and replies`);
  const sessionId = event.detail === "llm_session"
    ? event.detail_id
    : (db.prepare("SELECT session_id FROM llm_turn WHERE id = ?").get(event.detail_id) as { session_id: number }).session_id;
  const row = db
    .prepare(
      `SELECT s.project, s.file, e.id AS event, e.origin, e.native_id, src.connector
       FROM llm_session s JOIN event e ON e.detail = 'llm_session' AND e.detail_id = s.id JOIN source src ON src.id = e.first_source_id WHERE s.id = ?`,
    )
    .get(sessionId) as { project: string; file: string; event: number; origin: string; native_id: string; connector: string };
  const session = { project: row.project, file: sessionFileAt(row.file, dataDir), event: row.event };
  const several = severalFiles(db, [sessionId]).get(sessionId);
  const ids = event.detail === "llm_session" ? turnsInOrder(db, sessionId, several) : [event.detail_id];
  const total = ids.length;
  const offset = Math.max(0, Math.floor(page.offset ?? 0));
  const asked = ids.slice(offset, page.limit === undefined ? undefined : offset + Math.max(0, Math.floor(page.limit)));
  const turns = db
    .prepare(
      `SELECT e.id AS event, e.native_id, e.at, e.size, t.role, t.model, t.line, t.byte_offset, t.byte_length
       FROM json_each(?) asked CROSS JOIN llm_turn t ON t.id = asked.value JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = t.id
       ORDER BY asked.key`,
    )
    .all(JSON.stringify(asked)) as unknown as TurnRow[];

  if (!READERS[event.origin]) throw new Error(`event ${eventId} is from ${event.origin}, whose conversations the archive cannot read back`);
  const files = row.connector === WAREHOUSE_CONNECTOR ? filesToRead(session.file, several ?? [], (path) => keptCopyOf(dataDir, path)) : [session.file];
  const texts = readTurns(row, files, turns);
  return {
    event: event.id,
    kind: event.kind,
    session,
    total,
    offset,
    turns: turns.map((turn, i) => {
      const { text, images, parts } = texts[i];
      return { event: turn.event, role: turn.role, at: turn.at, model: turn.model, text, images, ...(page.parts ? { parts: parts ?? [{ type: "text", text }] } : {}) };
    }),
  };
}

/** Whether the archive reads back the conversations of `origin` here (claude-code, codex, grok-bot). */
export const readsBack = (origin: string): boolean => READERS[origin] !== undefined;

/**
 * `turns` of one session, each read from the first of its `files` that has it as it was imported, its text as long as
 * the index has it: ContentMovedError when none does. Also the word index's reader of the connectors' sessions
 * (words/sync.ts).
 */
export function readTurns(session: IndexedSession, files: readonly string[], turns: readonly IndexedTurn[]): TurnRead[] {
  const reader = READERS[session.origin];
  if (!reader) throw new Error(`the archive cannot read back the conversations of ${session.origin}`);
  const found = new Map<IndexedTurn, TurnRead>();
  for (const file of files) {
    const left = turns.filter((turn) => !found.has(turn));
    if (left.length === 0) break;
    reader(file, left, session).forEach((read, i) => {
      if (read && charsOf(read.text) === left[i].size) found.set(left[i], read);
    });
  }
  return turns.map((turn) => {
    const read = found.get(turn);
    if (read) return read;
    const again = session.connector === WAREHOUSE_CONNECTOR ? "npm run module -- ai-usage import" : `npm run archive -- import ${session.connector}`;
    throw new ContentMovedError(`${files[0]} is not as it was imported: import it again (${again})`, files);
  });
}

/**
 * The session event of an origin (claude-code, grok-bot) whose last turn is the latest, or of one way it was run
 * (`how`: cli, chat, call, backstage, ...), for picking up where an agent's conversation is; null when there is none.
 * The index alone: no content is read.
 */
export function latestLlmSession(db: Db, origin: string, how?: string): number | null {
  // A conversation the agents' connectors bring, never one the LLM warehouse does (a worker's, a program's call).
  const row = db
    .prepare(
      `SELECT id FROM event WHERE kind = 'llm_session' AND origin = ?${how === undefined ? "" : " AND subkind = ?"}
         AND first_source_id NOT IN (SELECT id FROM source WHERE connector = ?)
       ORDER BY coalesce(at_end, at) DESC, id DESC LIMIT 1`,
    )
    .get(...(how === undefined ? [origin] : [origin, how]), WAREHOUSE_CONNECTOR) as { id: number } | undefined;
  return row?.id ?? null;
}

/** A session as the index has it: its tool, its id there, and the connector that brings it. */
export interface IndexedSession {
  origin: string;
  native_id: string;
  connector: string;
}

/** A turn as the index has it: its id, its time, how long its text is, and where it is in its session's file, or in one of them. */
export interface IndexedTurn {
  native_id: string;
  at: number;
  size: number;
  role: "prompt" | "reply";
  line: number;
  byte_offset: number;
  byte_length: number;
}

/** A turn as the content path reads it: with its event and model. */
interface TurnRow extends IndexedTurn {
  event: number;
  model: string | null;
}

/** How each origin's turns are read back from a file of their session, as its connector or the warehouse read them: null for each the file does not hold. */
const READERS: Record<string, (file: string, turns: readonly IndexedTurn[], session: IndexedSession) => Array<TurnRead | null>> = {
  "claude-code": (file, turns) =>
    entriesAt(file, turns).map((entries, i) => {
      if (entries?.[0]?.uuid !== turns[i].native_id) return null;
      if (turns[i].role === "prompt") return promptText(entries[0]);
      // The model's entries, as the connector gathered them: those with an id and a time.
      const model = entries.filter((entry) => typeof entry.uuid === "string" && timeOf(entry) !== null && replyParts(entry) !== null);
      return { text: joinReply(model.flatMap((entry) => replyParts(entry)!.texts)), images: 0, parts: model.flatMap(partsOf), calls: model.flatMap(callsOf) };
    }),
  codex: (file, turns, session) =>
    entriesAt(file, turns).map((entries, i) => {
      const turn = entries && codexTurn(file, session.native_id, turns[i].role, turns[i].line, entries);
      if (!turn || turn.id !== turns[i].native_id || msOf(entries[0].timestamp) !== turns[i].at) return null;
      return {
        text: turn.text, images: turn.images,
        parts: turn.said.map((part) => (typeof part === "string" ? { type: "text", text: part } : { type: "tool", name: part.name, input: toolInput(codexInput(part.input)) })),
      };
    }),
  // The bot's chat, read again from its log as the connector reads it, and each turn found by its id.
  "grok-bot": (file, turns) => {
    let content: Buffer;
    try {
      content = readFileSync(file);
    } catch {
      return turns.map(() => null);
    }
    const sessions = sessionsOf(basename(file, ".jsonl"), logLines(content));
    if ("refused" in sessions) return turns.map(() => null);
    const texts = new Map(sessions.flatMap((session) => session.turns.map((turn) => [turn.id, turn.text] as const)));
    return turns.map(({ native_id }) => (texts.has(native_id) ? { text: texts.get(native_id)!, images: 0 } : null));
  },
};

/** Each turn's lines in `file`, where the index says they are: null when the file has no whole entries there, or cannot be read. */
function entriesAt(file: string, turns: readonly IndexedTurn[]): Array<Entry[] | null> {
  const parsed = (lines: Buffer, { byte_length }: IndexedTurn): Entry[] | null => {
    if (lines.length !== byte_length) return null;
    try {
      return lines.toString("utf8").split("\n").map((line) => JSON.parse(line) as Entry);
    } catch {
      return null;
    }
  };
  let fd: number | undefined;
  try {
    if (file.endsWith(".zst")) {
      const whole = storedSession(file);
      return turns.map((turn) => parsed(whole.subarray(turn.byte_offset, turn.byte_offset + turn.byte_length), turn));
    }
    const open = openSync(file, "r");
    fd = open;
    return turns.map((turn) => {
      const lines = Buffer.alloc(turn.byte_length);
      return parsed(lines.subarray(0, readSync(open, lines, 0, turn.byte_length, turn.byte_offset)), turn);
    });
  } catch {
    return turns.map(() => null);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The tools a model's entry called, each with the whole of what it was given. */
function callsOf(entry: Entry): ToolCall[] {
  const blocks = (entry.message as { content?: unknown } | undefined)?.content;
  return Array.isArray(blocks) ? (blocks as Array<{ type?: unknown; name?: unknown; input?: unknown }>).flatMap((block) => (block?.type === "tool_use" ? [{ name: String(block.name), input: block.input }] : [])) : [];
}

/** The tools the model called after each of `turns` (one Claude Code session's, in order) and before the next, or the copy's end: a reply of no words is no turn. */
export function callsAfter(file: string, turns: ReadonlyArray<Pick<IndexedTurn, "byte_offset" | "byte_length">>): ToolCall[][] {
  const copy = readFileSync(file);
  return turns.map((turn, i) => {
    const calls: ToolCall[] = [];
    const text = copy.toString("utf8", turn.byte_offset + turn.byte_length, turns[i + 1]?.byte_offset ?? copy.length);
    for (const line of text.split("\n")) {
      let entry: Entry;
      try {
        entry = JSON.parse(line) as Entry;
      } catch {
        continue;
      }
      if (entry.isSidechain !== true && entry.type === "assistant" && replyParts(entry) !== null) calls.push(...callsOf(entry));
    }
    return calls;
  });
}

/** A model's entry as parts: its words and its tool calls, in order. */
function partsOf(entry: Entry): LlmPart[] {
  const blocks = (entry.message as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(blocks)) return [];
  return (blocks as Array<{ type?: unknown; text?: unknown; name?: unknown; input?: unknown }>).flatMap((block): LlmPart[] => {
    if (block?.type === "text" && typeof block.text === "string") return [{ type: "text", text: block.text }];
    if (block?.type === "tool_use") return [{ type: "tool", name: typeof block.name === "string" ? block.name : "tool", input: toolInput(block.input) }];
    return [];
  });
}

/** The arguments that say what a call did, for the tools that have one (a command, a file, a search); else the JSON. */
const MAIN_ARGUMENTS = ["command", "file_path", "path", "pattern", "url", "query", "description", "prompt"];

function toolInput(input: unknown): string {
  const fields = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const main = MAIN_ARGUMENTS.find((key) => typeof fields[key] === "string");
  const text = typeof input === "string" ? input : main ? (fields[main] as string) : JSON.stringify(input ?? null);
  return text.length > TOOL_INPUT_CHARS ? `${text.slice(0, TOOL_INPUT_CHARS)}…` : text;
}

/** What a Codex call was given: a function's arguments, which Codex keeps as their JSON's text, or a custom tool's own text. */
function codexInput(input: unknown): unknown {
  if (typeof input !== "string") return input;
  try {
    const given: unknown = JSON.parse(input);
    return typeof given === "object" ? given : input;
  } catch {
    return input;
  }
}
