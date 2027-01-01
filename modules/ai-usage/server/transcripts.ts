// Every LLM transcript on this Mac, kept in the archive's folder as its tool wrote it (docs/data.md's "Every LLM transcript"):
// taken each night by the module's nightly work (nightly.ts, which the NAS backup's job runs before its snapshot, so the
// snapshot holds it), or by hand with npm run module -- ai-usage transcripts. Files only: no transcript is read, by anyone, in the
// normal course; they are content (privacy.ts), read only when the captain asks.
//
// Claude Code deletes a session 30 days after it last changed, and the life archive's own copies (sessionCopies.ts)
// are only of what it indexes; so each source in TRANSCRIPT_SOURCES (a tool's named folders and files, never its whole
// home, so its auth and secrets files beside them are never taken) is copied into transcripts/<source>/ (in the
// module's folder, or at the archive's root while an archive from before the module keeps it there: folders.ts), each
// file at its path there with .zst added: the file's bytes, compressed with zstd, which `zstd -dc` gives back exactly.
//
// A stored file only ever grows, and none is written over, renamed or deleted here (an earlier version of a database,
// and every version of a file its source lets leave once it has not changed for a month, leave this Mac only once the
// NAS has given them back whole: transcriptVersions.ts):
//   - A file new to the source is compressed whole, through a temporary file flushed to disk and renamed.
//   - A file its tool added to (Claude Code's sessions, the histories) is checked whole against the sha-256 of what is
//     stored, and what is new is compressed and appended to the stored file as a frame of its own: zstd reads a file
//     of frames as their bytes one after another.
//   - A file that no longer begins with what is stored (rewritten, shorter) is a new version beside it,
//     <path>.changed-1.zst (then -2, ...), the newest the highest; the earlier stays. So is a file added to whose
//     newest stored version has left for the NAS: there is nothing here to append to.
//   - A database that changed is a new version too, but stored as only the pages that differ from the version before,
//     <path>.changed-<n>.pages.zst, with a whole copy now and then for them to be laid over (databaseVersions.ts).
//   - A file its tool deleted (Codex rewriting a quiet rollout.jsonl as rollout.jsonl.zst, Claude Code's 30 days) stays,
//     marked gone in the index.
//   - A conversation of a closed task that Infinitary compressed (compressedConversations.ts) is the file it was, under
//     its plain name: read out of zstd only when its size or date is not what is recorded.
//   - The files Infinitary stages for each session, the same ones again and again, are none of these: a staged folder
//     is taken whole, each different content kept once, with a reference for the session (stagedFiles.ts).
// A file whose size and modification time are those recorded is not read again.
//
// The index, transcripts/index.sqlite (transcriptIndex.ts), records each file's size, modification time, sha-256, its
// versions and the bytes stored of its newest: it is what has been taken, saved as the pass goes and when it ends. A
// pass cut short leaves a stored file with a frame the index does not know at most, and the next pass cuts it back to
// what the index says before it appends. A SQLite store is taken as a consistent, checked copy (pageCopy, in the pass's
// staging folder, folders.ts's transcriptsStaging, which the snapshot leaves out), only when its file or its -wal
// changed. A source marked `once` (one that no longer changes) is not looked at again after a pass that took all of it.
//
// A pass leaves the disk at least MIN_FREE_BYTES: it refuses to start with less, and stops before a file that would
// take it under (what it took is saved, and the next pass carries on), as the first pass over a big source can.
//
// Written in Effect (docs/effect.md): a pass holds the .lock in its staging folder in its scope, each file is one step
// that runs to its end, and the index is saved however the pass ends, so a signal stops it between two files.

import { createHash, type Hash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { type FileHandle, lstat, mkdir, open, readdir, readFile, rename, rm, stat, statfs, truncate } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, matchesGlob, relative } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { constants, createZstdCompress } from "node:zlib";
import { Data, Effect } from "effect";
import { atomicWrite, CORE_FILE, holdLock, LOCALE, pathSetting, THIS_MACHINE } from "life-archive/sdk/server.ts";
import { conversationName, decompressTo, plainSizeOf, sameDate, standingFile } from "./compressedConversations.ts";
import { chainOf, dropCopy, keepPages, pageCopy, pagesFile, readVersion, versionFile } from "./databaseVersions.ts";
import { transcriptsFolder, transcriptsStaging } from "./folders.ts";
import { INFINITARY_CLAUDE_TAKE, INFINITARY_DATABASES, INFINITARY_TAKE, infinitaryData, stagedFolder } from "./infinitary.ts";
import { checkStaged, copiedFolders, copiedStamp, foldStaged, type StagedCheck, type StagedFound, takeStaged, unfoldStaged } from "./stagedFiles.ts";
import { type StagedSums, stampOf } from "./stagedIndex.ts";
import { storedBytes } from "./storedBytes.ts";
import { asJsonFiles, CAPTURE_STATUS, openForReading, openForWriting, type StoredFile, type TranscriptIndex } from "./transcriptIndex.ts";

export { versionFile } from "./databaseVersions.ts";
export { storedBytes, storedSession } from "./storedBytes.ts";
export { TRANSCRIPTS_FOLDER, transcriptsFolder, transcriptsStaging } from "./folders.ts";
/** How the last pass went: its file in the transcripts' folder of the archive's folder `dataDir`. */
export const captureStatusFile = (dataDir: string): string => join(transcriptsFolder(dataDir), CAPTURE_STATUS);
/** The room a pass leaves this Mac's disk at the least; it refuses to start with less. */
export const MIN_FREE_BYTES = 5e9;
/** zstd's level: about 200 MB/s here, and within 1% of its best on these files. */
const LEVEL = 9;

/**
 * A tool's transcripts: what it is, where its home is, and what is taken there, each a file or a folder (all of it)
 * relative to the home, a * in a segment matching any name (a profile's folder, say). A file named in `databases` is a
 * SQLite store, taken as a checked copy.
 */
