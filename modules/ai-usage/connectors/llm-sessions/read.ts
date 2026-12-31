// Reads the captain's conversations with an LLM from Claude Code's session files, for the event index
// (../../server/events.ts): each session, each prompt he wrote, and each reply he was given, by when, which model, how
// long and where in the file, never their text (entries.ts says what is read of the files).
//
// It is Claude Code's ConversationSource, run by conversations.ts live in the archive's server and by hand as an
// import. Claude Code deletes a session file 30 days after it last changed, so the archive keeps its own copy of
// every session file it reads, byte for byte (sessionCopies.ts' mirror: llm/claude-code/<project folder>/<session
// id>.jsonl, only ever grown; to its last whole line, as it is read), and reads the copy: the session's file in the
// index is the copy, and a session whose file Claude Code has deleted is still read from it. Every session file is
// copied, whether the index keeps it or leaves it out.
//
// The source is Claude Code's store of sessions, ~/.claude/projects, which holds a folder per project, named by its
// path with every character but a letter or digit made "-" (/Users/me/Projects/firstmate is
// -Users-me-Projects-firstmate), and each Claude Code profile's (CLAUDE_PROFILES_DIR/<name>/projects, as the LLM
// warehouse finds them: an agent such as FirstMate runs in T3 under one), its copies under
// llm/claude-code/profiles/<name>/. Only the projects in the `projects` setting are read (ai-usage.llmSessions.projects
// in the archive's settings, unless said), and of each only the sessions at the top of its folder: what is in the folders
// beside them (a session's subagents, its tools' output) never is. A session is left out, and counted, when
//   - it ran headless (its entrypoint is sdk-cli, print mode, or sdk-ts or sdk-py, the Agent SDK): nobody saw it;
//     unless T3 runs it, or did (T3_CODE_STATE's record of its sessions, and the archive's saved one), which runs its threads through the Agent SDK;
//   - it ran in another folder than the project (two paths can make one folder name): a worker in its worktree;
//   - the captain wrote nothing in it;
//   - an orchestrator began it for a worker (FirstMate's launch brief among its first prompts: provenance.ts).
//
// A turn begins at a user entry that has an origin: a prompt (origin "human"), which is an event of its own, or a
// notice Claude Code passed on (a background task's, "task-notification"). The model's entries after it, until the
// next turn begins, are its reply: an event when they hold any text, from the first entry to the last, with the
// model that wrote most of them and how many tools they called. A prompt's model is its reply's. A prompt's text is
// passed through the warehouse's classifier (../../server/warehouse/markers.ts), and only its marker kept: a prompt that is a
// program's own shape (FirstMate's wake-ups and launch briefs, a Stop hook's feedback) is the program's, not the
// captain's, and so is the reply to it.
//
// Everything is keyed on Claude Code's own ids (the session's id, each prompt's entry id, each reply's first entry
// id), so importing again adds only what is new, and a session still going on is brought up to date. A file is
// read to its last whole line: one still being written is read to where it had got. An entry another session's file
// repeats (a continued session) is kept with the session that has it first.

import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { expandHome } from "life-archive/sdk/connector.ts";
import type { LlmTurnEvent } from "../../events.ts";
import { moduleSettings, pathSetting, Schema, type Settings } from "life-archive/sdk/server.ts";
import { type ConversationSource, conversationConnector, filesIn, type Folder, type ReadSession, type Tally } from "../../server/conversations.ts";
import { COMPUTER_NAME } from "../../server/folders.ts";
import { mirror, sizeOf } from "../../server/sessionCopies.ts";
import { t3Sessions } from "../../server/warehouse/context.ts";
import { type SavedRecords, savedRecords } from "../../server/warehouse/savedRecords.ts";
import { type Classify, classifierOf, markerOf } from "../../server/warehouse/markers.ts";
import { configuredProvenance } from "../../server/warehouse/provenance.ts";
import { claudeProfiles } from "../../server/warehouse/sources.ts";
import { charsOf, type Entry, isHeadless, joinReply, promptText, replyParts, startedBy, timeOf, wholeLines } from "./entries.ts";
import { manifest } from "./manifest.ts";

