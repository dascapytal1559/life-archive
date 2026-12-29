// This Mac's calls and Messages, every 15 minutes: the launchd agent that runs the module's command (../mac-imports.ts)
// through the job's own launcher (the core's server/launcher.c, built through the SDK), which Full Disk Access is
// given to.

import { buildJobLauncher, jobPath, launchdPlist, launcherPath, REPO } from "life-archive/sdk/server.ts";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { LAUNCHD_LABEL } from "./round.ts";

/** The job's launcher: what macOS shows for it, and the one program its Full Disk Access is given to. */
export const LAUNCHER = launcherPath(LAUNCHD_LABEL);
/**
 * Every 15 minutes, and at load. launchd starts the job only when it is not still running, and a run that finds
 * nothing new reads two numbers and exits; a run's own lock keeps one started by hand from overlapping it.
 */
export const EVERY = { everySeconds: 15 * 60 } as const;

/**
 * The module's own command (../mac-imports.ts), by its path from the checkout the agent runs in (its WorkingDirectory):
 * `modules/friend-map/jobs/mac-imports.ts` for the module under modules/, and a path that goes up out of the checkout
 * for one kept beside it.
 */
export const SCRIPT = relative(REPO, fileURLToPath(new URL("../mac-imports.ts", import.meta.url)));

/** Builds the job's launcher (`out`, for a test): "built" when there was none (its grant to be given), else "unchanged". */
export function buildLauncher({ out = LAUNCHER }: { out?: string } = {}): Promise<"built" | "unchanged"> {
  return buildJobLauncher(LAUNCHD_LABEL, { out });
}

export function plist({ node, repo, logFile }: { node: string; repo: string; logFile: string }): string {
  return launchdPlist({
    label: LAUNCHD_LABEL,
    comment: `This Mac's calls and Messages into the life archive (${repo}, npm run module -- friend-map mac-imports; docs/data.md's "This Mac's calls and Messages, every 15 minutes"), every 15 minutes. ` +
      "Its launcher is the program Full Disk Access is given to. Written by npm run module -- friend-map mac-imports install.",
    program: [node, "--no-warnings", SCRIPT, "run"],
    repo,
    path: jobPath(node),
    schedule: EVERY,
    logFile,
  });
}