export interface TranscriptSource {
  /** Its folder in transcripts/, and its name in the index. */
  name: string;
  about: string;
  root: string;
  take: string[];
  /** The files in `take` (by their path in the home) that are SQLite stores: taken as checked copies, not as they lie. */
  databases?: string[];
  /** Taken until a pass takes all of it, then never looked at again. */
  once?: boolean;
  /**
   * Files kept here that leave this Mac whole, every version, once their tool's file has not changed for `afterDays`
   * (transcriptVersions.ts): those under these paths in the source (a file or a folder), or all of them, never a
   * database's newest. What reads a stored copy here brings one that left back first (awayFiles.ts): the LLM warehouse,
   * the word index and the conversations' pages read a session so once its tool has deleted it (warehouse/sources.ts).
   */
  leaves?: { under?: string[]; afterDays: number };
  /** Laid out as Infinitary's data folder, whose closed tasks' conversations may stand compressed (compressedConversations.ts). */
  compresses?: boolean;
  /** The folder a file was staged in for a session, or null for any other file: such a folder is taken whole, its contents shared (stagedFiles.ts). */
  staged?: (rel: string) => string | null;
  /**
   * Another computer's source whose new and changed files were first brought here (nightlyComputers.ts): the folder they
   * lie in, each at its path in `root`, and every file that computer has, by which one is told gone (null when that
   * list is not whole, and none is).
   */
  brought?: { folder: string; has: ReadonlySet<string> | null };
}

const home = homedir();
const appSupport = join(home, "Library", "Application Support");
const profiles = pathSetting("CLAUDE_PROFILES_DIR") ?? null;
const t3State = pathSetting("T3_CODE_STATE") ?? null;

/**
 * Every tool's sessions, with the files beside them: a stored copy leaves for the NAS once unchanged for 30 days, and is
 * then on one disk of it alone, as the captain agreed on 30 December 2026 for the Mac's disk.
 */
const SESSIONS_LEAVE = { afterDays: 30 };

/** Claude Code's profiles, each a folder of `root`: on this computer CLAUDE_PROFILES_DIR's, on another its own (otherComputers.ts). */
export const claudeProfilesSource = (root: string): TranscriptSource => ({ name: "claude-profiles", about: "Claude Code's other profiles", root, take: ["*/projects", "*/history.jsonl", "*/file-history"], leaves: SESSIONS_LEAVE });

/** Every LLM transcript store this archive knows on a Mac. */
export const TRANSCRIPT_SOURCES: TranscriptSource[] = [
  // Every Claude Code session (the CLI, the desktop app's Code tab, every firstmate crew), its subagents and tools'
  // output, the prompt history and the rewind snapshots; never .claude.json, settings or credentials.
  { name: "claude-code", about: "Claude Code", root: join(home, ".claude"), take: ["projects", "history.jsonl", "file-history"], leaves: SESSIONS_LEAVE },
  // Claude Code's other profiles, each a folder of CLAUDE_PROFILES_DIR's, when it is named (.env.example).
  ...(profiles ? [claudeProfilesSource(profiles)] : []),
  // Codex's rollouts, as .jsonl and as the .jsonl.zst it later rewrites them to, and its prompt history; never auth.json.
  { name: "codex", about: "Codex", root: join(home, ".codex"), take: ["sessions", "archived_sessions", "history.jsonl"], leaves: SESSIONS_LEAVE },
  { name: "grok", about: "the Grok CLI", root: join(home, ".grok"), take: ["sessions"], leaves: SESSIONS_LEAVE },
  { name: "pi", about: "Pi", root: join(home, ".pi", "agent"), take: ["sessions"], leaves: SESSIONS_LEAVE },
  { name: "opencode", about: "OpenCode", root: join(home, ".local", "share", "opencode"), take: ["opencode.db"], databases: ["opencode.db"] },
  // T3 Code's own database, T3_CODE_STATE, when it is named.
  ...(t3State ? [{ name: "t3code", about: "T3 Code's own threads", root: dirname(t3State), take: [basename(t3State)], databases: [basename(t3State)] }] : []),
  // Infinitary's own record of every conversation (infinitary.ts): its database, each model session's record in its
  // data folder, the Antigravity program's conversations, the captain's attached pictures and messages cut short, and
  // the sound of each call with the first mate (its words stay on this Mac, in the database and words/calls.ts's
  // record); and the Claude Code folder of each Claude account it signs in, where the Claude client writes the first mate's and the
  // crewmates' sessions. Never its accounts, sign-ins or keys.
  { name: "infinitary", about: "Infinitary's own conversations and records", root: infinitaryData(), take: INFINITARY_TAKE, databases: INFINITARY_DATABASES, leaves: SESSIONS_LEAVE, compresses: true, staged: stagedFolder },
  { name: "claude-infinitary", about: "Claude Code's folders of Infinitary's Claude accounts", root: home, take: INFINITARY_CLAUDE_TAKE, leaves: SESSIONS_LEAVE },
  // OpenSuperWhisper's dictations: each recording's .wav (the app deletes one only when the captain does) and the
  // database that holds their transcripts; never its whisper-models/ (weights that can be downloaded again). A
  // recording's copy leaves for the NAS once it is 30 days old. The captain, 5 December 2026, on the Mac's disk: "rest
  // agreed".
  {
    name: "opensuperwhisper", about: "OpenSuperWhisper's recordings and their transcripts", root: join(appSupport, "ru.starmel.OpenSuperWhisper"),
    take: ["recordings", "recordings.sqlite"], databases: ["recordings.sqlite"], leaves: { under: ["recordings"], afterDays: 30 },
  },
  // Taken once: they no longer change.
  { name: "t3-usage-archive", about: "the retired machines' copies", root: join(home, ".t3-usage-archive"), take: ["*"], once: true, leaves: SESSIONS_LEAVE },
  { name: "cursor", about: "Cursor", root: join(appSupport, "Cursor", "User", "globalStorage"), take: ["state.vscdb"], databases: ["state.vscdb"], once: true },
  { name: "windsurf", about: "Windsurf", root: join(home, ".codeium", "windsurf"), take: ["cascade"], once: true, leaves: SESSIONS_LEAVE },
  { name: "claude-desktop", about: "the Claude desktop app's own sessions", root: join(appSupport, "Claude"), take: ["claude-code-sessions", "local-agent-mode-sessions"], once: true, leaves: SESSIONS_LEAVE },
];

/**
 * Names never taken, wherever they are in a source, file or folder: sign-ins and keys. The sources name only the
 * folders transcripts are in, so this is a second guard. .claude.json is Claude Code's account file, and an oauth-token
 * file is the Antigravity program's sign-in (beside its conversations in Infinitary's folders).
 */
