// The inspirations' visits on this Mac (host.ts's "mac"), the captain's call of 1 December 2026 ("Move instagram to
// whichever thing is replace cua space": the platform exports had moved to this Mac the day before). Everything a
// visit does here is logged out and kept apart from the owner's own:
//
//   shell     each command in /bin/sh, in a folder of the visits' own (visitsHome: the user's cache, never their home
//             folder), given that folder as its HOME and a bare environment (PATH, a locale, the temporary folder):
//             so curl reads no .curlrc and yt-dlp no configuration or cookie of the owner's, and nothing of the
//             archive's settings or keys reaches them. A command and every process it starts is stopped past its time
//   yt-dlp    pinned by version and by the SHA-256 its release publishes (ytdlp.ts's YT_DLP_BUILDS: the macOS build, or
//             Linux's on x86-64), fetched into the visits' folder once and checked before every use
//   browser   a headless Chrome (or Chromium) of each visit's own: a profile made for it in the temporary folder and
//             removed as it ends, signed in to nothing, no sync, no keychain (a mock one, so macOS asks nothing), on
//             DevTools at the loopback alone; no window, so nothing comes up on the owner's screen. It is read by the
//             same semantic outline as the site host's (the core's Tab, the SDK's BrowserTab), never its DOM
//
// A file "brought out" is a file already here: it is copied into the caller's folder.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { Effect, type Scope } from "effect";
import { BROWSER_CALL_MS, spawnScoped, BrowserTab } from "life-archive/sdk/server.ts";
import type { HostBrowser, Reach, VisitHost } from "./host.ts";
import { longTime, VisitFailed } from "./host.ts";
import { installChecked, VISIT_BUDGETS, ytDlpBuild } from "./ytdlp.ts";

/** The browser's window: as tall as a post. */
const WIDTH = 620;
const HEIGHT = 740;
/** How long a browser is given to open its DevTools. */
const START_MS = 30_000;

/** Where the visits keep their own: XDG_CACHE_HOME's, else ~/.cache's, life-archive/inspirations-visits. */
export function visitsHome(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "life-archive", "inspirations-visits");
}

/** The environment a visit's command gets: a PATH, a locale, the temporary folder, and the visits' folder as its HOME. */
export function visitEnv(home: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { PATH: env.PATH || ["/usr/local/bin", "/usr/bin", "/bin"].join(delimiter), HOME: home, LANG: "en_US.UTF-8", TMPDIR: tmpdir() };
}

/** The Chrome the visits use: the setting's, else Google Chrome's (macOS), else the first Chrome or Chromium on the PATH. */
export function chromeProgram(given: string | undefined, os = process.platform, env: NodeJS.ProcessEnv = process.env, exists = existsSync): string | null {
  if (given) return given;
  if (os === "darwin") {
    const app = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    return exists(app) ? app : null;
  }
  const dirs = (env.PATH ?? "").split(delimiter).filter((dir) => dir.startsWith("/"));
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = dirs.map((dir) => join(dir, name)).find((file) => exists(file));
    if (found) return found;
  }
  return null;
}

/** The flags of a visit's browser: headless, its own profile, DevTools on the loopback at a port it picks, nothing of anyone's. */
export function chromeFlags(profile: string): string[] {
  return [
    "--headless=new",
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    "--remote-debugging-address=127.0.0.1",
    `--window-size=${WIDTH},${HEIGHT}`,
    "--lang=en-US",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--password-store=basic",
    "--use-mock-keychain",
    "--disable-features=Translate,MediaRouter,OptimizationHints",
    "about:blank",
  ];
}

/**
 * A command in /bin/sh in `home` (see the top), given `seconds`: what it printed (its output and its errors, as they
 * came), or why it failed; past its time it and every process it started are stopped, a timedOut failure.
 */
export const runHere = (home: string, command: string, seconds: number, what = command.split(" ")[0]): Effect.Effect<string, VisitFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const { child, exited } = yield* spawnScoped(() => spawn("/bin/sh", ["-c", command], { cwd: home, env: visitEnv(home), detached: true, stdio: ["ignore", "pipe", "pipe"] }));
      // Its whole group, whatever it started (yt-dlp's own processes), stopped as the command ends however it ends.
      yield* Effect.addFinalizer(() => Effect.sync(() => stopGroup(child)));
      let output = "";
      let failedToStart: Error | null = null;
      const keep = (chunk: Buffer) => (output = (output + chunk.toString("utf8")).slice(-1_000_000));
      child.stdout!.on("data", keep);
      child.stderr!.on("data", keep);
      child.on("error", (error) => (failedToStart ??= error));
      const ended = yield* exited.pipe(Effect.timeoutOption(seconds * 1000));
      if (ended._tag === "None") return yield* new VisitFailed({ message: `on this Mac, ${what} took longer than the ${longTime(seconds * 1000)} it was given`, timedOut: true });
      if (failedToStart) return yield* new VisitFailed({ message: `on this Mac, ${what} could not start: ${(failedToStart as Error).message}` });
      if (ended.value.code !== 0) return yield* new VisitFailed({ message: `on this Mac, ${what} failed: ${output.trim().split("\n").slice(-3).join(" ").slice(0, 300) || `exit ${ended.value.code ?? ended.value.signal}`}` });
      return output.trim();
    }),
  );

