// The checker as launchd runs it: the launchd agent that runs the module's command (../../cli.ts) every 15 minutes
// through the job's own launcher (the core's server/launcher.c, built through the SDK), named after it, which is what
// macOS shows for the job. It needs no grant of its own: it reads the vault over the tailnet and drives the export
// browser, which it starts behind the owner's windows.

import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildJobLauncher, jobPath, launchdPlist, launcherPath, REPO } from "life-archive/sdk/server.ts";
import { LAUNCHD_LABEL } from "./state.ts";

export const LAUNCHER = launcherPath(LAUNCHD_LABEL);
/** The module's command, by its path from the checkout the agent runs in (its WorkingDirectory). */
export const SCRIPT = relative(REPO, fileURLToPath(new URL("../../cli.ts", import.meta.url)));
/** A run every 15 minutes: most find nothing due and touch nothing; the budget (budget.ts) is what spaces the checks. */
export const EVERY_SECONDS = 900;

export function buildLauncher({ out = LAUNCHER }: { out?: string } = {}): Promise<"built" | "unchanged"> {
  return buildJobLauncher(LAUNCHD_LABEL, { out });
}

export function plist({ node, repo, logFile }: { node: string; repo: string; logFile: string }): string {
  return launchdPlist({
    label: LAUNCHD_LABEL,
    comment: `Gift card balances, checked on the export browser (${repo}, npm run module -- gift-cards check, the gift cards module's; ` +
      "modules/gift-cards/jobs/balance-check/README.md), a run every 15 minutes. Written by npm run module -- gift-cards check install.",
    program: [node, "--no-warnings", SCRIPT, "check"],
    repo,
    path: jobPath(node),
    schedule: { everySeconds: EVERY_SECONDS },
    logFile,
  });
}