export const SECRET_NAMES = [/^auth\.json/i, /credentials/i, /^\.claude\.json/i, /^secrets$/i, /^\.env(\..*)?$/i, /\.(pem|key|p12)$/i, /^id_(rsa|ed25519)/i, /keychain/i, /oauth-token/i];

export function isSecretName(name: string): boolean {
  return SECRET_NAMES.some((pattern) => pattern.test(name));
}

export type Outcome = "new" | "grown" | "replaced" | "same";

export interface SourceResult {
  name: string;
  root: string;
  /** Why it was not looked at: taken once already, its home is not on this Mac, or the pass was not over it (another computer's, say). */
  skipped?: "once" | "not there" | "not in this pass";
  /** What this pass did, file by file (would do, in a dry run). */
  new: number;
  grown: number;
  replaced: number;
  same: number;
  /** Files first found gone in this pass. */
  gone: number;
  /** Bytes read from the tool's files. */
  read: number;
  /** All it keeps: files, those since gone from their tool, their newest versions' bytes, and the bytes stored for every version on this Mac. */
  files: number;
  goneTotal: number;
  rawBytes: number;
  storedBytes: number;
  /** The stored versions that left for the NAS (transcriptVersions.ts), and their stored bytes: not in `storedBytes`. */
  awayVersions?: number;
  awayBytes?: number;
  /** Of a source with staged folders (stagedFiles.ts), counted in none of the above but `read`: what this pass did with them. */
  stagedDid?: {
    /** Folders that had a set they did not have before, and those that had it already. */
    new: number;
    same: number;
    gone: number;
    /** Contents first met. */
    contents: number;
    /** The files of earlier passes' own copies brought into the sets. */
    folded: number;
  };
  /** What is kept of them: how many sessions' and the files they give back, in so many contents. Their stored bytes are not in `storedBytes`. */
  staged?: StagedSums;
  /** Symbolic links left alone, and names left out by SECRET_NAMES (by their path in the source). */
  links: number;
  secrets: string[];
  /** What could not be read, each with why. */
  problems: string[];
}

export interface CaptureStatus {
  startedAt: string;
  /** When what its sources keep was last counted: the pass's end, or, of a night's, once that night's files had left (recountTranscripts). */
  finishedAt: string;
  /** In a recorded pass's, every source kept, those it was not over last. */
  sources: SourceResult[];
}

/** What stops a pass: no archive, too little room, another pass. */
export class TranscriptsError extends Data.TaggedError("TranscriptsError")<{ readonly message: string }> {}

export interface CaptureOptions {
  dataDir: string;
  /** TRANSCRIPT_SOURCES, named by the caller so a test never takes the real ones. */
  sources: TranscriptSource[];
  log?: (line: string) => void;
  now?: number;
  /** Look only: what a pass would take, by size and time; nothing read or written. */
  dryRun?: boolean;
  /** Leave the last pass's word as it is (captureStatusFile): what is taken by hand from one folder is no pass over the tools. */
  unrecorded?: boolean;
  minFreeBytes?: number;
  /** How much room the disk has now; the disk of `dataDir` by default. A test lets the disk fill. */
  freeBytes?: () => Promise<number>;
}

/** One pass over every source (see the top of this file); a source that cannot be read is said, and the rest are taken. */
export const captureTranscripts = ({ dataDir, sources, log = () => {}, now = Date.now(), dryRun = false, unrecorded = false, minFreeBytes = MIN_FREE_BYTES, freeBytes }: CaptureOptions): Effect.Effect<CaptureStatus, TranscriptsError> =>
  Effect.scoped(
    Effect.gen(function* () {
      if (!existsSync(join(dataDir, CORE_FILE))) return yield* new TranscriptsError({ message: `there is no archive in ${dataDir} (no ${CORE_FILE})` });
      const staging = transcriptsStaging(dataDir);
      yield* holdLock(staging, "transcripts' pass").pipe(Effect.mapError((error) => new TranscriptsError({ message: error.message })));
      const room: Room = {
        free:
          freeBytes ??
          (async () => {
            const stats = await statfs(dataDir);
            return stats.bavail * stats.bsize;
          }),
        minFreeBytes,
      };
      const free = yield* files(room.free);
      if (free < minFreeBytes) return yield* new TranscriptsError({ message: `this Mac has ${bytes(free)} free, under the ${bytes(minFreeBytes)} the transcripts' pass leaves it` });
      const index = yield* Effect.acquireRelease(files(async () => (dryRun ? openForReading(dataDir) : openForWriting(dataDir))), (opened) => Effect.sync(() => opened.close()));
      const results: SourceResult[] = [];
      for (const source of sources) {
        const result = yield* captureSource(source, { dataDir, staging, now, dryRun, room, index });
        log(sourceLine(result, dryRun));
        for (const problem of result.problems) log(`PROBLEM ${source.name}: ${problem}`);
        results.push(result);
      }
      const recorded = !dryRun && !unrecorded;
      const status: CaptureStatus = { startedAt: new Date(now).toISOString(), finishedAt: new Date().toISOString(), sources: recorded ? everySource(index, results) : results };
      if (recorded) yield* files(() => writeStatus(dataDir, status));
      return status;
    }),
  );

/**
 * The last pass's word with what every source keeps, and what of it left, counted again: for once a night's work has
 * brought other computers' files and let its own leave. Not after a night whose pass failed, or by hand after a leave
 * alone: `finishedAt` would then say a pass was made that was not.
 */
export const recountTranscripts = (dataDir: string): Effect.Effect<void, TranscriptsError> =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* holdLock(transcriptsStaging(dataDir), "transcripts' pass").pipe(Effect.mapError((error) => new TranscriptsError({ message: error.message })));
      const status = yield* files(() => readCaptureStatus(dataDir));
      if (!status) return;
      const index = yield* Effect.acquireRelease(files(async () => openForReading(dataDir)), (opened) => Effect.sync(() => opened.close()));
      const passed = status.sources.filter(({ skipped }) => skipped !== "not in this pass");
      yield* files(() => writeStatus(dataDir, { ...status, finishedAt: new Date().toISOString(), sources: everySource(index, passed) }));
    }),
  );

