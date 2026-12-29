// The tag rules (docs/events.md's "The LLM warehouse"): each a function from one session of the index, with its prompts, and
// what the rules know beyond the index (context.ts: T3's records, and an agent orchestrator's where one is configured,
// provenance.ts), to the tags it proposes, every tag naming its rule and whether it is a guess. They read only the
// index's rows and facts (llm_session.facts, llm_turn.facts: what the tools' files say and what each prompt's text was
// classified as, markers.ts), never a file, so `retag` (tags.ts) runs them over the whole history at once, and gives
// the same tags each time.
//
// The families, on a session:
//   tool     which tool and account: claude (~/.claude), claude-<profile> (a Claude profile, CLAUDE_PROFILES_DIR),
//            claude-infinitary-<account> (an Infinitary Claude account's folder), claude-infinitary (Infinitary's own
//            copy of one that ran on another computer), codex, grok (the Grok CLI), pi,
//            pi-infinitary (Infinitary's record of a session it ran on Pi or Antigravity), g (Grok Bot)
//   app      what ran it: t3, infinitary (infinitaryProvenance.ts), claude-desktop, codex-desktop, vscode, chrome, terminal, g-app, program (nobody at it)
//   session  what kind of session: own (one the captain opened), worker (a T3 crew's, or an orchestrator's task's),
//            decision (a T3 thread asking the captain a decision), review-pipeline (no-mistakes), helper (a subagent
//            another agent started), app-internal (an app's own call, nobody at it), and the orchestrator's own kinds
//            (FirstMate's: firstmate-main, secondmate; Infinitary's, never a person's typing: firstmate-main, worker)
//   task     a worker's task, from the orchestrator's own records only, never from what the prompt's text says
//   project  the project it ran in, by its folder
// and on a prompt:
//   who      human (what the captain typed, said, or a click of his the fork reports: settling or snoozing a
//            worker's thread, a reply from its box), worker, agent (another agent: G's call agent, a parent agent, a program through T3's
//            tools), system (notices, hook feedback, wake-ups, scheduled tasks, incident alerts, an app's own calls),
//            unknown (nothing says someone sat at the session: nobody's, never taken for his), and the orchestrator
//            (FirstMate's: firstmate)
//   device   a human's prompt: desktop, phone, tablet, terminal, unknown
//   channel  typed, voice, command, button, reply-box, decision-reply, wake-up, hook, notification, scheduled,
//            incident, agent-message, relay, continuation, and the orchestrator's (FirstMate's: initial-instructions,
//            a launch brief; inbox-note, its steering inbox; steer, its words sent straight to the thread)
// A prompt is paired with T3's message exactly where it can be (T3's id for the provider turn is the prompt's reply's
// last entry, the warehouse's `replyEnd`), else by time (matchMessages). The chosen `who` is the archive's one answer to
// whether the captain sent a prompt: the event index's `self` follows it (tags.ts), and the calendar counts by it.
// A family's chosen value (tags.ts) is a hand tag's, else a fact's over a guess's, else the earliest rule's in RULES.

import { homedir } from "node:os";
import type { RuleContext, T3Message } from "./context.ts";
import { INFINITARY_APP, isInfinitarySession } from "./infinitaryProvenance.ts";
import type { Orchestrator, Said } from "./provenance.ts";
import type { ToolMarker } from "./markers.ts";
import type { SessionFacts, TurnFacts } from "./types.ts";

/** A session as the rules read it: its rows' columns and facts, and its prompts. */
export interface SessionRecord {
  /** llm_session.id */
  id: number;
  origin: string;
  nativeId: string;
  /** How it was run (its event's subkind). */
  entrypoint: string;
  project: string;
  /** When it began. */
  at: number;
  /** The session file (llm_session.file); where Infinitary's data folder holds it says whose session it is (infinitaryProvenance.ts). */
  file?: string;
  facts: SessionFacts;
  prompts: PromptRecord[];
}

export interface PromptRecord {
  /** llm_turn.id */
  id: number;
  at: number;
  facts: TurnFacts;
}

export interface Proposal {
  target: "session" | "turn";
  targetId: number;
  family: string;
  value: string;
  rule: string;
  guess: boolean;
}

