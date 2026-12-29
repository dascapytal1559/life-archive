// Stored transcripts leaving this Mac (docs/data.md's "Every LLM transcript"), of two kinds:
//
//   - An earlier copy of a database. A SQLite store the transcripts take (T3 Code's, OpenCode's, OpenSuperWhisper's,
//     Infinitary's: `databases` in transcripts.ts's sources) has a new version each night it changed, stored as the
//     pages that changed over an earlier whole copy (databaseVersions.ts). The newest whole copy and every version laid
//     over it stay on the Mac, as the newest is read from them all; what is before that whole copy leaves.
//   - A whole file, every version of it, that its source lets leave (`leaves` in transcripts.ts's sources:
//     OpenSuperWhisper's recordings, the sound of Infinitary's calls) once its tool's file has not changed for the days
//     the source says (30). Its entry in the source's index stays, as for any file: the home server's warehouse reads a
//     recording's, and the away record, before it lets the app's own go.
//
// Each is already on the NAS, in the never-forgotten snapshots of the folders the modules keep for ever
// (TRANSCRIPTS_TAG), and leaves only when:
//
//   1. the newest of those snapshots at least two nights old (the core's SNAPSHOT_AGE_MS: once the wait for the NAS's
//      second disk, which no longer copies the backup; it goes at contract 6) holds it, and
//   2. the file read back from that snapshot, as restic gives it and never written to this Mac's disk, has the size and
//      SHA-256 of the file here, and
//   3. the record of the versions that left (`<source>.away.json`, beside the source's index, in the folder the snapshots
//      keep) says so, with the stored bytes' size and SHA-256 and the snapshot's id, before the file is removed.
//
// A whole copy leaves only after every version laid over it has, so the snapshot each of their records names holds all the
// files that version is read from.
//
// Otherwise it stays, and the log says why, as each is met. Each copy that leaves is a line of its own in the log. The
// newest version of a database, and what it is read from, is never taken away, and neither is any version of another
// file its source does not let leave whole (a rewritten session file's earlier version is a few kilobytes, and the LLM
// warehouse reads a deleted session's copy here). A version that has left is read back with `restic dump <snapshot> <path>` from the snapshot the
// record names; the stored file is zstd, so `zstd -dc` then gives the file's bytes (a version stored as pages: its folder
// restored from that snapshot, then `transcripts restore`). The record is a file of its own,
// never the index's (which says only what was taken from the tool): a pass of the code from before this one, which
// writes the index afresh for a new version, leaves it as it is. A file whose newest version has left and that its
// tool then changes is taken as a new version, kept here until it too is old enough (transcripts.ts's takeFile).
//
// What has left is looked for on the NAS again each night (awayCheck.ts).
//
// Written in Effect (docs/effect.md): one pass holds the transcripts' lock in its scope, each version is one step that
// runs to its end (record saved, then the file removed), and the NAS is reached only when some version is waiting.

import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { Effect } from "effect";
import { atomicWrite, holdLock, newestKeptSnapshot, type Restic, type RunFailed, type Snapshot, snapshotFileHash, TRANSCRIPTS_TAG } from "life-archive/sdk/server.ts";
import { chainOf, pagesFile, storedFile } from "./databaseVersions.ts";
import { transcriptsFolder, transcriptsStaging } from "./folders.ts";
import { type AwayVersion, type AwayVersions, awayFile, bytes, readAway, readIndex, shown, type TranscriptSource, TranscriptsError } from "./transcripts.ts";

const DAY = 86_400_000;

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
      const whole = entry.stamp === undefined && leaves !== undefined && now - entry.mtimeMs >= leaves.afterDays * DAY && leaves.under.some((path) => rel === path || rel.startsWith(`${path}/`));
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

/** A stored file's size and SHA-256 as it lies here, or null when it is not here. */
async function hashedHere(file: string): Promise<{ size: number; sha256: string } | null> {
  if (!existsSync(file)) return null;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(chunk as Buffer);
  return { size: (await stat(file)).size, sha256: hash.digest("hex") };
}

