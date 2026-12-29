// The signed-in set's browser (docs/site-host.md's "The signed-in set"): the one long-running container of the site
// host, which stays signed in to the sites its owner signed in to through the view. It runs, and keeps running:
//
//   Chromium   on a display of its own, its profile in PROFILE (a folder of the host's, so sign-ins outlive the
//              container), restarted when it stops; no sync, no saved passwords, no Google sign-in (browser.ts's flags)
//   DevTools   on its own loopback only, and forwarded to FORWARD_PORT for the bridges, on its address on the set's
//              private network alone (SITE_PRIVATE_SUBNET's; signed-in-gate.sh), which holds the bridges and nothing
//              else; a connection whose first request does not bear the forwarder's token (cdp.ts's bearsToken, the
//              host's forwarder/token, which the browser and the bridges alone can read) is refused
//   the view   only while switched on (SIGUSR1 on, SIGUSR2 off; signed-in-gate.sh's `view`): x11vnc on the display,
//              asking the password the gate made for this time it was switched on (VIEW_PASSWORD, read once and
//              deleted), behind noVNC's web page on VIEW_PORT, on its address on the set's walled network alone
//              (SITE_WEB_SUBNET's), which the host publishes on its own loopback alone and Tailscale Serve carries to
//              the owner's devices while it is on. Where he signs in, and clears a site's question.
//
// The host's wall (firewall.sh) also refuses both ports, and the view's on the host's loopback, to every program of the
// host's but root's (Docker's proxy, Tailscale Serve). It holds no password of a site's: the bridge types a saved login
// (login.ts) and is the only one that can read them. Plain TypeScript run by Node's own type stripping, with no package
// (session.ts says why).

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { CHROMIUM_FLAGS, startDisplay } from "./browser.ts";
import { forwarder, forwarderToken } from "./cdp.ts";

const PROFILE = process.env.SITE_PROFILE ?? "/profile";
const DOWNLOADS = process.env.SITE_DOWNLOADS ?? "/downloads";
const CHROMIUM = process.env.SITE_CHROMIUM ?? "/usr/bin/chromium";
const DISPLAY = ":99";
/** Chromium's DevTools, on its loopback; the forwarder the bridge reaches it by; the view's web page. */
const DEVTOOLS_PORT = 9222;
export const FORWARD_PORT = 9223;
export const VIEW_PORT = 6080;
/** Where the gate leaves the view's password before switching it on, and where the view says it is on. */
const VIEW_PASSWORD = "/tmp/view.pass";
const VIEW_ON = "/tmp/view.on";

const say = (line: string) => console.error(`${new Date().toISOString()} ${line}`);

/** This container's address on the network whose subnet (a.b.c.d/n) the environment variable `name` gives. */
function addressIn(name: string): string {
  const subnet = process.env[name] ?? "";
  const match = /^(\d+)\.(\d+)\.(\d+)\.(\d+)\/(\d+)$/.exec(subnet);
  if (!match) throw new Error(`${name} names no subnet (a.b.c.d/n): ${JSON.stringify(subnet)}`);
  // An address's network part: its number with the host's bits taken off.
  const network = (address: string) => Math.floor(address.split(".").reduce((sum, part) => sum * 256 + Number(part), 0) / 2 ** (32 - Number(match[5])));
  const wanted = network(match.slice(1, 5).join("."));
  const address = Object.values(networkInterfaces()).flat().find((one) => one?.family === "IPv4" && network(one.address) === wanted)?.address;
  if (!address) throw new Error(`this container has no address in ${subnet} (${name})`);
  return address;
}

const TOKEN = forwarderToken();
const PRIVATE_ADDRESS = addressIn("SITE_PRIVATE_SUBNET");
const WEB_ADDRESS = addressIn("SITE_WEB_SUBNET");

await startDisplay(DISPLAY);
mkdirSync(PROFILE, { recursive: true });

/**
 * The profile's last exit marked clean. Chromium restores the last session on a start (its policy), and with it the
 * sign-ins that last a session, but not after an exit it calls a crash, which every stop but its own quit is (the host
 * losing its power, the container killed). Before each start, so a sign-in outlives those too.
 */
function markCleanExit(): void {
  const file = join(PROFILE, "Default", "Preferences");
  let preferences: { profile?: Record<string, unknown> };
  try {
    preferences = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return; // a new profile, or one Chromium will make again
  }
  preferences.profile = { ...preferences.profile, exit_type: "Normal", exited_cleanly: true };
  writeFileSync(file, JSON.stringify(preferences));
}

