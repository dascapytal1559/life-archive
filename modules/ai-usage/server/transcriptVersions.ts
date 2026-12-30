// Stored transcripts leaving this Mac (docs/data.md's "Every LLM transcript"), of two kinds:
//
//   - An earlier copy of a database. A SQLite store the transcripts take (T3 Code's, OpenCode's, OpenSuperWhisper's,
//     Infinitary's: `databases` in transcripts.ts's sources) has a new version each night it changed, stored as the
//     pages that changed over an earlier whole copy (databaseVersions.ts). The newest whole copy and every version laid
//     over it stay on the Mac, as the newest is read from them all; what is before that whole copy leaves.
//   - A whole file, every version of it, that its source lets leave (`leaves` in transcripts.ts's sources: every
//     tool's sessions and the files beside them, OpenSuperWhisper's recordings) once its tool's file has not changed
//     for the days the source says (30). Its entry in the source's index stays, as for any file: the LLM warehouse
//     knows a session by it (warehouse/sources.ts), and the home server's warehouse reads a recording's, and the away
//     record, before it lets the app's own go.
//
// Each is already on the NAS, in the never-forgotten snapshots of the folders the modules keep for ever
// (TRANSCRIPTS_TAG), and leaves only when:
//
//   1. the newest of those snapshots at least two nights old (the core's SNAPSHOT_AGE_MS: once the wait for the NAS's
//      second disk, which no longer copies the backup; it goes at contract 6) holds it, and
//   2. the file read back from that snapshot has the size and SHA-256 of the file here, and
//   3. the record of the versions that left (`<source>.away.json`, beside the source's index, in the folder the snapshots
//      keep) says so, with the stored bytes' size and SHA-256 and the snapshot's id, before the file is removed.
//
// A whole copy leaves only after every version laid over it has, so the snapshot each of their records names holds all the
// files that version is read from.
//
// A database's version is read back alone, as restic gives it and never written to this Mac's disk, T3 Code's being
// gigabytes. Whole files are read back many at a time (awayFiles.ts's readBack), into the staging folder for as long as
// they are hashed: Infinitary alone leaves some 12,000 a day, and one restic for each takes about 5 s.
//
// Otherwise it stays, and the log says why, as each is met. Each copy that leaves is a line of its own in the log, or,
// of a part of more than SAID_EACH whole files, one line for them all: the away record names every one. The
// newest version of a database, and what it is read from, is never taken away, and neither is any version of another
// file its source does not let leave whole. A version that has left is brought back by what reads it (awayFiles.ts), or
// by hand with `restic dump <snapshot> <path>` from the snapshot the
// record names; the stored file is zstd, so `zstd -dc` then gives the file's bytes (a version stored as pages: its folder
// restored from that snapshot, then `transcripts restore`). One brought back for a conversation opened is here though
// its record says it left, and goes again on the next pass. The record is a file of its own,
// never the index's (which says only what was taken from the tool): a pass of the code from before this one, which
// writes the index afresh for a new version, leaves it as it is. A file whose newest version has left and that its
// tool then changes is taken as a new version, kept here until it too is old enough (transcripts.ts's takeFile).
//
// What has left is looked for on the NAS again on later nights (awayCheck.ts).
//
// Written in Effect (docs/effect.md): one pass holds the transcripts' lock in its scope, each version, or part of the
// whole files, is one step that runs to its end (record saved, then the files removed), and the NAS is reached only
// when some version is waiting.

import { existsSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { atomicWrite, holdLock, newestKeptSnapshot, type Restic, type RunFailed, type Snapshot, snapshotFileHash, TRANSCRIPTS_TAG } from "life-archive/sdk/server.ts";
import { CHUNK_BYTES, CHUNK_FILES, files, hashedHere, inSnapshot, READ_BACK_PREFIX, readBack } from "./awayFiles.ts";
import { chainOf, pagesFile, storedFile } from "./databaseVersions.ts";
import { transcriptsFolder, transcriptsStaging } from "./folders.ts";
import { type AwayVersion, type AwayVersions, awayFile, bytes, readAway, readIndex, shown, type TranscriptSource, TranscriptsError } from "./transcripts.ts";

const DAY = 86_400_000;
/** The most whole files of a part each said on a line of its own. */
const SAID_EACH = 20;

/** What a pass did. */
export interface VersionsLeft {
  /**
   * Versions that left the Mac in this pass, and the stored bytes they freed; in a dry run, those on this Mac that
   * would be looked at (each leaves only when a snapshot two nights old gives it back the same).
   */
  left: number;
  freed: number;
  /** Versions kept on the Mac, each with why in the log. */
  stays: number;
  /** What could not be done, each with why. */
  problems: string[];
}

/**
 * A stored version still to be dealt with: its source, its file in the index, which version, where its stored file is,
 * and whether it is of a file leaving whole (else an earlier version of a database).
 */
interface Waiting {
  source: string;
  rel: string;
  version: number;
  file: string;
  whole: boolean;
  /** Whether it is stored as the pages that differ from the version before (databaseVersions.ts), which it is read over. */
  pages: boolean;
  /** As the log names it: its source and file, and which version unless it is a whole file's one and only. */
  name: string;
}

/** The sources whose copies are kept here, by their indexes, whatever the settings name now. */
export async function keptSources(dataDir: string): Promise<string[]> {
  const folder = transcriptsFolder(dataDir);
  const names = existsSync(folder) ? await readdir(folder, { withFileTypes: true }) : [];
  return names.flatMap((one) => (one.isDirectory() && existsSync(join(folder, `${one.name}.json`)) ? [one.name] : [])).sort();
}

/**
 * The versions that may leave and are on this Mac, or that are not and the record does not say have left, each whole copy
 * after the versions laid over it: the versions of every file kept as a database (its index entry's stamp) before the
 * whole copy its newest is read from, one under a name its source no longer takes among them; and every version of each
 * other file its source (`sources`, by name) lets leave whole, once its tool's file has not changed for the source's
 * days by `now`.
 */
async function waiting(dataDir: string, sources: readonly TranscriptSource[], now: number): Promise<Waiting[]> {
  const found: Waiting[] = [];
  for (const source of await keptSources(dataDir)) {
    const leaves = sources.find((one) => one.name === source)?.leaves;
    const index = await readIndex(join(transcriptsFolder(dataDir), `${source}.json`), "");
    const away = await readAway(awayFile(dataDir, source));
    for (const [rel, entry] of Object.entries(index.files)) {
      const whole = entry.stamp === undefined && leaves !== undefined && now - entry.mtimeMs >= leaves.afterDays * DAY && (leaves.under?.some((path) => rel === path || rel.startsWith(`${path}/`)) ?? true);
      if (entry.stamp === undefined && !whole) continue;
      const store = join(transcriptsFolder(dataDir), source, rel);
      const last = whole ? entry.versions : chainOf(store, entry.versions).wholeVersion - 1;
      let chain: Waiting[] = [];
      for (let version = 1; version <= last; version++) {
        const file = storedFile(store, version);
        const name = `${source}/${rel}${whole && entry.versions === 1 ? "" : ` version ${version}`}`;
        if (away[rel]?.[version] && !existsSync(file)) continue;
        const pages = file === pagesFile(store, version);
        if (!pages) {
          found.push(...chain);
          chain = [];
        }
        chain.unshift({ source, rel, version, file, whole, pages, name });
      }
      found.push(...chain);
    }
  }
  return found;
}

/**
 * The whole files waiting, in parts of one source each: what is read back at once, under CHUNK_BYTES (one file larger
 * goes alone) and CHUNK_FILES. Those of a source come in its index's order, so a folder's are read back together.
 */
async function parts(whole: readonly Waiting[]): Promise<Waiting[][]> {
  const found: Waiting[][] = [];
  let size = 0;
  for (const one of whole) {
    const own = existsSync(one.file) ? (await stat(one.file)).size : 0;
    const last = found.at(-1);
    if (last && last[0]!.source === one.source && last.length < CHUNK_FILES && size + own <= CHUNK_BYTES) {
      last.push(one);
      size += own;
    } else {
      found.push([one]);
      size = own;
    }
  }
  return found;
}

/** Removes what a pass that was killed left of the files it read back: the folders older than a day. */
async function clearReadBack(dataDir: string): Promise<void> {
  const staging = transcriptsStaging(dataDir);
  for (const name of (await readdir(staging)).filter((name) => name.startsWith(READ_BACK_PREFIX))) {
    const folder = join(staging, name);
    if (Date.now() - (await stat(folder)).mtimeMs > DAY) await rm(folder, { recursive: true, force: true });
  }
}

/** How many versions, and of what, in a few words: "3 earlier versions of databases and 2 versions of whole files". */
function kinds(earlier: number, whole: number): string {
  const said = [earlier ? `${earlier} earlier ${earlier === 1 ? "version" : "versions"} of databases` : "", whole ? `${whole} ${whole === 1 ? "version" : "versions"} of whole files` : ""].filter(Boolean);
  return said.length ? said.join(" and ") : "0 versions";
}

/**
 * One pass: every stored version that can leave the Mac does (the checks at the top of this file), each said in `log`;
 * `sources` say which files leave whole (TRANSCRIPT_SOURCES, named by the caller so a test never takes the real ones).
 * With `dryRun`, how many would be looked at and how big they are, by source, and nothing read from the NAS or written.
 * `restic` is opened only when some version is waiting. A version that cannot leave, or that cannot be read here or on
 * the NAS, stays, and the pass goes on with the next; only a NAS that cannot be opened, or whose snapshots cannot be
 * listed, ends it.
 */
export const leaveVersions = ({
  dataDir, sources, restic, now = Date.now(), dryRun = false, log = () => {},
}: { dataDir: string; sources: readonly TranscriptSource[]; restic: Effect.Effect<Restic, Error>; now?: number; dryRun?: boolean; log?: (line: string) => void }): Effect.Effect<VersionsLeft, TranscriptsError | RunFailed | Error> =>
  Effect.scoped(
    Effect.gen(function* () {
      const result: VersionsLeft = { left: 0, freed: 0, stays: 0, problems: [] };
      if (dryRun) {
        const todo = yield* files(() => waiting(dataDir, sources, now));
        const bySource = new Map<string, { earlier: number; whole: number; bytes: number }>();
        for (const one of todo) {
          const size = yield* files(async () => (existsSync(one.file) ? (await stat(one.file)).size : null));
          if (size === null) continue;
          const sum = bySource.get(one.source) ?? { earlier: 0, whole: 0, bytes: 0 };
          sum[one.whole ? "whole" : "earlier"]++;
          sum.bytes += size;
          bySource.set(one.source, sum);
          result.left++;
          result.freed += size;
        }
        for (const [source, sum] of bySource) log(`transcripts: a dry run: ${source}: ${kinds(sum.earlier, sum.whole)} (${bytes(sum.bytes)}) would be looked at`);
        log(`transcripts: a dry run: ${result.left} stored ${result.left === 1 ? "version" : "versions"} (${bytes(result.freed)}) would be looked at, and none leaves the Mac: each leaves only once a snapshot two nights old gives it back the same`);
        return result;
      }
      yield* holdLock(transcriptsStaging(dataDir), "transcripts' pass").pipe(Effect.mapError((error) => new TranscriptsError({ message: error.message })));
      yield* files(() => clearReadBack(dataDir));
      const todo = yield* files(() => waiting(dataDir, sources, now));
      if (todo.length === 0) return result;
      const nas = yield* restic;
      const snapshot: Snapshot | null = yield* newestKeptSnapshot(nas, TRANSCRIPTS_TAG, now);
      const records = new Map<string, AwayVersions>();
      const leftOf = { earlier: 0, whole: 0 };
      const problem = (name: string, why: string) => {
        result.problems.push(`${name}: ${why}`);
        log(`PROBLEM transcripts: ${name}: ${why}`);
      };
      /** The files whose next version here must stay, as one laid over it has (waiting() gives those first). */
      const needed = new Set<string>();
      const awayOf = (source: string) =>
        Effect.gen(function* () {
          const away = records.get(source) ?? (yield* files(() => readAway(awayFile(dataDir, source))));
          records.set(source, away);
          return away;
        });
      const REMOVED = "this Mac's copy removed (it had left for the NAS already, and was brought back to be read or left by a stopped pass)";
      const NOT_AS_READ = "the record says it left, but the file here is not what was read back from the NAS";
      const NOT_HERE = "not on this Mac, and the record of what left does not say it did";
      const notYet = (at: Snapshot) => `snapshot ${at.id.slice(0, 8)}, the newest two nights old, does not hold it yet`;
      const NO_SNAPSHOT = "no snapshot of the folders kept for ever is two nights old yet";
      const leftFrom = (at: Snapshot, source: string) => `read back whole from snapshot ${at.id.slice(0, 8)} of ${at.time} on the NAS`
        + `, noted in ${shown(awayFile(dataDir, source))}`;
      const asLeft = (here: { size: number; sha256: string }, at: Snapshot): AwayVersion => ({ size: here.size, sha256: here.sha256, snapshot: at.id, snapshotTime: at.time, leftAt: new Date(now).toISOString() });
      const leaveOne = ({ source, rel, version, file, pages, name }: Waiting) =>
        Effect.gen(function* () {
          const key = `${source}/${rel}`;
          const held = needed.has(key);
          // Needed below it until its own checks have all passed, however they end; a whole copy needs nothing below it.
          if (pages) needed.add(key);
          else needed.delete(key);
          const away = yield* awayOf(source);
          const here = yield* files(() => hashedHere(file));
          const recorded = away[rel]?.[version];
          if (recorded) {
            // The record says it left and the file is still here (a pass stopped between the two): gone once it is what was read back.
            if (here?.sha256 === recorded.sha256 && here.size === recorded.size) {
              yield* files(() => rm(file));
              log(`transcripts: ${name}: ${REMOVED}`);
            } else problem(name, NOT_AS_READ);
            return;
          }
          if (!here) return problem(name, NOT_HERE);
          const stays = (why: string) => {
            result.stays++;
            log(`transcripts: ${name} (${bytes(here.size)}) stays on this Mac: ${why}`);
          };
          if (held) return stays("a later version still on this Mac is read over it");
          if (!snapshot) return stays(NO_SNAPSHOT);
          const there = yield* snapshotFileHash(nas, snapshot, inSnapshot(dataDir, file));
          if (!there) return stays(notYet(snapshot));
          if (there.size !== here.size || there.sha256 !== here.sha256) {
            return problem(name, `the NAS's copy in snapshot ${snapshot.id.slice(0, 8)} is not this Mac's (${bytes(there.size)} against ${bytes(here.size)}, or other bytes)`);
          }
          // The record says where it went before the file is removed, and the pass runs this step to its end.
          yield* Effect.uninterruptible(
            files(async () => {
              const noted = { ...away, [rel]: { ...away[rel], [version]: asLeft(here, snapshot) } };
              await atomicWrite(awayFile(dataDir, source), `${JSON.stringify(noted)}\n`);
              records.set(source, noted);
              await rm(file);
            }),
          );
          if (pages) needed.delete(key);
          result.left++;
          result.freed += here.size;
          leftOf.earlier++;
          log(`transcripts: ${name} (${bytes(here.size)}) left the Mac: ${leftFrom(snapshot, source)}, SHA-256 ${here.sha256.slice(0, 16)}…`);
        });
      /** A part of the whole files of one source: each hashed here, all read back together, and those that came back the same noted in one save and removed. */
      const leavePart = (part: Waiting[]) =>
        Effect.gen(function* () {
          const source = part[0]!.source;
          const away = yield* awayOf(source);
          const each = part.length <= SAID_EACH;
          const say = (name: string, line: string) => each && log(`transcripts: ${name}${line}`);
          const candidates: Array<Waiting & { size: number; sha256: string }> = [];
          let removed = 0;
          for (const one of part) {
            yield* files(() => hashedHere(one.file)).pipe(
              Effect.flatMap((here) => {
                const recorded = away[one.rel]?.[one.version];
                if (!here) return Effect.sync(() => problem(one.name, NOT_HERE));
                if (!recorded) return Effect.sync(() => void candidates.push({ ...one, ...here }));
                if (here.sha256 !== recorded.sha256 || here.size !== recorded.size) return Effect.sync(() => problem(one.name, NOT_AS_READ));
                return files(() => rm(one.file)).pipe(Effect.tap(() => Effect.sync(() => {
                  removed++;
                  say(one.name, `: ${REMOVED}`);
                })));
              }),
              Effect.catch((error) => Effect.sync(() => problem(one.name, error.message))),
            );
          }
          if (!each && removed > 0) log(`transcripts: ${removed} whole files of ${source}: ${REMOVED}`);
          if (candidates.length === 0) return;
          if (!snapshot) {
            result.stays += candidates.length;
            for (const { name, size } of candidates) say(name, ` (${bytes(size)}) stays on this Mac: ${NO_SNAPSHOT}`);
            if (!each) log(`transcripts: ${candidates.length} whole files of ${source} stay on this Mac: ${NO_SNAPSHOT}`);
            return;
          }
          yield* Effect.scoped(
            Effect.gen(function* () {
              const { at, failed } = yield* readBack({ dataDir, nas, snapshot: snapshot.id, wanted: candidates.map(({ file }) => file) });
              const same: typeof candidates = [];
              const unread: string[] = [];
              let waits = 0;
              for (const one of candidates) {
                const there = yield* files(() => hashedHere(at(one.file)));
                if (there && there.size === one.size && there.sha256 === one.sha256) same.push(one);
                else if (there) problem(one.name, `the NAS's copy in snapshot ${snapshot.id.slice(0, 8)} is not this Mac's (${bytes(there.size)} against ${bytes(one.size)}, or other bytes)`);
                else if (failed) unread.push(one.name);
                else {
                  waits++;
                  result.stays++;
                  say(one.name, ` (${bytes(one.size)}) stays on this Mac: ${notYet(snapshot)}`);
                }
              }
              if (each) for (const name of unread) problem(name, failed!);
              else if (unread.length > 0) problem(`${unread.length} whole files of ${source}, from ${unread[0]}`, failed!);
              if (!each && waits > 0) log(`transcripts: ${waits} whole files of ${source} stay on this Mac: ${notYet(snapshot)}`);
              if (same.length === 0) return;
              // As for one version: the record says where they all went before any file is removed.
              yield* Effect.uninterruptible(
                files(async () => {
                  const noted = { ...away };
                  for (const one of same) noted[one.rel] = { ...noted[one.rel], [one.version]: asLeft(one, snapshot) };
                  await atomicWrite(awayFile(dataDir, source), `${JSON.stringify(noted)}\n`);
                  records.set(source, noted);
                  for (const one of same) await rm(one.file);
                }),
              );
              const freed = same.reduce((sum, { size }) => sum + size, 0);
              result.left += same.length;
              result.freed += freed;
              leftOf.whole += same.length;
              for (const one of same) say(one.name, ` (${bytes(one.size)}) left the Mac: ${leftFrom(snapshot, source)}, SHA-256 ${one.sha256.slice(0, 16)}…`);
              if (!each) log(`transcripts: ${same.length} whole files of ${source} (${bytes(freed)}), ${same[0]!.rel} to ${same.at(-1)!.rel}, left the Mac: each ${leftFrom(snapshot, source)}`);
            }),
          );
        });
      for (const one of todo.filter(({ whole }) => !whole)) yield* leaveOne(one).pipe(Effect.catch((error) => Effect.sync(() => problem(one.name, error.message))));
      for (const part of yield* files(() => parts(todo.filter(({ whole }) => whole)))) {
        yield* leavePart(part).pipe(Effect.catch((error) => Effect.sync(() => problem(`${part[0]!.source}, ${part.length} whole files from ${part[0]!.rel}`, error.message))));
      }
      log(`transcripts: ${kinds(leftOf.earlier, leftOf.whole)} left the Mac for the NAS (${bytes(result.freed)})${result.stays ? `, ${result.stays} stay until a snapshot two nights old holds them` : ""}${result.problems.length ? `; ${result.problems.length} could not be checked (the PROBLEM lines)` : ""}`);
      return result;
    }),
  );
