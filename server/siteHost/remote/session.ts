// One session on the site host: the process each of this Mac's sessions (../session.ts) talks to, inside a container
// of its own that is thrown away when the session ends. Two kinds, by what the gate gives it:
//
//   a visit     (gate.sh) its whole world is its work folder (WORK, an empty volume of the container's own), the
//               internet, and the programs its image holds (curl, a pinned yt-dlp, Chromium on a display of its own,
//               launched for it). It holds no secret and signs in to nothing.
//   signed in   (signed-in-gate.sh) a bridge to the signed-in set's browser, which runs in a container of its own and
//               stays signed in (browserd.ts): SITE_BROWSER names its DevTools forwarder, WORK is the downloads folder
//               the two share, and SITE_BRIDGE_KEY the bridge's key (the vault's, vault/bridge.key), which opens the
//               logins the archive's machine hands it sealed (seal.ts, login.ts) and nothing else holds. It has no
//               internet and runs no shell: its files are listed, removed and read out by name alone.
//
// It speaks JSON lines on stdin and stdout, one request a line, `{"id": 1, "method": "run", "params": {...}}`, and one
// answer a line for each, `{"id": 1, "result": ...}` or `{"id": 1, "error": {"message": "...", "timedOut": true}}`;
// a file read out is sent first as lines of its bytes, `{"id": 2, "chunk": "<base64>"}`, then its answer. One request
// at a time, in the order they came:
//
//   run             {command, seconds}  a visit's: a /bin/sh command in WORK, given `seconds`: what it printed (stdout
//                                       and stderr, as they came, the last MAX_OUTPUT of it) and its exit code; past its
//                                       time it is killed, its process group with it, and the answer is a timedOut error
//   files.list      {}                  the files in WORK: each one's name and size
//   files.remove    {name}              a file of WORK, by its name
//   read            {path}              a file in WORK, sent as chunks; refused outside WORK
//   browser.start   {width, height}     the browser (browser.ts): a visit's launched, a signed-in session's attached
//   browser.navigate {url}              the tab opens `url`, waiting for its load (at most 20 s): {} or {refusal}
//   browser.look    {query?, all?, screenshot?}  the tab's semantic outline (outline.ts), its title and address, the
//                                       nodes that match `query` (or every actionable one, `all`) as refs a click names,
//                                       with a link's address and a box's state, and a PNG of the tab when asked
//   browser.click   {ref}               a click at the middle of the node a ref of the last look names
//   browser.asks    {kind, origins, pages, dialog?, alerts?}  signed in only: what the page asks of a login of that
//                                       rule, with none in hand and nothing typed (signIn.ts's look): {ready, asks,
//                                       why, page, shows}
//   browser.login   {site, sealed?, alerts?}  signed in only: the site's login, handed sealed (base64) with the request
//                                       or an earlier one, opened with the bridge's key and typed by the sign-in loop
//                                       (signIn.ts), only on the addresses sealed with it: {status: "accepted" or
//                                       "stopped", page, typed, why, shows?}, never the value
//
// It ends when its stdin closes (this Mac's session ended, or its ssh was lost), when no request has come for IDLE_MS,
// or after MAX_LIFE_MS whatever happens: a launched browser and its display stopped, an attached one let go; the
// container then removed. Plain TypeScript run by Node's own type stripping, with no package: the image holds Node
// and nothing of npm's.

