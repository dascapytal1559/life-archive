// The word index (db.ts) kept to the event index: each turn of ai-usage.sqlite's llm_turn has its row in words.sqlite's
// `said`, holding what was said in it, read from the session's copy by the reader that indexed the session, so its words
// are exactly the turn the index has (each checked against the turn's length there):
//
//   - a session a connector keeps (llm-sessions, grok-bot): read as the content path reads it (../content.ts's
//     readTurns), a turn at a time from where the index says its lines are;
//   - a session the LLM warehouse keeps: its file read whole again by the warehouse's own reader of its tool
//     (../warehouse/claude.ts, codex.ts, grok.ts, pi.ts), which hands each turn's words as it reads them; the tool's
//     file while it is there, else the archive's copy of it in transcripts/, as the warehouse finds a session. The
//     index names one file of a session, and the warehouse may have read it in several (llm_file): a Claude Code one
//     under two accounts, a Codex one gone on with in a further rollout. A turn the named file does not hold is read
//     from the others. A turn's place in one file says nothing of its place in another, so such a session's turns are
//     in the order they were said.
//
// A turn whose row is as the index has it now (its event, id, length, time, place and file) is not read again; one
// that is not, or has no row, is; a row whose turn has gone (a session a connector took over from the warehouse, its
// turns made again) goes. A turn that cannot be read (its copy gone or not as it was indexed, its tool unknown) keeps a
// row saying why, read again when the index's turn changes and on every full sync; a subagent's session (an agent's own
// helper, which the captain never talks to) is left out so too, for good. And so is what may quote the owner's messages
// with other people (sensitive): an exchange in which one of the reads of his chats was made (chatReads.ts: `timeline`,
// `search`, `read-messages`, or their MCP tools), by the trail of content reads, with the whole of the next exchange in
// that session, or by what its replies called, those of no words among them, with the next reply.
//
// Run over the sessions an import touched, after it is committed (../write.ts: the live connectors, within seconds of
// a turn), and over every session after the warehouse's pass (../warehouse/pass.ts: each night) and by hand (`npm run
// module -- ai-usage words`, `--again` to make it all again). The event index is only read. A sync over every session
// puts in the words of Infinitary's calls too, which are in no session (calls.ts).
//
// A session whose file is on the NAS alone (../awayFiles.ts) keeps the words the index holds of it, and its turns without
// any get a row saying why. syncAllWords, which the passes over every session run, then brings back the files of what
// still lacks words, or of every session with `again`, a part at a time, and reads those sessions as any other.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { type Db, transaction } from "life-archive/sdk/server.ts";
import { charsOf } from "../../connectors/llm-sessions/entries.ts";
import { AwayCopies, AwayNeeded, type AwayFile, type FromNas, inTurn, type Waiting } from "../awayFiles.ts";
import { callsAfter, ContentMovedError, readsBack, readTurns } from "../content.ts";
import { sessionFileAt } from "../folders.ts";
import { asSaid, filesToRead, severalFiles } from "../sessionFiles.ts";
import { storedSession } from "../transcripts.ts";
import { readClaudeSession } from "../warehouse/claude.ts";
import { readCodexSession } from "../warehouse/codex.ts";
import { grokFiles, readGrokSession } from "../warehouse/grok.ts";
import { type Classify, classifierOf } from "../warehouse/markers.ts";
import { readPiSession } from "../warehouse/pi.ts";
import { keptCopies } from "../warehouse/sources.ts";
import { configuredProvenance } from "../warehouse/provenance.ts";
import { savedRecords } from "../warehouse/savedRecords.ts";
import { type ToolCall, WAREHOUSE_CONNECTOR, type TurnWords } from "../warehouse/types.ts";
import { CALL_ORIGIN, indexCalls } from "./calls.ts";
import { CHATS_LEFT_OUT, type ChatRead, chatReads, mayBeBy, readChats } from "./chatReads.ts";
import { setWhole } from "./db.ts";
import { stripCredentials } from "./secrets.ts";

/** What a sync did: turns read (and of them, those that could not be), rows gone, rows as they were, and sessions read. */
export interface WordsCounts {
  read: number;
  unread: number;
  removed: number;
  unchanged: number;
  sessions: number;
  /** Sessions to read whose files are on the NAS alone and did not come back (syncAllWords). */
  onNas?: number;
}

