// The contract between the archive's host and a connector: the envelope every connector shares, whatever its module.
//
// A connector reads one source (an export file, an app's own database, or a live service such as the bridge rig) in
// its own child process and writes one JSON event per line to stdout. It never opens the archive's databases, and
// never talks to another connector; the host checks every event and owns every write. Events carry no platform field:
// the manifest names where they come from, in its module's own word.
//
// Every connector is a module's (sdk/server.ts's ModuleConnectors), and writes events of two sorts. Its module's own
// kinds, which the module declares with their checks (its `kinds`) and its `apply` reads: the core reads nothing of
// one but its kind. And the envelope's, which any connector may write and the core checks itself: what it counted
// itself and how far it is (`tally`, `progress`), and in sync mode a batch's end, its connection and its answers
// (`checkpoint`, `state`, `send-result`). A module's kind may never be one of the envelope's.
//
// It runs in one of two modes:
//   history  reads the source once; the host applies everything it wrote in
//            one transaction when it exits cleanly.
//   sync     runs until stopped, writing batches: the events of a batch are
//            applied in one transaction when the connector ends it with a
//            `checkpoint`, whose cursor the host stores with it and hands back
//            (--cursor) when the connector next starts, so it resumes after
//            the last batch applied. A sync connector also says how its
//            connection is (`state`), and takes commands from the host on
//            stdin, one JSON object per line: each one of the commands it
//            answers (its `commands`, each with its check, which runs in the
//            connector's own process), with `request`, the host's id for it,
//            and each answered with a `send-result`. Only a module's own code
//            issues commands (friend map's send executor); a connector never
//            sends on its own.
//
// A connector runs in its own process, whose edge is runtime.ts. Sync is an
// Effect (docs/effect.md) that runs until the host stops the connector, when
// the edge interrupts it: work that must finish once begun (a batch and its
// checkpoint) it makes uninterruptible (`whole`). A history import is a
// promise, or an Effect for a connector written in Effect; the edge runs either.

import { Data, Effect } from "effect";

/**
 * What a connector is, for the host and the people reading its lists. A module's connectors' manifests may carry
 * fields of the module's own besides these (an interface of its own that extends this one: friend map's chat
 * connectors say what their source says of calls and how they treat end-to-end-encrypted chats), which the core passes
 * on untouched: it reads these alone.
 */
export interface ConnectorManifest {
  id: string;
  /** What it is, in a few words, for the Events page's Sources tab ("Telegram, live through the bridge rig"). */
  label: string;
  /**
   * Where its events come from, in its module's own word: a chat platform (`telegram`), a tool (`claude-code`), a
   * service (`polar`). Each import is kept with it, and a connector that keeps copies keeps them in a folder named by it.
   */
  platform: string;
  /** How often a sync connector looks while the server runs it (the Sources tab's "how often"); none for the rest. */
  cadence?: LiveCadence;
  /** What it reads: an export file, an app's own database, or a live service (see `companion`). */
  sourceKind: "export" | "app-db" | "live";
  capabilities: { history: boolean; sync: boolean; send: boolean };
  needs: Array<"export-file" | "full-disk-access" | "app-data-access" | "app-running" | "companion">;
  /** One line for people reading `npm run archive -- connectors`. */
  description: string;
  /** Where a history import (or sync) reads from when none is named, if the connector has a usual place. */
  defaultSource?: string;
  /**
   * A service that runs beside the archive and that this connector reads, such
   * as the bridge rig. The host starts sync only while `healthUrl` answers
   * (the connector's `healthUrl` setting can name another), and otherwise
   * waits quietly, looking again now and then.
   */
  companion?: { name: string; healthUrl: string };
  /**
   * How the captain gets a fresh source to import, for `npm run archive -- import-status`; every
   * history connector has one, and its section in its module's import runbook
   * (modules/<its module>/docs/import-runbook.md), headed by its id, has the steps. A live connector has none: there is nothing to fetch.
   */
  obtain?: ObtainStep;
  /**
   * Whether it keeps the archive's own copies of the files it reads (an LLM's session files, which their app deletes
   * after a while): the host then hands it a folder of its module's for them (sdk/server.ts's ModuleConnectors
   * `copies`, else modules/<id>/copies), its platform's under it, as `copiesDir`.
   */
  keepsCopies?: boolean;
}

/**
 * How often a sync connector looks: as files change (a watcher), as messages come (a stream it keeps open), or every
 * so many milliseconds, which the connector's settings may set in hours under `settingHours` (data/connectors/<id>.json).
 */
