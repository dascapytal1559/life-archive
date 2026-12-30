// The AI usage module's commands of `npm run archive` (sdk/server.ts's `commands`), the core's until the module was made,
// saying what they said:
//
//   events [--day <YYYY-MM-DD>] [--kind <kind>] [--json]    the event index: with no day, how many events of each kind
//                                                           each origin has (the connectors' claude-code and grok-bot,
//                                                           the warehouse's codex, grok-cli and pi), from the first day
//                                                           to the last; with a day, its events in time order, never
//                                                           their content
//   event-content <event> | --latest <origin>[/<how>] [--last <n>] [--why <words>] [--json] [--redacted]
//                                                           the text behind an event of the index, read from the
//                                                           archive's copy (content.ts), brought back from the NAS
//                                                           first when it has left, kept in the trail of content
//                                                           reads before it is printed, with the reader and --why
//   transcripts-search <words...> [--all] [--before <time>] [--limit <n>] [--why <words>] [--json]
//   transcripts-read <turn> [--around <n>] [--why <words>] [--json]
//                                                           looking back over what was said (words/lookBack.ts), as
//                                                           the agents' door's ai_usage_transcripts_search and ai_usage_transcripts_read
//                                                           answer it, for LIFE_ARCHIVE_READER; each kept in the trail
//
// `npm run module -- ai-usage` (cli.ts) is the warehouse's, T3's and the transcripts' own command.

import { homedir } from "node:os";
import { dayKey, isDay, LOCALE, type ModuleLive, type ModuleStore, openNasRestic, readerFromEnvironment, type ReadScope, redactText, runPromise, timeOfDay, when, zonePlace } from "life-archive/sdk/server.ts";
import { latestLlmSession, openLlmContent } from "./content.ts";
import { manifest as grokBot } from "../connectors/grok-bot/manifest.ts";
import { manifest as llmSessions } from "../connectors/llm-sessions/manifest.ts";
import { EVENT_KINDS, EventIndex, type EventRow } from "./events.ts";
import { WAREHOUSE_ORIGINS } from "./warehouse/types.ts";
import { lookBackRead, lookBackSearch, type SearchAnswer } from "./words/lookBack.ts";
import type { CallNamed, Hit, Read } from "./words/search.ts";

/** The origins of the agents' conversations, which the module's connectors bring: the sessions --latest reads. */
const CONVERSATION_ORIGINS: readonly string[] = [llmSessions.platform, grokBot.platform];

/** Every origin the index holds: the connectors' conversations, then the LLM warehouse's other tools (Claude Code's other sessions among its own). */
const INDEX_ORIGINS: readonly string[] = [...new Set([...CONVERSATION_ORIGINS, ...WAREHOUSE_ORIGINS])];

/** The commands the module answers. */
export const AI_USAGE_COMMANDS = ["events", "event-content", "transcripts-search", "transcripts-read"] as const;

/** Their options, parsed with the core's (the same as the core's own of these names). */
export const AI_USAGE_OPTIONS = {
  day: { type: "string" },
  kind: { type: "string" },
  latest: { type: "string" },
  last: { type: "string" },
  json: { type: "boolean" },
  redacted: { type: "boolean" },
  why: { type: "string" },
  all: { type: "boolean" },
  before: { type: "string" },
  around: { type: "string" },
} as const;

/** Their lines in the command list: `events` among the structure commands, `event-content` among the content commands. */
export const aiUsageHelp = (): { structure: string; content: string } => ({
  structure: `  events [--day <YYYY-MM-DD>] [--kind <kind>] [--json]
                                        the event index (the life archive's list of what happened): with no day, how
                                        many events of each kind each origin has (${INDEX_ORIGINS.join(", ")}), from the
                                        first day to the last; with --day, that ${zonePlace()} day's events in time order,
                                        each with its number, time, kind, size and detail, never its content. Kinds:
                                        ${EVENT_KINDS.join(", ")}`,
  content: `  event-content <event>                 the text behind an event of the index (its number from events): an LLM prompt
                                        or reply, or every prompt and reply of a session, read from the archive's copy
                                        where the index says it is (--testing is for timeline and search only)
  event-content --latest <origin>[/<how>]   the session of an agent (${CONVERSATION_ORIGINS.join(", ")}) that went on latest, or
                                        of one way it was run (e.g. grok-bot/chat, grok-bot/call, claude-code/cli),
                                        to pick up where it is: "have a look at what Grok said"
    --last <n>                          only its last n prompts and replies
  transcripts-search <words...>         the turns of the agents' conversations whose words match a topic's (any of them,
                                        by their stems), best first, each with its number, when, and the turn it answers
                                        or that answers it: LIFE_ARCHIVE_READER's own conversations (the folders the
                                        settings name its own) unless --all, leaving out what was said from its latest
                                        prompt of the last 15 minutes on, or from --before <time>; --limit <n>
  transcripts-read <turn>               a turn's words whole (its number from transcripts-search), with --around <n>
                                        turns either side (2 unless said), each with when it was said`,
});