import { type ChildProcess, spawn } from "node:child_process";
import { createReadStream, mkdirSync, realpathSync } from "node:fs";
import { readdir, realpath, rm, stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { Tab } from "./browser.ts";
import { Refused } from "./cdp.ts";
import { handedLogins, type LoginSource } from "./login.ts";
import { lookFor } from "./signIn.ts";

/** The session's own folder, as its real path: every command runs there, and only a file in it is read out. */
const ASKED_WORK = resolve(process.env.SITE_WORK ?? "/work");
mkdirSync(ASKED_WORK, { recursive: true });
const WORK = realpathSync(ASKED_WORK);
/** The most of a command's output an answer holds: its last part, where an error says why. */
const MAX_OUTPUT = 1024 * 1024;
/** The size of a chunk of a file read out, before base64. */
const CHUNK_BYTES = 512 * 1024;
/** How long a session lasts with no request, and at most. */
const IDLE_MS = 30 * 60_000;
const MAX_LIFE_MS = 3 * 60 * 60_000;
/** A signed-in session's: the browser's DevTools forwarder (host:port), and the folder of saved logins. */
const ATTACH = process.env.SITE_BROWSER || null;
/** A signed-in session's bridge key (vault/bridge.key), and the logins handed to this session, sealed, by site. */
const BRIDGE_KEY = process.env.SITE_BRIDGE_KEY || null;
const handed = new Map<string, Buffer>();
const LOGINS: LoginSource | null = BRIDGE_KEY ? handedLogins(handed, BRIDGE_KEY, "session") : null;

const out = process.stdout;

/** A line to this Mac, waiting while the pipe is full (a file read out is many). */
async function send(message: unknown): Promise<void> {
  if (!out.write(`${JSON.stringify(message)}\n`)) await new Promise((done) => out.once("drain", done));
}

// --- run ---

function runCommand(command: string, seconds: number): Promise<{ output: string; exit: number | null }> {
  return new Promise((done, fail) => {
    const child = spawn("/bin/sh", ["-c", command], { cwd: WORK, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, HOME: WORK, LANG: "C.UTF-8", TZ: process.env.TZ } });
    let output = "";
    const take = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > 2 * MAX_OUTPUT) output = output.slice(-MAX_OUTPUT);
    };
    child.stdout!.on("data", take);
    child.stderr!.on("data", take);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
    }, seconds * 1000);
    child.once("error", (error) => {
      clearTimeout(timer);
      fail(new Refused(`the command could not start: ${error.message}`));
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut) fail(new Refused(`it took longer than the ${seconds} s it was given`, true));
      else done({ output: output.slice(-MAX_OUTPUT), exit: code });
    });
  });
}

function killGroup(child: ChildProcess): void {
  try {
    if (child.pid) process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

// --- read ---

async function readOut(id: number, path: string): Promise<{ bytes: number }> {
  const full = await realpath(resolve(WORK, path)).catch(() => {
    throw new Refused(`there is no ${path} in the session's folder`);
  });
  if (!full.startsWith(WORK + sep)) throw new Refused(`${path} is not in the session's folder`);
  let bytes = 0;
  for await (const chunk of createReadStream(full, { highWaterMark: CHUNK_BYTES })) {
    bytes += (chunk as Buffer).length;
    await send({ id, chunk: (chunk as Buffer).toString("base64") });
  }
  return { bytes };
}

// --- the browser ---

let tab: Tab | null = null;

async function startBrowser(width: number, height: number): Promise<Record<string, never>> {
  if (tab) throw new Refused("the session's browser is already started");
  tab = ATTACH ? await Tab.attach(ATTACH, WORK) : await Tab.launch(width, height, join(WORK, ".browser-profile"), WORK);
  return {};
}

function theTab(): Tab {
  if (!tab) throw new Refused("the session's browser is not started");
  return tab;
}

// --- files, by name (a signed-in session's, which runs no shell) ---

/** A file of WORK by its bare name: no folder, no hidden file. */
function named(name: string): string {
  if (name.includes("/") || name.startsWith(".") || name.length > 255) throw new Refused(`${JSON.stringify(name.slice(0, 60))} is no file's name`);
  return join(WORK, name);
}

async function listFiles(): Promise<{ files: Array<{ name: string; size: number }> }> {
  const names = (await readdir(WORK)).filter((name) => !name.startsWith("."));
  const files = await Promise.all(names.map(async (name) => ({ name, size: (await stat(join(WORK, name))).size })));
  return { files };
}

async function removeFile(name: string): Promise<Record<string, never>> {
  await rm(named(name), { force: true });
  return {};
}

// --- the session ---

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value) throw new Refused(`${name} must be a string`);
  return value;
};
const number = (value: unknown, name: string, fallback?: number): number => {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new Refused(`${name} must be a positive number`);
  return value;
};

