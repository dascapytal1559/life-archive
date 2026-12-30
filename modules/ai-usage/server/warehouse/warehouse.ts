// The LLM warehouse's import (docs/events.md's "The LLM warehouse"): every session of every LLM tool on this Mac, and
// those kept from other computers (sources.ts), read into the module's event index (../events.ts: an llm_session event for each, an llm_prompt or
// llm_reply for each turn, by the tool's origin: claude-code, codex, grok-cli, pi), with its measures and facts
// (llm_session and llm_turn's token, cost, picture and tool columns, and `facts`), then tagged (tags.ts). Never a word
// of content: a prompt's text is read only to classify it (markers.ts) and to count its length.
//
// The sessions the agents' connectors already keep (the llm-sessions connector's, the conversations in the projects it
// reads; and Grok Bot's) stay theirs: the warehouse adds only their measures and facts to their rows,
// and tags them, so a session is never in the index twice. A Claude Code session is the connector's when the connector
// would keep it (../../connectors/llm-sessions/read.ts's readSession, over a session at the top of one of its projects'
// folders in ~/.claude/projects or a Claude profile's projects, read as the connector reads it).
//
// Resumable: each file read is bookmarked (llm_file: its size and modification time, and what came of it), in the
// same transaction as its events, BATCH files to a transaction; a session whose files are as bookmarked is not read again,
// so a pass cut short goes on where it stopped (`again` reads every file again), unless what came of it
// may change with no change to the file (RETRIED: it failed, it could not be read, or its session was not in the index
// to measure yet), which is read again every pass. A bookmark is by the file's path, so once the archive runs on another
// computer each is first carried to the same file there (movedBookmarks.ts). The sessions are written
// as the files are read, so a session's file read again brings its rows up to date, as a connector's do, and takes out
// the turns an earlier reader misread in it (holdsLines). A session whose kept copy has left for the NAS (awayFiles.ts)
// keeps its rows and its bookmark, and is not read, unless it must be: `again`, an index without it, or a moved archive's.
// Its files are then brought back a part at a time after everything that is here is read, and removed again; one that
// does not come back is named in the log and left exactly as the index has it. One pass at
// a time, in any process (its lock, modules/ai-usage/staging/llm-warehouse/.lock in the archive's folder). Written in Effect (docs/effect.md): each batch
// is one step that runs to its end, so a signal stops the pass between two batches.

import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { Data, Effect } from "effect";
import { type EventCounts, holdLock, transaction, type Db } from "life-archive/sdk/server.ts";
import { projectFolder, type ReadOptions, readSession } from "../../connectors/llm-sessions/read.ts";
import { AwayCopies, type AwayFile, AwayNeeded, type FromNas, inTurn, NO_NAS, type Waiting } from "../awayFiles.ts";
import { standingFile } from "../compressedConversations.ts";
import { EventWriter } from "../events.ts";
import { stagingFolder } from "../folders.ts";
import { isInfinitaryRecordAt } from "../infinitary.ts";
import { storedSession } from "../transcripts.ts";
import { readClaudeSession } from "./claude.ts";
import { type Classify, markerOf } from "./markers.ts";
import { readCodexSession } from "./codex.ts";
import { grokFiles, readGrokSession } from "./grok.ts";
import { readPiSession } from "./pi.ts";
import { carryBookmarks } from "./movedBookmarks.ts";
import { asBookmarked, isClaudeCopies, originOf, type SessionFile, warehouseFiles, type WarehouseSource } from "./sources.ts";
import { wholeSession, type Part } from "./wholeSession.ts";
import { type Tally, type Tokens, WAREHOUSE_CONNECTOR, type WarehouseSession } from "./types.ts";

/** Files to a transaction. */
const BATCH = 25;

/** What came of a connector's session read before the connector indexed it: nothing measured, so read again. */
const NOT_MEASURED = "not measured yet (the connector has not indexed its session)";

/** The outcomes read again every pass, the file unchanged: a failure, a file that could not be read (a .zst caught mid-write, a permission), a session not measured yet. */
const RETRIED = /^(?:failed|could not be read|not measured yet)/;

export class WarehouseError extends Data.TaggedError("WarehouseError")<{ readonly message: string }> {}

