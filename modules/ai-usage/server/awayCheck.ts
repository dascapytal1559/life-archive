// Whether the NAS still holds the stored transcripts that left this Mac (transcriptVersions.ts): the NAS's is the only
// copy of each, and a loss there would otherwise show only on the day one is wanted back.
//
// Each night, after the versions that can leave have, every version the record of what left names is looked for in the snapshot
// its record names: that the snapshot is still there, and that it lists the file at the size the record gives. Its
// bytes are not read here, each night's thousands being gigabytes: `nas-backup verify`'s restic check reads a part of
// the whole repository back. Each snapshot is listed once for each source, so a night costs a listing for each snapshot
// and not one for each version. As sessions leave every night from every tool, those listings grow without end, so past
// LISTINGS of them a night takes a share, each in turn: every snapshot is asked for every night, and what it lists of a
// source once in as many nights as there are LISTINGS in all.
//
// A listing names every file the source had then, not only those that left: Infinitary's, some 260,000 in December 2026
// and more each night, nears the 512 MB one string holds. So it is read a line at a time, and of its files only the
// sizes of those the record names are kept.

import { createHash } from "node:crypto";
import { join, posix } from "node:path";
import { Effect } from "effect";
import { type Restic, type RunFailed, TRANSCRIPTS_TAG } from "life-archive/sdk/server.ts";
import { pagesFile, versionFile } from "./databaseVersions.ts";
import { transcriptsFolder } from "./folders.ts";
import { inSnapshot } from "./awayFiles.ts";
import { withTranscriptIndex } from "./transcriptIndex.ts";
import { bytes, TranscriptsError } from "./transcripts.ts";

/** How many snapshots' folders a night lists: at the 3 to 5 s each took in December 2026, three to five minutes. */
export const LISTINGS = 60;
const DAY = 86_400_000;

/** What a check found: how many versions have left this Mac, how many of them were looked for in their snapshot tonight (the others' turn is another night), and those the NAS no longer holds whole, each with why. */
export interface AwayChecked {
  versions: number;
  looked: number;
  lost: string[];
}

/** Of the files a listing is read for, by their paths in the snapshot, the size of each it holds; null for one it does not. */
type Sizes = Map<string, number | null>;

/** Fills in `sizes` from what a snapshot holds under a folder of it (a path in the snapshot). */
const readSizes = (restic: Restic, snapshot: string, folder: string, sizes: Sizes): Effect.Effect<void, RunFailed> =>
  restic.runLines(["ls", "--json", "--recursive", snapshot, folder], (line) => {
    if (!line.includes('"struct_type":"node"')) return;
    const node = JSON.parse(line) as { path: string; type: string; size?: number };
    if (node.type === "file" && sizes.has(node.path)) sizes.set(node.path, node.size ?? 0);
  });

/** Every version that left this Mac looked for on the NAS (the top of this file), each one lost said in `log`; `restic` is opened only when some have left. */
export const checkAway = ({ dataDir, restic, now = Date.now(), most = LISTINGS, log = () => {} }: { dataDir: string; restic: Effect.Effect<Restic, Error>; now?: number; most?: number; log?: (line: string) => void }): Effect.Effect<AwayChecked, TranscriptsError | RunFailed | Error> =>
  Effect.gen(function* () {
    const places = yield* Effect.try({ try: () => withTranscriptIndex(dataDir, (index) => index.leftIn()), catch: (error) => new TranscriptsError({ message: (error as Error).message }) });
    const count = places.reduce((sum, { versions }) => sum + versions, 0);
    const lost: string[] = [];
    if (count === 0) return { versions: 0, looked: 0, lost };
    const nas = yield* restic;
    const kept = new Set((yield* nas.snapshots(TRANSCRIPTS_TAG)).map((snapshot) => snapshot.id));
    const keyOf = (snapshot: string, source: string) => posix.join(snapshot, source);
    const nights = Math.ceil(places.length / most);
    const tonight = (key: string) => createHash("sha256").update(key).digest().readUInt32BE() % nights === Math.floor(now / DAY) % nights;
    const listed = places.filter(({ source, snapshot }) => kept.has(snapshot) && tonight(keyOf(snapshot, source)));
    const listings = new Map(listed.map(({ source, snapshot }): [string, Sizes] => [keyOf(snapshot, source), new Map()]));
    // Which of its two ways a version was stored is told by the file, which is no longer here to say.
    const pathsOf = (source: string, path: string, version: number) => {
      const store = join(transcriptsFolder(dataDir), source, path);
      return [versionFile(store, version), pagesFile(store, version)].map((file) => inSnapshot(dataDir, file));
    };
    yield* Effect.try({
      try: () => withTranscriptIndex(dataDir, (index) => {
        for (const source of new Set(listed.map((place) => place.source))) {
          for (const { path, version, left } of index.leftVersions(source)) {
            const sizes = listings.get(keyOf(left.snapshot, source));
            if (sizes) for (const file of pathsOf(source, path, version)) sizes.set(file, null);
          }
        }
      }),
      catch: (error) => new TranscriptsError({ message: (error as Error).message }),
    });
    for (const { source, snapshot } of listed) {
      yield* readSizes(nas, snapshot, inSnapshot(dataDir, join(transcriptsFolder(dataDir), source)), listings.get(keyOf(snapshot, source))!);
    }
    const looked = yield* Effect.try({
      try: () => withTranscriptIndex(dataDir, (index) => {
        let looked = 0;
        for (const { name: source } of index.sources()) {
          for (const { path, version, left } of index.leftVersions(source)) {
            const gone = (why: string) => {
              lost.push(`${source}/${path} version ${version}: ${why}`);
              log(`PROBLEM transcripts: ${source}/${path} version ${version} left this Mac, and the NAS does not hold it whole any more: ${why}`);
            };
            const short = left.snapshot.slice(0, 8);
            if (!kept.has(left.snapshot)) {
              gone(`its snapshot ${short} is gone`);
              continue;
            }
            const found = pathsOf(source, path, version).map((file) => listings.get(keyOf(left.snapshot, source))?.get(file));
            // Not a listing's turn, or a version `transcripts leave`, run by hand meanwhile, recorded since the listings were read: another night's.
            if (found.includes(undefined)) continue;
            looked++;
            const sizes = found.flatMap((size) => size ?? []);
            if (sizes.length === 0) gone(`snapshot ${short} does not hold it`);
            else if (!sizes.includes(left.size)) gone(`snapshot ${short} holds ${bytes(sizes[0]!)} of its ${bytes(left.size)}`);
          }
        }
        return looked;
      }),
      catch: (error) => new TranscriptsError({ message: (error as Error).message }),
    });
    if (lost.length === 0) {
      const whole = nights === 1 ? "whole in it" : `the ${looked} whose turn it was tonight, one night of ${nights}, whole in it`;
      log(`transcripts: the ${count} stored ${count === 1 ? "version" : "versions"} that left this Mac ${count === 1 ? "is" : "are"} each in a snapshot the NAS still has, ${whole}`);
    }
    return { versions: count, looked, lost };
  });