async function writeStatus(dataDir: string, status: CaptureStatus): Promise<void> {
  // Not there yet when no source had anything to take (a computer with none of the tools).
  await mkdir(transcriptsFolder(dataDir), { recursive: true });
  await atomicWrite(captureStatusFile(dataDir), `${JSON.stringify(status, null, 2)}\n`);
}

const nothingDone = (name: string, root: string): SourceResult => ({
  name, root, new: 0, grown: 0, replaced: 0, same: 0, gone: 0, read: 0, files: 0, goneTotal: 0, rawBytes: 0, storedBytes: 0, links: 0, secrets: [], problems: [],
});

/** What a source keeps now, and what of it left. */
function keptNow(index: TranscriptIndex, source: string): Pick<SourceResult, "files" | "goneTotal" | "rawBytes" | "storedBytes" | "awayVersions" | "awayBytes" | "staged"> {
  const staged = index.staged.sums(source);
  const { files: kept, gone, raw, stored, left, leftBytes } = index.sums(source);
  return { files: kept, goneTotal: gone, rawBytes: raw, storedBytes: stored - leftBytes, awayVersions: left, awayBytes: leftBytes, ...(staged.references > 0 ? { staged } : {}) };
}

/** What a pass did to the sources it was over, and then every other source the index has, each with what it keeps now. */
function everySource(index: TranscriptIndex, passed: readonly SourceResult[]): SourceResult[] {
  const others = index.sources().filter(({ name }) => !passed.some((one) => one.name === name));
  return [...passed, ...others.map(({ name, root }) => ({ ...nothingDone(name, root), skipped: "not in this pass" as const }))].map((one) => ({ ...one, ...keptNow(index, one.name) }));
}

const captureSource = (source: TranscriptSource, { dataDir, staging, now, dryRun, room, index }: { dataDir: string; staging: string; now: number; dryRun: boolean; room: Room; index: TranscriptIndex }): Effect.Effect<SourceResult, TranscriptsError> => {
  /**
   * Before a file that will be read: the room left must still be the pass's minimum after it (twice its size for a
   * database or a compressed conversation, which is copied before it is stored). The pass stops there with what it has
   * taken saved, and the next carries on: the first pass over a big source (OpenSuperWhisper's recordings, several GB) can fill a disk the start's check let in.
   */
  const ensureRoom = (src: TranscriptSource, file: FoundFile, entry: StoredFile | undefined) => {
    const { rel, size } = file;
    const database = isDatabase(src, rel);
    if (!database && asRecorded(file, entry)) return Effect.void;
    return files(() => leavesRoom(room, `${src.name}/${rel}`, size, database || file.compressed ? 2 : 1));
  };
  return Effect.gen(function* () {
    const storeDir = join(transcriptsFolder(dataDir), source.name);
    const result = nothingDone(source.name, source.root);
    const finish = () => Object.assign(result, keptNow(index, source.name));
    if (source.once && index.sources().find(({ name }) => name === source.name)?.takenOnceAt) return { ...finish(), skipped: "once" as const };
    const { brought } = source;
    const from = brought?.folder ?? source.root;
    if (!existsSync(from)) return { ...finish(), skipped: "not there" as const };

    const at = new Date(now).toISOString();
    let takenOnceAt: string | undefined;
    /** What changed and is not saved yet, by path. */
    const unsaved = new Map<string, StoredFile>();
    const entryOf = (rel: string) => unsaved.get(rel) ?? index.file(source.name, rel);
    const vanished = new Set<string>();
    const save = Effect.suspend(() => (unsaved.size === 0 && takenOnceAt === undefined ? Effect.void : files(async () => {
      index.save({ name: source.name, root: source.root, takenOnceAt }, unsaved);
      unsaved.clear();
    })));
    /** One file's step: runs to its end once begun, and its index entry is changed only once its bytes are stored. */
    const take = (file: FoundFile, { rel, path } = file) =>
      Effect.uninterruptible(
        Effect.tryPromise({
          try: async () => {
            const entry = entryOf(rel);
            if (dryRun) return dryOutcome(file, entry);
            const store = join(storeDir, rel);
            const copy = join(staging, `${source.name}-${rel.replaceAll("/", "-")}`);
            const appends = !index.away(source.name, rel, entry?.versions ?? 0);
            const taken = isDatabase(source, rel)
              ? await takeDatabase(path, store, entry, copy)
              : file.compressed ? await takeCompressed(file, store, entry, copy, { appends }) : await takeFile(path, store, entry, { appends });
            if (taken.problem) result.problems.push(`${rel}: ${taken.problem}`);
            if (taken.outcome !== "same" || entry?.goneAt || entry?.mtimeMs !== taken.entry.mtimeMs) unsaved.set(rel, taken.entry);
            return taken;
          },
          catch: (error) => error as Error,
        }),
      ).pipe(
        Effect.tap(({ outcome, read }) =>
          Effect.sync(() => {
            result[outcome]++;
            result.read += read;
          }),
        ),
        Effect.catch((error: Error) =>
          Effect.sync(() => {
            // Deleted between the walk and its step: gone, as if not found.
            if ((error as NodeJS.ErrnoException).code === "ENOENT" && !existsSync(path)) vanished.add(rel);
            else result.problems.push(`${rel}: ${(error as NodeJS.ErrnoException).code ?? error.message}`);
          }),
        ),
        Effect.andThen(() => (unsaved.size >= 100 ? save : Effect.void)),
      );

    /** The staged folders, after what earlier passes kept of them as copies is brought into the sets. */
    const takeFolders = (folders: ReadonlyMap<string, StagedFound[]>, unread: readonly string[]) =>
      Effect.gen(function* () {
        const did = { new: 0, same: 0, gone: 0, contents: 0, folded: 0 };
        result.stagedDid = did;
        const roomFor = (size: number) => leavesRoom(room, `${source.name}'s staged files`, size);
        const copied = yield* files(async () => copiedFolders(index, source.name, source.staged!));
        const stamps = new Map(dryRun ? copied.map((one) => [one.folder, copiedStamp(one)]) : []);
        if (dryRun) did.folded = copied.reduce((sum, { copies }) => sum + copies.size, 0);
        else {
          yield* files(async () => index.save({ name: source.name, root: source.root }, []));
          for (const step of foldStaged({ dataDir, index, source: source.name, folders: copied, room: roomFor })) {
            const folded = yield* Effect.uninterruptible(files(step));
            did.folded += folded.files;
            result.problems.push(...folded.problems);
          }
        }
        for (const [folder, found] of folders) {
          if (dryRun) {
            did[(index.staged.of(source.name, folder).at(-1)?.stamp ?? stamps.get(folder)) === stampOf(found) ? "same" : "new"]++;
            continue;
          }
          const whole = !unread.some((path) => path.startsWith(`${folder}/`));
          const taken = yield* Effect.uninterruptible(files(() => takeStaged({ dataDir, index, source: source.name, folder, found, whole, room: roomFor })));
          did[taken.outcome]++;
          did.contents += taken.contents;
          result.read += taken.read;
          result.problems.push(...taken.problems);
        }
        const last = new Map(index.staged.references(source.name).map((reference) => [reference.folder, reference]));
        for (const [folder, reference] of last) {
          if (reference.goneAt !== undefined || folders.has(folder) || unread.some((path) => path === folder || path.startsWith(`${folder}/`) || folder.startsWith(`${path}/`))) continue;
          did.gone++;
          if (!dryRun) yield* files(async () => index.staged.saveGone(reference, at));
        }
      });

    yield* Effect.gen(function* () {
      const found = yield* files(() => walk({ ...source, root: from }));
      result.links = found.links;
      result.secrets = found.secrets;
      result.problems.push(...found.problems);
      const folders = new Map<string, StagedFound[]>();
      for (const file of found.files) {
        const folder = source.staged?.(file.rel) ?? null;
        if (folder !== null) {
          const staged = { path: file.rel.slice(folder.length + 1), at: file.path, size: file.size, mtimeMs: file.mtimeMs };
          const others = folders.get(folder);
          if (others) others.push(staged);
          else folders.set(folder, [staged]);
          continue;
        }
        if (!dryRun) yield* ensureRoom(source, file, entryOf(file.rel));
        yield* take(file);
      }
      // Every file not found is gone, but under a folder that could not be read.
      const seen = brought ? brought.has : new Set(found.files.map((f) => f.rel).filter((rel) => !vanished.has(rel)));
      yield* save;
      // Before what is gone is looked for, as it takes the entries of earlier passes' copies out.
      if (source.staged) yield* takeFolders(folders, found.unread);
      for (const [rel, entry] of seen ? index.files(source.name, { there: true }) : []) {
        // Infinitary may have changed the form it stands in since the walk: the next pass takes it.
        if (seen!.has(rel) || (source.compresses && !brought && standingFile(join(from, rel)) !== null) || found.unread.some((folder) => rel === folder || rel.startsWith(`${folder}/`))) continue;
        result.gone++;
        if (!dryRun) unsaved.set(rel, { ...entry, goneAt: at });
      }
      if (source.once && !dryRun && result.problems.length === 0) {
        takenOnceAt = at;
      }
    }).pipe(Effect.ensuring(Effect.ignore(save)));
    // Said when the save above, however the pass ended, could not be made.
    yield* save;
    return finish();
  });
};