export interface ImportOptions {
  db: Db;
  /** The archive's folder: its copies of transcripts (read only), and what a session's file is named relative to. */
  dataDir: string;
  sources: WarehouseSource[];
  /**
   * What the llm-sessions connector reads, so what it keeps stays its: its homes (~/.claude/projects and the Claude
   * profiles', its claudeRoots), the projects in them (absolute), and how it reads a session (its configuredReading;
   * the warehouse's classifier alone unless said).
   */
  connector: { roots: string[]; projects: string[]; reading?: ReadOptions };
  again?: boolean;
  log?: (line: string) => void;
  now?: () => number;
  /** Where the pass holds its lock; the module's staging/llm-warehouse in the archive's folder unless said (folders.ts). */
  lockDir?: string;
  /** How a prompt's text is classified (markers.ts): the tools' own shapes unless said, an orchestrator's first where one is configured. */
  classify?: Classify;
  /** How the files that left for the NAS are brought back to be read; none is unless said. */
  nas?: FromNas;
}

export interface ImportResult {
  files: number;
  read: number;
  /** Files whose session the index now has from the warehouse, those whose session is a connector's (measured), and those left out, by why. */
  indexed: number;
  measured: number;
  leftOut: Record<string, number>;
  counts: EventCounts;
  /** Turns taken out of the index: lines an earlier reader took for the session's turns, which its file still holds. */
  removed: number;
  /** Files to read that are on the NAS alone and were not brought back: their sessions stay as the index has them. */
  onNas: number;
  tallies: Record<string, number>;
  ms: number;
}

