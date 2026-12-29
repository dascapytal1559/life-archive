// The AI usage module's event index: one row in `event` for each thing that happened, by when (an instant, and its
// local day), what kind, whether the captain did it, on which device, from which import, and how big its content is,
// never the content itself; its detail is in a typed table (`detail`, `detail_id`). Every row is keyed on its source's
// own id (origin, native_id), so importing the same source again changes nothing, and one that has grown (a session
// still going on) brings its rows up to date. Read freely: the index is structure (the privacy policy's open-to-public tier);
// what has content behind it (has_content) is read only through the content path (content.ts). It was the core's, in
// core.sqlite (the archive's before that, from its migration 47), until this module took it over (db.ts).
//
// Its sources are the captain's conversations with agents (the llm-sessions and grok-bot connectors) and every other
// LLM tool's sessions (the warehouse, warehouse/):
//   llm_session  a session: how it was run (subkind), where (llm_session.project), from its first entry to its last,
//                the size of its file
//   llm_prompt   a prompt: its length in characters; the captain's (self) when the LLM warehouse's chosen `who` tag
//                says so (warehouse/rules.ts: T3's own record of who sent it first, then its text's shape), which the
//                night's retag keeps it to (warehouse/tags.ts). Until a prompt is first tagged, a connector's is his
//                unless its text is a program's own shape (subkind: its marker, warehouse/markers.ts: an
//                orchestrator's wake-up or launch brief, a hook's feedback, T3's notes), and the warehouse's is not
//   llm_reply    the reply given to what started its turn (subkind: human, a prompt, or a notification such as
//                task-notification): its length, from its first entry to its last; written to the captain when the
//                prompt it answers is his (EventRow's llm.toCaptain)
// llm_turn holds where each prompt and reply is in its session's file, and llm_session where that file is: the
// archive's copy of it (sessionCopies.ts), named as folders.ts says (llm/claude-code/...), so the folder can move; a
// file outside the archive's folder (as sessions imported before the copies were) by its full path.

import { dayKey, type Db, type EventCounts, EventOrderError } from "life-archive/sdk/server.ts";
import type { DeviceEvent, LlmSessionEvent, LlmTurnEvent } from "../events.ts";
import { storedSessionFile } from "./folders.ts";
import { sentByAPerson } from "./warehouse/markers.ts";
import { WAREHOUSE_CONNECTOR } from "./warehouse/types.ts";

export { sessionFileAt, storedSessionFile } from "./folders.ts";

