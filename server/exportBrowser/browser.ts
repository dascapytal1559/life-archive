// The export browser (docs/data.md's "Exports on this Mac"): a Chrome of the archive's jobs' own, never the owner's
// everyday one, that a job signed in to a site drives on this machine: friend map's export rounds, another
// module's job. Its own app (Chrome Beta, so macOS never takes it for his Chrome, nor sends his clicked links to it), its
// own profile in the archive's folder (signed in to each site by him, once), and DevTools on this machine's loopback
// alone while a job holds it: started for the job with --remote-debugging-port, so no prompt asks anyone to allow it,
// and quit when the job is done. Its window opens behind his and is minimized as the job takes it (Tab.local), and its
// pages go on drawing with the display asleep (browserFlags), so a dialog opens at night as by day. A site's
// password is typed by the job's bridge from the vault, never filled by Chrome: Chrome fills a saved password only into
// a window that has the keyboard focus, which no window has at night.
//
// One job at a time: each takes the browser's hold first (hold.ts, whose takeExportBrowser is the one door a job
// starts it through). Ours and his are told apart by DevTools: a browser on its profile started with its DevTools port
// is a job's, one on its profile without it he opened by hand (openByHand, to sign in), and a job never drives or
// quits that one. Its profile and downloads are always in the archive's folder's export-browser/, which the NAS backup
// leaves out, so its sign-ins never go there. Which app and which port are the core's settings (`exportBrowser`;
// docs/settings.md), read afresh by each job. A plain native helper (docs/effect.md, "Which side of the rule").

import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Data } from "effect";
import { settings } from "../settings.ts";

export interface ExportBrowser {
  /** The app: its .app folder on macOS, or its program. */
  readonly app: string;
  /** Its folder in the archive's folder: its profile, its downloads and its hold. */
  readonly folder: string;
  /** Its own profile (Chrome's user data directory). */
  readonly profile: string;
  /** Its DevTools port, on 127.0.0.1 alone: a job's and an agent's session's holder's, never an agent's. */
  readonly port: number;
  /** The agents' door to its DevTools, on 127.0.0.1 alone, while an agent's session holds it (door.ts). */
  readonly doorPort: number;
  /** Where its downloads go, its jobs' alone. */
  readonly downloads: string;
}

/** The browser's settings (settings.json's `exportBrowser`): an app of null is the first Chrome Beta found. */
export interface BrowserSettings {
  readonly app?: string | null;
  readonly port?: number;
  readonly doorPort?: number;
}

/** Where the export browser lives in the archive's folder: its profile, its downloads and its hold. */
export const BROWSER_FOLDER = "export-browser";

/** The first Chrome Beta found: /Applications's, then the owner's own Applications; elsewhere, its usual program. */
export function defaultApp(os = process.platform, home = homedir(), exists = existsSync): string {
  if (os !== "darwin") return "/usr/bin/google-chrome-beta";
  const apps = ["/Applications/Google Chrome Beta.app", join(home, "Applications", "Google Chrome Beta.app")];
  return apps.find((app) => exists(app)) ?? apps[0]!;
}

/** The export browser of the archive kept at `dataDir`, as its settings (`given`, the archive's unless a test's) name it. */
export function exportBrowser(dataDir: string, given: BrowserSettings = settings().exportBrowser): ExportBrowser {
  const folder = join(dataDir, BROWSER_FOLDER);
  return {
    app: given.app ?? defaultApp(),
    folder,
    profile: join(folder, "profile"),
    port: given.port ?? 4657,
    doorPort: given.doorPort ?? 4658,
    downloads: join(folder, "downloads"),
  };
}

/** Chrome's flags for its profile, whoever opens it: its own profile, and no first-run questions. */
function profileFlags(browser: ExportBrowser): string[] {
  return [`--user-data-dir=${browser.profile}`, "--no-first-run", "--no-default-browser-check", "--hide-crash-restore-bubble"];
}

/**
 * Chrome's flags for a job: its profile, its DevTools, and its pages drawn and never backgrounded, since its window is
 * out of sight and no one may be at the Mac. --disable-frame-rate-limit keeps Chrome's frame clock running while the
 * display sleeps: macOS stops it otherwise, so a page's requestAnimationFrame never fires, and a dialog that opens with
 * an animation (Discord's settings, say) never opens, though the page says it is visible and focused.
 */
export function browserFlags(browser: ExportBrowser): string[] {
  return [
    ...profileFlags(browser),
    `--remote-debugging-port=${browser.port}`,
    "--remote-debugging-address=127.0.0.1",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--disable-frame-rate-limit",
  ];
}

/** The endpoint a job reaches it at (Tab.local's). */
export const endpointOf = (browser: ExportBrowser) => `127.0.0.1:${browser.port}`;

/** The DevTools WebSocket the browser answers with, or null when nothing answers at its port. */
export async function answering(browser: ExportBrowser): Promise<string | null> {
  try {
    const version = (await fetch(`http://${endpointOf(browser)}/json/version`, { signal: AbortSignal.timeout(3000) }).then((answer) => answer.json())) as { webSocketDebuggerUrl?: unknown };
    return typeof version.webSocketDebuggerUrl === "string" ? version.webSocketDebuggerUrl : null;
  } catch {
    return null;
  }
}

/** The processes (pid) running the browser's profile, by hand or for a job. */
export const profileProcesses = (browser: ExportBrowser): Promise<number[]> => processesWith([`--user-data-dir=${browser.profile}`]);