/** One pass (see the top of this file). */
export const importWarehouse = (options: ImportOptions): Effect.Effect<ImportResult, WarehouseError> =>
  Effect.scoped(
    Effect.gen(function* () {
      const { db, dataDir, log = () => {}, now = Date.now, classify = markerOf } = options;
      yield* holdLock(options.lockDir ?? stagingFolder(dataDir, "llm-warehouse"), "LLM warehouse import").pipe(Effect.mapError((e) => new WarehouseError({ message: e.message })));
      const started = now();
      const files = warehouseFiles(options.sources, dataDir);
      const byPath = new Map(files.map((file) => [file.path, file]));
      const carried = transaction(db, () => carryBookmarks(db, options.sources, files));
      if (carried > 0) log(`${carried} session files known from another home found here`);
      const bookmarks = new Map((db.prepare("SELECT path, origin, size, mtime_ms, session, outcome FROM llm_file").all() as Array<{
        path: string; origin: string; size: number; mtime_ms: number; session: string | null; outcome: string;
      }>).map((b) => [b.path, b]));
      const away = new AwayCopies(dataDir);
      const needsOf = (file: SessionFile): AwayFile[] => (file.stored ? away.sessionNeeds(file.source.kind === "grok", file.stored) : []);
      const todo = options.again ? files : files.filter((f) => {
        const b = bookmarks.get(f.path);
        // One that failed was read again on each of the 30 nights before it left: the NAS is not asked for it every night.
        return !b || !asBookmarked(f, { size: b.size, mtimeMs: b.mtime_ms }) || (RETRIED.test(b.outcome) && needsOf(f).length === 0);
      });
      log(`${files.length} session files found, ${todo.length} to read${options.again ? " (every one again)" : ""}`);
      const result: ImportResult = { files: files.length, read: 0, indexed: 0, measured: 0, leftOut: {}, counts: {}, removed: 0, onNas: 0, tallies: {}, ms: 0 };
      const tally: Tally = (name, n = 1) => {
        if (n > 0) result.tallies[name] = (result.tallies[name] ?? 0) + n;
      };
      const sourceId = Number(db.prepare(
        "INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('llm', ?, 'app-db', 'every LLM tool on this Mac', ?, 'running')",
      ).run(WAREHOUSE_CONNECTOR, started).lastInsertRowid);
      const writers = new Map<string, EventWriter>();
      const writerOf = (origin: string, computer: string | null) => {
        const key = `${origin}@${computer ?? ""}`;
        let writer = writers.get(key);
        if (!writer) {
          writer = new EventWriter(db, origin, sourceId, result.counts, dataDir);
          if (computer !== null) writer.device({ kind: "device", key: `computer:${computer}`, name: computer.replace(/\.local$/, ""), deviceKind: "computer" });
          writers.set(key, writer);
        }
        return writer;
      };
      const connectorFolders = new Map(options.connector.roots.flatMap((root) => options.connector.projects.map((project) => [join(root, projectFolder(project)), project] as const)));
      const reading: ReadOptions = options.connector.reading ?? { classify };
      // Look up peers inside the transaction: a file indexed earlier this batch already belongs to the session.
      const peers = db.prepare(`SELECT path FROM llm_file WHERE origin = ? AND session = ? AND path <> ?
        AND outcome NOT IN ('measured', ?)`);
      const forget = db.prepare("DELETE FROM llm_file WHERE path = ?");
      const together = (file: SessionFile, session: WarehouseSession): Part => {
        const parts = [{ file, session }];
        const paths = peers.all(session.origin, session.event.id, file.path, NOT_MEASURED) as Array<{ path: string }>;
        for (const { path } of paths) {
          // Codex compresses an old rollout in place. Its two names refer to the same file.
          const peer = byPath.get(path) ?? (session.origin === "codex" ? byPath.get(`${path}.zst`) : undefined);
          if (!peer && session.origin === "claude-code" && isInfinitaryRecordAt(path)) {
            // Infinitary's copy, read before the client's own file (or the copy in another data folder) was found: it
            // holds nothing this file does not, and is no file of the session from now on.
            forget.run(path);
            continue;
          }
          if (!peer) throw new Error("another file of the session is unavailable");
          if (parts.some((p) => p.file === peer)) continue;
          const needs = needsOf(peer);
          if (needs.length > 0) throw new AwayNeeded(needs);
          const other = readPart(peer, classify, () => {}).session;
          if (typeof other === "string" || other.event.id !== session.event.id || other.origin !== session.origin) {
            throw new Error("another file of the session could not be read as that session");
          }
          parts.push({ file: peer, session: other });
        }
        return wholeSession(parts);
      };

      let done = 0;
      /** Reads these files, a batch at a time; answers those that need others on the NAS first, untouched. */
      const readAll = (those: readonly SessionFile[]) => Effect.gen(function* () {
        const later: Array<Waiting<SessionFile>> = [];
        for (let i = 0; i < those.length; i += BATCH) {
          const batch = those.slice(i, i + BATCH);
          yield* Effect.uninterruptible(Effect.try({
            try: () => transaction(db, () => {
              for (const file of batch) {
                // Each file in a savepoint of its own: one that fails is said and bookmarked as failed (read again next
                // pass), and the rest of the batch goes on.
                let read: { outcome: string; session: string | null; removed?: number };
                try {
                  const needs = needsOf(file);
                  if (needs.length > 0) throw new AwayNeeded(needs);
                  read = transaction(db, () => readOne(file, { db, tally, writerOf, connectorFolders, classify, reading, together, measured: bookmarks.get(file.path)?.outcome === "measured" }));
                } catch (error) {
                  if (error instanceof AwayNeeded) {
                    later.push({ item: file, needs: error.needs });
                    continue;
                  }
                  read = { outcome: `failed: ${(error as Error).message}`, session: null };
                  log(`could not index ${file.path}: ${(error as Error).message}`);
                }
                const { outcome } = read;
                // A failed read must not unlink a previously indexed file: a later sibling would replace the whole
                // session with a partial reading. Keep the link and retry both rather than change its last good rows.
                const session = read.session ?? (RETRIED.test(outcome) ? bookmarks.get(file.path)?.session ?? null : null);
                result.read++;
                result.removed += read.removed ?? 0;
                if (outcome === "indexed") result.indexed++;
                else if (outcome === "measured") result.measured++;
                else result.leftOut[outcome] = (result.leftOut[outcome] ?? 0) + 1;
                db.prepare(
                  `INSERT INTO llm_file (path, origin, size, mtime_ms, session, outcome, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (path) DO UPDATE SET origin = excluded.origin, size = excluded.size, mtime_ms = excluded.mtime_ms, session = excluded.session, outcome = excluded.outcome, read_at = excluded.read_at`,
                ).run(file.path, originOf(file.source), file.size, file.mtimeMs, session, outcome, now());
              }
            }),
            catch: (error) => new WarehouseError({ message: `reading ${batch[0]?.path ?? "a batch"} and the files after it: ${(error as Error).message}` }),
          }));
          done += batch.length;
          if ((i / BATCH) % 20 === 0) log(`read ${done} of ${todo.length}`);
        }
        return later;
      });
      // What is on the NAS alone is read last, each with the session's other files that are there too, so none is brought back twice.
      const ofSession = new Map<string, SessionFile[]>();
      const sessionKey = (path: string) => {
        const b = bookmarks.get(path);
        return b?.session && b.outcome !== "measured" ? `${b.origin} ${b.session}` : null;
      };
      for (const file of files) {
        const key = sessionKey(file.path);
        if (key !== null) ofSession.set(key, [...(ofSession.get(key) ?? []), file]);
      }
      const allNeeds = (file: SessionFile): AwayFile[] => (ofSession.get(sessionKey(file.path) ?? "") ?? [file]).flatMap(needsOf);
      const here: SessionFile[] = [];
      const waiting: Array<Waiting<SessionFile>> = [];
      for (const file of todo) {
        const needs = allNeeds(file);
        if (needs.length > 0) waiting.push({ item: file, needs });
        else here.push(file);
      }
      waiting.push(...(yield* readAll(here)));
      if (waiting.length > 0) log(`${waiting.length} of them need files that are on the NAS alone`);
      const stuck = yield* inTurn({ dataDir, nas: options.nas ?? NO_NAS, waiting, work: readAll, log });
      for (const { item, why } of stuck) log(`on the NAS alone, and left as the index has it: ${item.path} (${why})`);
      result.onNas = stuck.length;
      result.ms = now() - started;
      db.prepare("UPDATE source SET finished_at = ?, status = 'ok', counts_json = ? WHERE id = ?").run(now(), JSON.stringify({ events: result.counts, leftOut: result.leftOut, tallies: result.tallies }), sourceId);
      return result;
    }),
  );

