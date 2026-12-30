// The server's own launchd agent, which keeps it running on macOS (`npm run keep-running`, keep-running.ts; SETUP.md's
// "Keep it running"): the plist, through the job's launcher like every agent of the archive's (jobs.ts, launcher.c),
// so macOS shows it as life-archive.

import { join } from "node:path";
import { jobPath } from "./dataHome.ts";
import { launchdPlist, LOG_FOLDER, SERVER_LAUNCHD_LABEL } from "./jobs.ts";

/** Where the server logs, beside the jobs. */
export const SERVER_LOG_FILE = join(LOG_FOLDER, "server.log");

/**
 * The agent: `node server/main.ts` in the checkout `repo`, started at login and again whenever it stops, with `tools`
 * (where the programs it runs are, such as ~/.local/bin) on its PATH after node's own folder.
 */
export function serverPlist({ node, repo, tools, logFile = SERVER_LOG_FILE }: { node: string; repo: string; tools: string[]; logFile?: string }): string {
  return launchdPlist({
    label: SERVER_LAUNCHD_LABEL,
    comment: `The life archive's server (${repo}, server/main.ts): the only process that opens the archive; kept running by launchd, started again whenever it exits (kickstart -k restarts it). Written by npm run keep-running -- install.`,
    program: [node, "server/main.ts"],
    repo,
    path: jobPath(node, ...tools),
    schedule: { keepAlive: true },
    processType: "Interactive",
    whileLocked: "serve the page",
    logFile,
  });
}