export interface Rule {
  id: string;
  /** What it reads, in a line, for the docs and `npm run module -- ai-usage rules`. */
  about: string;
  tag(session: SessionRecord, context: RuleContext, kind: SessionKind, paired: Paired<T3Message>): Proposal[];
}

/** Each prompt's T3 message (by the prompt's llm_turn.id), and whether the pair is exact (by T3's id for the turn) or by time. */
export type Paired<M> = Map<number, { message: M; exact: boolean }>;

/** A session's kind as the session-kind rule finds it, which the prompt rules read too. */
export interface SessionKind {
  kind: string;
  task?: string;
  guess: boolean;
  /** The app that ran it, when its kind says so (Infinitary's sessions: infinitaryProvenance.ts), over what the entrypoint says. */
  app?: string;
}

const HOME = homedir();
/** Whether `path` is `folder` or inside it. */
export const under = (path: string, folder: string) => path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`);
// `infinitary`: nobody sits at an Infinitary session; its first mate and crewmates are driven by the app.
const HEADLESS = new Set(["sdk-cli", "sdk-ts", "sdk-py", "codex_exec", "exec", "headless", "infinitary"]);
// A Pi-dialect Infinitary record's entrypoint is `pi` and its source `user`, so its account tells it apart.
const isHeadless = (s: SessionRecord) => HEADLESS.has(s.entrypoint) || s.facts.source === "exec" || isInfinitarySession(s);

/** The session's T3 thread, by its tool's id (a subagent's is none). */
const threadOf = (s: SessionRecord, c: RuleContext) => c.t3.threadOfSession.get(s.nativeId);

/** What kind of session it is (see the top of this file), from the orchestrator's records, T3's, and where and how it ran. */
export function sessionKindOf(s: SessionRecord, c: RuleContext): SessionKind {
  if (s.origin === "grok-bot") return { kind: "own", guess: false };
  if (s.facts.subagent) return { kind: "helper", guess: false };
  const thread = threadOf(s, c);
  const recorded = c.orchestrator?.recordedKind(s, thread);
  if (recorded) return recorded;
  // Infinitary's, where its records are not read (none configured, or this one not in them): never the captain's.
  if (isInfinitarySession(s)) return { kind: "worker", guess: true, app: INFINITARY_APP };
  const t3 = thread ? c.t3.threads.get(thread) : undefined;
  if (t3?.decisionOf) return { kind: "decision", guess: false };
  if (/^\/(?:Users|home)\/[^/]+\/\.no-mistakes\//.test(s.project)) return { kind: "review-pipeline", guess: false };
  const placed = c.orchestrator?.placedKind(s);
  if (placed) return placed;
  if (t3?.createdBy === "agent" && t3.crewOf) return { kind: "worker", guess: true };
  // T3 runs its threads through the tools' SDKs: a T3 thread is someone's conversation, however its tool says it ran.
  const home = c.orchestrator?.homeKind(s);
  if (t3) return { kind: home ?? "own", guess: t3.createdBy !== "user" };
  if (isHeadless(s)) return { kind: "app-internal", guess: true };
  if (home && (s.origin === "claude-code" || s.origin === "codex")) return { kind: home, guess: true };
  // Whether the captain opened it is known only of a tool that says it: anything else is not assumed his.
  return { kind: "own", guess: !(["cli", "claude-desktop", "codex-tui", "codex_cli_rs", "codex", "Codex Desktop", "codex_work_desktop", "interactive", "pi"].includes(s.entrypoint)) };
}

/** A project's name from the folder a session ran in (the orchestrator's own folders by its word), or null when the folder does not say. */
export function projectOf(path: string, orchestrator: Orchestrator | null): string | null {
  const treehouse = /\/\.treehouse\/[^/]+-[0-9a-f]{6}\/\d+\/([^/]+)/.exec(path);
  if (treehouse) return treehouse[1];
  const scratch = /-treehouse-(.+?)-[0-9a-f]{6}-\d+-/.exec(path);
  if (path.startsWith("/private/tmp/") && scratch) return scratch[1];
  const own = orchestrator?.projectOf(path);
  if (own !== undefined) return own;
  const projects = /^\/(?:Users|home)\/[^/]+\/Projects\/([^/]+)/.exec(path);
  if (projects) return projects[1];
  if (path === HOME) return "home";
  return null;
}

const session = (s: SessionRecord, rule: string, family: string, value: string, guess = false): Proposal => ({ target: "session", targetId: s.id, family, value, rule, guess });
const turn = (p: PromptRecord, rule: string, family: string, value: string, guess = false): Proposal => ({ target: "turn", targetId: p.id, family, value, rule, guess });

/** A T3 device stamp's deviceType (desktop, mobile, tablet, bot, unknown: the fork's README) as a device tag. */
export function deviceOfStamp(deviceType: string): string {
  if (/tablet/i.test(deviceType)) return "tablet";
  if (/phone|mobile|ios|android/i.test(deviceType)) return "phone";
  if (/desktop|computer|mac|windows|linux|laptop/i.test(deviceType)) return "desktop";
  if (/terminal|cli/i.test(deviceType)) return "terminal";
  return "unknown";
}

/**
 * Each prompt's T3 message, each message once: first exactly, the message `exactOf` names for the prompt (the one whose
 * run T3's provider turn was, the turn named by the prompt's reply's last entry), when it is among `messages`; then, for
 * the prompts left, by time within two minutes, the closest prompt and message first (a message's time: its run's start
 * for the one that started it, its own for one steered into a run). The tag rules and the work-cause import
 * (causes.ts) pair by this one rule, so a prompt's device and its cause name the same message.
 */
export function matchMessages<M extends { id: string; at: number }, P extends { id: number; at: number }>(
  prompts: readonly P[],
  messages: readonly M[],
  exactOf: (prompt: P) => string | undefined = () => undefined,
): Paired<M> {
  const matched: Paired<M> = new Map();
  const used = new Set<string>();
  const byId = new Map(messages.map((m) => [m.id, m]));
  for (const p of prompts) {
    const id = exactOf(p);
    const m = id === undefined ? undefined : byId.get(id);
    if (!m || used.has(m.id)) continue;
    used.add(m.id);
    matched.set(p.id, { message: m, exact: true });
  }
  // The rest by time, the closest pair first, so a prompt never takes a message that is closer to another prompt.
  const near: Array<{ p: P; m: M; gap: number }> = [];
  for (const p of prompts) {
    if (matched.has(p.id)) continue;
    for (const m of messages) {
      const gap = Math.abs(m.at - p.at);
      if (!used.has(m.id) && gap <= 120_000) near.push({ p, m, gap });
    }
  }
  near.sort((a, b) => a.gap - b.gap || a.p.at - b.p.at || a.m.at - b.m.at);
  for (const { p, m } of near) {
    if (matched.has(p.id) || used.has(m.id)) continue;
    used.add(m.id);
    matched.set(p.id, { message: m, exact: false });
  }
  return matched;
}

/** A session's prompts paired with T3's messages of it (matchMessages), exactly by each prompt's `replyEnd` where T3 names that turn. */
export function pairedOf(s: SessionRecord, c: RuleContext): Paired<T3Message> {
  const messages = c.t3.messagesOfSession.get(s.nativeId);
  if (!messages) return new Map();
  return matchMessages(s.prompts, messages, (p) => (p.facts.replyEnd ? c.t3.messageOfTurn.get(p.facts.replyEnd) : undefined));
}

/** A T3 message's device, and whether that is a guess: its stamp, else the client it came from. */
function deviceOfMessage(m: T3Message): [string, boolean] {
  if (m.deviceType) return [deviceOfStamp(m.deviceType), false];
  if (m.creationSource === "mobile") return ["phone", false];
  if (m.creationSource === "web") return ["desktop", true];
  return ["unknown", false];
}

/** What each of a tool's markers says of who sent a prompt and how, and whether that is a guess. */
const MARKED: Record<ToolMarker, Said | null> = {
  "task-notification": { who: "system", channel: "notification" },
  "stop-hook": { who: "system", channel: "hook" },
  reminder: { who: "system", channel: "notification" },
  command: { who: "human", channel: "command", guess: true },
  "session-start": { who: "system", channel: "notification" },
  "t3-agent": { who: "agent", channel: "agent-message", guess: true },
  "t3-scheduled": { who: "system", channel: "scheduled" },
  "t3-tools": { who: "agent", channel: "agent-message", guess: true },
  "thread-action": { who: "human", channel: "button" },
  "reply-box": { who: "human", channel: "reply-box" },
  continuation: { who: "system", channel: "continuation" },
  "subagent-notice": { who: "agent", channel: "notification" },
  "harness-notice": { who: "system", channel: "notification" },
  "command-output": null,
  interrupted: null,
  "tool-context": null,
};

/**
 * What a session's `index`th prompt's marker says: the orchestrator's for its own, else the tool's; undefined for no
 * marker, or one neither knows (which marks the prompt, but says nothing of it).
 */
function saidOf(p: PromptRecord, index: number, c: RuleContext): Said | null | undefined {
  const marker = p.facts.marker;
  if (!marker) return undefined;
  return c.orchestrator?.said(marker, index) ?? (Object.hasOwn(MARKED, marker) ? MARKED[marker as ToolMarker] : undefined);
}

/** saidOf in its session: a slash command in a run nobody sits at (`claude -p "/compact"`) is the program's, not a person's. */
function saidIn(s: SessionRecord, p: PromptRecord, index: number, c: RuleContext): Said | null | undefined {
  const said = saidOf(p, index, c);
  return said?.channel === "command" && isHeadless(s) ? { who: "system", channel: "command" } : said;
}

/** T3's lines saying a message came from another thread's agent, a scheduled task or its tools: who sent it is T3's record's to say, and how. */
const T3_LINES: ReadonlySet<string> = new Set(["t3-agent", "t3-scheduled", "t3-tools"]);

/** Where someone sat to type into a session, by how the session ran. */
const AT: Record<string, string> = {
  cli: "terminal", "claude-desktop": "desktop", "codex-tui": "terminal", codex_cli_rs: "terminal",
  // The reader's word for a rollout that names no app (codex.ts).
  codex: "terminal",
  "Codex Desktop": "desktop", codex_work_desktop: "desktop", codex_vscode: "desktop",
  "codex-chrome-extension-sidepanel": "desktop", interactive: "terminal", pi: "terminal",
};

/**
 * Who sent a prompt the tool cannot say, by the kind of session it is in (an orchestrator's workers' are its to say,
 * workerPrompt). Fail closed: only a session the captain opened, known to be his, says `human`; one that may be his
 * says `unknown`, which counts as nobody's.
 */
const whoByKind = (kind: SessionKind): string =>
  kind.kind === "app-internal" || kind.kind === "review-pipeline" ? "system" : kind.kind === "helper" || kind.kind === "worker" ? "agent" : kind.kind === "own" && !kind.guess ? "human" : "unknown";

export const RULES: Rule[] = [
  {
    id: "t3-message",
    about: "a prompt T3 sent: who sent it and from which device, from T3's own record of the message (its device stamp, else the client it came from; a scheduled task's; the orchestrator's by the message's id), the prompt paired with it exactly by T3's id for the turn where it can be",
    tag(s, c, kind, paired) {
      const messages = c.t3.messagesOfSession.get(s.nativeId);
      if (!messages) return [];
      const out: Proposal[] = [];
      const thread = threadOf(s, c);
      const decision = thread ? c.t3.threads.get(thread)?.decisionOf : undefined;
      for (const [id, { message: m }] of paired) {
        const index = s.prompts.findIndex((x) => x.id === id);
        const p = s.prompts[index];
        const add = (family: string, value: string, guess = false) => out.push(turn(p, "t3-message", family, value, guess));
        const said = saidIn(s, p, index, c);
        const unmarked = !p.facts.marker || T3_LINES.has(p.facts.marker);
        if (m.createdBy === "user") {
          add("who", "human");
          const [device, guess] = deviceOfMessage(m);
          add("device", device, guess);
          if (unmarked) add("channel", decision ? "decision-reply" : "typed", !decision);
          continue;
        }
        // A note the fork writes for what he did (he settled or snoozed a worker's thread, replied from its box): his, on the device of his next message, if one follows within two minutes.
        if (said?.who === "human" && !said.guess) {
          add("who", "human");
          const next = messages.find((x) => x.createdBy === "user" && x.at > p.at && x.at - p.at <= 120_000);
          const [device] = next ? deviceOfMessage(next) : ["unknown"];
          add("device", device, next !== undefined);
          continue;
        }
        if (m.scheduled) {
          add("who", "system");
          add("channel", "scheduled");
          continue;
        }
        const orchestrated = c.orchestrator?.messageSaid(m.id);
        if (orchestrated) {
          add("who", orchestrated.who, orchestrated.guess);
          add("channel", orchestrated.channel, orchestrated.guess);
          continue;
        }
        if (m.notification || m.creationSource === "server") {
          add("who", "system");
          if (!p.facts.marker) add("channel", m.notification ? "notification" : "wake-up", !m.notification);
          continue;
        }
        if (m.senderThread) {
          const sender = m.senderThread;
          const known = c.orchestrator?.senderOf(sender);
          add("who", known?.who ?? (c.t3.threads.get(sender)?.crewOf ? "worker" : "agent"), known?.guess ?? true);
          if (unmarked) add("channel", "agent-message");
          continue;
        }
        if (m.creationSource === "mcp" && c.orchestrator) {
          const steer = c.orchestrator.steererOf(kind);
          if (steer) {
            add("who", steer.who, steer.guess);
            if (unmarked) add("channel", steer.channel, steer.guess);
            continue;
          }
        }
        add("who", "agent", true);
      }
      return out;
    },
  },
  {
    id: "prompt-marker",
    about: "a prompt whose text is another program's known shape (markers.ts): a tool's notices and hook feedback, a slash command, and the orchestrator's own (FirstMate's launch brief, steering doorbell and wake-ups)",
    tag(s, c) {
      return s.prompts.flatMap((p, i) => {
        const said = saidIn(s, p, i, c);
        if (!said) return [];
        return [turn(p, "prompt-marker", "who", said.who, said.guess), turn(p, "prompt-marker", "channel", said.channel, said.guess && said.who !== "human")];
      });
    },
  },
  {
    id: "tool-record",
    about: "a prompt as its tool's file records it: Claude Code's prompt source and how the session ran, Codex's app, the Grok CLI's session kind, Grok Bot's surface; a prompt in a session T3 runs that no T3 message became, an agent's by guess; else who by the session's kind",
    tag(s, c, kind, paired) {
      // T3 keeps every message it sends a session it runs: a prompt there that none of them became was never typed in T3.
      const t3Run = threadOf(s, c) !== undefined && (c.t3.messagesOfSession.get(s.nativeId)?.length ?? 0) > 0;
      const out: Proposal[] = [];
      for (const [i, p] of s.prompts.entries()) {
        const add = (family: string, value: string, guess = false) => out.push(turn(p, "tool-record", family, value, guess));
        const human = (device: string | null, deviceGuess = false, channel = "typed", channelGuess = false) => {
          add("who", "human");
          add("device", device ?? "unknown", device === null ? false : deviceGuess);
          add("channel", channel, channelGuess);
        };
        const source = p.facts.source;
        // Who sent a marked prompt is the marker's to say (prompt-marker).
        if (p.facts.marker && saidIn(s, p, i, c)?.who !== "human") continue;
        if (s.origin === "grok-bot") {
          if (s.entrypoint === "chat") human("desktop", true, "typed", true);
          // Backstage on a call: the call agent passing his words to the bot, an agent's message; his words are the call's.
          else if (s.entrypoint === "backstage") {
            add("who", "agent");
            add("channel", "relay");
          } else human(null, false, "voice");
          continue;
        }
        if (source === "agent") {
          add("who", "agent");
          add("channel", "agent-message");
          continue;
        }
        // Claude Code's own turn (promptSource or turnOrigin "system"), in whatever session: nobody typed it.
        if (source === "system") {
          add("who", "system");
          add("channel", "notification", true);
          continue;
        }
        // Infinitary's first mate and crewmates are driven by the app: what the captain typed to it is Infinitary's own record (humanSent.ts), not this prompt.
        if (kind.app === INFINITARY_APP) {
          add("who", kind.kind === "worker" ? "agent" : "system", true);
          add("channel", kind.kind === "worker" ? "agent-message" : "wake-up", true);
          continue;
        }
        // An orchestrator types into its workers' terminals too, as a person would.
        if (kind.kind === "worker" && c.orchestrator?.workerPrompt) {
          const { who, channel, guess = false } = c.orchestrator.workerPrompt;
          add("who", who, guess);
          add("channel", channel, guess);
          continue;
        }
        if (t3Run && !paired.has(p.id) && !p.facts.marker) {
          add("who", "agent", true);
          continue;
        }
        const typed = source === "typed" || source === "queued" || source === "human" || source === "user";
        // Where someone sat, by how the session ran: never for a session T3 runs, which says it of its own messages.
        // Nor for a run nobody sits at (`codex exec` keeps a terminal's originator and says so only in its source), nor a
        // subagent's, whose originator is its parent's and whose prompts its parent wrote.
        const at = threadOf(s, c) || isHeadless(s) || s.facts.subagent ? undefined : AT[s.entrypoint];
        if (typed && at) {
          human(at);
          continue;
        }
        // A prompt in an app someone sits at that does not say how it came (an older Claude Code's, the desktop app's).
        if (at) {
          human(at, true, "typed", true);
          continue;
        }
        const who = whoByKind(kind);
        add("who", who, true);
        if (who === "human") add("device", "unknown", true);
      }
      return out;
    },
  },
  {
    id: "session-kind",
    about: "what kind of session it is: the orchestrator's by its records (FirstMate's: a task's worker, by its launch brief or its T3 thread, its own thread, a secondmate's), a decision thread, no-mistakes' review, a T3 crew's worker, a subagent, an app's own call, or one the captain opened",
    tag(s, _c, kind) {
      return [session(s, "session-kind", "session", kind.kind, kind.guess), ...(kind.task ? [session(s, "session-kind", "task", kind.task)] : [])];
    },
  },
  {
    id: "tool-home",
    about: "which tool and account: the origin, and the Claude Code home the session file is in",
    tag(s) {
      const value = s.origin === "grok-bot" ? "g" : s.origin === "codex" ? "codex" : s.origin === "grok-cli" ? "grok"
        : s.origin === "pi" ? (s.facts.account && s.facts.account !== "pi" ? `pi-${s.facts.account}` : "pi")
        : s.facts.account && s.facts.account !== "claude" ? `claude-${s.facts.account}` : "claude";
      return [session(s, "tool-home", "tool", value)];
    },
  },
  {
    id: "app-runner",
    about: "what ran the session: Infinitary, T3 (its thread, or the tool's word for T3), the tool's own app, a terminal, or a program with nobody at it",
    tag(s, c, kind) {
      if (s.origin === "grok-bot") return [session(s, "app-runner", "app", "g-app")];
      if (kind.app === INFINITARY_APP) return [session(s, "app-runner", "app", INFINITARY_APP)];
      if (threadOf(s, c) || s.entrypoint === "t3-code" || s.entrypoint === "t3code_desktop" || s.entrypoint === "T3 Code") return [session(s, "app-runner", "app", "t3")];
      if (isHeadless(s)) return [session(s, "app-runner", "app", "program")];
      const app = { "claude-desktop": "claude-desktop", cli: "terminal", "codex-tui": "terminal", codex_cli_rs: "terminal", codex: "terminal", "Codex Desktop": "codex-desktop", codex_work_desktop: "codex-desktop", codex_vscode: "vscode", "codex-chrome-extension-sidepanel": "chrome", interactive: "terminal", pi: "terminal" }[s.entrypoint];
      return app ? [session(s, "app-runner", "app", app)] : [];
    },
  },
  {
    id: "project-path",
    about: "the project, from the folder the session ran in (a treehouse worktree's, the orchestrator's projects, ~/Projects)",
    tag(s, c) {
      const project = projectOf(s.project, c.orchestrator);
      return project ? [session(s, "project-path", "project", project)] : [];
    },
  },
];

/**
 * Every rule's tags for one session; a device only on a prompt a person sent (its who, as the rules rank it: a fact
 * before a guess, then by RULES' order, as tags.ts chooses).
 */
export function tagsOf(s: SessionRecord, c: RuleContext): Proposal[] {
  const kind = sessionKindOf(s, c);
  const paired = pairedOf(s, c);
  const all = RULES.flatMap((rule) => rule.tag(s, c, kind, paired));
  const rank = (p: Proposal) => Number(p.guess) * RULES.length + RULES.findIndex((r) => r.id === p.rule);
  const who = new Map<number, Proposal>();
  for (const p of all) if (p.family === "who" && (!who.has(p.targetId) || rank(p) < rank(who.get(p.targetId)!))) who.set(p.targetId, p);
  return all.filter((p) => p.family !== "device" || who.get(p.targetId)?.value === "human");
}
