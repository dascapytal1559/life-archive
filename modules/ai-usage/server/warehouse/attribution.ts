// Which prompt started the work behind each reply's tokens, from what the work-cause import keeps (causes.ts), and the
// warehouse's token totals split by it (`npm run module -- ai-usage causes`). The totals are the warehouse's own (llm_session's
// tokens, the tools' counts, deduplicated as the readers count them): attribution only splits them, never adds, so the
// split always adds up to the total, and what cannot be attributed is shown as such.
//
// A T3 prompt's own origin is what T3 recorded of it, never upgraded: its device stamp (phone, which counts a tablet as
// T3's Usage does, or computer; an agent's MCP stamp), else T3's mobile app, else a notice or a scheduled task's
// (system), else an agent's (agent), else unknown (an unstamped web prompt may have been either device). An agent's
// prompt counts to the phone or computer prompt at the root of its recorded causes, as T3's Usage counts it: its own
// cause, else its thread's (T3's causedBy on the thread, a delegate_task's parent run, the orchestrator's task record),
// up to eight hops, cycle-safe; any other root leaves it the agent's. `via` says who sent the prompt itself (an agent,
// or a crew's thread working for another).
//
// Confidence: `exact` only when every link is (a recorded cause, a delegation whose run had one prompt) and the reply's
// prompt is T3's for sure; the match of a T3 prompt to the tool's (causes.ts) is by time, so through it `inferred`.

import type { Db } from "life-archive/sdk/server.ts";

export type Origin = "phone" | "computer" | "agent" | "system" | "unknown";

/** A T3 prompt's fields that say where it came from (llm_t3_prompt's). */
export interface PromptOrigin {
  createdBy: string | null;
  creationSource: string | null;
  surface: string | null;
  deviceType: string | null;
  notification: boolean;
  scheduled: boolean;
  crew: boolean;
}

/** A prompt's own origin and what says so: stamp, nativeApp, notice, scheduled, sender, server, unstamped. */
export function originOf(p: PromptOrigin): { origin: Origin; basis: string } {
  if (p.surface !== null || p.deviceType !== null) {
    if (p.surface === "mcp" || p.deviceType === "bot") return { origin: "agent", basis: "stamp" };
    if (p.deviceType === "mobile" || p.deviceType === "tablet" || p.surface === "mobile") return { origin: "phone", basis: "stamp" };
    if (p.deviceType === "desktop" || p.surface === "desktop") return { origin: "computer", basis: "stamp" };
    return { origin: "unknown", basis: "stamp" };
  }
  if (p.creationSource === "mobile") return { origin: "phone", basis: "nativeApp" };
  if (p.notification) return { origin: "system", basis: "notice" };
  if (p.scheduled) return { origin: "system", basis: "scheduled" };
  if (p.createdBy === "agent" || p.creationSource === "mcp" || p.creationSource === "provider") return { origin: "agent", basis: "sender" };
  if (p.creationSource === "server") return { origin: "unknown", basis: "server" };
  return { origin: "unknown", basis: "unstamped" };
}

export interface Attribution {
  origin: Origin;
  basis: string;
  /** Set when the origin is the root of a cause chain: who sent the prompt itself. */
  via?: "agent" | "crew";
  confidence: "exact" | "inferred";
  /** Causes followed to the root. */
  hops: number;
}

/** Hops followed from an agent's prompt toward its root; a longer chain keeps the prompt's own origin. */
export const MAX_CAUSE_DEPTH = 8;

/** A cause as attribution follows it: the prompt it names and how sure the link is. */
export interface CauseLink {
  message: string;
  confidence: "exact" | "inferred";
}

export interface CauseGraph {
  prompt(message: string): (PromptOrigin & { thread: string }) | undefined;
  /** A message's own recorded cause. */
  causeOfMessage(message: string): CauseLink | undefined;
  /** A thread's: T3's causedBy on it, else a delegation's, else the orchestrator's task record. */
  causeOfThread(thread: string): CauseLink | undefined;
}