/** How much room this Mac's disk has now, and the least a pass leaves it. */
interface Room {
  free: () => Promise<number>;
  minFreeBytes: number;
}

/** Throws when a file of `size` bytes, written `times` over, would take the disk under what a pass leaves it. */
async function leavesRoom({ free, minFreeBytes }: Room, name: string, size: number, times = 1): Promise<void> {
  const has = await free();
  const needed = minFreeBytes + size * times;
  if (has < needed) throw new TranscriptsError({ message: `stopped at ${name}: this Mac has ${bytes(has)} free, under the ${bytes(needed)} (the ${bytes(minFreeBytes)} it leaves and the file's own ${bytes(size)}); what was taken is kept, and the next pass carries on` });
}

/** A file a source takes: its path in the source, where it is, and its size and time as the walk found them. */
interface FoundFile {
  rel: string;
  path: string;
  size: number;
  mtimeMs: number;
  /** A conversation Infinitary compressed: `path` is that file, `rel` and `size` the plain one's. */
  compressed?: boolean;
}

/** Whether a file, by its size and time, is still what was last taken of it. */
const asRecorded = ({ size, mtimeMs, compressed }: FoundFile, entry: StoredFile | undefined): boolean =>
  entry !== undefined && entry.size === size && (compressed ? sameDate(entry.mtimeMs, mtimeMs) : entry.mtimeMs === mtimeMs);

/** Whether a source takes this file as a checked copy of a SQLite store. */
const isDatabase = (source: TranscriptSource, rel: string): boolean => source.databases?.includes(rel) ?? false;

/** What a dry run says a file's step would do: by its size and time alone, a database's by its stamp. */
async function dryOutcome(file: FoundFile, entry: StoredFile | undefined): Promise<{ outcome: Outcome; read: number }> {
  if (!entry) return { outcome: "new", read: 0 };
  if (entry.stamp !== undefined) return { outcome: entry.stamp === (await databaseStamp(file.path)) ? "same" : "replaced", read: 0 };
  if (asRecorded(file, entry)) return { outcome: "same", read: 0 };
  return { outcome: file.size > entry.size ? "grown" : "replaced", read: 0 };
}

/** A database's file and -wal as size:mtime, which change with any write. */
async function databaseStamp(path: string): Promise<string> {
  const part = async (file: string) => {
    const info = await stat(file).catch(() => null);
    return info ? `${info.size}:${info.mtimeMs}` : "-";
  };
  return `${await part(path)}|${await part(`${path}-wal`)}`;
}

/** What one file's step did; `problem` is what was wrong with what was already kept, though the file itself was taken. */
interface Taken {
  outcome: Outcome;
  entry: StoredFile;
  read: number;
  problem?: string;
}

