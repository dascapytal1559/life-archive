// What Infinitary's work on the owner's other computers leaves only there, copied here each night over ssh, one way, so
// it is kept before Claude Code deletes it 30 days after it last changed (nightly.ts; by hand, `npm run module --
// ai-usage transcripts`). The settings name the computers (`ai-usage.computers`: each one's host name, and as ssh
// reaches it). Nothing is written there.
//
// Taken of each, into the transcripts as import --from does (otherComputers.ts: transcripts/<tool>@<computer>/):
//   claude-infinitary   each of its Infinitary Claude accounts' Claude Code folders: sessions, subagents' files, tools'
//                       output, the prompt history and the rewind snapshots
//   infinitary          its Infinitary data folder's records of sessions and the sound of its calls, where the first
//                       mate runs there; and the words of those calls, asked of its database (words/calls.ts)
//
// Infinitary on this computer already keeps a copy of most main sessions run there, and an Infinitary that moved there
// took its whole history with it, so a file is left where it is while the archive has as much of it from another
// source: a session by its id, wherever it lies, any other file by its path. One of which the archive has less is
// taken, and from then on kept up to date whatever the others hold: the warehouse reads the client's own file
// before Infinitary's copy (warehouse/sources.ts), so a stale one would hide the whole one.
//
// A pass lists the files, compares sizes and times with what is kept, and brings the new and changed ones as tar bundles
// of BUNDLE_BYTES into the module's staging, each filed (captureTranscripts) and dropped before the next. A bundle cut
// short is filed as nothing, so what was filed before it stays and the next pass goes on from there. A computer that
// does not answer fails its part alone, and marks nothing gone.
//
// A conversation of a closed task that Infinitary compressed there (compressedConversations.ts) is told by its plain
// name and size, which its first bytes say, so one the archive has is not brought again in the other form.
//
// It ends when the archive itself runs on that computer, or that computer sends its own: take it out of the settings then.
// What was kept stays, and is counted once with that computer's own files.

import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { Data, Effect } from "effect";
import { holdLock, moduleSettings, run, type RunFailed, spawnScoped } from "life-archive/sdk/server.ts";
import { AiUsageSettingsSchema } from "../connectors/llm-sessions/read.ts";
import { conversationName, plainSize, SIZE_BYTES } from "./compressedConversations.ts";
import { stagingFolder } from "./folders.ts";
import { stagedFolder } from "./infinitary.ts";
import { otherComputer } from "./otherComputers.ts";
import { type StoredFile, withTranscriptIndex } from "./transcriptIndex.ts";
import { bytes, captureTranscripts, isSecretName, type TranscriptsError } from "./transcripts.ts";
import { CALL_WORDS, type CallWordsRow, callsLine, HAS_CALL_WORDS, keepCalls } from "./words/calls.ts";

/** A computer the settings name: its host name, which its sessions are kept and counted under, and as ssh reaches it. */
export interface NamedComputer {
  readonly name: string;
  readonly ssh: string;
}

export const namedComputers = (): readonly NamedComputer[] => moduleSettings("ai-usage", AiUsageSettingsSchema).computers ?? [];

/** What stops one computer's part of a pass. */
export class ComputerError extends Data.TaggedError("ComputerError")<{ readonly message: string }> {}

export interface ComputerPass {
  dataDir: string;
  computer: NamedComputer;
  log: (line: string) => void;
  /** Look only: the files are listed there, and nothing is brought or written. */
  dryRun?: boolean;
  /** The ssh program; a test's stands in for the other computer. */
  ssh?: string;
  bundleBytes?: number;
  /** The room the transcripts' pass leaves the disk (transcripts.ts). */
  minFreeBytes?: number;
}

/** The most one bundle holds, and so what a cut-off pass brings again; a file bigger than it is a bundle of its own. */
const BUNDLE_BYTES = 500e6;

