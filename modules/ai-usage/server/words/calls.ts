// What was said on the captain's calls with Infinitary's first mate, by both sides, which its database keeps in its
// table call_words (one row a stretch of one side's words, `who` captain or voice) until the captain deletes the call.
// Another of the owner's computers whose Infinitary the settings name is asked for its own calls' words the same night
// (../nightlyComputers.ts), and they are kept with these. Two steps, each night (../nightly.ts):
//
//   takeCalls    copies the words into calls.sqlite in modules/ai-usage/ of the archive's folder. A call deleted in
//                Infinitary since stays there, marked gone, as a dictation does. The word index cannot be the record of
//                it: it is emptied and made again at will, and left out of the NAS backup, which takes calls.sqlite.
//   indexCalls   puts them in the word index (db.ts), which sync.ts does in every full sync: a stretch of the captain's
//                words a prompt and one of the voice's a reply, credentials stripped, their numbers above CALLS_FROM.
//
// Only the word index has them, never the event index: each request made on a call is a prompt Infinitary records and
// the usage numbers already count (../warehouse/humanSent.ts).
//
// A call's words that may quote the owner's messages with other people (sensitive) are left out as a session's are: from
// the captain's words before a read of his chats (chatReads.ts) made during the call, to the call's end, as the
// voice may say what was read at any time after. The first mate runs on any tool, so a read under any tool's name
// counts. What it had read before the call began is not seen here.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Data, Effect } from "effect";
import { moduleFolder, type ModuleDatabase, openModuleDatabase, readOnlyAddress, transaction } from "life-archive/sdk/server.ts";
import { AI_USAGE } from "../folders.ts";
import { infinitaryData } from "../infinitary.ts";
import { CHATS_LEFT_OUT, type ChatRead, mayBeBy, ORIGINS } from "./chatReads.ts";
import { stripCredentials } from "./secrets.ts";

/** The calls' words' file, in modules/ai-usage/ of the archive's folder. */
export const CALLS_DB = "calls.sqlite";

/** The origin a call's turns have in the word index. */
export const CALL_ORIGIN = "infinitary-call";

/** Added to a call's and a stretch's number in calls.sqlite for the word index, where the event index's own numbers are below it. */
const CALLS_FROM = 1_000_000_000;

const CALLS_DATABASE: ModuleDatabase = {
  file: CALLS_DB,
  migrations: [
    `
    CREATE TABLE call (
      id INTEGER PRIMARY KEY,
      call_id TEXT NOT NULL UNIQUE,              -- Infinitary's, which names its sound too: calls/<call_id>.wav
      started_at INTEGER NOT NULL,               -- ms since the epoch
      length_ms INTEGER NOT NULL,
      project TEXT NOT NULL,                     -- the folder the first mate's sessions run in
      gone_at INTEGER,                           -- when a pass first found it deleted in Infinitary
      revision INTEGER NOT NULL DEFAULT 1        -- raised with every change, for the word index to see
    );
    CREATE TABLE piece (
      id INTEGER PRIMARY KEY AUTOINCREMENT,      -- a turn's number once answered, so never given to another
      call INTEGER NOT NULL REFERENCES call(id),
      piece TEXT NOT NULL,                       -- Infinitary's, one of its call's
      who TEXT NOT NULL CHECK (who IN ('captain', 'voice')),
      at_ms INTEGER NOT NULL,                    -- from the call's start
      seq INTEGER NOT NULL,                      -- the order of those at the same time
      words TEXT NOT NULL,
      UNIQUE (call, piece)
    );
    `,
  ],
};

const callsFile = (folder: string): string => join(moduleFolder(folder, AI_USAGE), CALLS_DB);

/** Whether an Infinitary database keeps calls' words (one from before it did has no such table), and then all of them: sqlite3's -json gives the second as CallWordsRow too. */
export const HAS_CALL_WORDS = "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'call_words'";
export const CALL_WORDS = "SELECT call_id AS call, piece, started_at AS started, length_ms AS length, at_ms AS at, seq, who, words FROM call_words ORDER BY started_at, call_id, at_ms, seq";