/** A SQLite store: a checked copy taken when its file or -wal changed since the last, then its changed pages kept, or all of it (databaseVersions.ts). */
async function takeDatabase(path: string, store: string, entry: StoredFile | undefined, copy: string): Promise<Taken> {
  const stamp = await databaseStamp(path);
  if (entry && entry.stamp === stamp) return { outcome: "same", entry: { ...entry, goneAt: undefined }, read: 0 };
  await dropCopy(copy);
  try {
    await pageCopy(path, copy);
    const kept = entry ? await keepPages(copy, store, entry.versions, entry.sha256) : { as: "whole" as const };
    if (entry && kept.as !== "whole") {
      const { size, mtimeMs } = await stat(copy);
      if (kept.as === "same") return { outcome: "same", entry: { ...entry, mtimeMs, stamp, goneAt: undefined }, read: size };
      const { sha256, stored } = kept;
      return { outcome: "replaced", entry: { size, mtimeMs, sha256, versions: entry.versions + 1, stored, earlier: entry.earlier + entry.stored, stamp }, read: size };
    }
    const taken = await takeFile(copy, store, entry, { anew: true });
    const damaged = kept.as === "whole" && "damaged" in kept ? kept.damaged : undefined;
    return {
      ...taken, entry: { ...taken.entry, stamp },
      ...(damaged ? { problem: `its stored version ${entry?.versions} cannot be read back (${damaged}), so tonight's copy was kept whole` } : {}),
    };
  } finally {
    await dropCopy(copy);
  }
}

/** A conversation Infinitary compressed, taken as the plain file it holds, written out at `copy` meanwhile. */
async function takeCompressed(file: FoundFile, store: string, entry: StoredFile | undefined, copy: string, { appends }: { appends: boolean }): Promise<Taken> {
  if (entry && asRecorded(file, entry)) return { outcome: "same", entry: { ...entry, goneAt: undefined }, read: 0 };
  try {
    await decompressTo(file.path, copy);
    const taken = await takeFile(copy, store, entry, { appends });
    return { ...taken, entry: { ...taken.entry, mtimeMs: file.mtimeMs } };
  } finally {
    await rm(copy, { force: true });
  }
}

/**
 * Brings what is kept of one file up to date with it (see the top of this file): `store` is where it is kept, without
 * .zst. Without `appends` (its newest stored version has left for the NAS) a file added to is kept whole as a new
 * version; `anew` keeps it whole as a new version whatever is stored.
 */
export async function takeFile(path: string, store: string, entry: StoredFile | undefined, { appends = true, anew = false } = {}): Promise<Taken> {
  const handle = await open(path, "r");
  try {
    const { size, mtimeMs } = await handle.stat();
    if (!anew && entry && entry.size === size && entry.mtimeMs === mtimeMs) return { outcome: "same", entry: { ...entry, goneAt: undefined }, read: 0 };
    if (!anew && entry && size >= entry.size) {
      const hash = createHash("sha256");
      await hashRange(handle, 0, entry.size, hash, path);
      const begins = hash.copy().digest("hex") === entry.sha256;
      if (begins && size === entry.size) return { outcome: "same", entry: { ...entry, mtimeMs, goneAt: undefined }, read: size };
      // Added to: the new bytes appended as a frame, after cutting back a frame a pass cut short left.
      if (begins && appends) {
        const newest = versionFile(store, entry.versions);
        const kept = (await stat(newest)).size;
        if (kept < entry.stored) throw new Error(`${newest} is shorter than its index says: something else changed it`);
        if (kept > entry.stored) await truncate(newest, entry.stored);
        await compressRange(handle, entry.size, size, hash, newest, "a", path);
        return { outcome: "grown", entry: { ...entry, size, mtimeMs, sha256: hash.digest("hex"), stored: (await stat(newest)).size, goneAt: undefined }, read: size };
      }
    }
    // New, or no longer what is kept: a version of its own, written whole.
    const versions = entry ? entry.versions + 1 : 1;
    const target = versionFile(store, versions);
    const partial = `${target}.partial`;
    await mkdir(dirname(target), { recursive: true });
    const hash = createHash("sha256");
    try {
      await compressRange(handle, 0, size, hash, partial, "w", path);
      // What a pass stopped before its index was saved left under this version's other name would hide this one.
      if (versions > 1) await rm(pagesFile(store, versions), { force: true });
      await rename(partial, target);
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
    const stored = (await stat(target)).size;
    return {
      outcome: entry ? "replaced" : "new",
      entry: { size, mtimeMs, sha256: hash.digest("hex"), versions, stored, earlier: entry ? entry.earlier + entry.stored : 0 },
      read: (!anew && entry && size >= entry.size ? entry.size : 0) + size,
    };
  } finally {
    await handle.close();
  }
}

/** The bytes from `start` to `end` of an open file, read in order. */
function rangeStream(handle: FileHandle, start: number, end: number): Readable {
  return start < end ? handle.createReadStream({ start, end: end - 1, autoClose: false }) : Readable.from([]);
}

async function hashRange(handle: FileHandle, start: number, end: number, hash: Hash, path: string): Promise<void> {
  let read = 0;
  for await (const chunk of rangeStream(handle, start, end)) {
    read += (chunk as Buffer).length;
    hash.update(chunk as Buffer);
  }
  if (read !== end - start) throw new Error(`${path} got shorter while it was read`);
}

/** The bytes from `start` to `end`, into `hash` and as one zstd frame (with its checksum) into `file`, flushed to disk. */
async function compressRange(handle: FileHandle, start: number, end: number, hash: Hash, file: string, flags: "a" | "w", path: string): Promise<void> {
  let read = 0;
  await pipeline(
    rangeStream(handle, start, end),
    async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        read += chunk.length;
        hash.update(chunk);
        yield chunk;
      }
    },
    createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: LEVEL, [constants.ZSTD_c_checksumFlag]: 1 } }),
    createWriteStream(file, { flags, flush: true }),
  );
  if (read !== end - start) throw new Error(`${path} got shorter while it was read`);
}

