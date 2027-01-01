// npm run follow-main -- install --from <remote or address> ... [--dry-run] | uninstall:
// the launchd agent that keeps the serving checkout on main while its changes merge on another computer (followMain.ts;
// docs/running.md's "When changes merge on another computer"). Run again after a change to followMain.ts: the agent runs a
// copy of it. It goes, with followMain.ts, once the archive runs on the computer its changes merge on.

import "../../server/onPinnedNode.ts";
import "../../server/onSettings.ts";
import { copyFileSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { archiveUrl, checkoutsOf, jobNode, jobPath, pathSetting } from "../../server/dataHome.ts";
import { FOLLOW_MAIN_LAUNCHD_LABEL as LABEL, installLaunchAgent, launchdPlist, LOG_FOLDER, removeLaunchAgent, requireLaunchd, SERVER_LAUNCHD_LABEL } from "../../server/jobs.ts";
import { SERVER_LOG_FILE } from "../../server/keepRunning.ts";
import { infinitaryCommand } from "../../server/notifier/infinitary.ts";
import { onlyFor, refuseKeptByNpm } from "../../server/trialFlags.ts";

refuseKeptByNpm("follow-main");

const NAME = LABEL.replace(/^local\./, "");
const CODE = join(homedir(), ".local", "share", NAME);
const LOG_FILE = join(LOG_FOLDER, "follow-main.log");
const USAGE = "say install --from <remote or address> [--from ...] [--dry-run], or uninstall";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { from: { type: "string", multiple: true }, "dry-run": { type: "boolean" } },
});
onlyFor(["install"], "--dry-run", values["dry-run"], positionals[0]);

try {
  requireLaunchd(LABEL);
  if (positionals[0] === "install" && values.from) {
    // The checkout that serves, also when this is run from a worktree of it.
    const repo = realpathSync(checkoutsOf().at(-1)!).replace(/\/$/, "");
    const node = jobNode({ root: repo });
    const axi = infinitaryCommand(pathSetting("INFINITARY_AXI", { root: repo }));
    const text = launchdPlist({
      label: LABEL,
      comment: `Keeps ${repo} on main while its changes merge on another computer. Written by npm run follow-main -- install.`,
      program: [
        node, "--no-warnings", join(CODE, "followMain.ts"),
        "--repo", repo, "--state", join(homedir(), ".local", "state", NAME, "state.json"),
        "--service", SERVER_LAUNCHD_LABEL, "--url", `${archiveUrl({ root: repo })}/life-archive/`, "--server-log", SERVER_LOG_FILE,
        ...(axi ? ["--axi", axi] : []),
        ...values.from.flatMap((from) => ["--from", from]),
      ],
      repo,
      path: jobPath(node),
      schedule: { everySeconds: 300 },
      // git adds a line there each time main moves here, however it moved. Infinitary merges with hooks off, so no hook would say.
      watchPaths: [join(repo, ".git", "logs", "refs", "heads", "main")],
      processType: "Standard",
      logFile: LOG_FILE,
    });
    if (values["dry-run"]) console.log(text);
    else {
      mkdirSync(CODE, { recursive: true });
      copyFileSync(join(import.meta.dirname, "followMain.ts"), join(CODE, "followMain.ts"));
      console.log(`Wrote ${await installLaunchAgent(LABEL, text)} and loaded it: ${repo} follows main, logging to ${LOG_FILE}.`);
    }
  } else if (positionals[0] === "uninstall") {
    const had = await removeLaunchAgent(LABEL);
    rmSync(CODE, { recursive: true, force: true });
    rmSync(join(homedir(), ".local", "state", NAME), { recursive: true, force: true });
    console.log(`${had ? "Unloaded and deleted" : "There was no"} ${LABEL}; its log stays at ${LOG_FILE}.`);
  } else throw new Error(USAGE);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
