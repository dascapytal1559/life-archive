// What the captain sent to the AI, one way, counted from the apps' own records, never from the sessions' prompts: an
// Infinitary session's prompts are its wakes, briefs and relays (infinitaryProvenance.ts), and one prompt in a T3 session
// may be an agent's. Two sources, filed into llm_human_sent (../db.ts):
//
//   Infinitary (its database, firstmate.db, opened read-only; only ids, times and the lengths of what is written are
//   read, never a message's text):
//     ask         a direct message to the first mate: captain_asks with no typed_card_id (one with it is the card
//                 reply the card_messages row below also keeps)
//     card-reply  a reply he wrote in a card's thread: card_messages where who is 'captain'
//     card-note   a note he wrote into a card's field and then pressed a button on (a written-in answer), when the
//                 card's thread keeps no reply of his within two minutes of the button
//     click       a button pressed on a resolved card that no note was written on: not typed
//   T3 Code (its user messages, which the warehouse's causes import keeps in llm_t3_prompt):
//     t3-prompt   created_by 'user'
//
// Each record is filed once under its own id and every filing brings the same rows, so a count never doubles however
// often the filing runs.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { calendarDayOf, getMeta, readOnlyAddress, setMeta, transaction, type Db } from "life-archive/sdk/server.ts";
import { HUMAN_SENT_FILED_KEY } from "../db.ts";

/** How close a card thread's reply must be to the button press to be the note the button carried. */
export const SAME_NOTE_MS = 120_000;

/** What was last recorded under HUMAN_SENT_FILED_KEY: which Infinitary folder, when, and the calendar day of the last full pass. */
export interface HumanSentFiledMeta {
  data: string | null;
  filedAt: number;
  fullDay?: string;
}

/** What was last recorded under HUMAN_SENT_FILED_KEY, or null when absent or unreadable. */
export function readHumanSentFiled(db: Db): HumanSentFiledMeta | null {
  const raw = getMeta(db, HUMAN_SENT_FILED_KEY);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<HumanSentFiledMeta>;
    if ((typeof parsed.data === "string" || parsed.data === null) && typeof parsed.filedAt === "number") {
      return { data: parsed.data, filedAt: parsed.filedAt, ...(typeof parsed.fullDay === "string" ? { fullDay: parsed.fullDay } : {}) };
    }
  } catch { /* treat unreadable meta as unfiled */ }
  return null;
}

export interface HumanSentRow {
  source: "infinitary" | "t3";
  kind: "ask" | "card-reply" | "card-note" | "t3-prompt" | "click";
  id: string;
  at: number;
  typed: boolean;
  detail: string | null;
}

/** What a filing found, by what the captain sent. */
export interface HumanSentFiled {
  /** Infinitary's firstmate.db was there to read. */
  infinitary: boolean;
  typed: number;
  clicks: number;
}

/** A button on a card a system closed has a sentence for its chosen action, or a script's prefix, or a bare id: not a press of his. */
const BUTTON = /^(?![0-9a-f]{8}-[0-9a-f]{4}-)[a-z][a-z0-9-]*$/;

/** Infinitary's rows of what he sent, read from its database `file` (see the top); when `since` is given, only rows at or after it (replies with SAME_NOTE_MS overlap so card-note deduplication stays exact). */
export function readInfinitaryHumanSent(file: string, since?: number): HumanSentRow[] {
  const source = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  try {
    const rows: HumanSentRow[] = [];
    const asks = (since === undefined
      ? source.prepare("SELECT id, at FROM captain_asks WHERE typed_card_id IS NULL").all()
      : source.prepare("SELECT id, at FROM captain_asks WHERE typed_card_id IS NULL AND at >= ?").all(since)) as Array<{ id: string; at: number }>;
    for (const r of asks) {
      rows.push({ source: "infinitary", kind: "ask", id: r.id, at: r.at, typed: true, detail: null });
    }
    const replies = new Map<string, number[]>();
    const cardMessages = (since === undefined
      ? source.prepare("SELECT id, card_id AS card, at FROM card_messages WHERE who = 'captain'").all()
      : source.prepare("SELECT id, card_id AS card, at FROM card_messages WHERE who = 'captain' AND at >= ?").all(since - SAME_NOTE_MS)) as Array<{ id: number; card: string; at: number }>;
    for (const r of cardMessages) {
      rows.push({ source: "infinitary", kind: "card-reply", id: String(r.id), at: r.at, typed: true, detail: null });
      replies.set(r.card, [...(replies.get(r.card) ?? []), r.at]);
    }
    const cardsSql = `SELECT c.id, c.resolved_at AS at, c.chosen_action AS action,
           EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(c.answers_json) THEN c.answers_json ELSE '[]' END) a
                   WHERE json_type(a.value) = 'object' AND coalesce(json_extract(a.value, '$.skipped'), 0) = 0
                     AND length(trim(coalesce(json_extract(a.value, '$.written'), ''))) > 0) AS written
         FROM cards c WHERE c.resolved_at IS NOT NULL`;
    const cards = (since === undefined
      ? source.prepare(cardsSql).all()
      : source.prepare(`${cardsSql} AND c.resolved_at >= ?`).all(since)) as Array<{ id: string; at: number; action: string | null; written: number }>;
    for (const c of cards) {
      if (c.written) {
        // Kept in the card's thread already (a reply of his at the press) is that reply, not a second message.
        if (!(replies.get(c.id) ?? []).some((at) => Math.abs(at - c.at) <= SAME_NOTE_MS)) rows.push({ source: "infinitary", kind: "card-note", id: c.id, at: c.at, typed: true, detail: null });
      } else if (c.action !== null && BUTTON.test(c.action)) {
        rows.push({ source: "infinitary", kind: "click", id: c.id, at: c.at, typed: false, detail: c.action });
      }
    }
    return rows;
  } finally {
    source.close();
  }
}

