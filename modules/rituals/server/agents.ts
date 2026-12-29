// Rituals' tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/): what bin/ritualctl offers an
// assistant, so one that logs the captain's rituals (G, his Grok Bot agent) needs no path to this checkout. Each goes
// through ritualctl itself (bin/ritualctl), run as a process with the store's root named (RITUAL_ROOT: the archive's folder's
// modules/rituals/, where the module reads it) on the server's own Node, so rituals' rules, idempotency, revisions,
// backups and audit stay rituals' own, and the store is still written by ritualctl alone, never by the server.
//
//   rituals_status  facts      a day's standing (today's unless asked), as `ritual_status` derives it: each habit's
//                              status and how it is known, the required checks by id, and whether the whole ritual is
//                              done; never a word of the captain's (no notes, no check's text)
//   rituals_help    facts      ritualctl's own index of its requests, and rituals' logging rules (AGENTS.md)
//   rituals_read    facts      any read request ritualctl answers, whole: a checklist with its items' words, the
//                              workouts with their details, a record's history with its source text
//   rituals_write   write      any write request ritualctl answers that takes nothing out (ritual_put, workout_add,
//                              attachment_check, ...), with its acknowledgement's facts (the record's keys, revision,
//                              replayed), never the record
//   rituals_remove  write      ritualctl's removals alone (habit_event_remove, target_entry_remove, attachment_remove,
//                              habit_remove), answered as rituals_write's are: a tool that takes something out of the
//                              archive is named _remove, and only such a tool (server/mcp/tool.ts's ERASING_TOOL), so a
//                              guard tells it by its name

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Clock, dayKey, defineTool, Effect, Schema, spawnScoped, ToolRefused, type ModuleAgents, type ModuleContext } from "life-archive/sdk/server.ts";
import { REMOVES, WRITES } from "../src/store.ts";
import { ritualsRoot } from "./view.ts";

/** A shell script that sets umask 077 before it runs the program, so the store's files stay private to the owner. */
const RITUALCTL = fileURLToPath(new URL("../bin/ritualctl", import.meta.url));

/** Rituals' logging rules, beside this module's code. */
const RULES = fileURLToPath(new URL("../AGENTS.md", import.meta.url));

/** The read requests rituals_read hands on (ritualctl --help's reads, less backup and export, which write files). */
export const READS = [
  "status", "habits", "rituals", "ritual_status", "ritual_checklist", "ritual_attachments", "attachment_days", "applicability_exceptions",
  "workouts", "habit_events", "weekly_targets", "weekly_target_entries", "weekly_progress", "reminders", "history", "source",
] as const;

/**
 * One answer of ritualctl for the store of the archive kept at `folder`: `request` on its stdin (or `args` alone), its
 * JSON answer; its refusal (`{"ok": false, "error": ...}`), or a store it could not reach, as the agent is told it
 * (its own error alone: never what else it printed, which may hold the owner's words).
 */
export const ritualctl = (folder: string, request: unknown, args: readonly string[] = []): Effect.Effect<unknown, ToolRefused> =>
  Effect.gen(function* () {
    // An archive that has never kept rituals (no modules/rituals/ in its folder) gets its empty store at its first habit
    // (`--init`, a new installation): every other request has nothing to act on there and stays an error. A folder that
    // is there without its store stays an error, never replaced.
    const op = (request as { op?: unknown } | undefined)?.op;
    if (args.length === 0 && op === "habit_add" && !existsSync(ritualsRoot(folder))) yield* run(folder, undefined, ["--init"]);
    return yield* run(folder, request, args);
  });

/** One run of ritualctl, as ritualctl above says. */
const run = (folder: string, request: unknown, args: readonly string[]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { child, exited } = yield* spawnScoped(() =>
        spawn(RITUALCTL, args, { env: { ...process.env, RITUAL_ROOT: ritualsRoot(folder), RITUAL_NODE: process.execPath }, stdio: ["pipe", "pipe", "ignore"] }),
      );
      let stdout = "";
      let failedToStart = "";
      child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
      child.on("error", (error) => (failedToStart = error.message));
      child.stdin!.end(request === undefined ? "" : JSON.stringify(request));
      const { code } = yield* exited;
      let answer: unknown;
      try {
        answer = JSON.parse(stdout);
      } catch {
        return yield* new ToolRefused({ message: `ritualctl gave no answer (exit ${code})${failedToStart ? `: ${failedToStart}` : ""}` });
      }
      const refusal = answer as { ok?: unknown; error?: unknown };
      if (code !== 0 || refusal?.ok === false) return yield* new ToolRefused({ message: typeof refusal?.error === "string" ? `ritualctl refused: ${refusal.error}` : `ritualctl refused (exit ${code})` });
      return answer;
    }),
  );

