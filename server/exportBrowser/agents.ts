// The export browser as the agents' browser too (docs/data.md's "The agents' browser"): an agent of the owner's (Albert,
// say) takes it for a session through its hold, as a job does, and drives it with chrome-devtools-axi on loopback, which
// asks no one to allow the connection as his everyday Chrome does at every new one. The session is a process of its
// own, the holder (`npm run export-browser -- take`, cli.ts): it takes the hold through takeExportBrowser (the one way
// in), starts the browser behind his windows (quitting first one a job left), minimizes its window, opens the agents' door
// (door.ts), and keeps it all for the session, at most SESSION_MINUTES, then closes the door, quits the browser and
// gives the hold back. It ends sooner when the agent releases it, and however its process ends (the hold is let go with
// it; the next job quits the browser it left).
//
// The agent is handed the door's address, never DevTools' own port: the holder relays one to the other, and shuts the
// door while the vault types a sign-in (fence.ts), so no tool of the agent's is connected to read what is typed.
//
// The holder answers on a socket in the browser's folder (SOCKET_FILE: the folder is its owner's alone), one request a
// connection, a JSON line, answered by lines of words and one end:
//
//   sign-in <site>   the vault's login for `site` typed by the holder itself, behind the fence (fence.ts), through
//                    the vault's one door (signInOnThisMachine): its sign-in page opened in the browser's first tab,
//                    the page read, the login handed over only when it asks, to the job AGENT_JOB, which the site's
//                    rule must name. What only the owner can give (a code, "was this you?") is asked of them by the
//                    holder (ownersSignIn.ts: a page on their phone, for at most OWNER_WAIT_MS or what is left of the
//                    session), the door shut until they have given it. Never two at once.
//   status           the session for the SSH client, without the browser's own DevTools port
//   release          the session ended: the browser quit and the hold given back, and only then answered
//
// Its note (SESSION_FILE: who, its process, DevTools' port and the door's, since and until) says whose session it is to `status`, to a take
// by the same agent (which answers the session it has rather than wait on itself), and to the card fill
// (siteHost/cardFill.ts), which looks for the checkout in this browser alone, and only while an agent's session
// holds it. Nothing else trusts it: the hold is the lock's.

