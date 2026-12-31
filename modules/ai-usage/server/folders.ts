// The AI usage module's id, and where its files are in the archive's folder: all in modules/ai-usage/, its database
// (db.ts) and its folders:
//
//   llm/            the archive's own copies of the agents' conversations (sessionCopies.ts), each origin's in a
//                   folder of its own (llm/claude-code/, llm/grok-bot/), which the connectors write and the content
//                   path reads
//   transcripts/    every LLM transcript on this Mac, kept as its tool wrote it (transcripts.ts)
//   records/        what the tag rules read of T3 Code and FirstMate, saved before either deletes it (warehouse/savedRecords.ts)
//   staging/        what the passes hold while they run and the NAS backup leaves out (module.ts's `backup`): the
//                   warehouse's lock (llm-warehouse/), the transcripts' lock and database copies (transcripts/), and what is
//                   being brought from another computer (computers/)
//
// A session's file is named in the index (llm_session.file) by its copies folder's name, as it always was:
// llm/claude-code/<project folder>/<session>.jsonl, transcripts/<source>/<path>.zst. The name says which copy, not where
// its folder is: it is found in that folder of the module's. A file outside the archive's folder is named by its full
// path.

import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { moduleFolder } from "life-archive/sdk/server.ts";

/** The module's id, its folder's name. */
export const AI_USAGE = "ai-usage";

/** The copies of the agents' conversations, by their folder's name in the module's folder. */
export const LLM_FOLDER = "llm";

/** The transcripts, by their folder's name. */
export const TRANSCRIPTS_FOLDER = "transcripts";

/** The saved records of T3 Code and FirstMate, by their folder's name. */
export const RECORDS_FOLDER = "records";

/** The module's two folders a session's file may be in, by their names. */
const SESSION_FOLDERS: readonly string[] = [TRANSCRIPTS_FOLDER, LLM_FOLDER];

/** Another computer's name as it can be a folder's on any system (transcripts/<tool>@<computer>/): no path, and no @, which ends the tool's. */
export const COMPUTER_NAME = /^[A-Za-z0-9][A-Za-z0-9._ -]*$/;

/** What the passes hold while they run, in the module's folder, which the NAS backup leaves out. */
export const STAGING = "staging";

/** Where the copies of the agents' conversations are in the archive's folder `folder` (see the top). */
export const copiesFolder = (folder: string): string => join(moduleFolder(folder, AI_USAGE), LLM_FOLDER);

/** Where the transcripts are in the archive's folder `folder` (see the top). */
export const transcriptsFolder = (folder: string): string => join(moduleFolder(folder, AI_USAGE), TRANSCRIPTS_FOLDER);

/** Where the saved records are in the archive's folder `folder` (see the top). */
export const recordsFolder = (folder: string): string => join(moduleFolder(folder, AI_USAGE), RECORDS_FOLDER);

/** A pass's own folder of what it holds while it runs (its lock, its copies), in the module's staging/. */
export const stagingFolder = (folder: string, pass: string): string => join(moduleFolder(folder, AI_USAGE), STAGING, pass);

/** Where the transcripts' pass holds its lock and makes its database copies: the module's staging/transcripts/. */
export const transcriptsStaging = (folder: string): string => stagingFolder(folder, "transcripts");

/** `file`'s path below `root`, with /, or null when it is not below it. */
function below(root: string, file: string): string | null {
  const inside = relative(resolve(root), resolve(file));
  return inside && !inside.startsWith("..") && !isAbsolute(inside) ? inside.split(sep).join("/") : null;
}

/** How llm_session.file names a session's file (see the top): by its folder's old name when in one of the module's, else from the archive's folder, else its full path. */
export function storedSessionFile(file: string, dataDir: string | undefined): string {
  if (!dataDir) return file;
  for (const name of SESSION_FOLDERS) {
    const inside = below(join(moduleFolder(dataDir, AI_USAGE), name), file);
    if (inside !== null) return `${name}/${inside}`;
  }
  return below(dataDir, file) ?? file;
}

/** Where llm_session.file's file is, as storedSessionFile named it: in its folder as it is now. */
export function sessionFileAt(stored: string, dataDir: string): string {
  if (isAbsolute(stored)) return stored;
  const name = SESSION_FOLDERS.find((n) => stored.startsWith(`${n}/`));
  return name ? join(moduleFolder(dataDir, AI_USAGE), stored) : join(dataDir, stored);
}