export interface CallWordsRow {
  call: string;
  piece: string;
  started: number;
  length: number;
  at: number;
  seq: number;
  who: string;
  words: string;
}

/** Every call's words in Infinitary's data folder `data`; null when there is no Infinitary there, or one from before it kept them. */
function callWords(data: string): CallWordsRow[] | null {
  const file = join(data, "firstmate.db");
  if (!existsSync(file)) return null;
  const source = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  try {
    if (Object.values(source.prepare(HAS_CALL_WORDS).get()!)[0] === 0) return null;
    return source.prepare(CALL_WORDS).all() as unknown as CallWordsRow[];
  } finally {
    source.close();
  }
}

/** What a take did: the calls Infinitary has, those of them new or changed since the last, and those found deleted in it. */
export interface CallsTaken {
  calls: number;
  changed: number;
  gone: number;
}

/** The words of Infinitary's calls (in its data folder `data`) taken into the archive's folder `folder` (see the top); null when there are none to read there, which marks nothing gone. */
export function takeCalls(folder: string, data: string, now = Date.now()): CallsTaken | null {
  const rows = callWords(data);
  return rows === null ? null : keepCalls(folder, data, rows, now);
}

/**
 * Every call's words in one Infinitary's data folder (`data`, its path on its own computer) kept in the archive's folder
 * `folder`. A call is the Infinitary's that last had it (its first mate can move to another computer), and only
 * that Infinitary's are found deleted: another's are not in `rows`.
 */
export function keepCalls(folder: string, data: string, rows: readonly CallWordsRow[], now = Date.now()): CallsTaken {
  const project = join(data, "firstmate", "home");
  const calls = new Map<string, CallWordsRow[]>();
  for (const row of rows) calls.set(row.call, [...(calls.get(row.call) ?? []), row]);
  const { db } = openModuleDatabase(callsFile(folder), CALLS_DATABASE);
  try {
    return transaction(db, () => {
      const known = db.prepare("SELECT id, length_ms AS length, project, gone_at AS gone FROM call WHERE call_id = ?");
      const add = db.prepare("INSERT INTO call (call_id, started_at, length_ms, project) VALUES (?, ?, ?, ?)");
      const change = db.prepare("UPDATE call SET length_ms = ?, project = ?, gone_at = NULL, revision = revision + 1 WHERE id = ?");
      const keep = db.prepare(
        `INSERT INTO piece (call, piece, who, at_ms, seq, words) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (call, piece) DO UPDATE SET words = excluded.words WHERE words <> excluded.words`,
      );
      // A stretch Infinitary took back while its call went on (heard again as nothing).
      const drop = db.prepare("DELETE FROM piece WHERE call = ? AND piece NOT IN (SELECT value FROM json_each(?))");
      let changed = 0;
      for (const [callId, pieces] of calls) {
        const length = Math.max(...pieces.map((piece) => piece.length));
        const before = known.get(callId) as { id: number; length: number; project: string; gone: number | null } | undefined;
        const id = before?.id ?? Number(add.run(callId, pieces[0]!.started, length, project).lastInsertRowid);
        let differs = Number(drop.run(id, JSON.stringify(pieces.map(({ piece }) => piece))).changes);
        for (const { piece, who, at, seq, words } of pieces) differs += Number(keep.run(id, piece, who, at, seq, words).changes);
        if (before && differs === 0 && before.length === length && before.project === project && before.gone === null) continue;
        if (before) change.run(length, project, id);
        changed++;
      }
      const gone = db.prepare("UPDATE call SET gone_at = ?, revision = revision + 1 WHERE gone_at IS NULL AND project = ? AND call_id NOT IN (SELECT value FROM json_each(?))").run(now, project, JSON.stringify([...calls.keys()]));
      return { calls: calls.size, changed, gone: Number(gone.changes) };
    });
  } finally {
    db.close();
  }
}

/** What a take did, in a line, counts only; `computer` is the other computer they were asked of. */
export function callsLine(taken: CallsTaken | null, computer?: string): string {
  const of = computer === undefined ? "Infinitary's calls" : `Infinitary's calls on ${computer}`;
  if (taken === null) return `${of}: no words of any ${computer === undefined ? "here" : "there"} to read`;
  return `${of}: the words of ${taken.calls} read, ${taken.changed} new or changed; ${taken.gone} found deleted in it since, kept here`;
}

