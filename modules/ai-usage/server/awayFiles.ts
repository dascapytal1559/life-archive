// The stored transcripts that left this Mac (transcriptVersions.ts), read back from the NAS: which of a session's files
// are on the NAS alone, and those files brought back, whole and checked, from the snapshot their record names.
//
// Who needs them: the LLM warehouse and the word index, for a session read again (`--again`, an index made afresh, the
// archive moved to another computer), Infinitary's first mate's turns, and a conversation opened. A pass works through
// what it needs in turn (inTurn): a part of the files brought back, read, and removed again, so a full rebuild never
// has more than CHUNK_BYTES of them on this Mac at once. A conversation opened stays, and the next night's pass removes
// it, as its record still says it left (transcriptVersions.ts).
//
// Files come back many at a time, by one `restic restore` for each part and snapshot: starting restic on the NAS is
// what takes the time (about 5 s, as long for a file of 8 KB as for a thousand), and a night has thousands of files.
// They are written to a folder of their own in the transcripts' staging folder, which no snapshot takes, and moved into
// place only once their size and SHA-256 are the record's. A file already here is left as it is.

import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import { Effect, type Scope } from "effect";
import type { Restic } from "life-archive/sdk/server.ts";
import { versionFile } from "./databaseVersions.ts";
import { transcriptsFolder, transcriptsStaging } from "./folders.ts";
import { type AwayVersion, openForReading, type TranscriptIndex } from "./transcriptIndex.ts";
import { bytes, MIN_FREE_BYTES, TranscriptsError } from "./transcripts.ts";
import { GROK_FILES } from "./warehouse/grok.ts";

/** What one part of a pass over files on the NAS has on this Mac at the most (one file larger than it goes alone), and how many files one restic is asked for. */
export const CHUNK_BYTES = 500e6;
export const CHUNK_FILES = 2000;

/** A stored file that is on the NAS alone, by its path here, and its record. */
export interface AwayFile {
  file: string;
  left: AwayVersion;
}

/** How the NAS is reached, opened only when a file is wanted from it, and the room bringing files back leaves this Mac's disk. */
export interface FromNas {
  restic: Effect.Effect<Restic, Error>;
  minFreeBytes?: number;
}

/** Read by a caller that was given no way to the NAS: nothing is brought back. */
export const NO_NAS: FromNas = { restic: Effect.fail(new Error("this pass was not given the NAS")) };

/** Thrown by a reader that met files on the NAS alone, before it changed anything. */
export class AwayNeeded extends Error {
  readonly needs: AwayFile[];
  constructor(needs: AwayFile[]) {
    super(`${needs.length} of its files are on the NAS alone`);
    this.needs = needs;
  }
}

/** Which stored files are on the NAS alone, by the records of what left, read only when a file is not here. */
export class AwayCopies {
  readonly #dataDir: string;
  /** Kept only where opening them takes seconds. */
  #inMemory: TranscriptIndex | null = null;
  constructor(dataDir: string) {
    this.#dataDir = dataDir;
  }

  #record(file: string): AwayVersion | undefined {
    const folder = transcriptsFolder(this.#dataDir);
    const rel = relative(folder, file).split(sep);
    if (rel[0] === ".." || rel.length < 2) return undefined;
    // versionFile the other way round: a file whose own name ends as a later version's does is asked for first.
    const [, name = ""] = /^(.*)\.zst$/.exec(rel.slice(1).join("/")) ?? [];
    const [, changed, before] = /^(.*)\.changed-(\d+)$/.exec(name) ?? [];
    const index = this.#inMemory ?? openForReading(this.#dataDir);
    try {
      return index.away(rel[0]!, name, 1) ?? (changed ? index.away(rel[0]!, changed, Number(before) + 1) : undefined);
    } finally {
      if (index.inMemory) this.#inMemory = index;
      else index.close();
    }
  }

  /** What must come back before `stored` can be read: nothing when it is here, or when no record says it left. */
  needs(stored: string): AwayFile[] {
    if (existsSync(stored)) return [];
    const left = this.#record(stored);
    return left ? [{ file: stored, left }] : [];
  }

