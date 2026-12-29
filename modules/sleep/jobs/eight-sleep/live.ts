// The Eight Sleep routine as launchd runs it: the launchd agent that runs the module's command (../../cli.ts) every 15
// minutes through the job's own launcher (the core's server/launcher.c, built through the SDK), named after it, which
// is what macOS shows for the job. It needs no grant of its own: the archive is read through its own commands, and the mail
// through its service's command, mail-axi, in ~/.local/bin.

import { homedir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildJobLauncher, jobPath, launchdPlist, launcherPath, REPO } from "life-archive/sdk/server.ts";
import { LAUNCHD_LABEL } from "./state.ts";

/** The job's launcher: what macOS shows for it. */
export const LAUNCHER = launcherPath(LAUNCHD_LABEL);
/** The module's command, by its path from the checkout the agent runs in (its WorkingDirectory). */
export const SCRIPT = relative(REPO, fileURLToPath(new URL("../../cli.ts", import.meta.url)));
/** A run every 15 minutes, as often as the mail itself is synced: one search of the mail service's copy of it. */
export const EVERY_SECONDS = 900;

export function buildLauncher({ out = LAUNCHER }: { out?: string } = {}): Promise<"built" | "unchanged"> {
  return buildJobLauncher(LAUNCHD_LABEL, { out });
}

export function plist({ node, repo, logFile }: { node: string; repo: string; logFile: string }): string {
  return launchdPlist({
    label: LAUNCHD_LABEL,
    comment: `Eight Sleep's export, filed from the mail when it comes (${repo}, npm run module -- sleep eight-sleep, the sleep module's; ` +
      "modules/sleep/docs/eight-sleep-routine.md), a run every 15 minutes. Written by npm run module -- sleep eight-sleep install.",
    program: [node, "--no-warnings", SCRIPT, "eight-sleep", "run"],
    repo,
    path: jobPath(node, join(homedir(), ".local", "bin")),
    schedule: { everySeconds: EVERY_SECONDS },
    logFile,
  });
}