export type LiveCadence =
  | { as: "files-change" }
  | { as: "messages-come" }
  | { everyMs: number; settingHours?: string };

export interface ObtainStep {
  /**
   * Where a fresh copy comes from: an app's own database on this Mac, a local iPhone backup, or the
   * platform itself, which sends its own export when asked (after minutes, hours or days).
   */
  from: "mac" | "iphone-backup" | "platform";
  /**
   * The first thing to do, as an instruction in a few words. `{since}` stands for the last day its
   * imports reach ("the start" before the first), where the step can be limited to what came after it
   * (an export's date range, or the files newer than it): `request ... in JSON, from {since}`.
   */
  step: string;
}

/** A count the connector keeps itself, such as records it skipped and why. Names only, never content. */
export interface TallyEvent {
  kind: "tally";
  name: string;
  count: number;
}

export interface ProgressEvent {
  kind: "progress";
  done: number;
  total?: number;
  note?: string;
}

/** Sync mode only: ends a batch. The host applies the batch and stores `cursor` (any JSON) in one transaction. */
export interface CheckpointEvent {
  kind: "checkpoint";
  cursor: unknown;
}

export const CONNECTION_STATES = ["connecting", "connected", "logged-out", "bridge-offline", "error"] as const;
export type ConnectionState = (typeof CONNECTION_STATES)[number];

/** Sync mode only: how the connection to the platform is, written whenever it changes. */
export interface StateEvent {
  kind: "state";
  state: ConnectionState;
  /** A short reason, in words that never quote message content. */
  detail?: string;
}

/** Sync mode only: the answer to a command. */
export interface SendResultEvent {
  kind: "send-result";
  /** The command's `request`. */
  request: string;
  /** "unconfirmed": handed on, but the platform did not say in time whether it went. */
  status: "sent" | "failed" | "unconfirmed";
  /** The sent message's platform id, when known. */
  messageId?: string;
  error?: string;
}

/** What only a sync connector writes: handled by the host as it arrives, never handed to a module. */
export type SyncEvent = CheckpointEvent | StateEvent | SendResultEvent;

/** The envelope's events: what any connector may write, whatever its module's, and the core checks itself. */
export type EnvelopeEvent = TallyEvent | ProgressEvent | SyncEvent;

/**
 * An event of a kind a module declares for its own connectors (sdk/server.ts's ModuleConnectors `kinds`), as its
 * connector wrote it: a JSON object its module's check passed, of which the core reads its kind alone. The module
 * reads it as its own type, which its check holds it to.
 */
export interface OwnEvent {
  readonly kind: string;
}

/** What a connector of a module whose own kinds are `Own` writes: the envelope's events, and those. */
export type ConnectorEvent<Own extends OwnEvent = never> = EnvelopeEvent | Own;

/**
 * What the host hands a module's `apply` of an import or a batch (sdk/server.ts's ModuleConnectors): the events of its
 * own kinds `Own`, each checked, and of the envelope's its tallies alone: a `progress` the host takes as it comes
 * (host.ts, sync.ts), and a sync connector's own three it handles itself.
 */
export type HandedEvent<Own extends OwnEvent = never> = TallyEvent | Own;

export function isSyncEvent(event: EnvelopeEvent | OwnEvent): event is SyncEvent {
  return event.kind === "checkpoint" || event.kind === "state" || event.kind === "send-result";
}

/** Writes one event to the host, for a connector of a module whose own kinds are `Own`. */
export type Emit<Own extends OwnEvent = never> = (event: ConnectorEvent<Own>) => Promise<void>;

/**
 * What the host asks of a sync connector, one per line on its stdin: one of the commands the connector answers (its
 * `commands`), by its name, with `request`, the host's id for it, echoed in the command's `send-result`, and the
 * command's own fields (friend map's `send`: a chat and the text to send to it).
 */
export interface ConnectorCommand {
  command: string;
  request: string;
}

/**
 * The commands a sync connector answers, each by its name with its check: what is wrong with the command as the host
 * wrote it, in words naming the field and never quoting a value, or null, as a kind's check says it. Run in the
 * connector's own process (runtime.ts), where no module is loaded, so the connector carries them.
 */
export type CommandChecks<Command extends ConnectorCommand = ConnectorCommand> = { readonly [K in Command["command"]]: EventCheck };

/** What a connector's command handler answers; the runtime writes it as the command's `send-result`. */
export interface CommandOutcome {
  status: SendResultEvent["status"];
  messageId?: string;
  error?: string;
}