  /** What must come back before the Grok session kept in `folder` can be read: the newest version of each of its files. */
  grokNeeds(folder: string): AwayFile[] {
    return GROK_FILES.flatMap((name) => {
      const store = join(folder, name);
      let newest: string | null = null;
      for (let version = 1; ; version++) {
        const file = versionFile(store, version);
        if (!existsSync(file) && !this.#record(file)) break;
        newest = file;
      }
      return newest === null ? [] : this.needs(newest);
    });
  }

  /** What must come back before a session file of a tool can be read, a Grok session's by its chat's. */
  sessionNeeds(grok: boolean, stored: string): AwayFile[] {
    return grok ? this.grokNeeds(dirname(stored)) : this.needs(stored);
  }
}

/** The path a file has in the snapshots: from the archive's folder, with a leading / and forward slashes. */
export const inSnapshot = (dataDir: string, file: string) => `/${relative(dataDir, file).split(sep).join("/")}`;

/** A stored file's size and SHA-256 as it lies here, or null when it is not here. */
export async function hashedHere(file: string): Promise<{ size: number; sha256: string } | null> {
  if (!existsSync(file)) return null;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(chunk as Buffer);
  return { size: (await stat(file)).size, sha256: hash.digest("hex") };
}

/** File work on this Mac, a failure a TranscriptsError saying what went wrong. */
export const files = <A>(work: () => Promise<A>): Effect.Effect<A, TranscriptsError> =>
  Effect.tryPromise({ try: work, catch: (error) => new TranscriptsError({ message: (error as Error).message }) });

/** What a folder of files read back is named by, in the transcripts' staging folder. */
export const READ_BACK_PREFIX = "from-nas-";

/** A path as a line of restic's --include-file: a pattern, in which these characters stand for others, and $ for a variable. */
const asPattern = (path: string) => path.replace(/[\\*?[]/g, "\\$&").replaceAll("$", "$$$$");

/**
 * `wanted` (paths on this Mac, whether or not they are here) read back from `snapshot` into a folder of their own, there
 * until the scope closes: where each one read back lies, and what restic said when it could not give all of them. A
 * file the snapshot does not hold is not there, with nothing said.
 */
export const readBack = ({ dataDir, nas, snapshot, wanted }: { dataDir: string; nas: Restic; snapshot: string; wanted: readonly string[] }): Effect.Effect<{ at: (file: string) => string; failed: string | null }, TranscriptsError, Scope.Scope> =>
  Effect.gen(function* () {
    const staging = transcriptsStaging(dataDir);
    const folder = yield* Effect.acquireRelease(
      files(async () => {
        await mkdir(staging, { recursive: true });
        return mkdtemp(join(staging, READ_BACK_PREFIX));
      }),
      (made) => Effect.promise(() => rm(made, { recursive: true, force: true })),
    );
    const list = join(folder, "wanted.txt");
    const target = join(folder, "files");
    yield* files(() => writeFile(list, `${wanted.map((file) => asPattern(inSnapshot(dataDir, file))).join("\n")}\n`));
    const failed = yield* nas.run(["restore", "-q", snapshot, "--include-file", list, "--target", target]).pipe(
      Effect.as(null),
      Effect.catch((error) => Effect.succeed(error.message)),
    );
    return { at: (file) => join(target, relative(dataDir, file)), failed };
  });

/**
 * Brings files back to where they were, each once its size and SHA-256 are its record's: why each that did not come did
 * not, by its path. Each that came is added to `brought` as it is put in place; one already here is neither.
 */
export const bringBack = ({ dataDir, nas, wanted, brought = new Set() }: { dataDir: string; nas: FromNas; wanted: readonly AwayFile[]; brought?: Set<string> }): Effect.Effect<Map<string, string>> =>
  Effect.gen(function* () {
    const missing = new Map<string, string>();
    const bySnapshot = new Map<string, Map<string, AwayVersion>>();
    let total = 0;
    for (const { file, left } of wanted) {
      const group = bySnapshot.get(left.snapshot) ?? new Map<string, AwayVersion>();
      if (existsSync(file) || group.has(file)) continue;
      bySnapshot.set(left.snapshot, group.set(file, left));
      total += left.size;
    }
    if (bySnapshot.size === 0) return missing;
    const none = (group: ReadonlyMap<string, AwayVersion>, why: string) => {
      for (const file of group.keys()) if (!brought.has(file)) missing.set(file, why);
    };
    yield* Effect.gen(function* () {
      const free = yield* files(async () => {
        const stats = await statfs(dataDir);
        return stats.bavail * stats.bsize;
      });
      const least = nas.minFreeBytes ?? MIN_FREE_BYTES;
      if (free - total < least) return yield* new TranscriptsError({ message: `this Mac has ${bytes(free)} free, and ${bytes(total)} more would take it under the ${bytes(least)} it is left` });
      const restic = yield* nas.restic;
      for (const [snapshot, group] of bySnapshot) {
        const short = snapshot.slice(0, 8);
        yield* Effect.scoped(
          Effect.gen(function* () {
            const { at, failed } = yield* readBack({ dataDir, nas: restic, snapshot, wanted: [...group.keys()] });
            for (const [file, left] of group) {
              const there = yield* files(() => hashedHere(at(file)));
              if (!there) missing.set(file, failed ?? `snapshot ${short} does not hold it`);
              else if (there.size !== left.size || there.sha256 !== left.sha256) missing.set(file, `what snapshot ${short} gives back is not what left`);
              else {
                yield* Effect.uninterruptible(
                  files(async () => {
                    await mkdir(dirname(file), { recursive: true });
                    await rename(at(file), file);
                    brought.add(file);
                  }),
                );
              }
            }
          }),
        ).pipe(Effect.catch((error) => Effect.sync(() => none(group, error.message))));
      }
    }).pipe(Effect.catch((error) => Effect.sync(() => {
      for (const group of bySnapshot.values()) none(group, error.message);
    })));
    return missing;
  });

/** Something to be read that needs files from the NAS first. */
export interface Waiting<T> {
  item: T;
  needs: AwayFile[];
}

/**
 * Works through what waits for files on the NAS, a part at a time, those of one snapshot together: the part's files
 * brought back, `work` given what they were for, and the files removed again however it ends. What `work` answers found
 * it needs more, and is taken again with it all. The rest of the answer is what could not be read, each with why:
 * nothing was done with it.
 */
export const inTurn = <T, E>({ dataDir, nas, waiting, work, log = () => {} }: {
  dataDir: string; nas: FromNas; waiting: ReadonlyArray<Waiting<T>>; work: (items: T[]) => Effect.Effect<Array<Waiting<T>>, E>; log?: (line: string) => void;
}): Effect.Effect<Array<{ item: T; why: string }>, E> =>
  Effect.gen(function* () {
    const stuck: Array<{ item: T; why: string }> = [];
    if (waiting.length === 0) return stuck;
    // Opened once: a NAS that does not answer is asked once, not once for each part.
    const reached: FromNas = { ...nas, restic: yield* Effect.cached(nas.restic) };
    const order = ({ needs: [first] }: Waiting<T>) => `${first?.left.snapshotTime ?? ""} ${first?.file ?? ""}`;
    let queue = [...waiting].sort((a, b) => (order(a) < order(b) ? -1 : 1));
    while (queue.length > 0) {
      const part: Array<Waiting<T>> = [];
      const wanted = new Map<string, AwayFile>();
      let size = 0;
      for (const one of queue) {
        const more = one.needs.filter(({ file }) => !wanted.has(file));
        const added = more.reduce((sum, { left }) => sum + left.size, 0);
        if (part.length > 0 && (size + added > CHUNK_BYTES || wanted.size + more.length > CHUNK_FILES)) break;
        part.push(one);
        for (const need of more) wanted.set(need.file, need);
        size += added;
      }
      queue = queue.slice(part.length);
      const brought = new Set<string>();
      yield* Effect.gen(function* () {
        const missing = yield* bringBack({ dataDir, nas: reached, wanted: [...wanted.values()], brought });
        const ready: Array<Waiting<T>> = [];
        for (const one of part) {
          const lacks = one.needs.find(({ file }) => missing.has(file));
          if (lacks) stuck.push({ item: one.item, why: missing.get(lacks.file)! });
          else ready.push(one);
        }
        if (brought.size > 0) log(`${brought.size} ${brought.size === 1 ? "file" : "files"} (${bytes(size)}) brought back from the NAS to be read, ${queue.length} more to read after ${brought.size === 1 ? "it" : "them"}`);
        if (ready.length === 0) return;
        for (const { item, needs } of yield* work(ready.map(({ item }) => item))) {
          const had = ready.find((one) => one.item === item)?.needs ?? [];
          const more = needs.filter(({ file }) => !had.some((one) => one.file === file));
          if (more.length > 0) queue.push({ item, needs: [...had, ...more] });
          else stuck.push({ item, why: `${basename(needs[0]!.file)} left this Mac again as it was read` });
        }
      }).pipe(Effect.ensuring(Effect.promise(() => Promise.all([...brought].map((file) => rm(file, { force: true }))))));
    }
    return stuck;
  });