/** Asks for no password, and gives up on a connection gone quiet for a minute. */
const SSH_OPTIONS = ["-C", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4"];

/** The sources taken, in order: the client's own files first, as Infinitary's copy of one is then not needed. Each with the shell that goes to its root, and ends where there is none. */
const TAKEN = [
  { tool: "claude-infinitary", enter: 'cd "$HOME" || exit 1' },
  { tool: "infinitary", enter: 'if [ "$(uname)" = Darwin ]; then d="$HOME/Library/Application Support/infinitary"; else d="${XDG_CONFIG_HOME:-$HOME/.config}/infinitary"; fi; [ -d "$d" ] || exit 0; cd "$d" || exit 1' },
] as const;

/** The archive's own sources that may hold the same files. */
const KEPT_HERE = ["infinitary", "claude-infinitary", "claude-code"];

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** What ssh is given to run `script` there in sh, whatever the login shell is. */
const remote = (computer: NamedComputer, script: string) => [...SSH_OPTIONS, computer.ssh, `sh -c ${quote(script)}`];

interface FoundThere {
  rel: string;
  /** Where it stands: `rel`, or the compressed file in its place. */
  path: string;
  /** The plain file's, whichever stands. */
  size: number;
  /** Whole seconds, as every system's stat and tar give at the least. */
  mtime: number;
}

/** What a computer has of a source: where its root is there, its files, and whether every folder could be read. */
interface Listing {
  root: string;
  files: FoundThere[];
  whole: boolean;
}

const UNREAD = "unread";
const STARTS = "starts";

/**
 * The shell that lists a source's files there: its root, then `<size> <seconds> <path>` a line, and UNREAD for a folder
 * not read whole; then, after STARTS, the first bytes of each compressed conversation as hex, all read by a few heads,
 * as a program for each of the thousands takes minutes. /dev/null is there because head names its files only when they
 * are several.
 */
const listScript = (enter: string, take: readonly string[]) => `${enter}; pwd
for p in ${take.join(" ")}; do
  [ -e "$p" ] || continue
  if [ "$(uname)" = Darwin ]; then find "$p" -type f -exec stat -f '%z %m %N' {} +; else find "$p" -type f -printf '%s %T@ %p\\n'; fi 2>/dev/null || echo ${UNREAD}
done
echo ${STARTS}
[ ! -d crewmates ] || find crewmates/*/sessions -type f -name '*.jsonl.zst' -exec head -c ${SIZE_BYTES} /dev/null {} + 2>/dev/null | od -An -v -tx1`;

/** The size of the plain file each compressed conversation there holds, by its path, from what head printed of them. */
function plainSizes(hex: string): Map<string, number | null> {
  const printed = Buffer.from(hex.replace(/\s+/g, ""), "hex");
  // A character a byte, so a place in the text is one in the bytes.
  const text = printed.toString("latin1");
  const sizes = new Map<string, number | null>();
  const name = /\n?==> ([^\n]+) <==\n/y;
  for (let found = name.exec(text); found; found = name.exec(text)) {
    if (found[1] === "/dev/null") continue;
    const start = printed.subarray(name.lastIndex, name.lastIndex + SIZE_BYTES);
    sizes.set(Buffer.from(found[1]!, "latin1").toString(), plainSize(start));
    name.lastIndex += SIZE_BYTES;
  }
  return sizes;
}

function readListing(stdout: string): Listing | null {
  const [listed, starts = ""] = stdout.split(`\n${STARTS}\n`);
  const [root, ...lines] = listed!.split("\n");
  if (!root) return null;
  const sizes = plainSizes(starts);
  const listing: Listing = { root, files: [], whole: true };
  const standing = new Set<string>();
  for (const line of lines) {
    const [, size, mtime, path] = /^(\d+) (\d+)(?:\.\d+)? (.+)$/.exec(line) ?? [];
    // UNREAD, or a name with a line's end in it, which no tool here writes.
    if (path === undefined) listing.whole = false;
    else if (!path.split("/").some(isSecretName)) {
      const rel = conversationName(path);
      if (rel === null) continue;
      standing.add(path);
      const plain = rel === path ? Number(size) : sizes.get(path);
      // Written back as it was listed, or no file Infinitary wrote.
      if (plain == null) listing.whole = false;
      else listing.files.push({ rel, path, size: plain, mtime: Number(mtime) });
    }
  }
  listing.files = listing.files.filter(({ rel, path }) => rel === path || !standing.has(rel));
  return listing;
}

/** What a file is told by across sources: a main session (or its sidecar) by its name, which holds its id, any other by its path. */
const sameAs = (rel: string): string => /(?:^|\/)(?:projects\/[^/]+|sessions|claude)\/([^/]+\.jsonl)$/.exec(rel)?.[1] ?? rel;

/** The most the archive holds of each of `files` in the sources `names`, by what tells it (sameAs). */
function heldIn(dataDir: string, names: readonly string[], files: readonly FoundThere[]): Map<string, number> {
  const asked = new Set(files.map(({ rel }) => sameAs(rel)));
  const held = new Map<string, number>();
  withTranscriptIndex(dataDir, (index) => {
    for (const name of names) {
      for (const [rel, { size }] of index.files(name)) {
        const same = sameAs(rel);
        if (asked.has(same)) held.set(same, Math.max(size, held.get(same) ?? 0));
      }
      for (const { rel } of files) {
        const folder = stagedFolder(rel);
        const size = folder === null ? undefined : index.staged.sizeIn(name, folder, rel.slice(folder.length + 1));
        if (size !== undefined) held.set(rel, Math.max(size, held.get(rel) ?? 0));
      }
    }
  });
  return held;
}

/** What the source `name` keeps of each of `files`, by path. */
const ownOf = (dataDir: string, name: string, files: readonly FoundThere[]): Map<string, StoredFile> =>
  withTranscriptIndex(dataDir, (index) => new Map(files.flatMap(({ rel }) => {
    const entry = index.file(name, rel);
    return entry ? [[rel, entry] as const] : [];
  })));

/** The files to bring: those of the source's own that changed, and those the archive has less of, or nothing. */
function toBring(files: readonly FoundThere[], own: ReadonlyMap<string, StoredFile>, held: ReadonlyMap<string, number>): FoundThere[] {
  return files.filter(({ rel, path, size, mtime }) => {
    const entry = own.get(rel);
    // A compressed file's date was rounded to a millisecond, which may be the next second's.
    const late = entry ? Math.abs(Math.floor(entry.mtimeMs / 1000) - mtime) : 0;
    return entry ? entry.size !== size || late > (rel === path ? 0 : 1) : size > (held.get(sameAs(rel)) ?? -1);
  });
}

/** `files` in bundles of at most `most` bytes; one empty bundle for none, which only marks what is gone. */
function bundles(files: readonly FoundThere[], most: number): FoundThere[][] {
  const all: FoundThere[][] = [[]];
  let size = 0;
  for (const file of files) {
    if (all.at(-1)!.length > 0 && size + file.size > most) {
      all.push([]);
      size = 0;
    }
    all.at(-1)!.push(file);
    size += file.size;
  }
  return all;
}

const sum = (files: readonly FoundThere[]) => files.reduce((total, { size }) => total + size, 0);
const work = <A>(does: () => Promise<A>): Effect.Effect<A, ComputerError> => Effect.tryPromise({ try: does, catch: (error) => new ComputerError({ message: (error as Error).message }) });
const said = (error: RunFailed | TranscriptsError | Error) => new ComputerError({ message: error.message });

/** Brings `files` from `root` there into the folder `into` here, each at its path; the ones that did not come. */
const bring = ({ computer, ssh = "ssh" }: ComputerPass, root: string, files: readonly FoundThere[], into: string): Effect.Effect<FoundThere[], ComputerError> =>
  Effect.gen(function* () {
    const bundle = `${into}.tar`;
    yield* Effect.scoped(
      Effect.gen(function* () {
        // COPYFILE_DISABLE: a Mac's tar would add a file of its own (._name) for each with extended attributes.
        const { child, exited } = yield* spawnScoped(() => spawn(ssh, remote(computer, `cd ${quote(root)} && COPYFILE_DISABLE=1 tar -cf - --null -T -`), { stdio: ["pipe", "pipe", "pipe"] }));
        let stderr = "";
        child.stderr.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)));
        let failed: Error | null = null;
        child.on("error", (error) => (failed ??= error));
        // An ssh that ends before it has read the names breaks the pipe: how it ended says why.
        child.stdin.on("error", () => {});
        child.stdin.end(files.map(({ path }) => `${path}\0`).join(""));
        yield* work(() => pipeline(child.stdout, createWriteStream(bundle)));
        const { code } = yield* exited;
        // tar answers 1 or 2 when it could not read a file, or one changed as it was read: the bundle is whole without
        // it. Anything else (ssh's own 255, a signal) is a bundle cut short.
        if (failed || code === null || code > 2) return yield* new ComputerError({ message: `the copy was cut off: ${(failed as Error | null)?.message ?? (stderr.trim() || `ssh ended with ${code}`)}` });
      }),
    );
    yield* work(() => mkdir(into, { recursive: true }));
    yield* run("tar", ["-xf", bundle, "-C", into]).pipe(Effect.mapError(said));
    yield* work(() => rm(bundle));
    return files.filter(({ path }) => !existsSync(join(into, path)));
  });