/** The options these commands read. */
interface Values {
  all?: boolean;
  before?: string;
  around?: string;
  limit?: string;
  day?: string;
  kind?: string;
  latest?: string;
  last?: string;
  json?: boolean;
  redacted?: boolean;
  why?: string;
}

/** A whole number given for `what`, or why not. */
function id(value: string | undefined, what: string): number {
  if (!value || !/^\d+$/.test(value)) throw new Error(`give a ${what} number`);
  return Number(value);
}

/** Runs `command` with its arguments, over the module's database and the archive's folder; a problem is thrown, for the CLI to say. */
export async function aiUsageCommand(command: string, args: readonly string[], parsed: Record<string, unknown>, { db, folder, contentLog }: ModuleStore & ModuleLive): Promise<void> {
  const values = parsed as Values;
  if (command === "events") return events(new EventIndex(db), values);
  if (command === "transcripts-search" || command === "transcripts-read") return lookBack(command, args, values, folder, contentLog);
  if (command !== "event-content") throw new Error(`the AI usage module has no command ${command}`);
  const last = values.last === undefined ? undefined : id(values.last, "number of turns, --last");
  let event: number;
  if (values.latest !== undefined) {
    const [origin, how] = values.latest.split("/");
    const latest = latestLlmSession(db, origin, how);
    if (latest === null) throw new Error(`no session of ${values.latest} among the agents' conversations in the index (their origins: ${CONVERSATION_ORIGINS.join(", ")})`);
    event = latest;
  } else event = id(args[0], "event");
  const read = await runPromise(openLlmContent(db, folder, event, { nas: { restic: openNasRestic } }));
  if (!read) throw new Error(`no event ${args[0]}`);
  // Kept in the trail before it is printed.
  const scope: ReadScope = { event, kind: read.kind, latest: values.latest, last };
  contentLog.record({ surface: "cli", reader: readerFromEnvironment(), what: "event-content", scope: { ...scope, redacted: values.redacted }, why: values.why ?? null });
  const turns = last === undefined ? read.turns : read.turns.slice(-last);
  const shown = { ...read, turns: values.redacted ? turns.map((turn) => ({ ...turn, text: redactText(turn.text) })) : turns };
  if (values.json) {
    console.log(JSON.stringify(shown, null, 2));
    return;
  }
  console.log(`Session #${shown.session.event} in ${homeShort(shown.session.project)}:`);
  for (const turn of shown.turns) {
    const who = turn.role === "prompt" ? "me" : (turn.model ?? "the model");
    const pictures = turn.images > 0 ? ` [${turn.images} ${turn.images === 1 ? "picture" : "pictures"}]` : "";
    console.log(`\n#${turn.event}  ${when(turn.at)}  ${who}${pictures}:\n${turn.text}`);
  }
}

/** `transcripts-search` and `transcripts-read`: a look back for LIFE_ARCHIVE_READER, kept in the trail with --why when given (words/lookBack.ts). */
function lookBack(command: string, args: readonly string[], values: Values, folder: string, contentLog: ModuleLive["contentLog"]): void {
  const asker = { surface: "cli" as const, who: readerFromEnvironment() };
  if (command === "transcripts-search") {
    if (args.length === 0) throw new Error("give the topic's own words: transcripts-search cot");
    const found = lookBackSearch(folder, contentLog, asker, {
      words: args.join(" "), all: values.all, before: values.before, why: values.why,
      ...(values.limit === undefined ? {} : { limit: id(values.limit, "number of turns, --limit") }),
    });
    if (values.json) console.log(JSON.stringify(found, null, 2));
    else printFound(found);
    return;
  }
  const read = lookBackRead(folder, contentLog, asker, { turn: id(args[0], "turn"), why: values.why, ...(values.around === undefined ? {} : { around: id(values.around, "number of turns, --around") }) });
  if (values.json) console.log(JSON.stringify(read, null, 2));
  else printRead(read);
}