/** A session file's bytes: the tool's, or the archive's copy when it is gone; a Codex .zst, or a conversation Infinitary compressed, decompressed. */
function bytesOf(file: SessionFile): Buffer {
  if (file.stored) return storedSession(file.stored);
  // As it stands now: Infinitary may have changed a conversation's form since the files were listed.
  const path = standingFile(file.path) ?? file.path;
  const raw = readFileSync(path);
  return path.endsWith(".zst") ? zstdDecompressSync(raw) : raw;
}

function readPart(file: SessionFile, classify: Classify, tally: Tally): { session: WarehouseSession | string; buffer: Buffer | null } {
  const gone = file.stored !== undefined;
  // The index names a gone session by the archive's copy (relative to its folder), else the tool's file.
  const named = file.stored ?? (file.source.kind === "grok" ? join(file.path, "chat_history.jsonl") : file.path);
  let session: WarehouseSession | string;
  let buffer: Buffer | null = null;
  if (file.source.kind === "grok") {
    const files = grokFiles(file.stored ? dirname(file.stored) : file.path);
    buffer = files["chat_history.jsonl"];
    session = readGrokSession(named, files, { gone, tally, classify });
  } else {
    buffer = bytesOf(file);
    session = file.source.kind === "claude"
      ? readClaudeSession(named, buffer, { account: file.source.account, subagent: file.subagent, gone, tally, classify })
      : file.source.kind === "codex"
        ? readCodexSession(named, buffer, { gone, tally, classify })
        : readPiSession(named, buffer, { account: file.source.account, gone, tally, classify });
  }
  return { session, buffer };
}

/** Reads one file and writes what it gives: "indexed", "measured" (a connector's session), or why it was left out; the session's id, and how many of its turns went. */
function readOne(
  file: SessionFile,
  { db, tally, writerOf, connectorFolders, classify, reading, together, measured }: { db: Db; tally: Tally; writerOf: (origin: string, computer: string | null) => EventWriter; connectorFolders: Map<string, string>; classify: Classify; reading: ReadOptions; together: (file: SessionFile, session: WarehouseSession) => Part; measured: boolean },
): { outcome: string; session: string | null; removed?: number } {
  let part: ReturnType<typeof readPart>;
  try {
    part = readPart(file, classify, tally);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { outcome: `could not be read (${code ?? "unreadable"})`, session: null };
  }
  const { session, buffer } = part;
  if (typeof session === "string") return { outcome: session, session: null };
  const id = session.event.id;

  // A Claude Code session the llm-sessions connector keeps: its measures and facts only.
  const connectorProject = file.source.kind === "claude" && !file.subagent ? connectorFolders.get(join(file.source.root, file.rel.split("/")[0])) : undefined;
  if (connectorProject !== undefined && buffer) {
    if (typeof readSession(file.path, buffer, connectorProject, () => {}, reading) !== "string") {
      // Bookmarked as measured only once its row took the measures: before the connector indexes it, nothing does.
      if (measure(db, session) === 0) return { outcome: NOT_MEASURED, session: id };
      return { outcome: "measured", session: id };
    }
  }
  // One the connector kept in a project's folder on the computer the archive moved from, which its settings may not name
  // here: read as the warehouse's it would write over the connector's rows. Its tool's file is gone, so nothing is missed.
  if (measured && file.stored && measure(db, session) > 0) return { outcome: "measured", session: id };
  const whole = together(file, session);
  // Infinitary's copy is read only for a session that ran on another computer, which nothing in it names. Any other
  // session indexed before keeps its computer: its file may have come here with the archive.
  const computer = isClaudeCopies(whole.file.source) ? null : (whole.file.source.computer ?? indexedComputer(db, session) ?? hostname());
  const writer = writerOf(session.origin, computer);
  indexSession(db, writer, whole.session, computer === null ? undefined : `computer:${computer}`);
  const misread = writer.turnsBut(id, whole.session.turns.map((turn) => turn.id)).filter((turn) => holdsLines(buffer, turn)).map((turn) => turn.id);
  if (misread.length > 0) writer.removeTurns(misread);
  return { outcome: "indexed", session: id, removed: misread.length };
}