/** Claude Code's ConversationSource (conversations.ts): one folder per project, a session file each, copied byte for byte. */
export const claudeCode: ConversationSource<ProjectFolder> = {
  folders: (root, config) => {
    const projects = projectsOf(config);
    return claudeRoots(root, config).flatMap((home) =>
      projects.map((project) => ({ path: join(home.root, projectFolder(project)), project, copies: join(home.copies, projectFolder(project)) })),
    );
  },
  async conversations(folder, copiesDir, names) {
    const copies = join(copiesDir, folder.copies);
    // Every session file in Claude Code's folder, and every one the archive has a copy of, gone from there or not.
    const all = names?.filter(isSessionFile) ?? [...new Set([...await filesIn(folder.path, isSessionFile), ...await filesIn(copies, isSessionFile)])];
    const conversations = [];
    for (const name of all.sort()) {
      const source = join(folder.path, name);
      const copy = join(copies, name);
      if ((await sizeOf(source)) !== null) conversations.push({ source, copy });
      else if ((await sizeOf(copy)) !== null) conversations.push({ source: null, copy });
    }
    return conversations;
  },
  keep: ({ source, copy }, { thorough }) => mirror(source, copy, { wholeLines: true, thorough }),
  read: async (copy, content, folder, tally) => {
    const read = readSession(copy, content, folder.project, tally, configuredReading());
    return typeof read === "string" ? read : [read];
  },
};

export const llmSessions = conversationConnector(manifest, claudeCode);

/**
 * The Claude Code homes the connector reads, each with where its copies are kept under the origin's copies: the source
 * (~/.claude/projects), its copies at the top, and each Claude Code profile (the `profiles` setting, a folder of
 * profiles each <name>/projects, else CLAUDE_PROFILES_DIR, as the LLM warehouse finds them: ../../server/warehouse/sources.ts),
 * its copies under profiles/<name>.
 */
export function claudeRoots(source: string, config: Record<string, unknown>): Array<{ root: string; copies: string }> {
  const folder = typeof config.profiles === "string" && config.profiles !== "" ? resolve(homedir(), expandHome(config.profiles)) : (pathSetting("CLAUDE_PROFILES_DIR") ?? null);
  return [{ root: source, copies: "" }, ...claudeProfiles(folder).map((name) => ({ root: join(folder!, name, "projects"), copies: join("profiles", name) }))];
}

/** What readSession is told beyond the file. */
export interface ReadOptions {
  /** How a prompt's text is classified (../../server/warehouse/markers.ts): its marker, or null for words someone wrote. */
  classify?: Classify;
  /** Whether T3 runs the session (by its id): one run through the Agent SDK is then someone's, not headless. */
  runByT3?: (session: string) => boolean;
  /** Whether a session whose prompts carry these markers is an orchestrator's worker's (provenance.ts). */
  begunAsWorker?: (markers: ReadonlyArray<string | undefined>) => boolean;
}

// Each kept with the files it was read from: the server outlives a save (savedRecords.ts), which changes where they are.
let provenance: { from: string | null; reading: Pick<ReadOptions, "classify" | "begunAsWorker"> } | undefined;
let t3: { from: string; at: number; sessions: Set<string> } | undefined;
/** How long T3's sessions, once read, are taken as they were. */
const T3_FRESH_MS = 30_000;

/**
 * What this installation tells readSession, as the LLM warehouse is told it: the configured orchestrator's shapes, then
 * the tools' (classifierOf), its workers' sessions by their launch brief, and the sessions T3 runs or ran (T3_CODE_STATE
 * and its saved record, read again at most every 30 s, and only when a session asks).
 */
export function configuredReading(saved: SavedRecords = savedRecords()): ReadOptions {
  if (provenance?.from !== saved.firstmate) {
    const configured = configuredProvenance({ saved });
    provenance = { from: saved.firstmate, reading: { classify: classifierOf(configured), begunAsWorker: (markers) => configured?.begunAsWorker(markers) ?? false } };
  }
  const files = { live: pathSetting("T3_CODE_STATE") ?? null, saved: saved.t3 };
  const from = JSON.stringify(files);
  return {
    ...provenance.reading,
    runByT3: (session) => {
      if (t3?.from !== from || Date.now() - t3.at > T3_FRESH_MS) t3 = { from, at: Date.now(), sessions: t3Sessions(files) };
      return t3.sessions.has(session);
    },
  };
}

