// The machine the archive runs on, in the words and places of its system: macOS's, else Linux's (SETUP.md's "Linux:
// what works and what does not yet"). One place, so a sentence or a folder never says a Mac's where there is none.

import { homedir } from "node:os";
import { join } from "node:path";

/** The machine in a sentence: "this Mac" on macOS, "this computer" elsewhere ("its model is not on this Mac"). */
export const thisMachine = (platform: NodeJS.Platform = process.platform): string => (platform === "darwin" ? "this Mac" : "this computer");

/** The machine as a sentence says it here. */
export const THIS_MACHINE = thisMachine();

/**
 * Where the scheduled jobs and the server, run as a service, log, each to a file of its own: macOS's own place for a
 * user's logs (~/Library/Logs/LifeArchive), else the XDG state folder's
 * (~/.local/state/life-archive/logs, or under $XDG_STATE_HOME when it names one).
 */
export function logFolder(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  if (platform === "darwin") return join(home, "Library", "Logs", "LifeArchive");
  const state = env.XDG_STATE_HOME && env.XDG_STATE_HOME.startsWith("/") ? env.XDG_STATE_HOME : join(home, ".local", "state");
  return join(state, "life-archive", "logs");
}

/** How to stop the archive's server run as a service: launchd's agent on macOS (SETUP.md's "Keep it running"), the systemd user service elsewhere. */
export const stopServerCommand = (platform: NodeJS.Platform = process.platform): string =>
  platform === "darwin" ? "launchctl bootout gui/$(id -u)/local.life-archive" : "systemctl --user stop life-archive";