const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: "A ritual day, YYYY-MM-DD (an evening's date; 00:00 to 05:59 belongs to the day before)." });

const Request = Schema.Record(Schema.String, Schema.Unknown).annotate({
  description: 'One ritualctl request, exactly as you would send it on its stdin: {"op": ..., ...}. rituals_help lists every one, with templates.',
});

/** The parts of a request that say what it is about, facts alone (never its source text, patch or record), for the call log. */
const SCOPE_KEYS = ["op", "date", "from", "to", "ritual", "entity", "id", "attachment_id", "request_id"] as const;

/** The writes that take a record out (each kept in its history, as every earlier value is): rituals_remove's alone. */
const REMOVALS: ReadonlySet<string> = new Set(Object.keys(REMOVES));

/** The writes rituals_write sends: every write but the removals, which are rituals_remove's. */
const ADDS_AND_CHANGES = [...WRITES].filter((op) => !REMOVALS.has(op));

/** Rituals' tools that hand a request on, each with what it takes: a request is one tool's alone. */
const HANDERS = [
  { tool: "rituals_read", verb: "answers", what: "a read", ops: READS as readonly string[] },
  { tool: "rituals_write", verb: "sends", what: "a write", ops: ADDS_AND_CHANGES },
  { tool: "rituals_remove", verb: "sends", what: "a removal", ops: [...REMOVALS] },
] as const;

/** `tool`'s refusal of a request `op` it does not take, naming the tool that takes it, if any. */
const refuse = (tool: (typeof HANDERS)[number]["tool"], op: unknown) => {
  const own = HANDERS.find((one) => one.tool === tool)!;
  const other = HANDERS.find((one) => one.ops.includes(String(op)));
  return Effect.fail(new ToolRefused({ message: `${tool} ${own.verb} ${own.ops.join(", ")}; ${JSON.stringify(op)} is ${other ? `${other.what}: use ${other.tool}` : "not one of them"}` }));
};