/** Those a job started: its profile with its DevTools port. */
export const jobProcesses = (browser: ExportBrowser): Promise<number[]> => processesWith([`--user-data-dir=${browser.profile}`, `--remote-debugging-port=${browser.port}`]);

/** The processes (pid) with every one of `flags` on their command line, none of Chrome's own helpers among them. */
async function processesWith(flags: readonly string[]): Promise<number[]> {
  const { stdout } = await promisify(execFile)("/bin/ps", ["-axo", "pid=,args="], { maxBuffer: 16 * 1024 * 1024 });
  return stdout.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!match || !flags.every((flag) => `${match[2]} `.includes(`${flag} `)) || match[2]!.includes("--type=")) return [];
    return [Number(match[1])];
  });
}

/**
 * Why the browser could not be had, by `reason`: "by-hand", its profile open without DevTools (the owner signing in,
 * say), which is his to quit; "port-taken", something else answers at its port; "no-app", its app is not there;
 * "no-devtools", it started but its DevTools did not answer in time; "failed", its start failed otherwise; "no-hold",
 * its hold could not be taken (hold.ts: the lock tool failed).
 */
export class BrowserUnavailable extends Data.TaggedError("ExportBrowserUnavailable")<{
  readonly message: string;
  readonly reason: "by-hand" | "port-taken" | "no-app" | "no-devtools" | "failed" | "no-hold";
}> {}

/**
 * The browser started for a job, behind every other window (macOS's `open -g`), and whether one had to be quit first: a
 * browser a job left running (one that crashed, say) is never adopted, since what that job started may still be driving
 * it. Refused when its profile is open without DevTools, or when something else answers at its port. One that does not
 * answer in time is quit. Only for a job that holds the browser's hold (hold.ts's takeExportBrowser): a browser of a
 * job's found by it is no job's any more.
 */
export async function startBrowser(browser: ExportBrowser, waitMs = 45_000): Promise<{ leftover: boolean }> {
  const leftover = (await jobProcesses(browser)).length > 0;
  if (leftover && !(await quitBrowser(browser, waitMs))) {
    throw new BrowserUnavailable({ reason: "failed", message: "a job left the export browser running, and it would not quit to be started anew" });
  }
  if (await answering(browser)) {
    throw new BrowserUnavailable({ reason: "port-taken", message: `something else answers at 127.0.0.1:${browser.port}, the export browser's port: set exportBrowser.port in settings.json to a free one` });
  }
  if ((await profileProcesses(browser)).length > 0) {
    throw new BrowserUnavailable({ reason: "by-hand", message: "the export browser is open without its DevTools (by hand, to sign in, say): quit it, and the next job opens it" });
  }
  if (!existsSync(browser.app)) {
    throw new BrowserUnavailable({ reason: "no-app", message: `there is no ${browser.app}: install Chrome Beta, or name the export browser's app in settings.json's exportBrowser.app` });
  }
  await mkdir(browser.profile, { recursive: true, mode: 0o700 });
  await mkdir(browser.downloads, { recursive: true, mode: 0o700 });
  if (browser.app.endsWith(".app")) await promisify(execFile)("/usr/bin/open", ["-g", "-n", "-a", browser.app, "--args", ...browserFlags(browser), "about:blank"]);
  else spawn(browser.app, [...browserFlags(browser), "about:blank"], { detached: true, stdio: "ignore" }).unref();
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    if (await answering(browser)) return { leftover };
    await new Promise((done) => setTimeout(done, 500));
  }
  await quitBrowser(browser);
  throw new BrowserUnavailable({ reason: "no-devtools", message: `the export browser did not open its DevTools within ${waitMs / 1000} seconds` });
}

/**
 * Quits the browser a job started (never one open by hand) gently (DevTools' Browser.close, as a person's Quit: its
 * profile saved), waiting for its processes to end; one that does not answer, or has not ended in `waitMs`, is told to
 * end (SIGTERM, its own processes by their pids), and given `waitMs` more. Whether it ended.
 */
export async function quitBrowser(browser: ExportBrowser, waitMs = 45_000): Promise<boolean> {
  const gone = async () => {
    const until = Date.now() + waitMs;
    for (;;) {
      if ((await jobProcesses(browser)).length === 0) return true;
      if (Date.now() >= until) return false;
      await new Promise((done) => setTimeout(done, Math.min(1000, waitMs)));
    }
  };
  const address = await answering(browser);
  if (address && (await jobProcesses(browser)).length > 0) {
    await new Promise<void>((done) => {
      const socket = new WebSocket(address);
      const end = () => (socket.close(), done());
      socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method: "Browser.close" })));
      socket.addEventListener("message", end);
      socket.addEventListener("close", () => done());
      socket.addEventListener("error", () => done());
      setTimeout(end, 10_000).unref();
    });
    if (await gone()) return true;
  }
  for (const pid of await jobProcesses(browser)) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // It ended meanwhile.
    }
  }
  return gone();
}

/**
 * The browser opened for its owner, in front and without its DevTools, to sign in to a site or clear what a job stopped
 * at: "running" when it runs already (a job's, or his), and nothing is opened. Elsewhere than macOS it is his to open
 * (the error says how). He quits it after: a job cannot use it while it is open by hand.
 */
export async function openByHand(browser: ExportBrowser): Promise<"opened" | "running"> {
  if ((await profileProcesses(browser)).length > 0) return "running";
  const flags = profileFlags(browser);
  if (process.platform !== "darwin") throw new Error(`open it yourself: ${browser.app} ${flags.join(" ")}`);
  await promisify(execFile)("/usr/bin/open", ["-n", "-a", browser.app, "--args", ...flags]);
  return "opened";
}