/** A turn as the event index has it, with what reading it needs. */
interface IndexTurn {
  turn: number;
  event: number;
  native: string;
  size: number | null;
  at: number;
  session: number;
  session_event: number;
  /** Its session's id in its tool. */
  session_native: string;
  origin: string;
  project: string;
  file: string;
  role: "prompt" | "reply";
  pair: number | null;
  /** Its order in its session: its place in the file, or of a session in several, its number in the order they were said. */
  position: number;
  line: number;
  byte_offset: number;
  byte_length: number;
  connector: string;
  account: string | null;
  subagent: number | null;
  /** When its reply ended, and its session. */
  at_end: number | null;
  session_end: number | null;
}

/** A row of the word index, as far as sync.ts compares it. */
interface SaidRow {
  turn: number;
  event: number;
  native: string;
  size: number | null;
  at: number;
  session: number;
  file: string;
  pair: number | null;
  position: number;
  unread: string | null;
}

const SAME: ReadonlyArray<keyof SaidRow & keyof IndexTurn> = ["event", "native", "size", "at", "session", "file", "pair", "position"];

export interface SyncOptions {
  /** Only the sessions these events of the index are or are in (an import's touched events); every session unless said. */
  events?: Iterable<number>;
  /** Only these sessions (llm_session ids), as a sync over every session reads them. */
  sessions?: readonly number[];
  /** Given each session to read whose files are on the NAS alone, left as the index has it. */
  onNas?: (waiting: Waiting<number>) => void;
  /** Every turn read again, its row or not (`--again`). */
  again?: boolean;
  log?: (line: string) => void;
  /** How a prompt's text is classified, as the warehouse's pass classifies it (its reader drops the same lines): the configured orchestrator's shapes, then the tools'. */
  classify?: Classify;
  /** The archive's copy of each tool's session file, by the tool's path (../warehouse/sources.ts's keptCopies unless given). */
  kept?: () => ReadonlyMap<string, string>;
  /** The reads of the owner's chats the trail holds (chatReads unless given). */
  trail?: () => readonly ChatRead[];
}

/** Sessions to a transaction of the word index. */
const BATCH = 20;

/** Why a turn has no words while its session's file is on the NAS alone; read once the file is brought back. */
export const ON_NAS = "its file is on the NAS alone";

/**
 * Brings the word index `words` up to date with the event index `ai` (see the top), reading the conversations' copies
 * in the archive's folder `dataDir`.
 */