export const EVENT_KINDS = ["llm_session", "llm_prompt", "llm_reply"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** The kinds the index reads, as SQL: the rows of a kind that became a module's are left alone. */
const KINDS_SQL = EVENT_KINDS.map((kind) => `'${kind}'`).join(", ");


/** An event's own fields, as the index keeps them. */
interface EventFields {
  kind: EventKind;
  subkind: string | null;
  at: number;
  at_end: number | null;
  self: 0 | 1;
  direction: "in" | "out" | null;
  device_id: number | null;
  size: number | null;
  has_content: 0 | 1;
}

/** The typed tables an event's detail can be in, and their columns; names only from here, never from an event. */
const DETAIL_COLUMNS = {
  llm_session: ["project", "file", "version", "model"],
  llm_turn: ["session_id", "role", "reply_to", "model", "images", "tool_calls", "line", "byte_offset", "byte_length"],
} as const;
type DetailTable = keyof typeof DETAIL_COLUMNS;

/** Writes one import's events into the index, in the import's transaction (see write.ts). */
export class EventWriter {
  private readonly db: Db;
  private readonly origin: string;
  private readonly sourceId: number;
  private readonly counts: EventCounts;
  private readonly devices = new Map<string, number>();
  /** The archive's folder, which a session's file is kept relative to when it is inside it. */
  private readonly dataDir: string | undefined;
  /** Whether it writes the LLM warehouse's import, whose prompts are nobody's until the retag says whose. */
  private readonly warehouse: boolean;
  private whoOf: ReturnType<Db["prepare"]> | undefined;
  /** The events this import added or changed, by id: what the calendar is pushed afresh (write.ts). */
  readonly touched = new Set<number>();
  /**
   * When each event this import changed was before it changed it, by id: the day it was on is a day whose agents' day
   * row is counted again, as it may have lost its last message (write.ts).
   */
  readonly before = new Map<number, number>();

  constructor(db: Db, origin: string, sourceId: number, counts: EventCounts, dataDir?: string) {
    this.db = db;
    this.origin = origin;
    this.sourceId = sourceId;
    this.counts = counts;
    this.dataDir = dataDir;
    this.warehouse = (db.prepare("SELECT connector FROM source WHERE id = ?").get(sourceId) as { connector: string } | undefined)?.connector === WAREHOUSE_CONNECTOR;
  }

  /**
   * Whether a prompt is the captain's, as the index keeps it (`self`): the chosen `who` tag's word once it has one, so
   * a connector reading a conversation again leaves the retag's answer as it is; else, for a connector's prompt, its
   * text's shape (a program's own is not his), and for the warehouse's, not his until its retag, in the same pass.
   */
  private selfOf(nativeId: string, marker: string | undefined): 0 | 1 {
    this.whoOf ??= this.db.prepare(
      `SELECT g.value FROM event e JOIN llm_tag g ON g.target = 'turn' AND g.target_id = e.detail_id AND g.family = 'who' AND g.chosen = 1
       WHERE e.origin = ? AND e.native_id = ? AND e.detail = 'llm_turn'`,
    );
    const who = this.whoOf.get(this.origin, nativeId) as { value: string } | undefined;
    if (who) return who.value === "human" ? 1 : 0;
    return !this.warehouse && sentByAPerson(marker) ? 1 : 0;
  }

  /** A device, made the first time a source names it, its name and kind kept up to date. */
  device(event: DeviceEvent): void {
    this.db
      .prepare("INSERT INTO device (key, name, kind) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET name = excluded.name, kind = excluded.kind")
      .run(event.key, event.name, event.deviceKind);
    this.devices.set(event.key, (this.db.prepare("SELECT id FROM device WHERE key = ?").get(event.key) as { id: number }).id);
  }

  llmSession(event: LlmSessionEvent): void {
    this.takeOver(event.id);
    this.upsert(event.id, {
      kind: "llm_session", subkind: event.entrypoint, at: event.startedAt, at_end: event.endedAt, self: 1, direction: null,
      device_id: event.device === undefined ? null : this.deviceId(event.device), size: event.bytes, has_content: 1,
    }, "llm_session", { project: event.project, file: storedSessionFile(event.file, this.dataDir), version: event.version ?? null, model: event.model ?? null });
  }

  llmTurn(event: LlmTurnEvent): void {
    const session = this.detailOf(event.session, "llm_session", "a session");
    const prompt = event.role === "prompt";
    // A turn a continued session repeats stays with the session that brought it first, whichever pass reads the other.
    const owner = this.db
      .prepare("SELECT t.session_id FROM event e JOIN llm_turn t ON t.id = e.detail_id WHERE e.origin = ? AND e.native_id = ? AND e.detail = 'llm_turn'")
      .get(this.origin, event.id) as { session_id: number } | undefined;
    if (owner && owner.session_id !== session.detail_id) {
      (this.counts[prompt ? "llm_prompt" : "llm_reply"] ??= { added: 0, updated: 0, unchanged: 0 }).unchanged++;
      return;
    }
    this.upsert(event.id, {
      kind: prompt ? "llm_prompt" : "llm_reply", subkind: prompt ? (event.marker ?? null) : (event.answers ?? null), at: event.at,
      at_end: event.endAt ?? null, self: prompt ? this.selfOf(event.id, event.marker) : 0, direction: prompt ? "out" : "in", device_id: session.device_id,
      size: event.chars, has_content: 1,
    }, "llm_turn", {
      session_id: session.detail_id, role: event.role,
      reply_to: event.replyTo === undefined ? null : this.detailOf(event.replyTo, "llm_prompt", "a prompt").detail_id,
      model: event.model ?? null, images: event.images ?? 0, tool_calls: event.toolCalls ?? 0, line: event.line,
      byte_offset: event.offset, byte_length: event.length,
    });
  }

  /**
   * A session the LLM warehouse indexed that a connector now reads (a Claude Code profile's, which the llm-sessions
   * connector reads since it learnt the profiles): the connector's from here on. Its turns as the warehouse read them
   * go, with their tags (the night's retag tags the connector's again), since the connector reads turns its own way and
   * one it would not make (a reply of tools alone) must not stay; its own come in their place, and the session's
   * event is this source's, first and last. Nothing of it was in the calendar, which leaves the warehouse's out.
   */
  private takeOver(nativeId: string): void {
    const session = this.db
      .prepare(
        `SELECT e.id, e.detail_id FROM event e JOIN source s ON s.id = e.first_source_id
         WHERE e.origin = ? AND e.native_id = ? AND e.detail = 'llm_session' AND s.connector = ?
           AND (SELECT connector FROM source WHERE id = ?) IS NOT ?`,
      )
      .get(this.origin, nativeId, WAREHOUSE_CONNECTOR, this.sourceId, WAREHOUSE_CONNECTOR) as { id: number; detail_id: number } | undefined;
    if (!session) return;
    this.removeTurns((this.db.prepare("SELECT id FROM llm_turn WHERE session_id = ?").all(session.detail_id) as Array<{ id: number }>).map((turn) => turn.id));
    this.db.prepare("UPDATE event SET first_source_id = ?, last_source_id = ? WHERE id = ?").run(this.sourceId, this.sourceId, session.id);
    this.touched.add(session.id);
  }

  /** The session's turns in the index that are none of `turns` (their native ids), each with where its file held it when it was read. */
  turnsBut(nativeId: string, turns: readonly string[]): Array<{ id: number; offset: number; length: number }> {
    const session = this.detailOf(nativeId, "llm_session", "a session").detail_id;
    return this.db
      .prepare(
        `SELECT t.id, t.byte_offset AS offset, t.byte_length AS length FROM llm_turn t JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = t.id
         WHERE t.session_id = ? AND e.native_id NOT IN (SELECT value FROM json_each(?))`,
      )
      .all(session, JSON.stringify(turns)) as Array<{ id: number; offset: number; length: number }>;
  }

  /** Takes these turns (llm_turn's ids) out of the index, with their events and tags. A reply elsewhere to one of them answers nothing then. */
  removeTurns(turns: readonly number[]): void {
    const ids = JSON.stringify(turns);
    const these = "(SELECT value FROM json_each(?))";
    this.db.prepare(`DELETE FROM llm_tag WHERE target = 'turn' AND target_id IN ${these}`).run(ids);
    this.db.prepare(`UPDATE llm_turn SET reply_to = NULL WHERE reply_to IN ${these}`).run(ids);
    this.db.prepare(`DELETE FROM event WHERE detail = 'llm_turn' AND detail_id IN ${these}`).run(ids);
    this.db.prepare(`DELETE FROM llm_turn WHERE id IN ${these}`).run(ids);
  }

  /**
   * Adds an event and its detail row, or brings both up to date: an event already there with the same values is
   * unchanged; one whose values differ takes the new ones, and this import as the last to touch it.
   */
  private upsert(nativeId: string, fields: EventFields, table: DetailTable, detail: Record<string, string | number | null>): void {
    const counts = (this.counts[fields.kind] ??= { added: 0, updated: 0, unchanged: 0 });
    const day = dayKey(fields.at);
    const existing = this.db
      .prepare("SELECT id, kind, detail, detail_id, subkind, at, at_end, day, self, direction, device_id, size, has_content FROM event WHERE origin = ? AND native_id = ?")
      .get(this.origin, nativeId) as (EventFields & { id: number; detail: string; detail_id: number; day: string }) | undefined;
    const columns = DETAIL_COLUMNS[table];
    if (!existing) {
      const detailId = Number(this.db
        .prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
        .run(...columns.map((column) => detail[column])).lastInsertRowid);
      const added = this.db
        .prepare(
          `INSERT INTO event (origin, native_id, kind, subkind, at, at_end, day, self, direction, detail, detail_id, device_id, size,
             has_content, first_source_id, last_source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          this.origin, nativeId, fields.kind, fields.subkind, fields.at, fields.at_end, day, fields.self, fields.direction, table, detailId,
          fields.device_id, fields.size, fields.has_content, this.sourceId, this.sourceId,
        );
      this.touched.add(Number(added.lastInsertRowid));
      counts.added++;
      return;
    }
    // The same id for another kind of thing is a connector's mistake, not an update.
    if (existing.kind !== fields.kind || existing.detail !== table) {
      throw new Error(`a ${fields.kind} event has the id of a ${existing.kind} already in the index`);
    }
    const current = this.db.prepare(`SELECT ${columns.join(", ")} FROM ${table} WHERE id = ?`).get(existing.detail_id) as Record<string, unknown>;
    const detailChanged = columns.some((column) => current[column] !== detail[column]);
    const eventChanged = existing.day !== day || (Object.keys(fields) as Array<keyof EventFields>).some((key) => existing[key] !== fields[key]);
    if (!detailChanged && !eventChanged) {
      counts.unchanged++;
      return;
    }
    if (detailChanged) {
      this.db
        .prepare(`UPDATE ${table} SET ${columns.map((column) => `${column} = ?`).join(", ")} WHERE id = ?`)
        .run(...columns.map((column) => detail[column]), existing.detail_id);
    }
    if (!this.before.has(existing.id)) this.before.set(existing.id, existing.at);
    this.db
      .prepare(
        `UPDATE event SET subkind = ?, at = ?, at_end = ?, day = ?, self = ?, direction = ?, device_id = ?, size = ?, has_content = ?,
           last_source_id = ? WHERE id = ?`,
      )
      .run(fields.subkind, fields.at, fields.at_end, day, fields.self, fields.direction, fields.device_id, fields.size, fields.has_content, this.sourceId, existing.id);
    this.touched.add(existing.id);
    counts.updated++;
  }

  /** The detail row and device of an event this origin has given (in this import or before), by its id. */
  private detailOf(nativeId: string, kind: EventKind, what: string): { detail_id: number; device_id: number | null } {
    const row = this.db.prepare("SELECT detail_id, device_id FROM event WHERE origin = ? AND native_id = ? AND kind = ?").get(this.origin, nativeId, kind) as
      { detail_id: number; device_id: number | null } | undefined;
    // An id can be anything, so the error names only what kind of thing is missing.
    if (!row) throw new EventOrderError(`an event refers to ${what} that no earlier event announced`);
    return row;
  }

  private deviceId(key: string): number {
    const id = this.devices.get(key) ?? (this.db.prepare("SELECT id FROM device WHERE key = ?").get(key) as { id: number } | undefined)?.id;
    if (id === undefined) throw new EventOrderError("an event refers to a device that no earlier event announced");
    return id;
  }
}

/** One event of the index, with its detail as far as the index has it: never its content. */
export interface EventRow {
  id: number;
  origin: string;
  /** The source's own id for it. */
  nativeId: string;
  kind: string;
  subkind: string | null;
  at: number;
  atEnd: number | null;
  day: string;
  self: boolean;
  direction: "in" | "out" | null;
  /** How big its content is: characters of text, or bytes of a file (a session's). */
  size: number | null;
  hasContent: boolean;
  device: string | null;
  /** An LLM's events: the session's event and where it ran; a turn's model, pictures, tools and the prompt a reply answers. */
  llm: {
    session: number;
    project: string;
    model: string | null;
    /** A session's prompts and replies. */
    prompts?: number;
    replies?: number;
    images?: number;
    toolCalls?: number;
    /** A reply to a prompt: the prompt's event. */
    replyTo?: number | null;
    /**
     * A reply written to the captain: it answers a prompt of his (one the index keeps as his, `self`), or opens a call
     * with him (Grok Bot's `call-start`). A reply to a notification, a wake-up or another agent is not.
     */
    toCaptain?: boolean;
  } | null;
}

/** How many events of a kind one origin has, and the first and last day. */
export interface EventSummary {
  origin: string;
  kind: string;
  count: number;
  firstDay: string;
  lastDay: string;
}

/** Reads the index: structure only, so anything may read it. */
export class EventIndex {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /** Each origin's kinds, with how many and the first and last day. */
  summary(): EventSummary[] {
    return this.db
      .prepare(`SELECT origin, kind, count(*) AS count, min(day) AS firstDay, max(day) AS lastDay FROM event WHERE kind IN (${KINDS_SQL}) GROUP BY origin, kind ORDER BY origin, kind`)
      .all() as unknown as EventSummary[];
  }

  /** A local day's events (or one kind of them), in the order they happened. */
  day(day: string, { kind }: { kind?: string } = {}): EventRow[] {
    return this.rows(`e.day = ?${kind ? " AND e.kind = ?" : ""} ORDER BY e.at, e.id`, kind ? [day, kind] : [day]);
  }

  get(id: number): EventRow | null {
    return this.rows("e.id = ?", [id])[0] ?? null;
  }

  /** The events with these ids, by id; one there is none of is left out. */
  byIds(ids: readonly number[]): EventRow[] {
    if (ids.length === 0) return [];
    return this.rows("e.id IN (SELECT value FROM json_each(?)) ORDER BY e.id", [JSON.stringify(ids)]);
  }

  /** Every event of the index, by id (the calendar's rebuild reads them all: calendar.ts). */
  all(): EventRow[] {
    return this.rows("1 = 1 ORDER BY e.id", []);
  }

  private rows(where: string, params: Array<string | number>): EventRow[] {
    const rows = this.db
      .prepare(
        `SELECT e.id, e.origin, e.native_id, e.kind, e.subkind, e.at, e.at_end, e.day, e.self, e.direction, e.size, e.has_content, d.name AS device,
           s.id AS session_id, se.id AS session_event, s.project, coalesce(t.model, s.model) AS model, t.images, t.tool_calls, pe.id AS reply_to, pe.self AS reply_to_self,
           CASE WHEN e.kind = 'llm_session' THEN (SELECT count(*) FROM llm_turn WHERE session_id = s.id AND role = 'prompt') END AS prompts,
           CASE WHEN e.kind = 'llm_session' THEN (SELECT count(*) FROM llm_turn WHERE session_id = s.id AND role = 'reply') END AS replies
         FROM event e
         LEFT JOIN device d ON d.id = e.device_id
         LEFT JOIN llm_turn t ON e.detail = 'llm_turn' AND t.id = e.detail_id
         LEFT JOIN llm_session s ON s.id = CASE e.detail WHEN 'llm_session' THEN e.detail_id ELSE t.session_id END
         LEFT JOIN event se ON se.detail = 'llm_session' AND se.detail_id = s.id
         LEFT JOIN event pe ON pe.detail = 'llm_turn' AND pe.detail_id = t.reply_to
         WHERE e.kind IN (${KINDS_SQL}) AND ${where}`,
      )
      .all(...params) as Array<{
        id: number; origin: string; native_id: string; kind: string; subkind: string | null; at: number; at_end: number | null; day: string; self: number;
        direction: "in" | "out" | null; size: number | null; has_content: number; device: string | null; session_id: number | null;
        session_event: number | null; project: string | null; model: string | null; images: number | null; tool_calls: number | null;
        reply_to: number | null; reply_to_self: number | null; prompts: number | null; replies: number | null;
      }>;
    const toCaptain = (row: (typeof rows)[number]) => row.reply_to_self === 1 || row.subkind === "call-start";
    return rows.map((row) => ({
      id: row.id, origin: row.origin, nativeId: row.native_id, kind: row.kind, subkind: row.subkind, at: row.at, atEnd: row.at_end, day: row.day,
      self: row.self === 1, direction: row.direction, size: row.size, hasContent: row.has_content === 1, device: row.device,
      llm: row.session_id === null ? null : {
        session: row.session_event!, project: row.project!, model: row.model,
        ...(row.kind === "llm_session"
          ? { prompts: row.prompts!, replies: row.replies! }
          : { images: row.images!, toolCalls: row.tool_calls!, ...(row.kind === "llm_reply" ? { replyTo: row.reply_to, toCaptain: toCaptain(row) } : {}) }),
      },
    }));
  }
}
