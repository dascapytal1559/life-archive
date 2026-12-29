// The tokens the Events calendar's AI usage row shows for each calendar day (06:00 to 06:00, src/calendarDay.ts): every
// token the AI processed that day, input + cache reads + cache writes + output, the total the AI usage page's days
// add up (usage.ts, whose three sources this follows: T3's records, Infinitary's ledger where T3 has none, and the
// warehouse's own count of what neither has, no call twice). The page puts a call on its midnight day; here the
// call's own time puts it on the calendar's day, so the two agree on every total over a range and differ only in
// which side of 06:00 a call falls.

import { addDays, calendarDayOf, calendarDayStart, getMeta, type Db } from "life-archive/sdk/server.ts";
import { INFINITARY_FILED_KEY } from "./db.ts";
import { PROVIDER_OF_ORIGIN } from "./usage.ts";
import type { InfinitaryFiled } from "./warehouse/infinitaryUsage.ts";

/** A warehouse session as T3 names it: the tool's own id, a subagent's its parent's (usage.ts). */
const t3Session = (event: string) =>
  `CASE WHEN json_extract(s.facts, '$.subagent') = 1 AND json_extract(s.facts, '$.parent') IS NOT NULL THEN json_extract(s.facts, '$.parent') ELSE ${event}.native_id END`;

/** The warehouse's tokens as T3 counts them: its input counts the cached, so the cached are taken out and put back once. */
const processed = (input: number, output: number, cacheRead: number, cacheWrite: number): number => Math.max(0, input - cacheRead - cacheWrite) + cacheRead + cacheWrite + output;

/**
 * The tokens of each calendar day of `days` (every day with any, when none are given), a day with none left out.
 * `days` need not touch: the span from the first to the last is read, each call placed on its own calendar day.
 */
export function calendarTokens(db: Db, days?: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  const sorted = days === undefined ? null : [...new Set(days)].sort();
  if (sorted?.length === 0) return out;
  const from = sorted ? calendarDayStart(sorted[0]!) : Number.MIN_SAFE_INTEGER;
  const to = sorted ? calendarDayStart(addDays(sorted.at(-1)!, 1)) : Number.MAX_SAFE_INTEGER;
  const wanted = sorted ? new Set(sorted) : null;
  const put = (at: number, tokens: number) => {
    const day = calendarDayOf(at);
    if (tokens === 0 || (wanted && !wanted.has(day))) return;
    out.set(day, (out.get(day) ?? 0) + tokens);
  };

  // T3's records, each at its own time.
  for (const r of db.prepare("SELECT at, input + cache_read + cache_write + output AS tokens FROM llm_t3_usage WHERE at >= ? AND at < ?").iterate(from, to) as Iterable<{ at: number; tokens: number }>) put(r.at, r.tokens);

  // Infinitary's ledger: the calls T3 has no record of, up to when it was last filed.
  const filedText = getMeta(db, INFINITARY_FILED_KEY);
  const filed = filedText === null ? null : (JSON.parse(filedText) as InfinitaryFiled);
  const ledgerFrom = (db.prepare("SELECT min(at) AS at FROM llm_infinitary_usage").get() as { at: number | null }).at;
  const ledger = filed && ledgerFrom !== null ? { first: ledgerFrom, last: filed.filedAt } : { first: Number.MAX_SAFE_INTEGER, last: -1 };
  for (const r of db
    .prepare("SELECT at, input + cache_read + cache_write + output AS tokens FROM llm_infinitary_usage WHERE t3 = 0 AND at >= ? AND at < ? AND at <= ?")
    .iterate(from, to, ledger.last) as Iterable<{ at: number; tokens: number }>) {
    put(r.at, r.tokens);
  }

  // The warehouse's own count of what neither has, as the page counts it (usage.ts): on the days T3 has none of a session.
  const covered = new Set<string>();
  const coveredSessions = new Set<string>();
  for (const r of db.prepare("SELECT DISTINCT day, provider, session FROM llm_t3_usage").iterate() as Iterable<{ day: string; provider: string; session: string }>) {
    covered.add(`${r.day} ${r.provider} ${r.session}`);
    coveredSessions.add(`${r.provider} ${r.session}`);
  }
  const under = filed ? `${filed.data}/` : "\n";
  const infinitary = "(coalesce(json_extract(s.facts, '$.account'), '') LIKE 'infinitary%' OR instr(s.project, :under) = 1)";
  const inLedger = (at: number) => at >= ledger.first && at <= ledger.last;
  const providerOf = (origin: string) => PROVIDER_OF_ORIGIN[origin] ?? origin;
  for (const r of db
    .prepare(
      `SELECT e.at, e.day, se.origin, ${t3Session("se")} AS session, json_extract(t.facts, '$.madeIn') AS madeIn, ${infinitary} AS isInfinitary,
         coalesce(t.input_tokens, 0) AS input, coalesce(t.output_tokens, 0) AS output, coalesce(t.cache_read_tokens, 0) AS cacheRead, coalesce(t.cache_write_tokens, 0) AS cacheWrite
       FROM event e
       JOIN llm_turn t ON e.detail = 'llm_turn' AND t.id = e.detail_id AND t.role = 'reply'
       JOIN llm_session s ON s.id = t.session_id
       JOIN event se ON se.detail = 'llm_session' AND se.detail_id = t.session_id
       WHERE e.kind = 'llm_reply' AND e.at >= :from AND e.at < :to AND (t.input_tokens IS NOT NULL OR t.output_tokens IS NOT NULL)`,
    )
    .iterate({ from, to, under }) as Iterable<{ at: number; day: string; origin: string; session: string; madeIn: string | null; isInfinitary: number; input: number; output: number; cacheRead: number; cacheWrite: number }>) {
    if (r.isInfinitary && inLedger(r.at)) continue;
    if (covered.has(`${r.day} ${providerOf(r.origin)} ${r.session}`) || covered.has(`${r.day} ${providerOf(r.origin)} ${r.madeIn}`)) continue;
    put(r.at, processed(r.input, r.output, r.cacheRead, r.cacheWrite));
  }
  // A session none of whose replies carry tokens (the Grok CLI's, never Claude Code's: usage.ts) counts its own, on the day it began.
  for (const r of db
    .prepare(
      `SELECT e.at, e.origin, ${t3Session("e")} AS session, ${infinitary} AS isInfinitary,
         coalesce(s.input_tokens, 0) AS input, coalesce(s.output_tokens, 0) AS output, coalesce(s.cache_read_tokens, 0) AS cacheRead, coalesce(s.cache_write_tokens, 0) AS cacheWrite
       FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id
       WHERE e.kind = 'llm_session' AND e.origin <> 'claude-code' AND e.at >= :from AND e.at < :to AND (s.cost_usd IS NOT NULL OR s.input_tokens IS NOT NULL OR s.output_tokens IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM llm_turn x WHERE x.session_id = s.id AND x.role = 'reply' AND (x.input_tokens IS NOT NULL OR x.output_tokens IS NOT NULL))`,
    )
    .iterate({ from, to, under }) as Iterable<{ at: number; origin: string; session: string; isInfinitary: number; input: number; output: number; cacheRead: number; cacheWrite: number }>) {
    if (coveredSessions.has(`${providerOf(r.origin)} ${r.session}`) || (r.isInfinitary && inLedger(r.at))) continue;
    put(r.at, processed(r.input, r.output, r.cacheRead, r.cacheWrite));
  }
  return out;
}
