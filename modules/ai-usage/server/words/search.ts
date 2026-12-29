// Looking back over what was said (the word index, db.ts): the two reads both the agents' door (agents.ts) and the
// command line (../commands.ts) answer, ai_usage_transcripts_search and ai_usage_transcripts_read.
//
// A search finds turns, never whole conversations: each prompt or reply whose words match, with the turn it answers or
// that answers it, so the agent reads the exchange next. Its words are matched any-of and stemmed ("cot suggestion"
// finds a reply about cots that never says "suggestion"), and ranked by SQLite's bm25, best first; a prompt whose
// reply matches too is one hit with it, the reply's (where the answer is), at the better of their two places. It leaves out every
// turn at or after the asking moment, so the question that caused the search never answers it: the moment given, else
// the asker's own latest prompt when that came in the last ASKING_WINDOW_MS (the question being answered, once a
// live copy has it, whosever conversations are searched), else now. By default it searches the asker's own conversations (the folders the settings name as
// theirs: ownConversations), all of them on request, or all when none are named.
//
// The words of a call with Infinitary's first mate are found among them, each stretch of one side's words a turn that
// names the call and who said it, and is paired with none: the two sides talk over each other.
//
// A read gives one turn whole, with a few turns either side of it in its session, each with when it was said.

import { homedir } from "node:os";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { expandHome, isoAt, moduleSettings, type Settings } from "life-archive/sdk/server.ts";
import { AiUsageSettingsSchema } from "../../connectors/llm-sessions/read.ts";

/** Words that say nothing of a topic, left out of a search ("what was our cot suggestion again" searches cot and suggestion). */
const STOP = new Set(
  ("a an the was were is are be been being our ours we us you your yours i me my mine what which who whom when where why how did do does done again about of " +
    "for to in on at and or it its that this these those with say said tell told had have has any some there then than as from by not no yes so if but can " +
    "could would should will shall may might must please remind recall remember earlier just").split(" "),
);

/** A prompt of the asker's this recent is taken as the question being answered: the asking moment. */
export const ASKING_WINDOW_MS = 15 * 60_000;

/** Hits a search answers unless asked for fewer or more, and at most. */
export const SEARCH_DEFAULT = 8;
export const SEARCH_MOST = 30;

/** Turns either side a read gives unless asked, and at most; and how much of each of those it gives. */
export const AROUND_DEFAULT = 2;
export const AROUND_MOST = 10;
export const AROUND_CHARS = 3_000;

/** A search's words as the index matches them: each word of a topic, lower-case, stop words left out. */
export function searchTerms(words: string): string[] {
  const all = (words.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w) && (w.length > 1 || /\p{N}/u.test(w)));
  return [...new Set(all)];
}

/** The folders the archive's settings name as an agent's own conversations (`ai-usage.ownConversations`), absolute; empty when none. */
export function ownFolders(agent: string | null, from?: Settings): string[] {
  if (agent === null) return [];
  const named = moduleSettings("ai-usage", AiUsageSettingsSchema, from).ownConversations?.[agent] ?? [];
  return named.map((folder) => resolve(homedir(), expandHome(folder)));
}

/** SQL keeping a turn whose project is one of `folders` or in one: the clause and its parameters. */
function inFolders(folders: readonly string[]): { sql: string; params: string[] } {
  if (folders.length === 0) return { sql: "", params: [] };
  return {
    sql: ` AND (${folders.map(() => "(s.project = ? OR substr(s.project, 1, length(?) + 1) = ? || '/')").join(" OR ")})`,
    params: folders.flatMap((folder) => [folder, folder, folder]),
  };
}

/** The asking moment (see the top): the asker's latest prompt in `folders` within ASKING_WINDOW_MS of `now`, else `now`. */
export function askingMoment(words: DatabaseSync, folders: readonly string[], now: number): number {
  if (folders.length === 0) return now;
  const where = inFolders(folders);
  const row = words
    .prepare(`SELECT max(s.at) AS at FROM said s WHERE s.role = 'prompt' AND s.at <= ? AND s.at > ?${where.sql}`)
    .get(now, now - ASKING_WINDOW_MS, ...where.params) as { at: number | null };
  return row.at ?? now;
}

