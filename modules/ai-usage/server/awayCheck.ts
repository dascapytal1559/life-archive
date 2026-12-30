// Whether the NAS still holds the stored transcripts that left this Mac (transcriptVersions.ts): the NAS's is the only
// copy of each, and a loss there would otherwise show only on the day one is wanted back.
//
// Each night, after the versions that can leave have, every version the away records name is looked for in the snapshot
// its record names: that the snapshot is still there, and that it lists the file at the size the record gives. Its
// bytes are not read here, each night's thousands being gigabytes: `nas-backup verify`'s restic check reads a part of
// the whole repository back. Each snapshot is listed once for each source, so a night costs a listing for each snapshot
// and not one for each version. As sessions leave every night from every tool, those listings grow without end, so past
// LISTINGS of them a night takes a share, each in turn: every snapshot is asked for every night, and what it lists of a
// source once in as many nights as there are LISTINGS in all.

import { createHash } from "node:crypto";
import { join, posix } from "node:path";
import { Effect } from "effect";
import { type Restic, type RunFailed, TRANSCRIPTS_TAG } from "life-archive/sdk/server.ts";
import { pagesFile, versionFile } from "./databaseVersions.ts";
import { transcriptsFolder } from "./folders.ts";
import { inSnapshot } from "./awayFiles.ts";
import { awayFile, bytes, readAway, TranscriptsError } from "./transcripts.ts";
import { keptSources } from "./transcriptVersions.ts";

/** How many snapshots' folders a night lists: at the 3 to 5 s each took in December 2026, three to five minutes. */
export const LISTINGS = 60;
const DAY = 86_400_000;

/** What a check found: how many versions have left this Mac, how many of them were looked for in their snapshot tonight (the others' turn is another night), and those the NAS no longer holds whole, each with why. */
export interface AwayChecked {
  versions: number;
  looked: number;
  lost: string[];
}

/** The files a snapshot holds under a folder of it (a path in the snapshot), by path, with their sizes; none when it has no such folder. */
const filesUnder = (restic: Restic, snapshot: string, folder: string): Effect.Effect<Map<string, number>, RunFailed> =>
  restic.run(["ls", "--json", "--recursive", snapshot, folder]).pipe(
    Effect.map((listed) => {
      const sizes = new Map<string, number>();
      for (const line of listed.split("\n")) {
        if (!line.includes('"struct_type":"node"')) continue;
        const node = JSON.parse(line) as { path: string; type: string; size?: number };
        if (node.type === "file") sizes.set(node.path, node.size ?? 0);
      }
      return sizes;
    }),
  );

/** Every version that left this Mac looked for on the NAS (the top of this file), each one lost said in `log`; `restic` is opened only when some have left. */
export const checkAway = ({ dataDir, restic, now = Date.now(), most = LISTINGS, log = () => {} }: { dataDir: string; restic: Effect.Effect<Restic, Error>; now?: number; most?: number; log?: (line: string) => void }): Effect.Effect<AwayChecked, TranscriptsError | RunFailed | Error> =>
  Effect.gen(function* () {
    const records = yield* Effect.tryPromise({
      try: async () =>
        (await Promise.all((await keptSources(dataDir)).map(async (source) => ({ source, away: await readAway(awayFile(dataDir, source)) })))).flatMap(({ source, away }) =>
          Object.entries(away).flatMap(([rel, versions]) => Object.entries(versions).map(([version, record]) => ({ source, rel, version: Number(version), record })))),
      catch: (error) => new TranscriptsError({ message: (error as Error).message }),
    });
    const lost: string[] = [];
    if (records.length === 0) return { versions: 0, looked: 0, lost };
    const nas = yield* restic;
    const kept = new Set((yield* nas.snapshots(TRANSCRIPTS_TAG)).map((snapshot) => snapshot.id));
    const listings = new Map<string, Map<string, number>>();
    const keyOf = (snapshot: string, source: string) => posix.join(snapshot, source);
    const nights = Math.ceil(new Set(records.map(({ source, record }) => keyOf(record.snapshot, source))).size / most);
    const tonight = (key: string) => createHash("sha256").update(key).digest().readUInt32BE() % nights === Math.floor(now / DAY) % nights;
    let looked = 0;
    for (const { source, rel, version, record } of records) {
      const name = `${source}/${rel} version ${version}`;
      const gone = (why: string) => {
        lost.push(`${name}: ${why}`);
        log(`PROBLEM transcripts: ${name} left this Mac, and the NAS does not hold it whole any more: ${why}`);
      };
      const short = record.snapshot.slice(0, 8);
      if (!kept.has(record.snapshot)) {
        gone(`its snapshot ${short} is gone`);
        continue;
      }
      const key = keyOf(record.snapshot, source);
      if (!tonight(key)) continue;
      looked++;
      const listed = listings.get(key) ?? (yield* filesUnder(nas, record.snapshot, inSnapshot(dataDir, join(transcriptsFolder(dataDir), source))));
      listings.set(key, listed);
      // Which of its two ways a version was stored is told by the file, which is no longer here to say.
      const store = join(transcriptsFolder(dataDir), source, rel);
      const sizes = [versionFile(store, version), pagesFile(store, version)].flatMap((file) => listed.get(inSnapshot(dataDir, file)) ?? []);
      if (sizes.length === 0) gone(`snapshot ${short} does not hold it`);
      else if (!sizes.includes(record.size)) gone(`snapshot ${short} holds ${bytes(sizes[0])} of its ${bytes(record.size)}`);
    }
    if (lost.length === 0) {
      const whole = nights === 1 ? "whole in it" : `the ${looked} whose turn it was tonight, one night of ${nights}, whole in it`;
      log(`transcripts: the ${records.length} stored ${records.length === 1 ? "version" : "versions"} that left this Mac ${records.length === 1 ? "is" : "are"} each in a snapshot the NAS still has, ${whole}`);
    }
    return { versions: records.length, looked, lost };
  });
