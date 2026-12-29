// The AI usage module's rows of the core's calendar, pushed in its name (sdk/server.ts's `events`), and its answers for
// them: the conversations with agents (sessions, prompts and replies as moments, each with its session's name for the
// LLM table's filter), and one day row a calendar day of his AI usage (AGENT_MESSAGES: the tokens the AI processed, the
// prompts he sent it and the buttons he pressed on Infinitary's cards, on the calendar's days, the core's
// src/calendarDay.ts), which the Events calendar's kind for them reads. A prompt of the index is his as the index's
// `self` says, which follows the LLM warehouse's chosen `who` (warehouse/tags.ts); what he sent counts from the apps' own
// records where they have them (warehouse/humanSent.ts). The warehouse's
// sessions are left out of the moments: its own tables show them.
//
// write.ts pushes what an import added or changed (and every event of their sessions: a session's characters and
// counts follow its turns, and a turn's project, session name and, with none of its own, model follow its session),
// with the agents' day rows of every calendar day those sessions touch; `rows` (everyRow) is everything again, for the
// calendar's rebuild and its drift check.

import type { DatabaseSync } from "node:sqlite";
import {
  addDays, type CalendarRow, calendarDayOf, calendarDayStart, dateText, type Db, dayKey, dayOf, type EventOwner, LOCALE, type ModuleCalendar, type ModuleEvents, only,
  type OwnerDetail, timeText,
} from "life-archive/sdk/server.ts";
import { AGENT_MESSAGES } from "../calendarKind.ts";
import { EventIndex, type EventRow, type EventWriter } from "./events.ts";
import { AI_USAGE } from "./folders.ts";
import { calendarTokens } from "./calendarTokens.ts";
import { humanSentByDay, readT3HumanSent } from "./warehouse/humanSent.ts";
import { WAREHOUSE_CONNECTOR } from "./warehouse/types.ts";

/** A folder's last part: /home/sample/Projects/firstmate is firstmate. */
export function folderName(path: string): string {
  return path.replace(/\/+$/, "").split("/").at(-1) || path;
}

/** "firstmate · 2026-03-01": a session's name, its project folder's name and its day, as the LLM tab's filter lists it. */
export const sessionName = (project: string, at: number): string => `${folderName(project)} · ${dayKey(at)}`;

/** What a session's rows need of it: its own id, when it began and its project, and its turns' characters together (null with no turns). */
interface SessionFacts {
  nativeId: string;
  at: number;
  project: string;
  chars: number | null;
}