export function syncWords(ai: Db, words: DatabaseSync, dataDir: string, { events, sessions: only, onNas = () => {}, again = false, log = () => {}, classify, kept: copies = () => keptCopies(dataDir), trail = () => chatReads(dataDir) }: SyncOptions = {}): WordsCounts {
  const counts: WordsCounts = { read: 0, unread: 0, removed: 0, unchanged: 0, sessions: 0 };
  const sessions = events !== undefined ? sessionsOf(ai, [...events]) : (only === undefined ? null : [...only]);
  if (sessions !== null && sessions.length === 0) return counts;
  const turns = indexTurns(ai, sessions);
  const rows = new Map(saidRows(words, sessions).map((row) => [row.turn, row]));

  // Rows whose turn has gone.
  const still = new Set(turns.map((t) => t.turn));
  const gone = [...rows.keys()].filter((turn) => !still.has(turn));
  const remove = words.prepare("DELETE FROM said WHERE turn = ?");
  transaction(words, () => {
    for (const turn of gone) remove.run(turn);
  });
  counts.removed = gone.length;

  // Turns to read, by session.
  const bySession = new Map<number, IndexTurn[]>();
  for (const turn of turns) {
    const session = bySession.get(turn.session);
    if (session) session.push(turn);
    else bySession.set(turn.session, [turn]);
  }
  const several = severalFiles(ai, [...bySession.keys()]);
  for (const session of several.keys()) {
    bySession.get(session)!.sort(asSaid).forEach((turn, n) => {
      turn.position = n;
    });
  }
  const todo = new Set<number>();
  /** Turns the index has as they are, read again only as they could not be read before. */
  const retried = new Set<number>();
  for (const turn of turns) {
    const row = rows.get(turn.turn);
    // A full sync tries again what could not be read (its copy may have come since), but a subagent's session or what is left out.
    const retry = events === undefined && row?.unread != null && !turn.subagent && row.unread !== CHATS_LEFT_OUT;
    const same = row !== undefined && SAME.every((key) => row[key] === turn[key]);
    if (!again && !retry && same) {
      counts.unchanged++;
      continue;
    }
    todo.add(turn.turn);
    if (!again && same && row.unread !== ON_NAS) retried.add(turn.turn);
  }
  const done = () => {
    if (sessions === null) {
      const calls = indexCalls(words, dataDir, { reads: trail, again });
      counts.read += calls.read;
      counts.unread += calls.unread;
      counts.sessions += calls.calls;
      setWhole(words);
    }
    return counts;
  };
  if (todo.size === 0) return done();
  // Each session with turns to read, from the exchange before the first of them: whether that one read his chats says
  // whether these are left out. One in several files whole, as the exchange before in a turn's own file may be further back.
  const batches = [...bySession].flatMap(([id, session]) => {
    const first = session.findIndex((turn) => todo.has(turn.turn));
    return first === -1 ? [] : [several.has(id) ? session : session.slice(exchangeBefore(session, first))];
  });
  log(`${batches.length} ${batches.length === 1 ? "session" : "sessions"} to read words from`);
  // What only the warehouse's sessions need, worked out once and only when one is read.
  let reading = classify;
  const classifying = () => (reading ??= classifierOf(configuredProvenance({ saved: savedRecords(dataDir) })));
  let kept: ReadonlyMap<string, string> | undefined;
  const keptCopy = (file: string) => (kept ??= copies()).get(file);
  const reads = trail();
  const holding = words.prepare("SELECT turn FROM said WHERE event = ? AND turn <> ?");
  const setAside = words.prepare("UPDATE said SET event = -turn WHERE turn = ?");
  const inIndex = ai.prepare("SELECT 1 FROM llm_turn WHERE id = ?");
  /**
   * An event is in one row, so another turn's row under this turn's event gives it up. One whose turn the index still
   * has (an index made again numbers its events anew) keeps its words, which may be nowhere else while its file is on
   * the NAS alone: it waits under an event no turn has until its own turn is placed or read. One whose turn has gone goes.
   */
  const freeEvent = ({ event, turn }: IndexTurn) => {
    const other = holding.get(event, turn) as { turn: number } | undefined;
    if (other) (inIndex.get(other.turn) ? setAside : remove).run(other.turn);
  };
  const insert = words.prepare(
    `INSERT INTO said (turn, event, native, size, session, session_event, origin, project, file, role, pair, at, position, text, unread)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const place = words.prepare("UPDATE said SET event = ?, at = ?, session = ?, session_event = ?, project = ?, file = ?, pair = ?, position = ? WHERE turn = ?");
  const away = new AwayCopies(dataDir);
  /** A session whose files are on the NAS alone: its rows' words stay, in the turn's place as it is now, and a turn with no row gets one saying why. */
  const keepAway = (session: readonly IndexTurn[], needs: AwayFile[]) => {
    let lacking = again;
    for (const turn of session) {
      if (!todo.has(turn.turn)) continue;
      const row = rows.get(turn.turn);
      if (row && row.native === turn.native && row.size === turn.size) {
        if (!retried.has(turn.turn)) {
          freeEvent(turn);
          place.run(turn.event, turn.at, turn.session, turn.session_event, turn.project, turn.file, turn.pair, turn.position, turn.turn);
        }
        if (row.unread === ON_NAS) lacking = true;
        counts.unchanged++;
        continue;
      }
      lacking = true;
      remove.run(turn.turn);
      freeEvent(turn);
      insert.run(turn.turn, turn.event, turn.native, turn.size, turn.session, turn.session_event, turn.origin, turn.project, turn.file, turn.role, turn.pair, turn.at, turn.position, null, ON_NAS);
      counts.unread++;
    }
    if (lacking) onNas({ item: session[0]!.session, needs });
  };
  for (let i = 0; i < batches.length; i += BATCH) {
    const read = batches.slice(i, i + BATCH).map((session) => {
      try {
        return { session, texts: sessionWords(session, several.get(session[0].session) ?? [], dataDir, classifying, keptCopy, reads, away) };
      } catch (error) {
        if (error instanceof AwayNeeded) return { session, needs: error.needs };
        throw error;
      }
    });
    transaction(words, () => {
      for (const { session, texts, needs } of read) {
        if (needs) {
          keepAway(session, needs);
          continue;
        }
        counts.sessions++;
        session.forEach((turn, n) => {
          const said = texts[n];
          const leftOut = "unread" in said && said.unread === CHATS_LEFT_OUT;
          // A turn read for its neighbours alone changes only to be left out.
          if (!todo.has(turn.turn) && (!leftOut || rows.get(turn.turn)?.unread === CHATS_LEFT_OUT)) return;
          remove.run(turn.turn);
          freeEvent(turn);
          insert.run(
            turn.turn, turn.event, turn.native, turn.size, turn.session, turn.session_event, turn.origin, turn.project, turn.file, turn.role,
            turn.pair, turn.at, turn.position, "text" in said ? stripCredentials(said.text) : null, "unread" in said ? said.unread : null,
          );
          counts.read++;
          if ("unread" in said) counts.unread++;
        });
      }
    });
    if ((i / BATCH) % 25 === 24) log(`read ${Math.min(i + BATCH, batches.length)} of ${batches.length} sessions`);
  }
  return done();
}

/**
 * Brings the word index up to date with every session, those whose files are on the NAS alone among them: syncWords, then
 * each such session that lacks words (every one with `again`) once `nas` has brought its files back, a part at a time.
 * One whose files do not come back keeps what the index holds of it, and is counted and said.
 */
export const syncAllWords = (ai: Db, words: DatabaseSync, dataDir: string, { nas, ...options }: Omit<SyncOptions, "events" | "sessions" | "onNas"> & { nas: FromNas }): Effect.Effect<WordsCounts, Error> =>
  Effect.gen(function* () {
    const { log = () => {} } = options;
    const sync = (more: SyncOptions = {}) => Effect.try({
      try: () => {
        const waiting: Array<Waiting<number>> = [];
        return { counts: syncWords(ai, words, dataDir, { ...options, ...more, onNas: (one) => waiting.push(one) }), waiting };
      },
      catch: (error) => error as Error,
    });
    const { counts, waiting } = yield* sync();
    if (waiting.length > 0) log(`${waiting.length} ${waiting.length === 1 ? "session needs files" : "sessions need files"} that are on the NAS alone`);
    const stuck = yield* inTurn({
      dataDir, nas, waiting, log,
      work: (sessions) => sync({ sessions }).pipe(Effect.map((part) => {
        for (const key of ["read", "unread", "removed", "sessions"] as const) counts[key] += part.counts[key];
        return part.waiting;
      })),
    });
    const why = new Map<string, number>();
    for (const one of stuck) why.set(one.why, (why.get(one.why) ?? 0) + 1);
    for (const [reason, n] of why) log(`${n} ${n === 1 ? "session keeps" : "sessions keep"} the words the index had: on the NAS alone, and not brought back (${reason})`);
    return { ...counts, onNas: stuck.length };
  });

/** Where the exchange before the one `session[index]` is in begins: its prompts, whatever replies it has. */
function exchangeBefore(session: readonly IndexTurn[], index: number): number {
  const begins = (from: number) => {
    let at = from;
    while (at > 0 && session[at]!.role !== "prompt") at--;
    while (at > 0 && session[at - 1]!.role === "prompt") at--;
    return at;
  };
  const own = begins(index);
  return own === 0 ? 0 : begins(own - 1);
}

/**
 * Which of a session's `turns` (in order, to its last) may quote the owner's chats, and so are left out: those of
 * an exchange (its prompts, and all until the next) that one of `reads` falls in, up to the next one's prompt, or in the
 * last up to `end`, the session's, and of the exchange after it, where a helper's late notice is answered; and a reply that
 * called a read of them (`calls`, each turn's), or called it in the gap after a turn (`after`, a reply of no words), with
 * the prompts it answers and the next reply.
 */
function mayQuoteChats(
  turns: readonly IndexTurn[], calls: ReadonlyArray<readonly ToolCall[] | undefined>, reads: readonly ChatRead[],
  { end = null, after = [] }: { end?: number | null; after?: ReadonlyArray<readonly ToolCall[]> } = {},
): IndexTurn[] {
  const out = new Set<number>();
  const nextReply = (from: number) => {
    const next = turns.findIndex((turn, at) => at >= from && turn.role === "reply");
    if (next !== -1) out.add(next);
  };
  const promptsBefore = (index: number) => {
    for (let at = index - 1; at >= 0 && turns[at]!.role === "prompt"; at--) out.add(at);
  };
  turns.forEach((turn, i) => {
    if (readChats(calls[i] ?? [])) {
      out.add(i);
      promptsBefore(i);
      nextReply(i + 1);
    }
    if (readChats(after[i] ?? [])) {
      promptsBefore(i + 1);
      nextReply(i + 1);
    }
  });
  const begins = turns.flatMap((turn, i) => (i === 0 || (turn.role === "prompt" && turns[i - 1]!.role !== "prompt") ? [i] : []));
  begins.forEach((from, n) => {
    const next = begins[n + 1];
    const until = Math.max(...turns.slice(from, next).map((turn) => turn.at_end ?? turn.at), next === undefined ? (end ?? 0) : turns[next]!.at);
    if (!reads.some((read) => read.at <= until && read.lastAt >= turns[from]!.at)) return;
    for (let at = from; at < (begins[n + 2] ?? turns.length); at++) out.add(at);
  });
  return [...out].map((at) => turns[at]!);
}

/** The words of `turns` as `heard`, but those of `out`, which are left out. */
function without(out: readonly IndexTurn[], turns: readonly IndexTurn[], heard: readonly Words[]): Words[] {
  const left = new Set(out);
  return turns.map((turn, i) => (left.has(turn) ? { unread: CHATS_LEFT_OUT } : heard[i]!));
}

/** The sessions (llm_session ids) these events are, or are turns of. */
function sessionsOf(ai: Db, events: number[]): number[] {
  if (events.length === 0) return [];
  return (ai
    .prepare(
      `SELECT DISTINCT CASE e.detail WHEN 'llm_session' THEN e.detail_id ELSE t.session_id END AS session
       FROM event e LEFT JOIN llm_turn t ON e.detail = 'llm_turn' AND t.id = e.detail_id
       WHERE e.id IN (SELECT value FROM json_each(?)) AND e.detail IN ('llm_session', 'llm_turn')`,
    )
    .all(JSON.stringify(events)) as Array<{ session: number | null }>).flatMap(({ session }) => (session === null ? [] : [session]));
}

/** The index's turns, of these sessions or of all. */
function indexTurns(ai: Db, sessions: number[] | null): IndexTurn[] {
  return ai
    .prepare(
      `SELECT t.id AS turn, e.id AS event, e.native_id AS native, e.size, e.at, t.session_id AS session, se.id AS session_event, se.native_id AS session_native, e.origin,
         s.project, s.file, t.role, pe.id AS pair, t.byte_offset AS position, t.line, t.byte_offset, t.byte_length, src.connector,
         e.at_end, se.at_end AS session_end,
         json_extract(s.facts, '$.account') AS account, json_extract(s.facts, '$.subagent') AS subagent
       FROM llm_turn t
       JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = t.id
       JOIN llm_session s ON s.id = t.session_id
       JOIN event se ON se.detail = 'llm_session' AND se.detail_id = s.id
       JOIN source src ON src.id = se.first_source_id
       LEFT JOIN event pe ON pe.detail = 'llm_turn' AND pe.detail_id = t.reply_to
       ${sessions === null ? "" : "WHERE t.session_id IN (SELECT value FROM json_each(?))"}
       ORDER BY t.session_id, t.byte_offset`,
    )
    .all(...(sessions === null ? [] : [JSON.stringify(sessions)])) as unknown as IndexTurn[];
}

/** The word index's rows, of these sessions or of all (never a call's, whose turns the event index does not have). */
function saidRows(words: DatabaseSync, sessions: number[] | null): SaidRow[] {
  return words
    .prepare(`SELECT turn, event, native, size, at, session, file, pair, position, unread FROM said WHERE ${sessions === null ? "origin <> ?" : "session IN (SELECT value FROM json_each(?))"}`)
    .all(sessions === null ? CALL_ORIGIN : JSON.stringify(sessions)) as unknown as SaidRow[];
}

type Words = { text: string } | { unread: string };

/** The words of `turns` (one session's, in order), each its text or why it could not be read; `files`, the session's when it is in several. AwayNeeded when a file they need is on the NAS alone. */
function sessionWords(turns: IndexTurn[], files: readonly string[], dataDir: string, classify: () => Classify, keptCopy: (file: string) => string | undefined, trail: readonly ChatRead[], away: AwayCopies): Words[] {
  const first = turns[0];
  const reads = trail.filter(({ reader }) => mayBeBy(reader, first));
  const all = (unread: string): Words[] => turns.map(() => ({ unread }));
  if (first.subagent) return all("a subagent's session, left out");
  const named = sessionFileAt(first.file, dataDir);
  if (first.connector !== WAREHOUSE_CONNECTOR) {
    if (!readsBack(first.origin)) return all(`the archive does not read back ${first.origin}'s conversations`);
    try {
      const at = turns.map((t) => ({ native_id: t.native, at: t.at, size: t.size ?? -1, role: t.role, line: t.line, byte_offset: t.byte_offset, byte_length: t.byte_length }));
      const texts = readTurns({ origin: first.origin, native_id: first.session_native, connector: first.connector }, [named], at);
      const after = first.origin === "claude-code" ? callsAfter(named, at) : [];
      return without(mayQuoteChats(turns, texts.map(({ calls }) => calls), reads, { end: first.session_end, after }), turns, texts.map(({ text }) => ({ text })));
    } catch (error) {
      if (error instanceof ContentMovedError) return all("its copy is not as it was indexed");
      throw error;
    }
  }
  // The file the index names, then the session's others until each turn is found as it was indexed.
  const others = files.map((path) => (first.origin === "grok-cli" ? join(path, "chat_history.jsonl") : path));
  const paths = filesToRead(named, others, keptCopy);
  const read: Heard[] = [];
  const problems: string[] = [];
  const asIndexed = (turn: IndexTurn) => read.map((heard) => heard.get(turn.native)).find((said) => said !== undefined && (turn.size === null || charsOf(said.text) === turn.size));
  for (const path of paths) {
    if (read.length > 0 && turns.every(asIndexed)) break;
    const needs = away.sessionNeeds(first.origin === "grok-cli", path);
    if (needs.length > 0) throw new AwayNeeded(needs);
    try {
      read.push(warehouseWords(first.origin, path, first.account ?? "", classify()));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      problems.push(code === "ENOENT" ? "its file is gone" : `its file could not be read (${code ?? (error as Error).message})`);
    }
  }
  if (read.length === 0) return all(problems[0]!);
  const words = turns.map((turn): Words => {
    const said = asIndexed(turn);
    if (said) return { text: said.text };
    return { unread: read.some((heard) => heard.has(turn.native)) ? "its file is not as it was indexed" : "not in its file as it was indexed" };
  });
  // What may quote his chats, in the order it was all said, and as each of several files goes on: two that part ways
  // each have an exchange next after the last they share. Where one file's last exchange ends, only the first knows.
  const callsIn = (heard: Heard, turn: IndexTurn) => heard.get(turn.native)?.calls ?? [];
  const out = mayQuoteChats(turns, turns.map((turn) => read.flatMap((heard) => callsIn(heard, turn))), reads, { end: first.session_end });
  if (read.length > 1) {
    for (const heard of read) {
      const own = turns.filter((turn) => heard.has(turn.native));
      out.push(...mayQuoteChats(own, own.map((turn) => callsIn(heard, turn)), reads));
    }
  }
  return without(out, turns, words);
}

/** Each turn's words, and the tools a reply called, by the turn's id. */
type Heard = Map<string, { text: string; calls: readonly ToolCall[] }>;

/** Each turn's words in a session file the warehouse indexed (`file`, found), by the turn's id, as its tool's reader reads them. */
function warehouseWords(origin: string, file: string, account: string, classify: Classify): Heard {
  const heard: Heard = new Map();
  const said: TurnWords = (turn, text, calls = []) => heard.set(turn, { text, calls });
  const tally = () => {};
  if (origin === "grok-cli") {
    if (!existsSync(file)) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    readGrokSession(file, grokFiles(dirname(file)), { tally, classify, said });
    return heard;
  }
  const bytes = file.endsWith(".zst") ? storedSession(file) : readFileSync(file);
  if (origin === "claude-code") readClaudeSession(file, bytes, { account, tally, classify, said });
  else if (origin === "codex") readCodexSession(file, bytes, { tally, classify, said });
  else if (origin === "pi") readPiSession(file, bytes, { tally, classify, said });
  else throw new Error(`no reader of ${origin}'s sessions`);
  return heard;
}