/** Chromium asked to quit as its own menu would (DevTools' Browser.close), so it saves its session; false when it could not be asked. */
async function quitChromium(): Promise<boolean> {
  try {
    const { webSocketDebuggerUrl } = (await fetch(`http://127.0.0.1:${DEVTOOLS_PORT}/json/version`).then((answer) => answer.json())) as { webSocketDebuggerUrl?: string };
    if (!webSocketDebuggerUrl) return false;
    const socket = new WebSocket(webSocketDebuggerUrl);
    await new Promise((done, fail) => {
      socket.addEventListener("open", done, { once: true });
      socket.addEventListener("error", fail, { once: true });
    });
    socket.send(JSON.stringify({ id: 1, method: "Browser.close" }));
    return true;
  } catch {
    return false;
  }
}

let chromium: ChildProcess | null = null;
let stopping = false;
function startChromium(): void {
  // Chromium's marks that a profile is in use, left by one that did not quit (a container removed, the host lost its
  // power): they name the container it ran in, which another Chromium takes for a profile in use elsewhere, and waits.
  // This container is the profile's only user (the deploy runs one), so they are taken away before each start. No
  // address is given it to open: one would stand in place of the last session's, which its policy restores
  // (chromium-policy.json), and with it the sites' sign-ins that last a session.
  for (const mark of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) rmSync(join(PROFILE, mark), { force: true });
  markCleanExit();
  chromium = spawn(
    CHROMIUM,
    [`--remote-debugging-port=${DEVTOOLS_PORT}`, `--user-data-dir=${PROFILE}`, "--window-size=1280,900", `--download-default-directory=${DOWNLOADS}`, ...CHROMIUM_FLAGS],
    { stdio: "ignore", env: { ...process.env, DISPLAY, HOME: PROFILE } },
  );
  say(`Chromium started (${chromium.pid})`);
  chromium.once("close", (code) => {
    if (stopping) return;
    say(`Chromium stopped (exit ${code}); starting it again in 5 s`);
    setTimeout(startChromium, 5000);
  });
}
startChromium();

// The forwarder (cdp.ts's): DevTools on the loopback, for a connection to FORWARD_PORT whose first request bears the token.
forwarder({ token: TOKEN, devtoolsPort: DEVTOOLS_PORT }).listen(FORWARD_PORT, PRIVATE_ADDRESS, () => say(`the forwarder: on ${PRIVATE_ADDRESS}:${FORWARD_PORT}, its token asked`));

// The view, while it is on: switched on again with each password the gate leaves (x11vnc reads it and deletes it).
let view: ChildProcess[] = [];
let viewTurn: Promise<void> = Promise.resolve();
/** `step` once every switch of the view before it has finished. */
function inTurn(step: () => Promise<void>): void {
  viewTurn = viewTurn.then(step).catch((error: Error) => say(`the view: ${error.message}`));
}

/** `command` started, or why it could not be. */
function started(command: string, args: string[]): Promise<ChildProcess> {
  return new Promise((done, fail) => {
    const one = spawn(command, args, { stdio: "ignore" });
    one.once("spawn", () => done(one));
    one.once("error", fail);
  });
}

/** Each of `ones` gone: asked to stop, and killed when it has not after 5 s. */
function stopAll(ones: ChildProcess[]): Promise<unknown> {
  return Promise.all(ones.map((one) => new Promise<void>((done) => {
    if (one.exitCode !== null || one.signalCode !== null) return done();
    const kill = setTimeout(() => one.kill("SIGKILL"), 5000);
    one.once("exit", () => {
      clearTimeout(kill);
      done();
    });
    one.kill("SIGTERM");
  })));
}

async function viewOn(): Promise<void> {
  if (!existsSync(VIEW_PASSWORD)) return say("the view: no password was left for it, so it stays as it was");
  await viewOff();
  const pair = await Promise.allSettled([
    started("x11vnc", ["-display", DISPLAY, "-localhost", "-passwdfile", `rm:${VIEW_PASSWORD}`, "-forever", "-shared", "-quiet", "-rfbport", "5900"]),
    started("websockify", ["--web", "/usr/share/novnc", `${WEB_ADDRESS}:${VIEW_PORT}`, "127.0.0.1:5900"]),
  ]);
  const up = pair.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
  const failed = pair.find((one) => one.status === "rejected");
  if (failed) {
    await stopAll(up);
    return say(`the view: stays off, as it could not be started (${(failed.reason as Error).message})`);
  }
  view = up;
  writeFileSync(VIEW_ON, "");
  say("the view: on, its password asked");
}
async function viewOff(): Promise<void> {
  const old = view;
  view = [];
  rmSync(VIEW_ON, { force: true });
  await stopAll(old);
  if (old.length > 0) say("the view: off");
}
process.on("SIGUSR1", () => inTurn(viewOn));
process.on("SIGUSR2", () => inTurn(viewOff));

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    stopping = true;
    inTurn(viewOff);
    // Chromium quit as its own menu would, so the profile saves its session and sign-ins; a signal if it cannot be asked.
    chromium?.once("close", () => process.exit(0));
    void quitChromium().then((asked) => {
      if (!asked) chromium?.kill("SIGTERM");
    });
    setTimeout(() => process.exit(0), 20_000).unref();
  });
}