/** What a history import is given; `Own`, its module's own kinds of event, which it writes through `emit`. */
export interface HistoryOptions<Own extends OwnEvent = never> {
  /** What to read: an export file or app data folder, or several files that together are one export (the parts of a split download). */
  sources: string[];
  /** The connector's settings from data/connectors/<id>.json. */
  config: Record<string, unknown>;
  /** Where a connector copies media it downloads: its module's store (sdk/server.ts's `mediaFolder`), else data/platform-exports (see media.ts). An export's files are read where they lie (keepInPlace). */
  mediaDir: string;
  /** Its module's folder for copies, its platform's under it (host.ts), for a connector that keeps copies of its source's files (`keepsCopies`), and only for one. */
  copiesDir?: string;
  emit: Emit<Own>;
}

/** What a sync is given; `Command`, the commands the connector answers (its `commands`). */
export interface SyncOptions<Own extends OwnEvent = never, Command extends ConnectorCommand = never> extends HistoryOptions<Own> {
  /** The cursor of the last batch the host applied, or null on the first run. */
  cursor: unknown;
  /**
   * Sets what runs each command from the host, once its check has passed it. Its outcome, or the message of how it
   * failed, becomes the command's `send-result`; a command that arrives before there is a handler is refused.
   */
  onCommand(handler: (command: Command) => Effect.Effect<CommandOutcome, Error>): void;
}

/**
 * A connector does what its manifest's capabilities say: `history` for history, `sync` for sync and send. `Own` is its
 * module's own kinds of event, which it writes beside the envelope's; `Command`, the commands it answers in sync, each
 * checked by `commands` (none by default: every command is refused). Sync runs until it is interrupted (the host
 * stopping it; see the top of this file). What either fails with is a tagged error (ConnectorError, say), whose message
 * the host keeps as the connector's error.
 */
export interface Connector<Own extends OwnEvent = never, Command extends ConnectorCommand = never> {
  manifest: ConnectorManifest;
  commands?: CommandChecks<Command>;
  history?(options: HistoryOptions<Own>): Promise<void> | Effect.Effect<void, Error>;
  sync?(options: SyncOptions<Own, Command>): Effect.Effect<void, Error>;
}

/** Why a connector's run failed, in words for the host's log that never quote content. */
export class ConnectorError extends Data.TaggedError("ConnectorError")<{ readonly message: string }> {}

/** What went wrong, as a ConnectorError. */
export const connectorError = (cause: unknown): ConnectorError =>
  new ConnectorError({ message: cause instanceof Error ? cause.message : String(cause) });

/** A step of a connector's work that returns a promise, as an Effect that finishes once begun; its rejection is a ConnectorError. */
export const whole = <A>(work: () => Promise<A>): Effect.Effect<A, ConnectorError> =>
  Effect.uninterruptible(Effect.tryPromise({ try: work, catch: connectorError }));

/** What a check says of an event as its connector wrote it: what is wrong, naming fields and never quoting a value, or null. */
export type EventCheck = (event: Record<string, unknown>) => string | null;

/** The kinds of event a module declares for its own connectors, each with its check (sdk/server.ts's ModuleConnectors `kinds`). */
export type OwnKinds = Readonly<Record<string, EventCheck>>;

/**
 * The envelope's kinds, which every connector may write whatever it brings: what it counts itself and how far it is
 * (`tally`, `progress`), and a live one's batches, connection and answers (`checkpoint`, `state`, `send-result`).
 */
const ENVELOPE_KINDS = ["tally", "progress", "checkpoint", "state", "send-result"] as const satisfies ReadonlyArray<EnvelopeEvent["kind"]>;

/** Whether `kind` is the envelope's, which the core checks itself and no module may declare (server/modules/loader.ts). */
export const isEnvelopeKind = (kind: string): boolean => (ENVELOPE_KINDS as readonly string[]).includes(kind);

/**
 * Checks an event from a connector. Returns what is wrong in words that name
 * fields but never quote their values, since values can be message content.
 * An event of one of the envelope's kinds is checked by the core's check; one
 * of a kind the connector's own module declares (`own`, its ModuleConnectors
 * `kinds`; never another module's), by the module's; any other is refused.
 */