export interface SearchAsked {
  /** The topic's own words. */
  words: string;
  /** Whose conversations: these folders' (an agent's own), or every one (null). */
  folders: readonly string[] | null;
  /** Turns at or after this instant (ms) are left out. */
  before: number;
  limit: number;
}

/** A call with Infinitary's first mate, as an answer names it. */
export interface CallNamed {
  /** Infinitary's id for it, which names its sound too (calls/<id>.wav). */
  id: string;
  startedAt: string;
  /** When the archive found it deleted in Infinitary; absent while it is there. */
  gone?: string;
}

/** Who said a call's words. */
type CallSide = "captain" | "voice";

/** The call columns of a turn's row, null for a turn of no call. */
interface CallColumns {
  role: "prompt" | "reply";
  call_id: string | null;
  call_started: number | null;
  call_gone: number | null;
}
const CALL_COLUMNS = "c.call_id, c.started_at AS call_started, c.gone_at AS call_gone";

const callNamed = (row: CallColumns): CallNamed | null =>
  row.call_id === null ? null : { id: row.call_id, startedAt: isoAt(row.call_started!), ...(row.call_gone === null ? {} : { gone: isoAt(row.call_gone) }) };
const sideOf = (row: CallColumns): { who?: CallSide } => (row.call_id === null ? {} : { who: row.role === "prompt" ? "captain" : "voice" });

/** One turn a search found. */
export interface Hit {
  /** The turn's event: what ai_usage_transcripts_read takes. */
  turn: number;
  role: "prompt" | "reply";
  /** When it was said, on the archive's clocks: 2026-11-30T00:07:55+11:00. */
  at: string;
  /** The session's event, and the folder it ran in. */
  session: number;
  project: string;
  /** A reply: the prompt it answers. A prompt: the reply that answers it (null when none came). */
  answers?: number | null;
  answeredBy?: number | null;
  /** Of a call: which, and whose words these are, in place of what it answers. */
  call?: CallNamed;
  who?: CallSide;
  /** Its words around what matched, the matches [in brackets]. */
  words: string;
  /** How long it is whole, in characters. */
  chars: number;
}

export interface Found {
  /** The words searched for, after the stop words went. */
  terms: string[];
  /** How many turns match in all, of which `hits` are the best (a prompt and its reply, both matching, one hit). */
  matched: number;
  hits: Hit[];
}

/** The search (see the top); null when its words are all stop words. */
export function searchSaid(words: DatabaseSync, { words: asked, folders, before, limit }: SearchAsked): Found | null {
  const terms = searchTerms(asked);
  if (terms.length === 0) return null;
  const match = terms.map((term) => `"${term}"`).join(" OR ");
  const where = inFolders(folders ?? []);
  const filter = `said_words MATCH ? AND s.at < ?${where.sql}`;
  const params = [match, before, ...where.params];
  const matched = (words.prepare(`SELECT count(*) AS n FROM said_words JOIN said s ON s.turn = said_words.rowid WHERE ${filter}`).get(...params) as { n: number }).n;
  const rows = words
    .prepare(
      `SELECT s.event, s.role, s.at, s.session_event, s.project, s.pair, length(s.text) AS chars, ${CALL_COLUMNS},
         snippet(said_words, 0, '[', ']', '…', 24) AS words, bm25(said_words) AS score
       FROM said_words JOIN said s ON s.turn = said_words.rowid LEFT JOIN call c ON c.session = s.session
       WHERE ${filter} ORDER BY score, s.at DESC LIMIT ?`,
    )
    .all(...params, limit * 2) as unknown as Array<CallColumns & { event: number; at: number; session_event: number; project: string; pair: number | null; chars: number; words: string }>;
  const answeredBy = words.prepare("SELECT event FROM said WHERE pair = ? ORDER BY position LIMIT 1");
  const pairOf = (row: { event: number; role: "prompt" | "reply"; pair: number | null }) =>
    row.role === "reply" ? { answers: row.pair } : { answeredBy: (answeredBy.get(row.event) as { event: number } | undefined)?.event ?? null };
  const hits = rows.map((row): Hit => {
    const call = callNamed(row);
    return {
      turn: row.event, role: row.role, at: isoAt(row.at), session: row.session_event, project: homeShort(row.project),
      ...(call ? { call, ...sideOf(row) } : pairOf(row)),
      words: row.words, chars: row.chars,
    };
  });
  // One hit an exchange: a prompt whose reply matched too gives its place to the reply.
  const replies = new Map(hits.filter((hit) => hit.role === "reply").map((hit) => [hit.turn, hit]));
  const shown = new Set<number>();
  const folded: Hit[] = [];
  for (const hit of hits) {
    const kept = hit.role === "prompt" && hit.answeredBy != null ? (replies.get(hit.answeredBy) ?? hit) : hit;
    if (shown.has(kept.turn)) continue;
    shown.add(kept.turn);
    folded.push(kept);
  }
  return { terms, matched, hits: folded.slice(0, limit) };
}