interface ProjectFolder extends Folder {
  /** The project's folder, absolute, whose sessions these are. */
  project: string;
  /** Where its copies are, under the origin's copies: the project's folder name, under its profile's for a profile's. */
  copies: string;
}

const isSessionFile = (name: string) => name.endsWith(".jsonl");

/** Claude Code's folder for a project's sessions: its path with every character but a letter or digit made "-". */
export function projectFolder(project: string): string {
  return project.replace(/[^A-Za-z0-9]/g, "-");
}


/** A reply being gathered: the turn's start, and the model's entries so far. */
interface Gathering {
  answers: string;
  /** The prompt that started it, if the captain's. */
  prompt?: LlmTurnEvent;
  first?: { id: string; line: number; offset: number; at: number };
  end: number;
  endAt: number;
  texts: string[];
  toolCalls: number;
  models: Map<string, number>;
}

/** One session file: its session and turns, or why it is left out (a tally's name). The LLM warehouse asks it which sessions are this connector's (../../server/warehouse/claude.ts). */
export function readSession(
  file: string,
  buffer: Buffer,
  project: string,
  tally: Tally,
  { classify = markerOf, runByT3 = () => false, begunAsWorker = () => false }: ReadOptions = {},
): ReadSession | string {
  const entries: Array<{ entry: Entry; line: number; offset: number; length: number }> = [];
  let notJson = 0;
  const lines = wholeLines(buffer);
  for (const place of lines) {
    try {
      const entry = JSON.parse(buffer.toString("utf8", place.offset, place.offset + place.length)) as unknown;
      if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) entries.push({ entry: entry as Entry, ...place });
      else notJson++;
    } catch {
      notJson++;
    }
  }
  tally("lines that are not a JSON entry, passed over", notJson);
  const last = lines.at(-1);
  const bytes = last ? last.offset + last.length + 1 : 0;

  const first = <T>(read: (entry: Entry) => T | undefined): T | undefined => {
    for (const { entry } of entries) {
      const value = read(entry);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  const text = (key: string) => (entry: Entry) => (typeof entry[key] === "string" && entry[key] !== "" ? (entry[key] as string) : undefined);
  const entrypoint = first(text("entrypoint"));
  if (entrypoint === undefined) return "sessions that do not say how they were run, left out";
  const id = basename(file, ".jsonl");
  if (isHeadless(entrypoint) && !runByT3(id)) return `sessions run headless (${entrypoint}), left out`;
  if (first(text("cwd")) !== project) return "sessions run in another folder, left out";

  const turns: LlmTurnEvent[] = [];
  const models = new Map<string, number>();
  let startedAt = Infinity;
  let endedAt = -Infinity;
  let noId = 0;
  let current: Gathering | null = null;
  /** Ends the turn being gathered: its reply is an event when it holds any text. */
  const flush = () => {
    if (current?.first && current.texts.length > 0) {
      const model = mostOf(current.models);
      turns.push({
        kind: "llm-turn", id: current.first.id, session: "", role: "reply", answers: current.answers,
        ...(current.prompt ? { replyTo: current.prompt.id } : {}),
        at: current.first.at, endAt: current.endAt, ...(model ? { model } : {}), chars: charsOf(joinReply(current.texts)),
        toolCalls: current.toolCalls, line: current.first.line, offset: current.first.offset, length: current.end - current.first.offset,
      });
      if (current.prompt && model) current.prompt.model = model;
    } else if (current) {
      tally("turns with no reply text");
    }
    current = null;
  };
  for (const { entry, line, offset, length } of entries) {
    const at = timeOf(entry);
    const id = typeof entry.uuid === "string" && entry.uuid !== "" ? entry.uuid : null;
    if (at !== null) {
      startedAt = Math.min(startedAt, at);
      endedAt = Math.max(endedAt, at);
    }
    const by = startedBy(entry);
    if (by !== null) {
      flush();
      if (id === null || at === null) {
        noId++;
        continue;
      }
      current = { answers: by, end: 0, endAt: at, texts: [], toolCalls: 0, models: new Map() };
      if (by === "human") {
        const { text, images } = promptText(entry);
        const marker = classify(text);
        current.prompt = { kind: "llm-turn", id, session: "", role: "prompt", at, chars: charsOf(text), images, line, offset, length, ...(marker ? { marker } : {}) };
        turns.push(current.prompt);
      }
      continue;
    }
    if (entry.type !== "assistant" || entry.isSidechain === true) continue;
    const parts = replyParts(entry);
    if (parts === null) {
      tally("Claude Code's own stand-in replies, left out");
      continue;
    }
    if (!current) {
      tally("replies before anything started a turn, left out");
      continue;
    }
    if (id === null || at === null) {
      noId++;
      continue;
    }
    current.first ??= { id, line, offset, at };
    current.end = offset + length;
    current.endAt = Math.max(current.endAt, at);
    current.texts.push(...parts.texts);
    current.toolCalls += parts.toolCalls;
    if (parts.model) {
      current.models.set(parts.model, (current.models.get(parts.model) ?? 0) + 1);
      models.set(parts.model, (models.get(parts.model) ?? 0) + 1);
    }
  }
  flush();
  tally("entries with no id or time, passed over", noId);
  if (!turns.some((t) => t.role === "prompt")) return "sessions with no prompt from the captain, left out";
  if (begunAsWorker(turns.filter((t) => t.role === "prompt").map((t) => t.marker))) return "sessions an orchestrator began for a worker (its launch brief), left out";

  const version = [...entries].reverse().map(({ entry }) => text("version")(entry)).find((v) => v !== undefined);
  const model = mostOf(models);
  return {
    event: {
      kind: "llm-session", id, entrypoint, project, file,
      ...(version ? { version } : {}), ...(model ? { model } : {}),
      startedAt, endedAt, bytes,
    },
    turns: turns.map((turn) => ({ ...turn, session: id })),
  };
}

/**
 * The AI usage module's own settings, settings.json's `ai-usage` (docs/settings.md's "A module's own settings"; the
 * module's README): the projects this connector reads unless its own settings name them (`llmSessions.projects`),
 * which were a section of the core's, `llmSessions`, from before the module (written there, it is refused, saying it
 * goes here: server/retiredSettings.ts), and each agent's own conversations (`ownConversations`). The schema is the whole section's, as
 * strict as the core's: a setting the module adds elsewhere joins it here.
 */
export const AiUsageSettingsSchema = Schema.Struct({
  llmSessions: Schema.optionalKey(Schema.Struct({ projects: Schema.optionalKey(Schema.Array(Schema.String)) })),
  // Each agent's own conversations, by the name its archive key is for (or LIFE_ARCHIVE_READER on the command line): the
  // folders its sessions run in, which ai_usage_transcripts_search searches unless asked for all (server/words/search.ts).
  ownConversations: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String))),
  // Which kind of work a folder's calls count to, Infinitary's and T3's own, when not where T3's settings put it, and
  // the first mate's in a turn that names no task (server/infinitaryWork.ts).
  infinitaryWork: Schema.optionalKey(
    Schema.Struct({ folders: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String))), firstMate: Schema.optionalKey(Schema.String) }),
  ),
  // The owner's other computers whose Infinitary sessions are copied here each night, each by its host name and as ssh
  // reaches it (server/nightlyComputers.ts). A name that begins with a dash would be an option of ssh's.
  computers: Schema.optionalKey(
    Schema.Array(Schema.Struct({ name: Schema.String.check(Schema.isPattern(COMPUTER_NAME)), ssh: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][^\s]*$/)) })),
  ),
});

/** The projects the archive's settings `from` (this process's unless given) name for this connector: `ai-usage.llmSessions.projects`, none unless said. */
export const settingsProjects = (from?: Settings): readonly string[] => moduleSettings("ai-usage", AiUsageSettingsSchema, from).llmSessions?.projects ?? [];

/** The projects to read, absolute, from the `projects` setting (a list of folders, ~ for home), else ai-usage.llmSessions.projects in the archive's settings. */
export function projectsOf(config: Record<string, unknown>): string[] {
  const named = config.projects ?? settingsProjects();
  if (!Array.isArray(named) || named.length === 0 || !named.every((p) => typeof p === "string" && p !== "")) {
    throw new Error("the projects setting must be a list of folders, such as [\"~/Projects/my-project\"]");
  }
  return named.map((path) => resolve(homedir(), expandHome(path)));
}

/** The key seen most often (the first of those seen as often), or undefined for none. */
function mostOf(counts: Map<string, number>): string | undefined {
  let best: string | undefined;
  for (const [key, n] of counts) if (best === undefined || n > counts.get(best)!) best = key;
  return best;
}
