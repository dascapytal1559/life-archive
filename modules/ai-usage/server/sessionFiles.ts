// The files a session is in, and the order its turns were said in. A session a connector keeps has one copy, and its
// turns are in its copy's order (a Grok Bot chat's log can go back in time, so their times are no order). One the LLM
// warehouse keeps may have been read in several files (llm_file), of which the index names one: a Claude Code session two
// accounts have, a Codex one gone on with in a further rollout. The index says where a turn's lines are, never in which
// of them, and a place in one file says nothing of a place in another: a turn is looked for in each (content.ts, and the
// word index's words/sync.ts), and such a session's turns are in the order of their times.

import type { Db } from "life-archive/sdk/server.ts";
import { standingFile } from "./compressedConversations.ts";
import { WAREHOUSE_CONNECTOR } from "./warehouse/types.ts";

/** The files (the tools' own paths) of each of `sessions` (llm_session ids) the warehouse read in more than one, by the session. */
export function severalFiles(db: Db, sessions: readonly number[]): Map<number, string[]> {
  if (sessions.length === 0) return new Map();
  const rows = db
    .prepare(
      `WITH several AS (
         SELECT origin, session, json_group_array(path) AS files FROM llm_file WHERE session IS NOT NULL GROUP BY origin, session HAVING count(*) > 1
       )
       SELECT e.detail_id AS session, several.files
       FROM several CROSS JOIN event e ON e.origin = several.origin AND e.native_id = several.session AND e.detail = 'llm_session'
       JOIN source s ON s.id = e.first_source_id AND s.connector = ?
       WHERE e.detail_id IN (SELECT value FROM json_each(?))`,
    )
    .all(WAREHOUSE_CONNECTOR, JSON.stringify(sessions)) as Array<{ session: number; files: string }>;
  return new Map(rows.map(({ session, files }) => [session, JSON.parse(files) as string[]]));
}

/** Sorts the turns of a session in several files into the order they were said. */
export const asSaid = (a: { at: number; byte_offset: number }, b: { at: number; byte_offset: number }): number => a.at - b.at || a.byte_offset - b.byte_offset;

/** A session's turns (llm_turn ids) in the order they were said; `files`, those it is in when they are several. */
export function turnsInOrder(db: Db, session: number, files = severalFiles(db, [session]).get(session)): number[] {
  const turns = db
    .prepare(
      `SELECT t.id, e.at, t.byte_offset FROM llm_turn t JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = t.id
       WHERE t.session_id = ? ORDER BY t.byte_offset`,
    )
    .all(session) as Array<{ id: number; at: number; byte_offset: number }>;
  return (files ? turns.sort(asSaid) : turns).map(({ id }) => id);
}

/**
 * Where to read a warehouse session's turns, in the order to try: the file the index names (`named`), then the others
 * it is in, each the tool's file while it is there (or compressed there by Infinitary), else the archive's copy of it
 * (`keptCopy`), as the warehouse reads one.
 */
export const filesToRead = (named: string, others: readonly string[], keptCopy: (path: string) => string | undefined): string[] =>
  [...new Set([named, ...others].map((path) => standingFile(path) ?? keptCopy(path) ?? path))];
