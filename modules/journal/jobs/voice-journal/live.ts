// The voice journals' transcription as launchd runs it: the launchd agent that runs the module's command (cli.ts) each
// day at 06:00, and whenever Voice Memos' folder changes, through the job's own launcher (the core's server/launcher.c,
// built through the SDK), which Full Disk Access is given to. launchd itself watches the folder (UserEventAgent's
// FSEvents, which macOS's privacy checks do not stop: tried on 2 December 2026), and starts the launcher, which lists it
// with its own grant; any change below it starts a pass (a recording arriving, Voice Memos writing its index), at most
// once a minute, and a pass that finds nothing new to take ends at once (arrival.ts says what each pass takes). The
// captain's bedtime routine starts one too, with `launchctl kickstart`, after asking for the bedtime pass (bedtime.ts):
// launchd starts the same command each time, so that ask is a file, and the launcher and this plist know nothing of it.

import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildJobLauncher, jobPath, launchdPlist, launcherPath, REPO } from "life-archive/sdk/server.ts";
import { LAUNCHD_LABEL } from "./round.ts";

/** The job's launcher: what macOS shows for it, and the one program its Full Disk Access is given to. */
export const LAUNCHER = launcherPath(LAUNCHD_LABEL);
/**
 * The module's command (../../cli.ts), which hands a run with no job named to this job's command.ts, by its path from
 * the checkout the agent runs in (its WorkingDirectory): `modules/journal/cli.ts` for the module under modules/, and a
 * path that goes up out of the checkout for one kept beside it.
 */
export const SCRIPT = relative(REPO, fileURLToPath(new URL("../../cli.ts", import.meta.url)));
/**
 * The pass at 06:00, which takes every recording made before it: the catch-all for the day's recordings, which the
 * agent's other passes leave to the bedtime pass (arrival.ts), on a night with none. Missed while the Mac slept, it
 * runs on wake.
 */
export const AT = { hour: 6, minute: 0 };

/** Builds the job's launcher (`out`, for a test): "built" when there was none (its grant to be given), else "unchanged". */
export function buildLauncher({ out = LAUNCHER }: { out?: string } = {}): Promise<"built" | "unchanged"> {
  return buildJobLauncher(LAUNCHD_LABEL, { out });
}

/** The agent's plist, for the checkout `repo` on `node`, watching Voice Memos' folder `recordings` (recordings.ts). */
export function plist({ node, repo, logFile, recordings }: { node: string; repo: string; logFile: string; recordings: string }): string {
  return launchdPlist({
    label: LAUNCHD_LABEL,
    comment: `The voice journals transcribed from Voice Memos (${repo}, npm run module -- journal, the journal module's; docs/features.md's "Voice journals, transcribed overnight"), ` +
      "each day at 06:00 and whenever Voice Memos' folder changes (taking a recording as it arrives only at night). Its launcher is the program Full Disk Access is given to. " +
      "Written by npm run module -- journal install.",
    program: [node, "--no-warnings", SCRIPT, "run"],
    repo,
    path: jobPath(node),
    schedule: AT,
    watchPaths: [recordings],
    // A Background job's children keep its priority (4) and its throttled disk: on a busy Mac Nemotron's 21 GB model
    // then does not load and answer within its time limit (voiceTools.ts's nemotronTimeoutMs).
    processType: "Standard",
    logFile,
  });
}