export function validateEvent(value: unknown): { event: EnvelopeEvent } | { error: string };
export function validateEvent(value: unknown, own: OwnKinds): { event: ConnectorEvent<OwnEvent> } | { error: string };
export function validateEvent(value: unknown, own: OwnKinds = {}): { event: ConnectorEvent<OwnEvent> } | { error: string } {
  if (!isObject(value)) return { error: "is not a JSON object" };
  const kind = value.kind;
  // The envelope's kinds first, so a module can never check one of them its own way; and only a table's own keys, so a
  // kind such as "constructor" names no check.
  const check = typeof kind !== "string" ? undefined : isEnvelopeKind(kind) ? CHECKS[kind as EnvelopeEvent["kind"]] : Object.hasOwn(own, kind) ? own[kind] : undefined;
  if (!check) return { error: "has an unknown kind" };
  let problem: string | null;
  try {
    problem = check(value);
  } catch {
    // A module's check that throws is its bug, said without its message, which could quote a value.
    return { error: `(${kind}) could not be checked: its module's check failed` };
  }
  return problem ? { error: `(${kind}) ${problem}` } : { event: value as unknown as ConnectorEvent<OwnEvent> };
}

const CHECKS: Record<EnvelopeEvent["kind"], EventCheck> = {
  tally: (e) => text(e, "name") ?? count(e, "count"),
  progress: (e) => count(e, "done") ?? optional(e, "total", count) ?? optional(e, "note", text),
  checkpoint: (e) => (e.cursor === undefined ? "cursor is missing" : null),
  state: (e) => oneOf(e, "state", CONNECTION_STATES) ?? optional(e, "detail", text),
  "send-result": (e) =>
    text(e, "request") ?? oneOf(e, "status", ["sent", "failed", "unconfirmed"]) ??
    optional(e, "messageId", text) ?? optional(e, "error", text),
};

/**
 * Checks a command from the host, as validateEvent checks events, never quoting its values: a JSON object naming one
 * of the commands the connector answers (`commands`, its own) with the host's `request`, then passed by that command's
 * check. Refused in the words of what is wrong; a command's own problem after its name (`(send) text must be ...`).
 */
export function validateCommand(value: unknown, commands: CommandChecks): { command: ConnectorCommand } | { error: string } {
  if (!isObject(value)) return { error: "is not a JSON object" };
  const name = value.command;
  // Only a table's own keys, as for a kind.
  const check = typeof name === "string" && Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!check) return { error: "has an unknown command" };
  let problem: string | null;
  try {
    problem = text(value, "request") ?? check(value);
  } catch {
    return { error: `(${name}) could not be checked: its connector's check failed` };
  }
  return problem ? { error: `(${name}) ${problem}` } : { command: value as unknown as ConnectorCommand };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A string; a non-empty one unless `empty`. The field checkers below each name the field and never quote its value. */
export function text(e: Record<string, unknown>, key: string, { empty = false } = {}): string | null {
  return typeof e[key] === "string" && (empty || e[key] !== "") ? null : `${key} must be ${empty ? "a" : "a non-empty"} string`;
}

/** True or false. */
export function bool(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "boolean" ? null : `${key} must be true or false`;
}

/** An instant, in whole milliseconds since the epoch. */
export function time(e: Record<string, unknown>, key: string): string | null {
  return Number.isSafeInteger(e[key]) ? null : `${key} must be milliseconds since the epoch`;
}

/** A local day, YYYY-MM-DD. */
export function day(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e[key]) ? null : `${key} must be a day, YYYY-MM-DD`;
}

/** A whole number, 0 or more. */
export function count(e: Record<string, unknown>, key: string): string | null {
  return Number.isSafeInteger(e[key]) && (e[key] as number) >= 0 ? null : `${key} must be a whole number`;
}

/** One of the words `allowed`. */
export function oneOf(e: Record<string, unknown>, key: string, allowed: readonly string[]): string | null {
  return allowed.includes(e[key] as string) ? null : `${key} must be one of ${allowed.join(", ")}`;
}

/** `check`, of a field that may be left out. */
export function optional(e: Record<string, unknown>, key: string, check: (e: Record<string, unknown>, key: string) => string | null) {
  return e[key] === undefined ? null : check(e, key);
}

/** An absolute path. */
export function absolute(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "string" && (e[key] as string).startsWith("/") ? null : `${key} must be an absolute path`;
}

/** Two numbers already checked (two times, say), the first not after the second. */
export function ordered(e: Record<string, unknown>, from: string, to: string): string | null {
  return (e[from] as number) <= (e[to] as number) ? null : `${from} must not be after ${to}`;
}

/** An event that points at content, never carries it: one with a text, or a raw record that could hold one, is refused. */
export function contentFree(e: Record<string, unknown>): string | null {
  return "text" in e || "raw" in e ? "must carry no text or raw record, only where the content is" : null;
}