/** The computer the index already says a session ran on; null when it has no such session, or does not say. */
function indexedComputer(db: Db, session: WarehouseSession): string | null {
  const device = db.prepare("SELECT d.key FROM event e JOIN device d ON d.id = e.device_id WHERE e.origin = ? AND e.native_id = ? AND e.detail = 'llm_session'").get(session.origin, session.event.id) as { key: string } | undefined;
  return device?.key.startsWith("computer:") ? device.key.slice("computer:".length) : null;
}

/**
 * Whether a file still holds the lines a turn was read from. Where it does and its reader gives no such turn, an earlier
 * reader misread them. Where it does not, the turn came from what the file held before its tool rewrote it, or from the
 * session's other file (a Codex thread gone on with later can have a second rollout), so it stays.
 */
function holdsLines(buffer: Buffer | null, { offset, length }: { offset: number; length: number }): boolean {
  return buffer !== null && (offset === 0 || buffer[offset - 1] === 0x0a) && buffer[offset + length] === 0x0a;
}

/** Writes a session read by the warehouse into the index, by `writer` (its origin's, the device announced; none when the computer is unknown), with its measures and facts. */
export function indexSession(db: Db, writer: EventWriter, session: WarehouseSession, device: string | undefined): void {
  writer.llmSession({ ...session.event, device });
  for (const turn of session.turns) writer.llmTurn(turn.facts?.marker ? { ...turn, marker: turn.facts.marker } : turn);
  measure(db, session);
}

const tokenColumns = (tokens: Tokens | undefined) => (tokens ? [tokens.input, tokens.output, tokens.cacheRead, tokens.cacheWrite] : [null, null, null, null]);

/** Writes a session's and its turns' measures and facts onto their rows, found by origin and the tool's own ids; how many session rows took them (0 or 1). */
export function measure(db: Db, session: WarehouseSession): number {
  const updated = db.prepare(
    `UPDATE llm_session SET input_tokens = ?, output_tokens = ?, cache_read_tokens = ?, cache_write_tokens = ?, cost_usd = ?, images = ?, tool_calls = ?, facts = ?
     WHERE id = (SELECT detail_id FROM event WHERE origin = ? AND native_id = ? AND detail = 'llm_session') RETURNING id`,
  ).get(...tokenColumns(session.tokens), session.costUsd ?? null, session.images, session.toolCalls, JSON.stringify(session.facts), session.origin, session.event.id) as { id: number } | undefined;
  if (!updated) return 0;
  // EventWriter leaves repeated history with its first session. Only that session may measure it: a later copy
  // can rewrite the same Claude reply's sessionId and break its match with T3, counting its tokens twice.
  const turn = db.prepare(
    `UPDATE llm_turn SET input_tokens = ?, output_tokens = ?, cache_read_tokens = ?, cache_write_tokens = ?, facts = ?
     WHERE session_id = ? AND id = (SELECT detail_id FROM event WHERE origin = ? AND native_id = ? AND detail = 'llm_turn')`,
  );
  for (const t of session.turns) turn.run(...tokenColumns(t.tokens), t.facts ? JSON.stringify(t.facts) : null, updated.id, session.origin, t.id);
  return 1;
}