/** A turn as a read gives it. */
export interface ReadTurn {
  turn: number;
  role: "prompt" | "reply";
  /** Of a call: whose words these are. */
  who?: CallSide;
  at: string;
  /** Its words, whole for the turn asked for, else at most AROUND_CHARS of them; null when they could not be read (`unread` says why). */
  text: string | null;
  /** Its length whole, when `text` is cut. */
  cut?: number;
  unread?: string;
}

export interface Read {
  /** The turn asked for. */
  turn: number;
  session: { event: number; project: string; origin: string; call?: CallNamed };
  turns: ReadTurn[];
}

interface SaidTurn extends CallColumns {
  event: number;
  session: number;
  session_event: number;
  origin: string;
  project: string;
  at: number;
  position: number;
  text: string | null;
  unread: string | null;
}

/** The turn `event` whole, with `around` turns of its session either side of it; null when the index has no such turn. */
export function readSaid(words: DatabaseSync, event: number, around: number): Read | null {
  const columns = `event, s.session, session_event, origin, project, role, at, position, text, unread, ${CALL_COLUMNS}`;
  const from = "FROM said s LEFT JOIN call c ON c.session = s.session";
  const asked = words.prepare(`SELECT ${columns} ${from} WHERE event = ?`).get(event) as SaidTurn | undefined;
  if (!asked) return null;
  const before = (words.prepare(`SELECT ${columns} ${from} WHERE s.session = ? AND position < ? ORDER BY position DESC LIMIT ?`).all(asked.session, asked.position, around) as unknown as SaidTurn[]).reverse();
  const after = words.prepare(`SELECT ${columns} ${from} WHERE s.session = ? AND position > ? ORDER BY position LIMIT ?`).all(asked.session, asked.position, around) as unknown as SaidTurn[];
  const shown = (turn: SaidTurn): ReadTurn => {
    const whole = turn.event === event || turn.text === null || [...turn.text].length <= AROUND_CHARS;
    return {
      turn: turn.event, role: turn.role, ...sideOf(turn), at: isoAt(turn.at),
      text: whole ? turn.text : `${[...turn.text!].slice(0, AROUND_CHARS).join("")}…`,
      ...(whole ? {} : { cut: [...turn.text!].length }),
      ...(turn.unread !== null ? { unread: turn.unread } : {}),
    };
  };
  const call = callNamed(asked);
  return { turn: event, session: { event: asked.session_event, project: homeShort(asked.project), origin: asked.origin, ...(call ? { call } : {}) }, turns: [...before, asked, ...after].map(shown) };
}

/** A path with the home folder as ~. */
function homeShort(path: string): string {
  return path === homedir() || path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path;
}