async function answer(id: number, method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case "run":
      if (ATTACH) throw new Refused("a signed-in session runs no shell: list, remove and read its files by name");
      return runCommand(text(params.command, "command"), number(params.seconds, "seconds", 120));
    case "files.list":
      return listFiles();
    case "files.remove":
      return removeFile(text(params.name, "name"));
    case "read":
      return readOut(id, text(params.path, "path"));
    case "browser.start":
      return startBrowser(number(params.width, "width", 620), number(params.height, "height", 740));
    case "browser.navigate":
      return theTab().navigate(text(params.url, "url"));
    case "browser.look":
      return theTab().look(typeof params.query === "string" && params.query ? params.query : undefined, params.all === true, params.screenshot === true);
    case "browser.click":
      return theTab().click(text(params.ref, "ref"));
    case "browser.asks": {
      if (!LOGINS) throw new Refused("this session opens no login: only a signed-in session signs in");
      const { sealed, want } = lookFor({
        kind: params.kind === "pin" ? "pin" : "password",
        origins: Array.isArray(params.origins) ? params.origins.map(String) : [],
        pages: Array.isArray(params.pages) ? params.pages.map(String) : [],
        ...(typeof params.dialog === "string" && params.dialog ? { dialog: params.dialog } : {}),
      });
      return theTab().asks(sealed, want, { alerts: params.alerts === "page" ? "page" : "place" });
    }
    case "browser.login": {
      if (!LOGINS) throw new Refused("this session opens no login: only a signed-in session signs in");
      const site = text(params.site, "site");
      // The site's login, sealed, handed with the request (the archive's machine's vault); kept for the session.
      if (typeof params.sealed === "string" && params.sealed) handed.set(site, Buffer.from(params.sealed, "base64"));
      const login = LOGINS.login(site);
      return theTab().login(login, { alerts: params.alerts === "page" ? "page" : "place" });
    }
    default:
      throw new Refused(`no request ${method}`);
  }
}

function end(code: number): void {
  for (const child of tab?.processes ?? []) child.kill("SIGKILL");
  tab?.detach();
  // A moment for an attached browser to be let go.
  setTimeout(() => process.exit(code), tab && tab.processes.length === 0 ? 300 : 0);
}

let idle = setTimeout(() => end(0), IDLE_MS);
setTimeout(() => end(0), MAX_LIFE_MS).unref();
let queue: Promise<unknown> = Promise.resolve();
// Lines split at "\n" alone: readline would split at U+2028 and U+2029 too, which JSON leaves as they are in a string.
let rest = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  const lines = (rest + chunk).split("\n");
  rest = lines.pop()!;
  for (const line of lines) take(line);
});
process.stdin.on("end", () => void queue.then(() => end(0)));

function take(line: string): void {
  clearTimeout(idle);
  idle = setTimeout(() => end(0), IDLE_MS);
  let request: { id?: unknown; method?: unknown; params?: unknown };
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  if (typeof request.id !== "number" || typeof request.method !== "string") return;
  const id = request.id;
  const params = request.params && typeof request.params === "object" ? (request.params as Record<string, unknown>) : {};
  const method = request.method;
  // One request at a time, in the order they came: a look waits for the navigation before it.
  queue = queue.then(() =>
    answer(id, method, params).then(
      (result) => send({ id, result }),
      (error: unknown) => send({ id, error: { message: error instanceof Error ? error.message : String(error), ...(error instanceof Refused && error.timedOut ? { timedOut: true } : {}) } }),
    ),
  );
}
