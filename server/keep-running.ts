// Keeps the archive's server running on macOS, as a per-user launchd agent (keepRunning.ts; SETUP.md's "Keep it
// running"), run in this checkout on the archive its .env.local names:
//
//   npm run keep-running -- install      builds the agent's launcher (life-archive, what macOS shows for it), writes
//                                        the agent and loads it, which starts the server (and restarts one it ran);
//                                        --dry-run prints it
//   npm run keep-running -- uninstall    stops the server, unloads the agent and deletes it and its launcher
//
// On Linux a systemd user service keeps it running instead (SETUP.md).

import "./onPinnedNode.ts";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { archiveFolder, archiveVolume, jobNode, namedArchiveFolder, REPO } from "./dataHome.ts";
import { installLaunchAgent, launcherPath, removeLaunchAgent, requireLaunchd, SERVER_LAUNCHD_LABEL } from "./jobs.ts";
import { SERVER_LOG_FILE, serverPlist } from "./keepRunning.ts";
import { onlyFor, refuseKeptByNpm } from "./trialFlags.ts";
import { isOpen } from "./volume/volume.ts";

refuseKeptByNpm("keep-running");

// The one command that runs on a locked archive: the agent it installs is what serves the page that unlocks it, the
// first time too. Its settings are on the volume then, and it needs none of them.
const volume = archiveVolume();
const locked = volume !== null && !isOpen(volume);
if (!locked) await import("./onSettings.ts");

const { values, positionals } = parseArgs({ allowPositionals: true, options: { "dry-run": { type: "boolean" } } });
const command = positionals[0];
onlyFor(["install"], "--dry-run", values["dry-run"], command);
const plistFile = join(homedir(), "Library", "LaunchAgents", `${SERVER_LAUNCHD_LABEL}.plist`);

try {
  if (command === "install") {
    requireLaunchd(SERVER_LAUNCHD_LABEL);
    // The server runs this checkout on its archive: one with no archive's folder would serve nothing.
    const folder = locked ? namedArchiveFolder()! : archiveFolder();
    if (!locked && !existsSync(folder)) throw new Error(`there is no archive's folder at ${folder}: install from the checkout that serves the archive`);
    const text = serverPlist({ node: jobNode(), repo: REPO.replace(/\/$/, ""), tools: [join(homedir(), ".local", "bin")] });
    if (values["dry-run"]) {
      console.log(`Would build ${launcherPath(SERVER_LAUNCHD_LABEL)} and write ${plistFile}:\n${text}`);
    } else {
      await installLaunchAgent(SERVER_LAUNCHD_LABEL, text);
      console.log(`Wrote ${plistFile} and loaded it: launchd keeps ${REPO} serving ${folder}, logging to ${SERVER_LOG_FILE}.`);
      console.log(`The first time it reads a cloud folder (Google Drive, iCloud Drive), macOS asks whether "life-archive" may: allow it. The server waits for the answer before it serves.`);
    }
  } else if (command === "uninstall") {
    const had = await removeLaunchAgent(SERVER_LAUNCHD_LABEL);
    console.log(`${had ? "Stopped the server, unloaded and deleted" : "There was no"} ${plistFile}; deleted ${launcherPath(SERVER_LAUNCHD_LABEL)}.`);
  } else {
    throw new Error(`${command === undefined ? "say what to do" : `unknown command ${command}`}: install [--dry-run] or uninstall`);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