const requestScope = (request: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(SCOPE_KEYS.flatMap((key) => (typeof request[key] === "string" ? [[key, request[key] as string]] : [])));

/** The parts of a written record that say which one it is, facts alone. */
const RECORD_KEYS = ["id", "date", "ritual", "habit", "attachment_id", "target_id", "week"] as const;

/**
 * A write's acknowledgement, its facts alone: which record it wrote (by its keys), the revision, when, whether it
 * replayed, its backup and its events' ids. ritualctl's whole acknowledgement holds the merged record, notes and all,
 * which is rituals_read's to answer.
 */
export function writeAck(answer: unknown) {
  const ack = (answer ?? {}) as Record<string, unknown>;
  const facts: Record<string, unknown> = {};
  for (const key of ["revision", "recorded_at", "replayed", "backup", "import_id"]) if (key in ack) facts[key] = ack[key];
  if (ack.record && typeof ack.record === "object") {
    const record = ack.record as Record<string, unknown>;
    facts.record = Object.fromEntries(RECORD_KEYS.flatMap((key) => (typeof record[key] === "string" || typeof record[key] === "number" ? [[key, record[key]]] : [])));
  }
  if (Array.isArray(ack.events)) facts.events = (ack.events as Array<Record<string, unknown>>).map((e) => ({ id: e.id, revision: e.revision }));
  return facts;
}

/** A day of `ritual_status`, its facts alone: no check's words, nothing the captain wrote. */
function dayFacts(day: Record<string, unknown>) {
  const habits = Object.fromEntries(
    Object.entries((day.habits ?? {}) as Record<string, Record<string, unknown>>).map(([habit, h]) => [habit, { status: h.status, basis: h.basis, applicable: h.applicable, ...(typeof h.raw === "number" ? { seconds: h.raw } : {}) }]),
  );
  const attachments = ((day.attachments ?? []) as Array<Record<string, unknown>>).map((a) => ({ id: a.id, ritual: a.ritual, role: a.role, status: a.status, done_at: a.done_at, basis: a.basis, requires_response: a.requires_response }));
  return { date: day.date, period: day.period, closes_at: day.closes_at, has_ritual: day.has_ritual, has_activity: day.has_activity, habits, required_and_reminder_items: attachments, full_completion: day.full_completion };
}

/** Rituals' tools, for the archive kept at `folder`. */
export function ritualsAgents({ folder }: ModuleContext): ModuleAgents {
  return {
    about:
      "The owner's daily rituals (an evening's habits, the list the owner sets: rituals_read {\"op\":\"habits\"} lists each with its id, the field a day's patch uses for it, its measure, the days it is asked and any due-by time; and the temporary items attached to a ritual) and weekly targets, kept in rituals' own store and written only through ritualctl. A ritual day closes at 06:00 the next morning. When the owner asks to keep a new habit, add it with habit_add. rituals_help has the logging rules: read them before any write.",
    tools: [
      defineTool({
        name: "rituals_status",
        title: "A day's rituals",
        description:
          "How a ritual day stands, today's unless you name one: each habit's status (done, not_done, unreported, not_applicable) and how it is known, a seconds habit's seconds, each required check and reminder by id with its mark, and whether the whole ritual is complete (full_completion.complete). Facts only: the items' words and the owner's notes need rituals_read.",
        access: "facts",
        input: { date: Schema.optionalKey(Day) },
        run: ({ date }) =>
          Effect.gen(function* () {
            const today = dayKey(yield* Clock.currentTimeMillis);
            const answer = (yield* ritualctl(folder, { op: "ritual_status", from: date ?? today, to: date ?? today })) as Record<string, unknown>;
            const records = (answer.records ?? []) as Array<Record<string, unknown>>;
            const day = date === undefined ? (answer.active_period as Record<string, unknown>) : records.find((r) => r.date === date);
            if (!day) return yield* new ToolRefused({ message: `rituals has no record of ${date}: the store covers ${JSON.stringify(answer.coverage)}` });
            return { as_of: answer.as_of, timezone: answer.timezone, active_date: answer.active_date, active_closes_at: answer.active_closes_at, day: dayFacts(day) };
          }),
      }),
      defineTool({
        name: "rituals_help",
        title: "How to log rituals",
        description: "Every request ritualctl answers, with templates (reads, writes, weekly targets), and rituals' logging rules: dates and the 06:00 close, habit times, request ids and source text, corrections. Read it before any rituals_write.",
        access: "facts",
        input: {},
        run: () =>
          Effect.gen(function* () {
            const requests = yield* ritualctl(folder, undefined, ["--help"]);
            const rules = yield* Effect.promise(() => readFile(RULES, "utf8"));
            return { rules, requests, note: `Send each request through rituals_read (reads), rituals_write (writes) or rituals_remove (removals: ${[...REMOVALS].join(", ")}) as its \`request\`, exactly as ritualctl takes it on stdin.` };
          }),
      }),
      defineTool({
        name: "rituals_read",
        title: "Read rituals' store",
        description: `Any read request ritualctl answers, answered whole, the owner's words included: ${READS.join(", ")}. Use ritual_checklist with date alone (no ritual) for a completion reply or "what is left", and with ritual for one ritual's invitation.`,
        access: "facts",
        input: { request: Request },
        scope: ({ request }) => requestScope(request),
        run: ({ request }) => ((READS as readonly unknown[]).includes(request.op) ? ritualctl(folder, request) : refuse("rituals_read", request.op)),
      }),
      defineTool({
        name: "rituals_write",
        title: "Log to rituals",
        description: `Any write request ritualctl answers that takes nothing out: ${ADDS_AND_CHANGES.join(", ")} (a removal is rituals_remove's). Its acknowledgement names the record written (its id or date), its revision, when and whether it replayed, never the record's words: read it back with rituals_read. Every write needs a stable request_id and source_text with the owner's verbatim words, the message's id and "Received at <instant>"; follow rituals_help's rules exactly. An identical retry replays safely. Photos he sends of a habit done or a workout are attached after, with entry_photos_attach, to its \`entry\` as calendar_day gives it, and a link he asks to keep with one with entry_links_attach, never put in its note.`,
        access: "write",
        input: { request: Request },
        scope: ({ request }) => requestScope(request),
        run: ({ request }) => (ADDS_AND_CHANGES.includes(String(request.op)) ? Effect.map(ritualctl(folder, request), writeAck) : refuse("rituals_write", request.op)),
      }),
      defineTool({
        name: "rituals_remove",
        title: "Remove from rituals",
        description: `ritualctl's removals: ${[...REMOVALS].join(", ")}, each made only as rituals_help's rules say (a habit only when it was added by mistake and nothing is recorded of it, a temporary item only on the owner's word, a doing or a target's entry logged twice). A removal takes the record out of his rituals (an item's checks with it), kept only in its history (rituals_read's \`history\`): nothing puts it back but adding it again. Each takes the record's id and expected_revision (read it first), a reason and the rest rituals_help's templates show. Answered as rituals_write answers, its acknowledgement's facts alone.`,
        access: "write",
        input: { request: Request },
        scope: ({ request }) => requestScope(request),
        run: ({ request }) => (REMOVALS.has(String(request.op)) ? Effect.map(ritualctl(folder, request), writeAck) : refuse("rituals_remove", request.op)),
      }),
    ],
  };
}