import { execFile } from "node:child_process";
import { createConnection, createServer, type Server, type Socket } from "node:net";
import { appendFile, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { Deferred, Effect, FiberSet, Semaphore } from "effect";
import { isAlive } from "../alive.ts";
import { notifierLayer } from "../notifier/notifier.ts";
import { Tab } from "../siteHost/remote/browser.ts";
import { placeOf } from "../siteHost/remote/signIn.ts";
import { answerWords } from "../siteHost/signInDoor.ts";
import { ruleOf, VaultRefused } from "../siteHost/vault.ts";
import { BrowserUnavailable, endpointOf, type ExportBrowser, ownFolder } from "./browser.ts";
import { type Door, openDoor } from "./door.ts";
import { fenced, type HandBack } from "./fence.ts";
import { HOLDER_FILE, takeExportBrowser } from "./hold.ts";
import { signInWithOwner } from "./ownersSignIn.ts";

/** The longest an agent's session holds the browser, in minutes: a waiting job's bound is set past it (friend map's round's HOLD_WAIT_SECONDS). */
export const SESSION_MINUTES = 20;
/** The job the vault hands a login to for an agents' session's sign-in: a login's rule names it to be typed here. */
export const AGENT_JOB = "agent-browser";
/** chrome-devtools-axi's session for the agents' browser: one name, so its bridge is never another browser's. */
export const AXI_SESSION = "export-browser";
/**
 * How long a chrome-devtools-axi command waits for the browser to answer: past the longest a sign-in keeps the door
 * shut (its page, its steps' waits and fence.ts's SETTLE_MS), so a command the agent sends meanwhile waits for it to
 * open rather than failing (chrome-devtools-axi's own is 30 seconds). A sign-in that waits for its owner keeps it shut
 * longer: the agent waits for that sign-in to answer before it sends anything.
 */
export const AXI_BRIDGE_TIMEOUT_MS = 180_000;
/** The session's note, its socket and its log, in the browser's folder. */
export const SESSION_FILE = "agent-session.json";
export const SOCKET_FILE = "agent.sock";
export const SESSION_LOG = "agent-session.log";

/** An agent's name, as `--for` gives it: a word, for the note, the logs and the vault's trail. */
export const AGENT_NAME = /^[a-z0-9][a-z0-9-]{0,30}$/;

/** Whose session holds the browser, as its note says. */
export interface AgentSession {
  readonly for: string;
  readonly pid: number;
  /** The browser's DevTools port, the holder's alone. */
  readonly port: number;
  /** The agents' door's, which the agent is handed. */
  readonly door: number;
  readonly since: string;
  readonly until: string;
}

/** Nothing on the SSH client uses or needs to learn the browser's own port. */
export type ClientSession = Omit<AgentSession, "port">;

/** A request to the holder, and the lines it answers with. */
export type SessionRequest = { readonly do: "status" } | { readonly do: "sign-in"; readonly site: string } | { readonly do: "release" };
type SessionLine = { readonly handBack: string } | { readonly say: string } | { readonly end: "ok" | "failed"; readonly message: string };

/** The job's words for the hold, which a job waiting for it names in its log. */
export const sessionJob = (who: string) => `${who}'s session on the agents' browser`;

/** chrome-devtools-axi's environment for the browser through the agents' door at `door`: its session, the door's address, its wait. */
export const axiVariables = (door: number): Record<string, string> => ({
  CHROME_DEVTOOLS_AXI_SESSION: AXI_SESSION,
  CHROME_DEVTOOLS_AXI_BROWSER_URL: `http://127.0.0.1:${door}`,
  CHROME_DEVTOOLS_AXI_BRIDGE_TIMEOUT_MS: String(AXI_BRIDGE_TIMEOUT_MS),
});

/** The same, as shell lines. */
export const axiEnvironment = (door: number): string[] => Object.entries(axiVariables(door)).map(([name, value]) => `export ${name}=${value}`);

/**
 * The agent's session that holds the browser now: its note there and whole, its process alive, and the hold's own note
 * naming that process (so a session that ended without removing its note, or one whose process number came back as
 * another's, is none). Null when none does.
 */
export async function liveSession(browser: ExportBrowser): Promise<AgentSession | null> {
  const read = async (file: string): Promise<Record<string, unknown> | null> => {
    try {
      return JSON.parse(await readFile(join(browser.folder, file), "utf8")) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  const note = await read(SESSION_FILE);
  if (!note || typeof note.for !== "string" || typeof note.pid !== "number" || typeof note.port !== "number" || typeof note.door !== "number" || typeof note.since !== "string" || typeof note.until !== "string") return null;
  const holder = await read(HOLDER_FILE);
  return isAlive(note.pid) && holder?.pid === note.pid ? (note as unknown as AgentSession) : null;
}

/** What a session does for a sign-in: the lines it says as it goes, and its last words (failing with them when it did not end signed in). */
export type SignInHere = (site: string, say: (line: string) => void) => Effect.Effect<string, VaultRefused>;

export interface SessionOptions {
  /** The agent's name (AGENT_NAME). */
  readonly who: string;
  /** How long it may hold the browser, in minutes (more is SESSION_MINUTES). */
  readonly minutes: number;
  /** How long it waits for a job holding the browser to give it back, in seconds; 0 steps aside at once. */
  readonly waitSeconds: number;
  /** The archive's folder, whose vault it signs in from. */
  readonly dataDir: string;
  /** Where it says what it does (the session's log). */
  readonly log: (line: string) => void;
  /** Told once the session holds the browser and answers on its socket. */
  readonly ready: (session: AgentSession) => void;
  /** The window put out of the way, and the page checked to draw; the tests' made-up browsers have none. */
  readonly prepare?: (browser: ExportBrowser) => Promise<void>;
  /** Return the tab through the client socket: the agent's tool runs on the other end of SSH. */
  readonly linked?: boolean;
  /** A sign-in in the browser, given the session's door; the tests' made-up ones. */
  readonly signIn?: (door: Door) => SignInHere;
  /** How long a browser it starts has to answer, and one it quits to end (takeExportBrowser's). */
  readonly startMs?: number;
  readonly quitMs?: number;
}

/** The window minimized, out of his way, as a job's is, and its page checked to draw (Tab.local), then let go. */
async function minimize(browser: ExportBrowser): Promise<void> {
  (await Tab.local(endpointOf(browser), browser.downloads)).detach();
}

const refused = (error: unknown) => (error instanceof VaultRefused ? error : new VaultRefused({ message: error instanceof Error ? error.message : String(error) }));

const isBlank = (address: string) => placeOf(address) === "about:blank";

/**
 * The id chrome-devtools-axi's `pages` lists the tab at `address` under (its rows: id,url,selected), else at its page;
 * null when none is. A blank tab is told by its whole address alone (findableAddress's fragment): its page is every blank tab's.
 */
function pageAt(listed: string, address: string): number | null {
  const rows = listed.split("\n").flatMap((line) => {
    const row = /^\s*(\d+),(.*),(true|false)\s*$/.exec(line);
    return row ? [{ id: Number(row[1]), url: row[2]! }] : [];
  });
  const same = rows.find((row) => row.url === address);
  if (same || isBlank(address)) return same?.id ?? null;
  return rows.find((row) => placeOf(row.url) !== null && placeOf(row.url) === placeOf(address))?.id ?? null;
}

/**
 * The sign-in's tab handed back to the agent's chrome-devtools-axi, under `variables` (axiVariables: its session,
 * through the door; fence.ts's HandBack): cut at the door, its bridge comes back with every tab under a new id and none
 * selected, so the holder lists them in the agent's session, as the agent would (which takes that news), and selects the
 * one at `address`.
 */
export const handBackToAxi = (variables: Record<string, string>): HandBack => async (address) => {
  const axi = async (args: string[]) => (await promisify(execFile)("chrome-devtools-axi", args, { env: { ...process.env, ...variables }, timeout: 60_000 })).stdout;
  const place = isBlank(address) ? address : (placeOf(address) ?? "its address");
  try {
    const id = pageAt(await axi(["pages"]), address);
    if (id === null) return `the agent's chrome-devtools-axi lists no tab at ${place}: it lists its tabs (chrome-devtools-axi pages) and selects one (selectpage <id>)`;
    await axi(["selectpage", String(id), "--no-snapshot"]);
    return `the agent's chrome-devtools-axi has the sign-in's tab selected again (page ${id}, ${isBlank(address) ? "a blank tab" : `at ${place}`})`;
  } catch (error) {
    const failed = error as { code?: unknown; stderr?: string; message?: string };
    const why = failed.code === "ENOENT" ? "there is no chrome-devtools-axi on this holder's PATH" : (failed.stderr?.trim().split("\n")[0] ?? failed.message ?? String(error));
    return `the agent's chrome-devtools-axi could not be handed its tab back (${why}): it lists its tabs (chrome-devtools-axi pages) and selects the one at ${place} (selectpage <id>)`;
  }
};

/**
 * A sign-in in the session's browser (see the top), behind the fence (fence.ts) at `door`: the site's sign-in page
 * opened in its first tab, and signed in to through the vault's door for the job AGENT_JOB, `who` as the trail's
 * "via"; then the tab handed back to the agent (`handBack`, its chrome-devtools-axi unless a test's). What only the
 * owner can give is asked of them inside the fence, until `until` at the latest, and the agent is told that alone. Its
 * words say how it ended; a stop fails with them, and one the owner did not finish says so.
 */
export const signInHere = (browser: ExportBrowser, door: Door, dataDir: string, who: string, { handBack = handBackToAxi(axiVariables(door.port)), until }: { readonly handBack?: HandBack; readonly until?: number } = {}): SignInHere => (site, say) =>
  Effect.gen(function* () {
    const rule = yield* Effect.try({ try: () => ruleOf(site), catch: refused });
    if (rule.bridge !== "local") return yield* new VaultRefused({ message: `${site}'s login is typed by the site host's bridge, not this machine's: its rule would need "bridge": "local"` });
    if (!rule.signIn) return yield* new VaultRefused({ message: `${site}'s rule names no sign-in page (siteHost.logins.${site}.signIn)` });
    const page = rule.signIn;
    const fence = { door, devtoolsPort: browser.port, tab: () => Tab.local(endpointOf(browser), browser.downloads), handBack, say };
    return yield* fenced(fence, (tab, guard) =>
      Effect.gen(function* () {
        const opened = yield* Effect.tryPromise({ try: () => tab.navigate(page), catch: refused });
        if (opened.refusal) return yield* new VaultRefused({ message: `${site}'s sign-in page would not open: ${opened.refusal}` });
        const { answer, finished } = yield* signInWithOwner({
          browser, tab, rule,
          whose: { dataDir, site, job: AGENT_JOB, via: who },
          options: { alerts: "page", say: (line) => say(`  ${line}`), guard },
          say: (line) => say(`  ${line}`),
          stopped: () => Effect.sync(() => say(`${site}'s page asks for something only the owner can give. They have been asked for it: wait here, this answers once they have given it or the wait is over.`)),
          ...(until === undefined ? {} : { until }),
        });
        if (finished) return `${site}: the owner finished what the page asked, and it asks nothing more.`;
        const words = answerWords(site, answer);
        if (answer.status === "accepted") return words;
        return yield* new VaultRefused({
          message: finished === false
            ? `${words} That was the owner's to give, and they did not in time: never finish it yourself. Tell them, and sign in again when they are ready.`
            : answer.typed.length === 0 && answer.page !== null && !pageMatches(rule.pages, answer.page)
              ? `${words} The site sent the tab on from its sign-in page with nothing asked: most likely that account is signed in already.`
              : words,
        });
      }));
  }).pipe(Effect.provide(notifierLayer(() => {}, "Life archive vault")));

/** Whether `page` (an address) is one of a rule's sign-in pages: its path matching one of `pages`, or any when it lists none. */
const pageMatches = (pages: readonly string[], page: string): boolean => {
  try {
    const path = new URL(page).pathname;
    return pages.length === 0 || pages.some((pattern) => new RegExp(pattern).test(path));
  } catch {
    return false;
  }
};

/** One JSON line written to a connection. */
const send = (socket: Socket, line: SessionLine) => {
  if (socket.writable) socket.write(`${JSON.stringify(line)}\n`);
};

/** A connection's last line, its end; the connection then closes. */
const finish = (socket: Socket, line: SessionLine) => {
  if (socket.writable) socket.end(`${JSON.stringify(line)}\n`, () => socket.destroy());
};

/** The first line a connection sends, as a request; null when it is none. */
const readRequest = (socket: Socket): Promise<SessionRequest | null> =>
  new Promise((done) => {
    let text = "";
    const onData = (chunk: Buffer) => {
      text += chunk.toString("utf8");
      const end = text.indexOf("\n");
      if (end < 0) return text.length > 4096 ? finish(null) : undefined;
      try {
        const asked = JSON.parse(text.slice(0, end)) as Partial<{ do: string; site: unknown }>;
        if (asked.do === "status") return finish({ do: "status" });
        if (asked.do === "release") return finish({ do: "release" });
        if (asked.do === "sign-in" && typeof asked.site === "string") return finish({ do: "sign-in", site: asked.site });
      } catch {
        // not a request
      }
      finish(null);
    };
    const finish = (request: SessionRequest | null) => {
      socket.off("data", onData);
      done(request);
    };
    socket.on("data", onData);
    socket.once("close", () => finish(null));
  });

/**
 * An agent's session on the browser (see the top), to its end: the hold taken (waiting up to `waitSeconds`, else
 * BrowserBusy), the browser started and its window minimized, its note written and its socket open, and
 * `ready` told; then held until a release, its minutes, or an interruption (a signal). As it ends, the socket is closed,
 * the note removed, the browser quit and the hold given back; then whoever asked for the release is answered. Why it
 * ended.
 */
export const serveSession = (browser: ExportBrowser, options: SessionOptions) =>
  Effect.gen(function* () {
    const releasers: Socket[] = [];
    const why = yield* Effect.scoped(Effect.gen(function* () {
      const { who, log } = options;
      const minutes = Math.min(options.minutes, SESSION_MINUTES);
      yield* takeExportBrowser(browser, { job: sessionJob(who), waitSeconds: options.waitSeconds, log, ...(options.startMs ? { startMs: options.startMs } : {}), ...(options.quitMs ? { quitMs: options.quitMs } : {}) });
      yield* Effect.tryPromise({
        try: () => (options.prepare ?? minimize)(browser),
        catch: (error) => new BrowserUnavailable({ reason: "failed", message: `the export browser could not be readied for the session: ${error instanceof Error ? error.message : String(error)}` }),
      });
      // The agents' door, closed before the browser is quit.
      const door = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: () => openDoor(browser.doorPort, browser.port),
          catch: (error) => new BrowserUnavailable({ reason: "port-taken", message: `the agents' door could not be opened at 127.0.0.1:${browser.doorPort} (${error instanceof Error ? error.message : String(error)}): set exportBrowser.doorPort in settings.json to a free port` }),
        }),
        (opened) => Effect.promise(() => opened.close()),
      );
      const since = new Date();
      const session: AgentSession = { for: who, pid: process.pid, port: browser.port, door: door.port, since: since.toISOString(), until: new Date(since.getTime() + minutes * 60_000).toISOString() };
      const minutesWords = `${Math.round(minutes)} minute${Math.round(minutes) === 1 ? "" : "s"}`;
      const ended = yield* Deferred.make<string>();
      const oneAtATime = yield* Semaphore.make(1);
      const open = new Set<Socket>();
      yield* Effect.addFinalizer(() => Effect.sync(() => {
        for (const socket of open) if (!releasers.includes(socket)) finish(socket, { end: "failed", message: "the session ended before this was answered" });
      }));
      const run = yield* FiberSet.makeRuntime<never>();
      const customSignIn = options.signIn?.(door);
      const answer = (socket: Socket, request: SessionRequest | null): Effect.Effect<void> => {
        if (request === null) return Effect.sync(() => finish(socket, { end: "failed", message: "that is no request: sign-in <site> or release" }));
        if (request.do === "status") return Effect.sync(() => finish(socket, { end: "ok", message: JSON.stringify({ ...session, port: undefined }) }));
        if (request.do === "release") {
          return Effect.sync(() => {
            releasers.push(socket);
            log(`${who} released it`);
            Deferred.doneUnsafe(ended, Effect.succeed(`${who} released it`));
          });
        }
        return oneAtATime.withPermits(1)(
          Effect.gen(function* () {
            log(`a sign-in to ${request.site}`);
            const signIn = customSignIn ?? signInHere(browser, door, options.dataDir, who, {
              until: Date.parse(session.until),
              ...(options.linked ? { handBack: async (address: string) => {
                send(socket, { handBack: isBlank(address) ? address : placeOf(address) ?? "" });
                return "the agent's tool on the client can take the tab back";
              } } : {}),
            });
            const said = yield* Effect.result(signIn(request.site, (line) => send(socket, { say: line }))).pipe(
              // The door stays shut on one (fence.ts), so there is nothing left for the agent to do here.
              Effect.tapDefect((defect) => Effect.sync(() => {
                const what = `the sign-in to ${request.site} failed, and the browser is not handed back: ${defect instanceof Error ? defect.message : String(defect)}`;
                finish(socket, { end: "failed", message: `${what}. The session ends.` });
                Deferred.doneUnsafe(ended, Effect.succeed(what));
              })),
            );
            const message = said._tag === "Success" ? said.success : said.failure.message;
            log(`the sign-in to ${request.site} ${said._tag === "Success" ? "ended signed in" : "stopped"}`);
            yield* Effect.sync(() => finish(socket, { end: said._tag === "Success" ? "ok" : "failed", message }));
          }),
        );
      };
      const socketFile = join(browser.folder, SOCKET_FILE);
      yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: async () => {
            await rm(socketFile, { force: true });
            const server: Server = createServer((socket) => {
              open.add(socket);
              socket.once("close", () => open.delete(socket));
              void readRequest(socket).then((request) => run(answer(socket, request)));
            });
            await new Promise<void>((done, fail) => server.once("error", fail).listen(socketFile, () => done()));
            return server;
          },
          catch: (error) => new BrowserUnavailable({ reason: "failed", message: `the session's socket could not be opened: ${error instanceof Error ? error.message : String(error)}` }),
        }),
        // No new request once it ends; a release asked for is answered once the browser is quit and the hold given back.
        (server) => Effect.promise(async () => {
          server.close();
          await rm(socketFile, { force: true });
        }),
      );
      yield* Effect.acquireRelease(
        Effect.promise(() => writeFile(join(browser.folder, SESSION_FILE), `${JSON.stringify(session)}\n`, { mode: 0o600 })),
        () => Effect.promise(() => rm(join(browser.folder, SESSION_FILE), { force: true })),
      );
      log(`${sessionJob(who)}, until ${session.until}`);
      options.ready(session);
      const end = yield* Deferred.await(ended).pipe(Effect.timeoutOrElse({ duration: minutes * 60_000, orElse: () => Effect.succeed(`its ${minutesWords} ran out`) }));
      log(`the session ends: ${end}`);
      return end;
    }));
    for (const socket of releasers) finish(socket, { end: "ok", message: "released: the export browser is quit and its hold given back" });
    return why;
  });

