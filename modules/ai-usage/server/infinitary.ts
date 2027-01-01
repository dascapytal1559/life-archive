// Where Infinitary (the agent orchestrator app, an Electron app; its source's docs/architecture.md, "Work substrate and
// persistence") keeps its conversations on this computer, for the transcripts' pass (transcripts.ts) and the LLM
// warehouse (warehouse/sources.ts), which only ever read them:
//
//   - its data folder (Electron's userData: ~/Library/Application Support/infinitary on a Mac, $XDG_CONFIG_HOME or
//     ~/.config's infinitary on Linux; INFINITARY_DATA names another, as the app lets its folder move): its database,
//     firstmate.db (the tasks, the cards and the captain's answers on them, the asks, the inbox, the decisions, and both
//     sides' words of each call with the first mate, its table call_words), and knowledge/knowledge.db; the
//     record of every model session, in the Pi session dialect, the first mate's in firstmate/sessions/
//     and each crewmate's in crewmates/<task>/sessions/ (a Claude-served one's record there, and the first mate's in firstmate/claude/, is instead the app's copy of the Claude client's transcript, <id>.jsonl beside
//     its <id>.served.jsonl; a closed task's compressed, compressedConversations.ts), the retired supervisor's in supervision/sessions/; the Antigravity program's own
//     conversations (its antigravity-cli/conversations/ and brain/, in firstmate/antigravity/ and each crewmate's
//     crewmates/<task>/antigravity/, never the sign-in token beside them); the pictures the captain attached to his
//     messages (attachments/); the whole text of a message cut short (overflow/); and the sound of each call, both voices
//     (calls/<call id>.wav, which the app deletes after 30 days). Never its accounts/, auth/,
//     secrets/, the doors' keys, its web sign-ins or its window's browser profile.
//   - each Claude account's own Claude Code folder, beside the terminal's ~/.claude: ~/.claude-infinitary-<account>/,
//     where the Claude client writes the session of the first mate and of every crewmate that account serves, as Claude
//     Code always does (projects/, history.jsonl, file-history/); an account run on the terminal's own login writes in
//     ~/.claude, which the claude-code source already takes.
//
// The words of a call are read out of the database into the archive's own record too, for looking back (words/calls.ts).

import { homedir } from "node:os";
import { join } from "node:path";
import { isTestingFolder, pathSetting } from "life-archive/sdk/server.ts";

/** Infinitary's data folder on this computer: INFINITARY_DATA when named, else where the released app keeps it. */
export function infinitaryData(home = homedir()): string {
  const named = pathSetting("INFINITARY_DATA");
  if (named) return named;
  if (process.platform === "darwin") return join(home, "Library", "Application Support", "infinitary");
  return join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "infinitary");
}

/**
 * The Infinitary data folder the server's watch reads for the archive's folder `folder`: none over a testing folder,
 * whose made-up data a real ledger and real asks would join unmarked (no import writes into one, server/dataHome.ts's
 * importRefused), else infinitaryData.
 */
export const watchedInfinitary = (folder: string): string | null => (isTestingFolder(folder) ? null : infinitaryData());

/** What the transcripts' pass takes of Infinitary's data folder (see the top), and which of it are SQLite stores. */
export const INFINITARY_TAKE = [
  "firstmate.db",
  "knowledge/knowledge.db",
  "firstmate/sessions",
  "firstmate/claude",
  "firstmate/antigravity/antigravity-cli/conversations",
  "firstmate/antigravity/antigravity-cli/brain",
  "crewmates/*/sessions",
  "crewmates/*/antigravity/antigravity-cli/conversations",
  "crewmates/*/antigravity/antigravity-cli/brain",
  "supervision/sessions",
  "attachments",
  "overflow",
  "calls",
];
export const INFINITARY_DATABASES = ["firstmate.db", "knowledge/knowledge.db"];

/**
 * What is taken of the data folder on another of the owner's computers (otherComputers.ts): the records of its
 * sessions and the sound of its calls. Its databases are not among them, as they lie changing on that computer; the
 * words of its calls are asked of it instead (words/calls.ts).
 */
export const INFINITARY_ELSEWHERE_TAKE = ["firstmate/sessions", "firstmate/claude", "crewmates/*/sessions", "calls"];

/** The folder `rel` (in the data folder) is in, when it is a file Infinitary staged for a session: crewmates/<task>/sessions/staged/<session>. */
export const stagedFolder = (rel: string): string | null => /^crewmates\/[^/]+\/sessions\/staged\/[^/]+(?=\/)/.exec(rel)?.[0] ?? null;

/** How each Claude account's own folder is named, in the home folder (Infinitary's OWN_FOLDER_PREFIX). */
export const INFINITARY_CLAUDE_PREFIX = ".claude-infinitary-";

/** What the transcripts' pass takes of each Claude account's folder, as of ~/.claude. */
export const INFINITARY_CLAUDE_TAKE = ["projects", "history.jsonl", "file-history"].map((part) => `${INFINITARY_CLAUDE_PREFIX}*/${part}`);

/**
 * Whether `rel` (in the data folder) is a session record the warehouse reads, in the Pi dialect: a .jsonl at the top of
 * firstmate/sessions/, supervision/sessions/ or a task's crewmates/<task>/sessions/, but a Claude-served one's sidecar.
 * (A Claude-served one's own copy there, told by its sidecar beside it, is in Claude Code's: warehouse/sources.ts.)
 */
export function isInfinitaryRecord(rel: string): boolean {
  const parts = rel.split("/");
  const name = parts.at(-1)!;
  if (!name.endsWith(".jsonl") || name.endsWith(SIDECAR)) return false;
  return (parts.length === 3 && (parts[0] === "firstmate" || parts[0] === "supervision") && parts[1] === "sessions") || (parts.length === 4 && parts[0] === "crewmates" && parts[2] === "sessions");
}

/** Whether `path`, a file's whole path, is where some data folder of Infinitary's, on any computer, keeps a session record. */
export const isInfinitaryRecordAt = (path: string): boolean => isInfinitaryRecord(path.split("/").slice(-4).join("/")) || isInfinitaryRecord(path.split("/").slice(-3).join("/"));

/** Whether the warehouse's walk of the data folder goes into the folder `rel`: only those on the way to a session record. */
export function holdsInfinitaryRecords(rel: string): boolean {
  const parts = rel.split("/");
  if (parts.length === 1) return parts[0] === "firstmate" || parts[0] === "supervision" || parts[0] === "crewmates";
  if (parts.length === 2) return parts[0] === "crewmates" || parts[1] === "sessions";
  return parts.length === 3 && parts[0] === "crewmates" && parts[2] === "sessions";
}

/** A Claude-served session's sidecar beside the app's copy of its transcript: <id>.served.jsonl. */
const SIDECAR = ".served.jsonl";

/** The sidecar a session record would have were it the copy of a Claude session. */
export const sidecarOf = (rel: string): string => `${rel.slice(0, -".jsonl".length)}${SIDECAR}`;