/** The words of the calls kept by the computer's Infinitary; null when it has none there, or keeps none. */
const callWordsThere = ({ computer, ssh = "ssh" }: ComputerPass): Effect.Effect<{ data: string; rows: CallWordsRow[] } | null, ComputerError> =>
  Effect.gen(function* () {
    const script = `${TAKEN[1].enter}; [ -f firstmate.db ] || exit 0
n=$(sqlite3 -readonly firstmate.db "${HAS_CALL_WORDS}") || exit 1
[ "$n" = 1 ] || exit 0
pwd; sqlite3 -readonly -json firstmate.db "${CALL_WORDS}"`;
    const { stdout } = yield* run(ssh, remote(computer, script)).pipe(Effect.mapError(said));
    const end = stdout.indexOf("\n");
    if (end < 0) return null;
    // sqlite3 writes nothing at all for no rows.
    return yield* work(async () => ({ data: stdout.slice(0, end), rows: JSON.parse(stdout.slice(end + 1).trim() || "[]") as CallWordsRow[] }));
  });

/** One computer's part of the night's pass (see the top of this file); how much of it could not be read, each said in a PROBLEM line. */
export const takeFromComputer = (pass: ComputerPass): Effect.Effect<number, ComputerError> =>
  Effect.scoped(
    Effect.gen(function* () {
      const { dataDir, computer, log, dryRun = false, ssh = "ssh", bundleBytes = BUNDLE_BYTES, minFreeBytes } = pass;
      const staging = stagingFolder(dataDir, "computers");
      if (!dryRun) yield* holdLock(staging, "pass over the other computers").pipe(Effect.mapError(said));
      const into = join(staging, "brought");
      let problems = 0;
      const problem = (count: number, what: string) => {
        if (count > 0) log(`PROBLEM ${what}`);
        problems += count;
      };
      const clear = work(async () => {
        await rm(into, { recursive: true, force: true });
        await rm(`${into}.tar`, { force: true });
      });
      for (const { tool, enter } of TAKEN) {
        const { source } = otherComputer(tool, computer.name, "");
        const list = run(ssh, remote(computer, listScript(enter, source.take))).pipe(Effect.mapError(said), Effect.map(({ stdout }) => readListing(stdout)));
        let listing = yield* list;
        // A file deleted there while find runs looks the same as a locked folder; asked again, only the folder still does.
        if (listing?.whole === false) listing = yield* list;
        if (!listing) {
          log(`${source.name}: no Infinitary's own folder there`);
          continue;
        }
        const { files: there } = listing;
        const own = yield* work(async () => ownOf(dataDir, source.name, there));
        const held = yield* work(async () => heldIn(dataDir, tool === "infinitary" ? [...KEPT_HERE, otherComputer("claude-infinitary", computer.name, "").source.name] : KEPT_HERE, there));
        const files = toBring(listing.files, own, held);
        const bringing = new Set(files);
        const elsewhere = listing.files.filter((file) => !own.has(file.rel) && !bringing.has(file)).length;
        log(`${source.name}: ${listing.files.length} files there, ${files.length} ${dryRun ? "would be brought" : "to bring"} (${bytes(sum(files))}); ${elsewhere} left there, which the archive has from another source`);
        problem(listing.whole ? 0 : 1, `${source.name}: a folder there could not be read whole`);
        if (dryRun) continue;
        const has = listing.whole ? new Set(listing.files.map(({ rel }) => rel)) : null;
        // Named with the computer, so no path there is ever one here, were the archive to move there.
        const root = `${computer.ssh}:${listing.root}`;
        for (const bundle of bundles(files, bundleBytes)) {
          yield* Effect.gen(function* () {
            yield* clear;
            yield* work(() => mkdir(into, { recursive: true }));
            const missed = bundle.length > 0 ? yield* bring(pass, listing.root, bundle, into) : [];
            // One deleted there since it was listed is no problem.
            const still = missed.length > 0 ? new Set((yield* list)?.files.map(({ path }) => path)) : new Set<string>();
            const unread = missed.filter(({ path }) => still.has(path)).length;
            problem(unread, `${source.name}: ${unread} files could not be read there`);
            const { sources } = yield* captureTranscripts({ dataDir, sources: [{ ...source, root, brought: { folder: into, has } }], log, unrecorded: true, minFreeBytes }).pipe(Effect.mapError(said));
            problems += sources[0]!.problems.length;
          }).pipe(Effect.ensuring(Effect.ignore(clear)));
        }
      }
      if (dryRun) return problems;
      const calls = yield* callWordsThere(pass);
      const kept = calls && (yield* Effect.try({ try: () => keepCalls(dataDir, calls.data, calls.rows), catch: (error) => said(error as Error) }));
      log(callsLine(kept, computer.name));
      return problems;
    }),
  );