/** T3's user messages, as the warehouse's causes import filed them in `db`; when `since` is given, only rows at or seen since it. */
export function readT3HumanSent(db: Db, since?: number): HumanSentRow[] {
  const rows = (since === undefined
    ? db.prepare("SELECT message, at FROM llm_t3_prompt WHERE created_by = 'user'").all()
    : db.prepare("SELECT message, at FROM llm_t3_prompt WHERE created_by = 'user' AND (at >= ? OR last_seen >= ?)").all(since, since)) as Array<{ message: string; at: number }>;
  return rows.map((r) => ({ source: "t3", kind: "t3-prompt", id: r.message, at: r.at, typed: true, detail: null }));
}

/**
 * What he sent, filed in `db` from Infinitary's data folder `data` (none read when null) and T3's rows in `db` (with
 * `dryRun`, only counted). When `since` is given, only rows at or after it are read and upserted. A filing never drops
 * a row: what Infinitary prunes stays. An Infinitary database it cannot read is thrown for once T3's rows are filed, so
 * his messages to T3 never wait on Infinitary's.
 */
export function fileHumanSent(db: Db, data: string | null, { dryRun = false, now = Date.now(), since }: { dryRun?: boolean; now?: number; since?: number } = {}): HumanSentFiled {
  const file = data === null ? null : join(data, "firstmate.db");
  const infinitary = file !== null && existsSync(file);
  let unread: unknown = null;
  let ours: HumanSentRow[] = [];
  if (file !== null && infinitary) {
    try {
      ours = readInfinitaryHumanSent(file, since);
    } catch (error) {
      unread = error;
    }
  }
  const rows = [...ours, ...readT3HumanSent(db, since)];
  const result: HumanSentFiled = { infinitary, typed: rows.filter((r) => r.typed).length, clicks: rows.filter((r) => !r.typed).length };
  if (!dryRun) {
    const fullDay = since === undefined ? calendarDayOf(now) : readHumanSentFiled(db)?.fullDay;
    transaction(db, () => {
      if (rows.length > 0) {
        const insert = db.prepare(
          `INSERT INTO llm_human_sent (source, kind, id, at, typed, detail) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (source, kind, id) DO UPDATE SET at = excluded.at, typed = excluded.typed, detail = excluded.detail`,
        );
        for (const r of rows) insert.run(r.source, r.kind, r.id, r.at, Number(r.typed), r.detail);
      }
      if (unread === null) {
        setMeta(db, HUMAN_SENT_FILED_KEY, JSON.stringify({ data, filedAt: now, ...(fullDay ? { fullDay } : {}) } satisfies HumanSentFiledMeta));
      }
    });
  }
  if (unread !== null) throw unread;
  return result;
}

/** One calendar day's counts of what he sent (a day as the Events calendar draws it, 6 AM to 6 AM). */
export interface HumanSentDay {
  day: string;
  /** Messages he wrote, to Infinitary and T3. */
  typed: number;
  /** Of them, to Infinitary and to T3. */
  infinitary: number;
  t3: number;
  /** Buttons he pressed on Infinitary's cards: not messages. */
  clicks: number;
}

/** What he sent, by calendar day, the days `days` (every day filed, when none are given). */
export function humanSentByDay(db: Db, days?: readonly string[]): HumanSentDay[] {
  const wanted = days === undefined ? null : new Set(days);
  const counts = new Map<string, HumanSentDay>();
  for (const r of db.prepare("SELECT source, typed, at FROM llm_human_sent").all() as Array<{ source: string; typed: number; at: number }>) {
    const day = calendarDayOf(r.at);
    if (wanted && !wanted.has(day)) continue;
    const count = counts.get(day) ?? counts.set(day, { day, typed: 0, infinitary: 0, t3: 0, clicks: 0 }).get(day)!;
    if (!r.typed) count.clicks++;
    else {
      count.typed++;
      if (r.source === "t3") count.t3++;
      else count.infinitary++;
    }
  }
  return [...counts.values()].sort((a, b) => a.day.localeCompare(b.day));
}