function stopGroup(child: ChildProcess): void {
  try {
    if (child.pid) process.kill(-child.pid, "SIGKILL");
  } catch {
    // its group has ended
  }
}

/** A promise of the browser's, given its own time: its refusal or failure said as the host's. */
const call = <A>(what: string, promise: () => Promise<A>) =>
  Effect.tryPromise({ try: promise, catch: (error) => new VisitFailed({ message: `this Mac's browser ${what}: ${(error as Error).message}` }) }).pipe(
    Effect.timeoutOrElse({ duration: BROWSER_CALL_MS, orElse: () => Effect.fail(new VisitFailed({ message: `this Mac's browser ${what} took longer than ${longTime(BROWSER_CALL_MS)}`, timedOut: true })) }),
  );

/** The port the browser wrote to its profile's DevToolsActivePort once its DevTools was listening, waited for. */
const devToolsPort = (profile: string, exited: () => boolean) =>
  Effect.gen(function* () {
    const until = Date.now() + START_MS;
    while (Date.now() < until) {
      if (exited()) return yield* new VisitFailed({ message: "this Mac's browser stopped as it started" });
      const port = yield* Effect.promise(() => readFile(join(profile, "DevToolsActivePort"), "utf8").then((text) => Number(text.split("\n")[0]), () => 0));
      if (port > 0) return port;
      yield* Effect.sleep("200 millis");
    }
    return yield* new VisitFailed({ message: `this Mac's browser did not open its DevTools within ${longTime(START_MS)}`, timedOut: true });
  });

/** A headless browser of the visit's own (see the top), for the scope: its profile removed and its processes stopped as it ends. */
export const macBrowser = (program: string): Effect.Effect<HostBrowser, VisitFailed, Scope.Scope> =>
  Effect.gen(function* () {
    const profile = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "life-archive-inspirations-browser-"))),
      (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
    );
    const { child, ended } = yield* spawnScoped(() => spawn(program, chromeFlags(profile), { stdio: "ignore", detached: true }));
    yield* Effect.addFinalizer(() => Effect.sync(() => stopGroup(child)));
    let failedToStart: Error | null = null;
    child.on("error", (error) => (failedToStart ??= error));
    const port = yield* devToolsPort(profile, () => ended() || failedToStart !== null).pipe(
      Effect.mapError((error) => (failedToStart ? new VisitFailed({ message: `this Mac's browser (${program}) could not start: ${(failedToStart as Error).message}` }) : error)),
    );
    const tab = yield* call("could not be reached", () => BrowserTab.attach(`127.0.0.1:${port}`, null, null));
    yield* Effect.addFinalizer(() => Effect.sync(() => tab.detach()));
    return {
      navigate: (url) => call("could not open the page", () => tab.navigate(url)),
      look: ({ query, screenshot }) =>
        Effect.map(call("could not read the page", () => tab.look(query, false, screenshot)), (look) => ({ outline: look.outline, title: look.title, refs: look.refs, image: look.image ?? null })),
      click: (ref) => Effect.asVoid(call("could not click", () => tab.click(ref))),
    } satisfies HostBrowser;
  });

/** This Mac as a host the visits run on, keeping its own in `home`, its browser `chrome` (null: none found). */
export function macHost(home: string, chrome: string | null): VisitHost {
  const build = ytDlpBuild();
  // As /bin/sh expands it, HOME being the visits' folder.
  const ytDlpBin = "$HOME/bin/yt-dlp";
  return {
    name: "this Mac",
    at: "on this Mac",
    run: (command, seconds, what) => runHere(home, command, seconds, what),
    bringOut: (path, folder, ms) =>
      Effect.tryPromise({ try: () => copyFile(path, join(folder, basename(path))), catch: (error) => new VisitFailed({ message: `the ${basename(path)} could not be copied: ${(error as Error).message}` }) }).pipe(
        Effect.timeoutOrElse({ duration: ms, orElse: () => Effect.fail(new VisitFailed({ message: `copying the ${basename(path)} took longer than ${longTime(ms)}`, timedOut: true })) }),
        Effect.as(join(folder, basename(path))),
      ),
    ytDlp: build
      ? Effect.as(runHere(home, installChecked(ytDlpBin, build.url, build.sha256), VISIT_BUDGETS.installSeconds, "fetching yt-dlp"), `"${ytDlpBin}"`)
      : Effect.fail(new VisitFailed({ message: `yt-dlp has no pinned build for ${process.platform} on ${process.arch} here: the visits need macOS, or Linux on x86-64` })),
    browser: chrome
      ? macBrowser(chrome)
      : Effect.fail(new VisitFailed({ message: "this Mac has no Chrome for the visits: install Google Chrome (or Chromium), or name its program in settings.json's inspirations.chrome" })),
  };
}

/** This Mac, as a visit's Reach: its visits' folder made, its Chrome `chrome` (the module's setting) or the usual one. */
export const macReach = (chrome?: string): Reach => () =>
  Effect.gen(function* () {
    const home = visitsHome();
    yield* Effect.tryPromise({ try: () => mkdir(home, { recursive: true, mode: 0o700 }), catch: (error) => new VisitFailed({ message: `the visits' folder ${home} could not be made: ${(error as Error).message}` }) });
    return macHost(home, chromeProgram(chrome));
  });