/** Every file a source takes, by its path in the source, and what was left: links, secrets' names, folders that could not be read. */
async function walk(source: TranscriptSource): Promise<{ files: FoundFile[]; links: number; secrets: string[]; problems: string[]; unread: string[] }> {
  const found = { files: [] as FoundFile[], links: 0, secrets: [] as string[], problems: [] as string[], unread: [] as string[] };
  const visit = async (rel: string): Promise<void> => {
    const path = join(source.root, rel);
    const name = rel.split("/").at(-1)!;
    if (isSecretName(name)) {
      found.secrets.push(rel);
      return;
    }
    let info;
    try {
      info = await lstat(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      found.problems.push(`${rel}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`);
      found.unread.push(rel);
      return;
    }
    if (info.isSymbolicLink()) found.links++;
    else if (info.isFile()) {
      const own = source.compresses ? conversationName(rel) : rel;
      if (own === rel) found.files.push({ rel, path, size: info.size, mtimeMs: info.mtimeMs });
      else if (own !== null && !existsSync(join(source.root, own))) {
        try {
          found.files.push({ rel: own, path, size: plainSizeOf(path), mtimeMs: info.mtimeMs, compressed: true });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
          found.problems.push(`${rel}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`);
          found.unread.push(own);
        }
      }
    } else if (info.isDirectory()) {
      let entries: string[];
      try {
        entries = await readdir(path);
      } catch (error) {
        found.problems.push(`${rel}/: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`);
        found.unread.push(rel);
        return;
      }
      for (const entry of entries.sort()) await visit(`${rel}/${entry}`);
    }
  };
  for (const rel of await expand(source.root, source.take, found)) await visit(rel);
  return found;
}

/** The take's patterns as paths in the source, each * segment matched against what is there. */
async function expand(root: string, take: string[], found: { problems: string[]; unread: string[] }): Promise<string[]> {
  const paths: string[] = [];
  for (const pattern of take) {
    let prefixes = [""];
    for (const segment of pattern.split("/")) {
      if (!/[*?[]/.test(segment)) {
        prefixes = prefixes.map((prefix) => (prefix ? `${prefix}/${segment}` : segment));
        continue;
      }
      const next: string[] = [];
      for (const prefix of prefixes) {
        let names: string[];
        try {
          names = await readdir(join(root, prefix));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT" || (error as NodeJS.ErrnoException).code === "ENOTDIR") continue;
          found.problems.push(`${prefix || "."}/: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`);
          found.unread.push(prefix);
          continue;
        }
        next.push(...names.filter((name) => matchesGlob(name, segment)).sort().map((name) => (prefix ? `${prefix}/${name}` : name)));
      }
      prefixes = next;
    }
    paths.push(...prefixes);
  }
  return [...new Set(paths)];
}

export interface CheckResult {
  /** Files whose newest version gives back the size and sha-256 recorded. */
  ok: number;
  /** Of them, those still at their tool as taken whose bytes are the same as its file's. */
  matchOriginal: number;
  /** Files whose newest version has left for the NAS (transcriptVersions.ts): read there, not here. */
  onNas: number;
  /** The staged files' contents and references (stagedFiles.ts), all of them, whatever the sources asked for; absent when none is kept. */
  staged?: Omit<StagedCheck, "bad">;
  /** What did not, by source and path, each with what was wrong. */
  bad: string[];
}

/**
 * Reads back every file a source keeps: each version decompressed, the newest checked against the size and sha-256
 * recorded, and against the tool's file itself when that is still as it was taken.
 */
export const checkTranscripts = ({ dataDir, sources, log = () => {} }: { dataDir: string; sources: TranscriptSource[]; log?: (line: string) => void }): Effect.Effect<CheckResult, TranscriptsError> =>
  Effect.scoped(Effect.gen(function* () {
    const index = yield* Effect.acquireRelease(files(async () => openForReading(dataDir)), (opened) => Effect.sync(() => opened.close()));
    const result: CheckResult = { ok: 0, matchOriginal: 0, onNas: 0, bad: [] };
    for (const source of sources) {
      const before = { ...result, bad: result.bad.length };
      for (const [rel, entry] of index.files(source.name)) {
        yield* files(async () => {
          const store = join(transcriptsFolder(dataDir), source.name, rel);
          try {
            // A version that has left for the NAS (transcriptVersions.ts) is read there, not here. A database's is read
            // as it streams (T3 Code's is 9 GB), and each last version of a chain reads every file of it.
            const database = entry.stamp !== undefined;
            for (let version = 1; version < entry.versions; version++) {
              if (index.away(source.name, rel, version)) continue;
              if (!database) storedBytes(versionFile(store, version));
              else if (chainOf(store, version + 1).wholeVersion === version + 1) await readVersion(store, version);
            }
            if (index.away(source.name, rel, entry.versions)) return void result.onNas++;
            const back = database ? await readVersion(store, entry.versions) : hashed(storedBytes(versionFile(store, entry.versions)));
            const { sha256 } = back;
            if (back.size !== entry.size || sha256 !== entry.sha256) return void result.bad.push(`${source.name}/${rel}: gives back ${back.size} bytes, not the ${entry.size} recorded, or other bytes`);
            result.ok++;
            const original = join(source.root, rel);
            if (!isDatabase(source, rel) && !entry.goneAt && (await stat(original).then((s) => s.size === entry.size && s.mtimeMs === entry.mtimeMs, () => false))) {
              if (createHash("sha256").update(await readFile(original)).digest("hex") === sha256) result.matchOriginal++;
              else result.bad.push(`${source.name}/${rel}: not the bytes of its tool's file, though its size and time are`);
            }
          } catch (error) {
            result.bad.push(`${source.name}/${rel}: ${(error as Error).message}`);
          }
        });
      }
      const onNas = result.onNas - before.onNas;
      log(`${source.name}: ${result.ok - before.ok} files read back whole, ${result.matchOriginal - before.matchOriginal} of them byte for byte their tool's file still${onNas ? `, ${onNas} more on the NAS alone` : ""}; ${result.bad.length - before.bad} wrong`);
    }
    const { bad: wrong, ...staged } = yield* files(() => checkStaged(dataDir, index, new Map(sources.map(({ name, root }) => [name, root]))));
    result.bad.push(...wrong);
    if (staged.contents + wrong.length > 0) {
      result.staged = staged;
      log(`staged files: ${count(staged.contents, "content")} read back whole, ${count(staged.references, "session reference")} followed to them, ${staged.matchOriginal} of them byte for byte their tool's folder still; ${wrong.length} wrong`);
    }
    for (const bad of result.bad) log(`WRONG ${bad}`);
    return result;
  }));

/** The way back to the code from before the staged files were kept once each (stagedFiles.ts's unfoldStaged), while no pass runs. */
export const stagedToCopies = (dataDir: string): Effect.Effect<{ folders: number; files: number }, TranscriptsError> =>
  Effect.scoped(Effect.gen(function* () {
    yield* holdLock(transcriptsStaging(dataDir), "transcripts' pass").pipe(Effect.mapError((error) => new TranscriptsError({ message: error.message })));
    const index = yield* Effect.acquireRelease(files(() => openForWriting(dataDir)), (opened) => Effect.sync(() => opened.close()));
    return yield* files(() => unfoldStaged(dataDir, index));
  }));

/**
 * The way back to the code from before the index was a database (transcriptIndex.ts's asJsonFiles), while no pass runs.
 * Those files have no place for the staged files' sets, which stagedToCopies must have written out first.
 */
export const recordsToJson = (dataDir: string): Effect.Effect<Array<{ source: string; files: number; left: number }>, TranscriptsError> =>
  Effect.scoped(
    holdLock(transcriptsStaging(dataDir), "transcripts' pass").pipe(
      Effect.mapError((error) => new TranscriptsError({ message: error.message })),
      Effect.andThen(files(() => asJsonFiles(dataDir))),
    ),
  );

const hashed = (data: Buffer) => ({ size: data.length, sha256: createHash("sha256").update(data).digest("hex") });

export async function readCaptureStatus(dataDir: string): Promise<CaptureStatus | null> {
  try {
    return JSON.parse(await readFile(captureStatusFile(dataDir), "utf8")) as CaptureStatus;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** A source's line in the log: what the pass did and what it keeps. */
export function sourceLine(r: SourceResult, dryRun = false): string {
  const keeps = `keeps ${count(r.files, "file")}${r.goneTotal ? ` (${r.goneTotal} since gone from ${shown(r.root)})` : ""}, ${bytes(r.rawBytes)} as written in ${bytes(r.storedBytes)}${onNas(r.awayVersions, r.awayBytes)}`;
  if (r.skipped === "once") return `${r.name}: taken once already, not looked at again; ${keeps}`;
  if (r.skipped === "not there") return `${r.name}: ${shown(r.root)} is not on ${THIS_MACHINE}${r.files ? `; ${keeps}` : ""}`;
  const did = dryRun
    ? `would take ${r.new} new, ${r.grown} grown, ${r.replaced} changed; ${r.gone} gone`
    : `${r.new} new, ${r.grown} grown, ${r.replaced} changed (a version beside), ${r.same} as they were, ${r.gone} gone since the last pass; read ${bytes(r.read)}`;
  const left = [r.links ? count(r.links, "link") : "", r.secrets.length ? `${count(r.secrets.length, "secrets file")} (${r.secrets.slice(0, 3).join(", ")}${r.secrets.length > 3 ? ", ..." : ""})` : ""].filter(Boolean);
  return `${r.name}: ${did}; ${keeps}${stagedWords(r, dryRun)}${left.length ? `; left out ${left.join(" and ")}` : ""}${r.problems.length ? `; ${count(r.problems.length, "problem")}` : ""}`;
}

/** What a source's line says of the files staged for sessions: nothing when it has none. */
function stagedWords({ stagedDid: did, staged: keeps }: SourceResult, dryRun: boolean): string {
  if (!did || (!keeps && did.new + did.folded === 0)) return "";
  const folded = did.folded ? `, ${count(did.folded, "earlier copy", "earlier copies")} ${dryRun ? "to fold" : "folded"}` : "";
  return `; staged files: ${count(did.new, "new session's set", "new sessions' sets")}${dryRun ? "" : `, ${count(did.contents, "new content")}`}, ${did.same} as they were, ${did.gone} gone${folded}${keeps ? `; keeps ${stagedKept(keeps)}` : ""}`;
}

const stagedKept = ({ files, sessions, contents, stored }: StagedSums): string => `${count(files, "file")} of ${count(sessions, "session")} as ${count(contents, "content")} in ${bytes(stored)}`;

/** The storage report's line on the transcripts: when the last pass was, what they hold, and what it could not read; two days without one is said. */
export function transcriptsLine(status: CaptureStatus | null, now: number): string {
  if (!status) return "LLM transcripts: none taken yet (npm run module -- ai-usage transcripts)";
  const hours = (now - Date.parse(status.finishedAt)) / 3_600_000;
  const age = hours < 1 ? "under an hour ago" : hours < 48 ? `${Math.round(hours)} hours ago` : `${Math.round(hours / 24)} days ago, overdue`;
  const sum = (key: "files" | "goneTotal" | "rawBytes" | "storedBytes" | "awayVersions" | "awayBytes") => status.sources.reduce((total, s) => total + (s[key] ?? 0), 0);
  const problems = status.sources.flatMap((s) => s.problems.map((p) => `${s.name}: ${p}`));
  return (
    `LLM transcripts: last taken ${status.finishedAt} (${age}), ${count(sum("files"), "file")} from ${status.sources.filter((s) => s.files > 0).length} tools ` +
    `(${sum("goneTotal")} since deleted by them), ${bytes(sum("rawBytes"))} as written in ${bytes(sum("storedBytes"))}${onNas(sum("awayVersions"), sum("awayBytes"))}` +
    status.sources.flatMap(({ name, staged }) => (staged ? [`; staged by ${name}: ${stagedKept(staged)}`] : [])).join("") +
    (problems.length ? `; ${count(problems.length, "file")} it could not read: ${problems.slice(0, 3).join("; ")}${problems.length > 3 ? "; ..." : ""}` : "")
  );
}

/** What has left this Mac for the NAS, said after what it keeps here: nothing when none has. */
function onNas(versions = 0, stored = 0): string {
  return versions > 0 ? ` on this Mac, and ${count(versions, "stored version")} (${bytes(stored)}) on the NAS` : "";
}

function count(n: number, noun: string, nouns = `${noun}s`): string {
  return `${n.toLocaleString(LOCALE)} ${n === 1 ? noun : nouns}`;
}

export function bytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} bytes`;
}

/** File work on this Mac, a failure a TranscriptsError saying what went wrong. */
const files = <A>(work: () => Promise<A>): Effect.Effect<A, TranscriptsError> =>
  Effect.tryPromise({ try: work, catch: (error) => new TranscriptsError({ message: (error as Error).message }) });

/** A path for the log, under ~ when it is in the home folder; another computer's, which begins with its name, as it is. */
export function shown(path: string): string {
  if (!isAbsolute(path)) return path;
  const rel = relative(home, path);
  return rel.startsWith("..") ? path : `~/${rel}`;
}
