// Looking back, as the agents' door (agents.ts) and the command line (../commands.ts) both answer it: a search or a
// read of the word index (search.ts) for an asker (the agent a key is for, or LIFE_ARCHIVE_READER), with whose
// conversations and the asking moment worked out, and each read of words kept in the trail of content reads with the
// asker and their reason before it is answered.

import type { DatabaseSync } from "node:sqlite";
import { dayStart, isDay, isoAt, type ModuleLive, wallClock } from "life-archive/sdk/server.ts";
import { isWhole, withWords } from "./db.ts";
import { AROUND_DEFAULT, AROUND_MOST, askingMoment, type Found, ownFolders, type Read, readSaid, SEARCH_DEFAULT, SEARCH_MOST, searchSaid } from "./search.ts";

/** A look back that cannot be answered, said to the asker as it is. */
export class LookBackRefused extends Error {}

/** Who is looking back, and where from. */
export interface Asker {
  surface: "mcp" | "cli";
  /** The agent its key is for, or the reader the command line names; null when unnamed. */
  who: string | null;
  /** The folders of its own conversations; the settings' (ownFolders) unless given. */
  own?: readonly string[];
}

export interface SearchInput {
  words: string;
  /** Every agent's conversations, not only the asker's own. */
  all?: boolean;
  /** Leave out what was said at or after this moment (see parseMoment). */
  before?: string;
  limit?: number;
  /** What the owner asked that made the agent look back, in his words: optional, kept with the read when given. */
  why?: string | undefined;
}

export interface SearchAnswer extends Found {
  searched: {
    conversations: "own" | "all";
    /** The folders searched, when the asker's own. */
    folders?: string[];
    /** Turns from this moment on were left out, and why that moment. */
    before: string;
    from: "given" | "your latest prompt" | "now";
    note?: string;
  };
}

/** A moment as an asker gives it: an ISO time (with its offset, or on the archive's clocks without one), "YYYY-MM-DD HH:MM" on the archive's clocks, or a day (its start). */
export function parseMoment(text: string): number {
  const trimmed = text.trim();
  if (isDay(trimmed)) return dayStart(trimmed);
  const local = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(trimmed);
  if (local && isDay(local[1])) return wallClock(local[1], local[2].padStart(5, "0"));
  const at = Date.parse(trimmed);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(trimmed) || Number.isNaN(at)) throw new LookBackRefused(`"${text}" is not a time: give 2026-11-30T16:12:00+11:00, or 2026-11-30 16:12 on the archive's clocks, or a day`);
  return at;
}

/** Throws unless the word index has been built: an empty one would answer "nothing was said". */
function built(words: DatabaseSync): void {
  if (!words.prepare("SELECT 1 FROM said LIMIT 1").get()) {
    throw new LookBackRefused("the archive's word index is empty, so nothing can be looked back on yet: it is built by `npm run module -- ai-usage words`");
  }
}

/** A search for `asker` (see the top), kept in the trail. */
export function lookBackSearch(folder: string, contentLog: ModuleLive["contentLog"], asker: Asker, input: SearchInput, now = Date.now()): SearchAnswer {
  const limit = Math.min(Math.max(1, Math.floor(input.limit ?? SEARCH_DEFAULT)), SEARCH_MOST);
  const theirs = [...(asker.own ?? ownFolders(asker.who))];
  const own = input.all ? [] : theirs;
  const given = input.before === undefined ? null : parseMoment(input.before);
  return withWords(folder, (words) => {
    built(words);
    const moment = given ?? askingMoment(words, theirs, now);
    const found = searchSaid(words, { words: input.words, folders: own.length > 0 ? own : null, before: moment, limit });
    if (found === null) throw new LookBackRefused("give the topic's own words (cot, the car seat), not only words such as what, our or again");
    contentLog.record({
      surface: asker.surface, reader: asker.who, what: "ai_usage_transcripts_search",
      scope: { words: found.terms.join(" "), conversations: own.length > 0 ? "own" : "all", before: isoAt(moment), matched: found.matched, turns: found.hits.map((hit) => hit.turn).join(",") },
      why: input.why ?? null,
    }, now);
    const notes = [
      ...(own.length === 0 && !input.all ? ["no folders are named as your own conversations (the archive's ai-usage.ownConversations), so every agent's were searched"] : []),
      ...(isWhole(words) ? [] : ["the word index is being made again, so what was said before may be missing from it until tonight's pass (or `npm run module -- ai-usage words`)"]),
    ];
    return {
      searched: {
        conversations: own.length > 0 ? "own" : "all",
        ...(own.length > 0 ? { folders: own } : {}),
        before: isoAt(moment),
        from: given !== null ? "given" : moment !== now ? "your latest prompt" : "now",
        ...(notes.length > 0 ? { note: notes.join("; ") } : {}),
      },
      ...found,
    };
  });
}

/** A read for `asker` (see the top), kept in the trail. */
export function lookBackRead(folder: string, contentLog: ModuleLive["contentLog"], asker: Asker, { turn, around = AROUND_DEFAULT, why }: { turn: number; around?: number; why?: string | undefined }, now = Date.now()): Read {
  const either = Math.min(Math.max(0, Math.floor(around)), AROUND_MOST);
  return withWords(folder, (words) => {
    built(words);
    const read = readSaid(words, turn, either);
    if (read === null) throw new LookBackRefused(`no turn ${turn} in the word index: give a turn's number from ai_usage_transcripts_search`);
    contentLog.record({
      surface: asker.surface, reader: asker.who, what: "ai_usage_transcripts_read",
      scope: { turn, around: either, session: read.session.event, turns: read.turns.map((t) => t.turn).join(",") },
      why: why ?? null,
    }, now);
    return read;
  });
}