/** A T3 prompt's attribution (see the top of this file); undefined for a prompt the archive does not have. */
export function attribute(message: string, graph: CauseGraph): Attribution | undefined {
  const start = graph.prompt(message);
  if (!start) return undefined;
  const direct = originOf(start);
  const own: Attribution = { ...direct, confidence: "exact", hops: 0 };
  if (direct.origin !== "agent") return own;
  const seen = new Set([message]);
  let current = { id: message, thread: start.thread };
  let confidence: Attribution["confidence"] = "exact";
  for (let hops = 1; hops <= MAX_CAUSE_DEPTH; hops++) {
    const link = graph.causeOfMessage(current.id) ?? graph.causeOfThread(current.thread);
    if (!link || seen.has(link.message)) break;
    seen.add(link.message);
    if (link.confidence === "inferred") confidence = "inferred";
    const cause = graph.prompt(link.message);
    if (!cause) break;
    const root = originOf(cause);
    if (root.origin === "phone" || root.origin === "computer") return { ...root, via: start.crew ? "crew" : "agent", confidence, hops };
    if (root.origin !== "agent") break;
    current = { id: link.message, thread: cause.thread };
  }
  return own;
}

/** The cause graph as the archive keeps it (llm_t3_prompt, llm_cause). */
export function causeGraph(db: Db): CauseGraph {
  const prompts = new Map<string, PromptOrigin & { thread: string }>();
  for (const r of db.prepare("SELECT message, thread, created_by, creation_source, surface, device_type, notification, scheduled, crew FROM llm_t3_prompt").all() as Array<Record<string, string | number | null>>) {
    prompts.set(r.message as string, {
      thread: r.thread as string, createdBy: r.created_by as string | null, creationSource: r.creation_source as string | null,
      surface: r.surface as string | null, deviceType: r.device_type as string | null, notification: r.notification === 1, scheduled: r.scheduled === 1, crew: r.crew === 1,
    });
  }
  const ofMessage = new Map<string, CauseLink>();
  const ofThread = new Map<string, CauseLink & { rank: number }>();
  // A thread's cause, the strongest record first: T3's causedBy on the thread, then a delegation, then the orchestrator's task.
  const rank = (source: string, effect: string) => (source === "t3" && effect === "thread" ? 0 : effect === "delegation" ? 1 : effect === "task" ? 2 : -1);
  for (const r of db.prepare("SELECT source, effect, effect_id, effect_thread, cause_message, confidence FROM llm_cause WHERE cause_message IS NOT NULL ORDER BY id").all() as Array<Record<string, string>>) {
    const link: CauseLink = { message: r.cause_message, confidence: r.confidence as CauseLink["confidence"] };
    if (r.source === "t3" && r.effect === "message") ofMessage.set(r.effect_id, link);
    const k = rank(r.source, r.effect);
    if (k >= 0 && r.effect_thread) {
      const held = ofThread.get(r.effect_thread);
      if (!held || k < held.rank) ofThread.set(r.effect_thread, { ...link, rank: k });
    }
  }
  return {
    prompt: (m) => prompts.get(m),
    causeOfMessage: (m) => ofMessage.get(m),
    causeOfThread: (t) => ofThread.get(t),
  };
}

export interface TokenSum {
  input: number;
  output: number;
}

export interface Bucket extends TokenSum {
  /** phone, computer, agent, system, unknown; or unattributed. */
  origin: Origin | "unattributed";
  /** The origin's basis, or why it is unattributed: not-t3 (no T3 prompt in its session), no-match, no-prompt (a reply to a notice), outside-turns (a session's tokens in no reply). */
  basis: string;
  via?: "agent" | "crew";
  confidence?: "exact" | "inferred";
  replies: number;
}

export interface Partition {
  /** The warehouse's own total over every measured session. */
  control: TokenSum;
  /** Sessions with no measures (G's, a tool that records none): in no total. */
  unmeasured: number;
  buckets: Bucket[];
}

