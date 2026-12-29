// What the NAS backup (nasBackup.ts; docs/data.md's "The NAS copy") takes through a link at the top of the archive's
// folder: the owner's journal vault is such a link (`Vault`), into the folder of iCloud Drive where it lives. restic
// stores a link as a link, which a restore could not bring the files back from; so the backup follows it, and takes the
// folder (or file) it points at as it takes the other folders (nasBackup.ts's OTHER_FOLDERS), at its path from the folder
// it shares with the archive's (~/Library/Mobile Documents/iCloud~md~obsidian/Documents/Vault as
// /Library/Mobile Documents/iCloud~md~obsidian/Documents/Vault), with the link beside it as a link. A link that points
// into the archive's folder (taken already), or at a folder holding it, is taken as the link alone.
//
// What a link points at may not answer: macOS asks once whether a program launchd runs may reach files iCloud Drive
// keeps (the nightly job's launcher, the first time it reads there; docs/data.md's "Where the data lives"), and the read
// waits until someone answers, at 06:00 as like as not. So the run first lists the folder, waiting READ_WITHIN_MS at most
// (reachable); one that does not answer, or is not there (the folder renamed, iCloud signed out), is left out that night,
// the link alone taken, no snapshot is forgotten, and the run fails at its end saying why (leftOutFailure), so the last
// snapshot holding it stays. So is one that would land in the snapshot on a name something else there has (~/Vault, with
// the archive's folder in ~ too: it would be /Vault, as its link is). What two links point at is taken once, and what
// one of the other folders holds is taken as that folder alone.
//
// A folder in a cloud drive holds files the Mac has only in the cloud: placeholders whose bytes are not on the Mac
// (iCloud Drive's, with "Optimise Mac Storage" on), which reading would make the Mac fetch, hanging the run without a
// network or failing it. restic leaves them out (ONLINE_ONLY), and the run says how many it left out of each folder it
// takes from outside the archive's folder (onlineOnly), so a snapshot missing most of a vault is never silent.

import { lstat, readlink, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { run } from "../childProcess.ts";

/** A link at the top of the archive's folder: its name there, where it says it points, and the folder or file it points at, resolved (as the link says it when it cannot be), or null when it is taken as the link alone (the top of this file). */
export interface FollowedLink {
  readonly entry: string;
  readonly to: string;
  readonly folder: string | null;
}

/** How long what a link points at, and the count of its files only in the cloud drive, may take to answer before the run goes on without it. */
export const READ_WITHIN_MS = 60_000;

/** Whether `folder` (a link's, resolved) can be listed within READ_WITHIN_MS: a child process, so one left waiting on macOS's question is stopped. */
export const reachable = (folder: string, within = READ_WITHIN_MS): Effect.Effect<boolean> =>
  run("/bin/ls", ["-a", folder]).pipe(
    Effect.as(true),
    Effect.timeoutOrElse({ duration: within, orElse: () => Effect.succeed(false) }),
    Effect.catch(() => Effect.succeed(false)),
  );

/** A followed link as the snapshot takes it: what restic is given for what it points at and where that lands, or why the link goes alone (what it points at is in the archive's folder or holds it, is one of the other folders, or would land on a name something else has). */
export interface PlacedLink extends FollowedLink {
  readonly target: string | null;
  readonly path: string | null;
  readonly alone: "inside" | "taken" | "clash" | null;
}

/** Why what `link` points at was not taken. */
export const notTaken = (link: PlacedLink): string =>
  link.alone === "clash"
    ? `${link.folder}, which ${link.entry} links to, would be ${link.path} in the snapshot, where something else already is (move one of the two)`
    : `${link.folder}, which ${link.entry} links to, is not there or did not answer within ${Math.round(READ_WITHIN_MS / 1000)} s`;

/** Why a run that did not take what some links point at (`leftOut`, at least one) fails at its end; `snapshot` is the night's, by short id, none in a dry run. */
export function leftOutFailure(leftOut: readonly PlacedLink[], { dryRun, snapshot }: { dryRun: boolean; snapshot?: string }): string {
  const where = snapshot ? `snapshot ${snapshot}` : "tonight's snapshot";
  const unanswered = leftOut.filter((link) => link.alone !== "clash").length;
  const asks = unanswered === 0 ? "" : ` If macOS asks whether life-archive-nas-backup may access files managed by iCloud Drive, allow it; the next night takes ${unanswered === 1 ? "it" : "them"}.`;
  const holds = dryRun ? "would hold" : "holds";
  return `${leftOut.map(notTaken).join("; ")}: ${where} ${holds} ${leftOut.length === 1 ? "the link" : "the links"} alone, everything else in it backed up as every night, and no snapshot ${dryRun ? "would be" : "was"} forgotten.${asks}`;
}

/**
 * The links among `entries`, the archive's top-level entries the snapshot takes (by their names in `dataDir`, resolved),
 * each with what it points at, resolved, when the backup follows it.
 */
export async function followedLinks(dataDir: string, entries: readonly string[]): Promise<FollowedLink[]> {
  const links: FollowedLink[] = [];
  for (const entry of entries) {
    const path = join(dataDir, entry);
    if (!(await lstat(path)).isSymbolicLink()) continue;
    const to = await readlink(path);
    const real = await realpath(path).catch(() => resolve(dataDir, to));
    const within = (inner: string, outer: string) => inner === outer || inner.startsWith(`${outer}/`);
    links.push({ entry, to, folder: within(real, dataDir) || within(dataDir, real) ? null : real });
  }
  return links;
}

/** What restic is told to leave out every file the Mac has only in its cloud drive: macOS's placeholders, which no other system has. */
export const ONLINE_ONLY: readonly string[] = process.platform === "darwin" ? ["--exclude-cloud-files"] : [];

/**
 * How many files and folders under `folder` the Mac has only in its cloud drive (macOS's dataless flag), as restic
 * leaves them out; a folder that is one is counted once, never looked into. Null off macOS, where there are none, or
 * when the count could not be made: the backup never fails or waits long for it.
 */
export const onlineOnly = (folder: string, platform: NodeJS.Platform = process.platform): Effect.Effect<number | null> =>
  platform !== "darwin"
    ? Effect.succeed(null)
    : run("/usr/bin/find", [folder, "-flags", "+dataless", "-print", "-prune"]).pipe(
        Effect.map(({ stdout }) => stdout.split("\n").filter(Boolean).length),
        Effect.timeoutOrElse({ duration: READ_WITHIN_MS, orElse: () => Effect.succeed(null) }),
        Effect.catch(() => Effect.succeed(null)),
      );