/** A session's log line, stamped, appended to its log in the browser's folder, unless that is not the browser's own (ownFolder). */
export const sessionLog = (browser: ExportBrowser) => (line: string): Promise<void> => ownFolder(browser).then(() => appendFile(join(browser.folder, SESSION_LOG), `${new Date().toISOString()} ${line}\n`, { mode: 0o600 })).catch(() => {});

/**
 * A request asked of the session's holder, its words said as they come: whether it ended "ok". Null when no holder
 * answers (no session, or one whose process ended); one that ends before it answers is a failure saying so.
 */
export function askSession(browser: Pick<ExportBrowser, "folder">, request: SessionRequest, say: (line: string) => void, handBack?: HandBack): Promise<{ ok: boolean; message: string } | null> {
  return new Promise((done) => {
    const socket = createConnection(join(browser.folder, SOCKET_FILE));
    let text = "";
    let selected: Promise<string> | undefined;
    let answered: { ok: boolean; message: string } | null = null;
    socket.once("connect", () => {
      answered = { ok: false, message: "the session ended before it answered" };
      socket.write(`${JSON.stringify(request)}\n`);
    });
    socket.on("data", (chunk) => {
      text += chunk.toString("utf8");
      for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n")) {
        const line = JSON.parse(text.slice(0, end)) as SessionLine;
        text = text.slice(end + 1);
        if ("handBack" in line) selected = handBack?.(line.handBack);
        else if ("say" in line) say(line.say);
        else answered = { ok: line.end === "ok", message: line.message };
      }
    });
    socket.once("error", () => done(null));
    socket.once("close", () => {
      if (selected) void selected.then(say, () => say("the agent's tool could not select the sign-in tab")).then(() => done(answered));
      else done(answered);
    });
  });
}