const files = <A>(work: () => Promise<A>): Effect.Effect<A, TranscriptsError> =>
  Effect.tryPromise({ try: work, catch: (error) => new TranscriptsError({ message: (error as Error).message }) });

/** The path a file has in the snapshots: from the archive's folder, with a leading / and forward slashes. */
export const inSnapshot = (dataDir: string, file: string) => `/${relative(dataDir, file).split(sep).join("/")}`;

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
      const leaveOne = ({ source, rel, version, file, whole, pages, name }: Waiting) =>
        Effect.gen(function* () {
          const key = `${source}/${rel}`;
          const held = needed.has(key);
          // Needed below it until its own checks have all passed, however they end; a whole copy needs nothing below it.
          if (pages) needed.add(key);
          else needed.delete(key);
          const away = records.get(source) ?? (yield* files(() => readAway(awayFile(dataDir, source))));
          records.set(source, away);
          const here = yield* files(() => hashedHere(file));
          const recorded = away[rel]?.[version];
          if (recorded) {
            // The record says it left and the file is still here (a pass stopped between the two): gone once it is what was read back.
            if (here?.sha256 === recorded.sha256 && here.size === recorded.size) {
              yield* files(() => rm(file));
              log(`transcripts: ${name}: the copy a stopped pass left on this Mac removed (it had left for the NAS already)`);
            } else problem(name, "the record says it left, but the file here is not what was read back from the NAS");
            return;
          }
          if (!here) return problem(name, "not on this Mac, and the record of what left does not say it did");
          const stays = (why: string) => {
            result.stays++;
            log(`transcripts: ${name} (${bytes(here.size)}) stays on this Mac: ${why}`);
          };
          if (held) return stays("a later version still on this Mac is read over it");
          if (!snapshot) return stays("no snapshot of the folders kept for ever is two nights old yet");
          const there = yield* snapshotFileHash(nas, snapshot, inSnapshot(dataDir, file));
          if (!there) return stays(`snapshot ${snapshot.id.slice(0, 8)}, the newest two nights old, does not hold it yet`);
          if (there.size !== here.size || there.sha256 !== here.sha256) {
            return problem(name, `the NAS's copy in snapshot ${snapshot.id.slice(0, 8)} is not this Mac's (${bytes(there.size)} against ${bytes(here.size)}, or other bytes)`);
          }
          const left: AwayVersion = { size: here.size, sha256: here.sha256, snapshot: snapshot.id, snapshotTime: snapshot.time, leftAt: new Date(now).toISOString() };
          // The record says where it went before the file is removed, and the pass runs this step to its end.
          yield* Effect.uninterruptible(
            files(async () => {
              const noted = { ...away, [rel]: { ...away[rel], [version]: left } };
              await atomicWrite(awayFile(dataDir, source), `${JSON.stringify(noted, null, 2)}\n`);
              records.set(source, noted);
              await rm(file);
            }),
          );
          if (pages) needed.delete(key);
          result.left++;
          result.freed += here.size;
          leftOf[whole ? "whole" : "earlier"]++;
          log(`transcripts: ${name} (${bytes(here.size)}) left the Mac: read back whole from snapshot ${snapshot.id.slice(0, 8)} of ${snapshot.time} on the NAS, SHA-256 ${here.sha256.slice(0, 16)}…, noted in ${shown(awayFile(dataDir, source))}`);
        });
      for (const one of todo) yield* leaveOne(one).pipe(Effect.catch((error) => Effect.sync(() => problem(one.name, error.message))));
      log(`transcripts: ${kinds(leftOf.earlier, leftOf.whole)} left the Mac for the NAS (${bytes(result.freed)})${result.stays ? `, ${result.stays} stay until a snapshot two nights old holds them` : ""}${result.problems.length ? `; ${result.problems.length} could not be checked (the PROBLEM lines)` : ""}`);
      return result;
    }),
  );