function printFound({ searched, terms, matched, hits }: SearchAnswer): void {
  console.log(`${matched} ${matched === 1 ? "turn matches" : "turns match"} ${terms.join(" or ")} in ${searched.conversations === "own" ? `your conversations (${searched.folders!.map(homeShort).join(", ")})` : "every agent's conversations"}, before ${searched.before}${searched.note ? ` (${searched.note})` : ""}:`);
  for (const hit of hits) {
    const pair = hit.call ? `by ${speaker(hit.who)} on ${callLine(hit.call)}` : hit.role === "reply" ? `answers #${hit.answers ?? "-"}` : `answered by #${hit.answeredBy ?? "-"}`;
    console.log(`\n#${hit.turn}  ${hit.at}  ${hit.role}, ${pair}, in session #${hit.session} (${hit.project}), ${hit.chars} characters\n  ${hit.words}`);
  }
}

/** Whose words a turn's are: a session's by its role, a call's by who said them. */
const speaker = (who: Hit["who"]): string => (who === "voice" ? "the first mate's voice" : "the captain");

const callLine = ({ id, startedAt, gone }: CallNamed): string => `the call ${id} that began ${startedAt}${gone ? ` (deleted in Infinitary since, found so ${gone})` : ""}`;

function printRead({ session, turns, turn: asked }: Read): void {
  console.log(`Session #${session.event} in ${session.project} (${session.origin})${session.call ? `, ${callLine(session.call)}` : ""}:`);
  for (const turn of turns) {
    const mark = turn.turn === asked ? " <- asked for" : "";
    const text = turn.text ?? `(not read: ${turn.unread})`;
    console.log(`\n#${turn.turn}  ${turn.at}  ${turn.who ? speaker(turn.who) : turn.role}${turn.cut ? ` (its first part, of ${turn.cut} characters)` : ""}${mark}:\n${text}`);
  }
}

/** `events`: the index's summary, or a day's events. */
function events(index: EventIndex, values: Values): void {
  if (values.day === undefined) {
    if (values.kind !== undefined) throw new Error("--kind goes with --day: events --day <YYYY-MM-DD> --kind <kind>");
    const summary = index.summary();
    if (values.json) console.log(JSON.stringify(summary, null, 2));
    else {
      for (const row of summary) console.log(`${row.origin} ${row.kind}: ${row.count}, ${row.firstDay} to ${row.lastDay}`);
      console.log(summary.length === 0 ? "The event index is empty: import a source of it (npm run archive -- import llm-sessions)." : `${summary.reduce((n, row) => n + row.count, 0)} events.`);
    }
    return;
  }
  if (!isDay(values.day)) throw new Error("--day takes a date, YYYY-MM-DD");
  if (values.kind !== undefined && !(EVENT_KINDS as readonly string[]).includes(values.kind)) throw new Error(`--kind is one of ${EVENT_KINDS.join(", ")}`);
  const rows = index.day(values.day, { kind: values.kind });
  if (values.json) console.log(JSON.stringify(rows, null, 2));
  else {
    for (const row of rows) console.log(eventLine(row));
    console.log(`${rows.length} ${rows.length === 1 ? "event" : "events"} on ${values.day} (${zonePlace()}).`);
  }
}

/**
 * One event of the index: "#42  09:14-09:52  llm_session cli  1.2 MB  in ~/Projects/firstmate, claude-opus-5-5, 12 prompts,
 * 30 replies" (its times local, its size, and its detail: never its content).
 */
export function eventLine(event: EventRow): string {
  const time = `${timeOfDay(event.at)}${event.atEnd !== null && event.atEnd !== event.at ? `-${dayKey(event.atEnd) === event.day ? timeOfDay(event.atEnd) : when(event.atEnd)}` : ""}`;
  const size = event.size === null
    ? ""
    : event.kind === "llm_session"
      ? `${(event.size / 1024 / 1024).toFixed(1)} MB`
      : `${event.size.toLocaleString(LOCALE)} characters`;
  const llm = event.llm;
  const detail = llm === null ? [] : [
    event.kind === "llm_session" ? `in ${homeShort(llm.project)}` : `in session #${llm.session}`,
    llm.model,
    llm.prompts !== undefined ? `${llm.prompts} prompts, ${llm.replies} replies` : null,
    llm.images ? `${llm.images} ${llm.images === 1 ? "picture" : "pictures"}` : null,
    llm.toolCalls ? `${llm.toolCalls} tool calls` : null,
    llm.replyTo ? `answers #${llm.replyTo}` : null,
  ].filter(Boolean);
  return `#${event.id}  ${time}  ${event.kind}${event.subkind ? ` ${event.subkind}` : ""}  ${event.origin}  ${size}${detail.length > 0 ? `  ${detail.join(", ")}` : ""}`;
}

/** A path with the home folder as ~. */
function homeShort(path: string): string {
  return path === homedir() || path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path;
}