/** The sessions `ids` name (by their event ids), as their turns and their own rows need them. */
function sessionsOf(db: Db, ids: readonly number[]): Map<number, SessionFacts> {
  if (ids.length === 0) return new Map();
  const rows = db
    .prepare(
      `SELECT se.id, se.native_id, se.at, s.project,
         (SELECT sum(te.size) FROM llm_turn st JOIN event te ON te.detail = 'llm_turn' AND te.detail_id = st.id WHERE st.session_id = s.id) AS chars
       FROM event se JOIN llm_session s ON se.detail = 'llm_session' AND s.id = se.detail_id
       WHERE se.id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids)) as Array<{ id: number; native_id: string; at: number; project: string; chars: number | null }>;
  return new Map(rows.map((row) => [row.id, { nativeId: row.native_id, at: row.at, project: row.project, chars: row.chars }]));
}

/**
 * The session events the LLM warehouse brought (warehouse/warehouse.ts): every other tool's sessions, the workers' and
 * the programs' among them, which the calendar leaves out, keeping the conversations the agents' connectors bring
 * (firstmate's own, Grok Bot's). The warehouse's own tables show them (the Prompts and Agent sessions tables).
 */
function warehouseSessions(db: Db): Set<number> {
  const rows = db
    .prepare(`SELECT e.id FROM event e JOIN source src ON src.id = e.first_source_id WHERE e.detail = 'llm_session' AND src.connector = ?`)
    .all(WAREHOUSE_CONNECTOR) as Array<{ id: number }>;
  return new Set(rows.map((row) => row.id));
}

/** `ids`, and every event of the sessions any of them is in: the session's own, and each of its turns'. */
function withTheirSessions(db: Db, ids: readonly number[]): number[] {
  const rows = db
    .prepare(
      `WITH touched(session) AS (
         SELECT CASE e.detail WHEN 'llm_session' THEN e.detail_id ELSE t.session_id END
         FROM event e LEFT JOIN llm_turn t ON e.detail = 'llm_turn' AND t.id = e.detail_id
         WHERE e.id IN (SELECT value FROM json_each(?)) AND e.detail IN ('llm_session', 'llm_turn'))
       SELECT e.id FROM touched JOIN event e ON e.detail = 'llm_session' AND e.detail_id = touched.session
       UNION
       SELECT e.id FROM touched JOIN llm_turn t ON t.session_id = touched.session JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = t.id`,
    )
    .all(JSON.stringify(ids)) as Array<{ id: number }>;
  return [...new Set([...ids, ...rows.map((row) => row.id)])];
}

/**
 * The calendar rows of the index's events: every event when `ids` is left out, else those and the rest of their
 * sessions. An event of a kind the calendar does not hold (a check-in, a day of workouts) makes no row.
 */
export function indexRows(db: Db, index: EventIndex, ids?: readonly number[]): CalendarRow[] {
  return rowsOfEvents(db, ids ? index.byIds(withTheirSessions(db, ids)) : index.all());
}

/** The calendar rows of these index events, and of none beside them: the warehouse's sessions' left out. */
function rowsOfEvents(db: Db, events: readonly EventRow[]): CalendarRow[] {
  const sessions = sessionsOf(db, [...new Set(events.flatMap((event) => (event.llm ? [event.llm.session] : [])))]);
  const warehoused = warehouseSessions(db);
  return events.flatMap((event) => {
    if (event.llm && warehoused.has(event.llm.session)) return [];
    const row = rowOf(event, sessions);
    return row ? [row] : [];
  });
}

const base = (event: EventRow, module: string): Omit<CalendarRow, "kind" | "shape" | "people" | "facts" | "summary"> => ({
  module,
  origin: event.origin,
  nativeId: event.nativeId,
  subkind: event.subkind,
  at: event.at,
  atEnd: event.atEnd,
  day: event.day,
  self: event.self,
  direction: event.direction,
  size: event.size,
  hasContent: event.hasContent,
});

/** One index event as a calendar row, or null for a kind the calendar does not hold. */
function rowOf(event: EventRow, sessions: Map<number, SessionFacts>): CalendarRow | null {
  switch (event.kind) {
    case "llm_session":
    case "llm_prompt":
    case "llm_reply": {
      const session = event.llm && sessions.get(event.llm.session);
      if (!event.llm || !session) return null;
      return {
        ...base(event, AI_USAGE), kind: event.kind, shape: "moment", people: [],
        facts: {
          project: event.llm.project, model: event.llm.model ?? "", session: session.nativeId, session_name: sessionName(session.project, session.at),
          chars: event.kind === "llm_session" ? session.chars : event.size,
          // Whether a reply was written to the captain; the calendar's AI usage row counts his prompts, never a reply.
          ...(event.kind === "llm_reply" ? { to_captain: event.llm.toCaptain === true } : {}),
        },
        summary: null,
      };
    }
    default:
      return null;
  }
}

/**
 * Whether T3 recorded a message of his at a prompt's time. T3 no longer names the session behind some older messages,
 * so a session it drove can be tagged as a terminal's or a tool's own app's, and only the moment says the prompt and the
 * message are one: a tool writes its prompt within a second of T3's time for it.
 */
function t3Recorded(db: Db): (at: number) => boolean {
  const seconds = new Set(readT3HumanSent(db).map((sent) => Math.floor(sent.at / 1_000)));
  return (at) => [-1, 0, 1].some((off) => seconds.has(Math.floor(at / 1_000) + off));
}

/** The kind of the module's day row of his AI usage: `summary: { tokens, prompts, clicks }`, one a calendar day that has any (the AI usage kind reads it). */
export { AGENT_MESSAGES };

/**
 * What the AI usage row shows of each calendar day that has any, of the days `days` (every day, when none are given), one
 * day row each (`summary: { tokens, prompts, clicks }`): `tokens`, everything the AI processed that day (calendarTokens.ts,
 * the AI usage page's total); `prompts`, what the captain sent it, one way, never the replies (warehouse/humanSent.ts: his
 * messages to Infinitary and T3, counted from those apps' own records); and `clicks`, the buttons he pressed on
 * Infinitary's cards, which are no messages. A day before those records began (no filing of them has a row on it) counts
 * the prompts the index says he sent (`self`). On any day the index alone holds what he sent in a session T3 and
 * Infinitary did not run (by the session's chosen `app` tag, warehouse/rules.ts, and by T3's record of the message:
 * a terminal's, a tool's own app, Grok Bot), so those count from it too.
 * T3's record of a day is whole only once the night's causes import has run past the day's end (its rows' `last_seen`):
 * until then (today, and the day before until the night's pass) the day counts his messages to Infinitary from its
 * records and the rest from the index, whose live prompts hold his messages to T3, so today is counted before the night.
 * Keyed as friend map keys its day rows: the module's own origin, and the day as the source's id.
 */
export function agentDayRows(db: Db, days?: readonly string[]): CalendarRow[] {
  const wanted = days === undefined ? null : new Set(days);
  const summaries = new Map<string, { tokens: number; prompts: number; clicks: number }>();
  const of = (day: string) => summaries.get(day) ?? summaries.set(day, { tokens: 0, prompts: 0, clicks: 0 }).get(day)!;
  for (const [day, tokens] of calendarTokens(db, days)) of(day).tokens = tokens;
  const t3Through = (db.prepare("SELECT max(last_seen) AS at FROM llm_t3_prompt").get() as { at: number | null }).at ?? Number.NEGATIVE_INFINITY;
  const recorded = new Set<string>();
  for (const sent of humanSentByDay(db, days)) {
    const whole = calendarDayStart(addDays(sent.day, 1)) <= t3Through;
    if (whole) recorded.add(sent.day);
    of(sent.day).prompts += whole ? sent.typed : sent.infinitary;
    of(sent.day).clicks += sent.clicks;
  }
  const spans = days === undefined ? [[Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]] : [...new Set(days)].map((day) => [calendarDayStart(day), calendarDayStart(addDays(day, 1))]);
  const query = db.prepare(
    `SELECT e.at, EXISTS (SELECT 1 FROM llm_turn t JOIN llm_tag g ON g.target = 'session' AND g.target_id = t.session_id
         AND g.family = 'app' AND g.chosen = 1 AND g.value IN ('t3', 'infinitary')
       WHERE e.detail = 'llm_turn' AND t.id = e.detail_id) AS in_records
     FROM event e WHERE e.kind = 'llm_prompt' AND e.self = 1 AND e.at >= ? AND e.at < ?`,
  );
  const inT3 = t3Recorded(db);
  for (const [from, to] of spans) {
    for (const row of query.all(from, to) as Array<{ at: number; in_records: number }>) {
      const day = calendarDayOf(row.at);
      if ((wanted && !wanted.has(day)) || (recorded.has(day) && (row.in_records || inT3(row.at)))) continue;
      of(day).prompts++;
    }
  }
  return [...summaries].filter(([, s]) => s.tokens > 0 || s.prompts > 0 || s.clicks > 0).sort(([a], [b]) => a.localeCompare(b)).map(([day, summary]): CalendarRow => ({
    module: AI_USAGE,
    origin: AI_USAGE,
    nativeId: day,
    shape: "day",
    kind: AGENT_MESSAGES,
    subkind: null,
    at: calendarDayStart(day),
    atEnd: calendarDayStart(addDays(day, 1)),
    day,
    self: true,
    direction: null,
    size: null,
    hasContent: true,
    people: [],
    facts: {},
    summary,
  }));
}

/** The AI usage's day rows of the calendar days `days` alone, counted as agentDayRows says. */
export function agentDaysOf(db: Db, days: readonly string[]): CalendarRow[] {
  return days.length === 0 ? [] : agentDayRows(db, days);
}

/** The index's event an owner's row stands for, by its origin and the source's own id. */
function eventIdOf(archive: DatabaseSync, origin: string, nativeId: string): number | null {
  return (archive.prepare("SELECT id FROM event WHERE origin = ? AND native_id = ?").get(origin, nativeId) as { id: number } | undefined)?.id ?? null;
}

/** Each LLM event's session: its own for a session, its turn's for a prompt or reply, with the session's own id for the LLM tab's filter. */
const LLM_DETAIL = `
  SELECT e.id, e.at, e.at_end, e.kind, e.origin AS app, se.native_id AS session, s.project, s.file, s.version, t.images, t.tool_calls,
    CASE WHEN e.kind = 'llm_session' THEN (SELECT count(*) FROM llm_turn st WHERE st.session_id = s.id AND st.role = 'prompt') END AS prompts,
    CASE WHEN e.kind = 'llm_session' THEN (SELECT count(*) FROM llm_turn st WHERE st.session_id = s.id AND st.role = 'reply') END AS replies,
    CASE e.kind WHEN 'llm_session' THEN e.size END AS bytes,
    dv.name AS device
  FROM event e
  LEFT JOIN llm_turn t ON e.detail = 'llm_turn' AND t.id = e.detail_id
  LEFT JOIN llm_session s ON s.id = CASE e.detail WHEN 'llm_session' THEN e.detail_id ELSE t.session_id END
  LEFT JOIN event se ON se.detail = 'llm_session' AND se.detail_id = s.id
  LEFT JOIN device dv ON dv.id = e.device_id
  WHERE e.kind IN ('llm_session', 'llm_prompt', 'llm_reply') AND e.id = ?`;

/** The apps the conversations with agents come from, by origin. */
export const LLM_APPS: Record<string, string> = { "claude-code": "Claude Code", "grok-bot": "Grok Bot", codex: "Codex", "grok-cli": "Grok CLI", pi: "Pi" };

/** The module's answers for the conversations with agents: nobody is in a session, and a drawer says where its words are, never what. */
export function agentsOwner(archive: DatabaseSync): EventOwner {
  return {
    labelPeople: () => ({}),
    detail: (_kind, origin, nativeId): OwnerDetail | null => {
      const id = eventIdOf(archive, origin, nativeId);
      const raw = id === null ? undefined : (archive.prepare(LLM_DETAIL).get(id) as Record<string, string | number | null> | undefined);
      if (id === null || !raw) return null;
      const when = (ms: number) => new Date(ms);
      return {
        more: [
          { label: "App", kind: "text", value: LLM_APPS[String(raw.app)] ?? String(raw.app) },
          ...(raw.at_end === null ? [] : [{ label: "Ended", kind: "text" as const, value: endedText(when(Number(raw.at_end))) }]),
          ...(raw.kind === "llm_session"
            ? [
                { label: "Prompts", kind: "count" as const, value: raw.prompts },
                { label: "Replies", kind: "count" as const, value: raw.replies },
                { label: "Its file's size", kind: "text" as const, value: raw.bytes === null ? null : `${Number(raw.bytes).toLocaleString(LOCALE)} bytes` },
              ]
            : [{ label: raw.kind === "llm_prompt" ? "Pictures" : "Tools used", kind: "count" as const, value: raw.kind === "llm_prompt" ? raw.images : raw.tool_calls }]),
          { label: "Project folder", kind: "text", value: raw.project },
          { label: "Session file", kind: "text", value: raw.file },
          { label: "Tool version", kind: "text", value: raw.version },
          { label: "Device", kind: "text", value: raw.device },
        ],
        views: [
          ...(raw.session === null ? [] : [{ label: "This session", kind: "llm", filters: only({ choices: { session: [String(raw.session)] } }) }]),
          { label: "Messages that day", kind: "messages", filters: only(dayOf(Number(raw.at))) },
        ],
        content: id,
      };
    },
  };
}

/** "6 Mar 2026 9:30 am": when something ended, as a drawer says it. */
const endedText = (at: Date): string => `${dateText(at.getTime())} ${timeText(at.getTime())}`;

/** Every row the module would push now (sdk/server.ts's ModuleEvents' `rows`): every index event's the calendar holds, and the agents' day rows. */
export function everyRow(db: Db): CalendarRow[] {
  return [...indexRows(db, new EventIndex(db)), ...agentDayRows(db)];
}

/** Whether a row is a prompt or a reply: what the agents' day rows count (agentDayRows). */
const isMessage = (row: CalendarRow): boolean => row.kind === "llm_prompt" || row.kind === "llm_reply";

/**
 * What an import's writer touched, as the calendar takes it: the moment rows of the events it added or changed (and of
 * the rest of their sessions), and the calendar days whose agents' day rows are counted again, each a day their
 * prompts and replies are on now or were on before this import moved them (a day that lost its last message loses its
 * row).
 */
export function touchedRows(db: Db, writer: EventWriter): { rows: CalendarRow[]; days: string[] } {
  if (writer.touched.size === 0) return { rows: [], days: [] };
  const rows = indexRows(db, new EventIndex(db), [...writer.touched]);
  const ids = new Map(rows.filter(isMessage).map((row) => [`${row.origin}\u0000${row.nativeId}`, row]));
  const moved = db.prepare("SELECT origin, native_id FROM event WHERE id = ?");
  const before = [...writer.before].flatMap(([id, at]) => {
    const event = moved.get(id) as { origin: string; native_id: string } | undefined;
    return event && ids.has(`${event.origin}\u0000${event.native_id}`) ? [calendarDayOf(at)] : [];
  });
  const days = [...new Set([...before, ...rows.filter(isMessage).map((row) => calendarDayOf(row.at))])].sort();
  return { rows, days };
}

/** The calendar each open database of the module's pushes into after its imports, lent as the archive opened (aiUsageEvents). */
const lent = new WeakMap<Db, ModuleCalendar>();

/** The calendar lent with the database `db`; throws when the archive never opened it (a bug: the archive asks every module's events as it opens). */
export function calendarOf(db: Db): ModuleCalendar {
  const calendar = lent.get(db);
  if (!calendar) throw new Error("the AI usage module's database is open, but the archive never lent it the calendar");
  return calendar;
}

/** The module's answers for its rows and every row it would push (sdk/server.ts's `events`), keeping the calendar it is lent for its imports' pushes. */
export function aiUsageEvents(db: Db, calendar: ModuleCalendar): ModuleEvents {
  lent.set(db, calendar);
  return { ...agentsOwner(db), rows: () => everyRow(db) };
}