export class CallsError extends Data.TaggedError("CallsError")<{ readonly message: string }> {}

/** The night's take, from this computer's Infinitary unless `data` names another's folder. */
export const callsPass = ({ dataDir, data = infinitaryData() }: { dataDir: string; data?: string }): Effect.Effect<CallsTaken | null, CallsError> =>
  Effect.try({ try: () => takeCalls(dataDir, data), catch: (error) => new CallsError({ message: (error as Error).message }) });

interface KeptCall {
  id: number;
  call_id: string;
  started_at: number;
  length_ms: number;
  project: string;
  gone_at: number | null;
  revision: number;
}

interface KeptPiece {
  id: number;
  piece: string;
  who: "captain" | "voice";
  at_ms: number;
  words: string;
}

/** Where in a call's `pieces` its words may quote the owner's chats from (see the top); past the last when none may. */
function mayQuoteFrom({ started_at, length_ms, project }: KeptCall, pieces: readonly KeptPiece[], reads: readonly ChatRead[]): number {
  const during = reads.filter(({ reader, at, lastAt }) => at <= started_at + length_ms && lastAt >= started_at && ORIGINS.some((origin) => mayBeBy(reader, { origin, project })));
  if (during.length === 0) return pieces.length;
  const first = Math.min(...during.map(({ at }) => at));
  return Math.max(0, pieces.findLastIndex(({ who, at_ms }) => who === "captain" && started_at + at_ms <= first));
}

/**
 * The calls kept in the archive's folder `folder` put in the word index `words`: each that changed since it was, or
 * every one with `again`. Answers how many stretches of words it put there, those left out for `reads` among them.
 */
export function indexCalls(words: DatabaseSync, folder: string, { reads, again }: { reads: () => readonly ChatRead[]; again: boolean }): { read: number; unread: number; calls: number } {
  const counts = { read: 0, unread: 0, calls: 0 };
  const file = callsFile(folder);
  if (!existsSync(file)) return counts;
  const kept = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  try {
    const indexed = new Map((words.prepare("SELECT session, revision FROM call").all() as Array<{ session: number; revision: number }>).map(({ session, revision }) => [session, revision]));
    const calls = (kept.prepare("SELECT * FROM call ORDER BY started_at, id").all() as unknown as KeptCall[]).filter((call) => again || indexed.get(CALLS_FROM + call.id) !== call.revision);
    if (calls.length === 0) return counts;
    const trail = reads();
    const piecesOf = kept.prepare("SELECT id, piece, who, at_ms, words FROM piece WHERE call = ? ORDER BY at_ms, seq");
    const clear = words.prepare("DELETE FROM said WHERE session = ?");
    const name = words.prepare("INSERT OR REPLACE INTO call (session, call_id, started_at, gone_at, revision) VALUES (?, ?, ?, ?, ?)");
    const insert = words.prepare(
      `INSERT INTO said (turn, event, native, session, session_event, origin, project, file, role, at, position, text, unread)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    transaction(words, () => {
      for (const call of calls) {
        const session = CALLS_FROM + call.id;
        const pieces = piecesOf.all(call.id) as unknown as KeptPiece[];
        const from = mayQuoteFrom(call, pieces, trail);
        clear.run(session);
        name.run(session, call.call_id, call.started_at, call.gone_at, call.revision);
        pieces.forEach((piece, position) => {
          const turn = CALLS_FROM + piece.id;
          const left = position >= from;
          insert.run(
            turn, turn, `${call.call_id}/${piece.piece}`, session, session, CALL_ORIGIN, call.project, CALLS_DB, piece.who === "captain" ? "prompt" : "reply",
            call.started_at + piece.at_ms, position, left ? null : stripCredentials(piece.words), left ? CHATS_LEFT_OUT : null,
          );
          counts.read++;
          if (left) counts.unread++;
        });
        counts.calls++;
      }
    });
    return counts;
  } finally {
    kept.close();
  }
}