/** The warehouse's token totals split by attribution (see the top of this file); the buckets add up to `control`. */
export function partition(db: Db): Partition {
  const graph = causeGraph(db);
  const sessions = db.prepare(
    `SELECT s.id, se.native_id, s.input_tokens, s.output_tokens, EXISTS (SELECT 1 FROM llm_t3_prompt p WHERE p.session = se.native_id) AS t3
     FROM llm_session s JOIN event se ON se.detail = 'llm_session' AND se.detail_id = s.id`,
  ).all() as Array<{ id: number; native_id: string; input_tokens: number | null; output_tokens: number | null; t3: number }>;
  const replies = db.prepare(
    `SELECT r.session_id, coalesce(r.input_tokens, 0) AS input, coalesce(r.output_tokens, 0) AS output, pe.native_id AS prompt
     FROM llm_turn r LEFT JOIN event pe ON pe.detail = 'llm_turn' AND pe.detail_id = r.reply_to
     WHERE r.role = 'reply' AND (r.input_tokens IS NOT NULL OR r.output_tokens IS NOT NULL)`,
  ).all() as Array<{ session_id: number; input: number; output: number; prompt: string | null }>;
  const t3Of = new Map((db.prepare("SELECT session, turn, message, confidence FROM llm_t3_prompt WHERE turn IS NOT NULL").all() as Array<{ session: string; turn: string; message: string; confidence: string }>).map((r) => [`${r.session}\u0000${r.turn}`, r]));
  const bySession = new Map<number, typeof replies>();
  for (const r of replies) {
    const list = bySession.get(r.session_id);
    if (list) list.push(r);
    else bySession.set(r.session_id, [r]);
  }

  const buckets = new Map<string, Bucket>();
  const add = (b: Omit<Bucket, "input" | "output" | "replies">, input: number, output: number, reply: boolean) => {
    const key = [b.origin, b.basis, b.via ?? "", b.confidence ?? ""].join("|");
    const held = buckets.get(key) ?? { ...b, input: 0, output: 0, replies: 0 };
    held.input += input;
    held.output += output;
    if (reply) held.replies++;
    buckets.set(key, held);
  };
  const control: TokenSum = { input: 0, output: 0 };
  let unmeasured = 0;
  for (const s of sessions) {
    if (s.input_tokens === null && s.output_tokens === null) {
      unmeasured++;
      continue;
    }
    const total = { input: s.input_tokens ?? 0, output: s.output_tokens ?? 0 };
    control.input += total.input;
    control.output += total.output;
    const left = { ...total };
    for (const r of bySession.get(s.id) ?? []) {
      left.input -= r.input;
      left.output -= r.output;
      if (!s.t3) add({ origin: "unattributed", basis: "not-t3" }, r.input, r.output, true);
      else if (r.prompt === null) add({ origin: "unattributed", basis: "no-prompt" }, r.input, r.output, true);
      else {
        const matched = t3Of.get(`${s.native_id}\u0000${r.prompt}`);
        const who = matched ? attribute(matched.message, graph) : undefined;
        if (!who) add({ origin: "unattributed", basis: "no-match" }, r.input, r.output, true);
        // Never surer than the match of the reply's prompt to T3's.
        else add({ origin: who.origin, basis: who.basis, ...(who.via ? { via: who.via } : {}), confidence: matched!.confidence === "exact" ? who.confidence : "inferred" }, r.input, r.output, true);
      }
    }
    if (left.input !== 0 || left.output !== 0) add({ origin: "unattributed", basis: "outside-turns" }, left.input, left.output, false);
  }
  const order: Array<Bucket["origin"]> = ["phone", "computer", "agent", "system", "unknown", "unattributed"];
  return { control, unmeasured, buckets: [...buckets.values()].sort((a, b) => order.indexOf(a.origin) - order.indexOf(b.origin) || b.output - a.output) };
}
