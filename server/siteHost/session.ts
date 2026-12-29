// A session with the site host (docs/site-host.md): one ssh to a gate of its, which gives this session a container of
// its own (remote/session.ts) for as long as the ssh lasts, and removes it as the ssh ends. Closing the session's scope
// ends the ssh. Two gates, each its own key's alone (an alias of ~/.ssh/config the settings name):
//
//   visits      (siteHost.visits, remote/gate.sh) a logged-out visit: a shell in its own folder, a file of it brought
//               out, and a Chromium launched for it, thrown away with the container
//   signed in   (siteHost.signedIn, remote/signed-in-gate.sh) a bridge to the signed-in set's browser, which stays
//               signed in: no shell, the downloads folder's files listed, removed and brought out by name, and the
//               browser's `login`, a sign-in through the vault's door (signInDoor.ts): the bridge reads what the page
//               asks; only then the vault (vault.ts) hands the site's login over sealed, for the job that asks, on
//               standing approval; it goes with the request; the bridge opens it and runs the sign-in loop only
//               where it is sealed for, and its answer goes in the vault's trail
//
// The browser: open a page, read it (its semantic outline, the shape Cua's driver writes, remote/outline.ts),
// screenshot it, click a node of it. It speaks the container's JSON lines (remote/session.ts says them) over the ssh.

import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync, writeSync } from "node:fs";
import { Data, Deferred, Effect, type Scope } from "effect";
import { spawnScoped } from "../childProcess.ts";
import { jsonLines } from "../connectors/lines.ts";
import { archiveFolder } from "../dataHome.ts";
import { notifierLayer } from "../notifier/notifier.ts";
import type { LoginPolicy } from "./remote/seal.ts";
import type { Look as SignInLook, SignInAnswer } from "./remote/signIn.ts";
import { policyOf, signInThrough } from "./signInDoor.ts";
import { ruleOf } from "./vault.ts";

/** What went wrong with the site host, said as it is; `timedOut` when a step ran past the time it was given. */
export class SiteHostFailed extends Data.TaggedError("SiteHostFailed")<{ readonly message: string; readonly timedOut?: boolean }> {}

/** How long the host is given beyond a command's own time: the ssh, the container's start. */
const MARGIN_MS = 60_000;
/** How long a browser call may take: a page's load (the container waits at most 20 s of it), its outline, its picture. */
export const BROWSER_CALL_MS = 120_000;
/** How long the session is given to start: the ssh, and a container of its own. */
const START_MS = 60_000;
/** How long a sign-in, or a look at what a page asks, may take: the loop's own waits (remote/signIn.ts's SIGN_IN_TIMES) for a few screens, and spare. */
export const SIGN_IN_CALL_MS = 180_000;

/** What a site host whose bridge is of another version is told: its sign-in is this version's on both sides or neither. */
const ANOTHER_VERSION = "the site host's bridge is of another version than this one's sign-in: bring the site host up to date (npm run site-host -- deploy <its ordinary alias>)";

/** The bridge's answer to a sign-in call, when it is one this version knows; else a failure that says the site host runs another version. */
const answered = <A>(result: unknown, isOne: (said: Record<string, unknown>) => boolean): Effect.Effect<A, SiteHostFailed> =>
  typeof result === "object" && result !== null && isOne(result as Record<string, unknown>) ? Effect.succeed(result as A) : Effect.fail(new SiteHostFailed({ message: ANOTHER_VERSION }));

/** A sign-in call's failure: a bridge that does not know the call at all (one deployed before it) is of another version. */
const ofThisVersion = (failed: SiteHostFailed): SiteHostFailed => (/^no request /.test(failed.message) ? new SiteHostFailed({ message: ANOTHER_VERSION }) : failed);

/** A page as the browser shows it. */
export interface Look {
  /** Its semantic outline (remote/outline.ts): `- link "View profile" [focusable=true]`, two spaces a level. */
  readonly outline: string;
  /** Whether the outline stopped before the page's end (a very long page). */
  readonly cut: boolean;
  readonly title: string | null;
  readonly url: string | null;
  /** The nodes that matched the look's query (or every actionable one), by the ref a click names; a link's address, a box's state. */
  readonly refs: ReadonlyArray<{ readonly ref: string; readonly role: string; readonly name: string | null; readonly url?: string; readonly checked?: boolean; readonly disabled?: true }>;
  /** A PNG of the tab, base64, when asked for. */
  readonly image?: string;
}

export interface SiteBrowser {
  readonly navigate: (url: string) => Effect.Effect<{ readonly refusal?: string }, SiteHostFailed>;
  readonly look: (options?: { readonly query?: string; readonly all?: boolean; readonly screenshot?: boolean }) => Effect.Effect<Look, SiteHostFailed>;
  readonly click: (ref: string) => Effect.Effect<void, SiteHostFailed>;
  /**
   * A signed-in session's: a sign-in with the site's login (signInDoor.ts): the bridge reads what the page asks, and
   * only when it asks for what the login answers is the login handed over sealed by the vault for `job` (its rule must
   * name the job; a daily limit) and typed by the bridge's sign-in loop where it is sealed for. How it ended: accepted
   * (the page took it), or stopped, with why, what was typed and what the page showed. `alerts` "page" lets a stop read
   * the page's alerts anywhere in it (a sign-in page), not only beside the sign-in's boxes.
   */
  readonly login: (site: string, job: string, alerts?: "place" | "page") => Effect.Effect<SignInAnswer, SiteHostFailed>;
}

/** A session as `siteSession` gives it: its browser also answers what a page asks (SignInBrowser). */
export interface SignInSession extends Omit<SiteSession, "browser"> {
  readonly browser: (width: number, height: number) => Effect.Effect<SignInBrowser, SiteHostFailed>;
}

/** The browser as the vault's own sign-in command drives it: also what the page asks of a site's login, with none handed over and nothing typed (its --look). */
export interface SignInBrowser extends SiteBrowser {
  readonly asks: (site: string, alerts?: "place" | "page") => Effect.Effect<SignInLook, SiteHostFailed>;
}

export interface SiteSession {
  /** A shell command in the session's folder, given `seconds`: what it printed (stdout and stderr) and its exit code. */
  readonly run: (command: string, seconds: number) => Effect.Effect<{ readonly output: string; readonly exit: number | null }, SiteHostFailed>;
  /** The file `path` (in the session's folder) brought to `file` on this Mac, given `ms`: its size. */
  readonly readOut: (path: string, file: string, ms: number) => Effect.Effect<number, SiteHostFailed>;
  /** The files in the session's folder (a signed-in session's: the downloads), each one's name and size. */
  readonly files: Effect.Effect<ReadonlyArray<{ readonly name: string; readonly size: number }>, SiteHostFailed>;
  /** A file of the session's folder removed, by its name. */
  readonly remove: (name: string) => Effect.Effect<void, SiteHostFailed>;
  /** The session's browser, started at `width` by `height`; one a session. */
  readonly browser: (width: number, height: number) => Effect.Effect<SiteBrowser, SiteHostFailed>;
}

/** ssh's arguments for the site host `host`: no prompt, a lost connection noticed within two minutes. */
export const sshArgs = (host: string): string[] => ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=4", "-T", host];

/** A time as a failure says it: "90 s", "4 minutes". */
const longTime = (ms: number): string => (ms < 120_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} minutes`);

type Reply = { result?: unknown; error?: { message?: string; timedOut?: boolean } };

/**
 * A session with the site host at the ssh alias `host`, for as long as the scope lasts. `start` gives the process to
 * speak to in place of the ssh (a test's own session, run on this Mac).
 */
export const siteSession = (
  host: string,
  start: () => ChildProcess = () => spawn("ssh", [...sshArgs(host), "session"], { stdio: ["pipe", "pipe", "pipe"] }),
): Effect.Effect<SignInSession, SiteHostFailed, Scope.Scope> =>
  Effect.gen(function* () {
    const { child } = yield* spawnScoped(start);
    let stderr = "";
    let closed: string | null = null;
    const waiting = new Map<number, { reply: (message: Reply) => void; chunk?: (bytes: Buffer) => void }>();
    const fail = (why: string) => {
      closed ??= why;
      for (const { reply } of waiting.values()) reply({ error: { message: why } });
      waiting.clear();
    };
    child.stderr!.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)));
    child.stdin!.on("error", () => {}); // it stopped; its close says why
    child.once("error", (error) => fail(`the site host's ssh could not start: ${error.message}`));
    child.once("close", (code) => fail(`the site host's session ended (${stderr.trim().split("\n").at(-1) || `exit code ${code}`})`));
    void (async () => {
      for await (const line of jsonLines(child.stdout!)) {
        let message: Reply & { id?: unknown; chunk?: unknown };
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (typeof message.id !== "number") continue;
        const waiter = waiting.get(message.id);
        if (!waiter) continue;
        if (typeof message.chunk === "string") {
          try {
            waiter.chunk?.(Buffer.from(message.chunk, "base64"));
          } catch (error) {
            waiting.delete(message.id);
            waiter.reply({ error: { message: `a chunk of the answer could not be kept: ${(error as Error).message}` } });
          }
        } else {
          waiting.delete(message.id);
          waiter.reply(message);
        }
      }
    })().catch((error: Error) => fail(`the site host's session could not be read: ${error.message}`));
    let next = 1;
    const request = (method: string, params: Record<string, unknown>, ms: number, chunk?: (bytes: Buffer) => void) =>
      Effect.gen(function* () {
        if (closed) return yield* new SiteHostFailed({ message: closed });
        const id = next++;
        const reply = yield* Deferred.make<Reply>();
        waiting.set(id, { reply: (message) => Deferred.doneUnsafe(reply, Effect.succeed(message)), chunk });
        child.stdin!.write(`${JSON.stringify({ id, method, params })}\n`);
        const message = yield* Deferred.await(reply).pipe(
          Effect.timeoutOrElse({ duration: ms, orElse: () => Effect.fail(new SiteHostFailed({ message: `the site host did not answer ${method} within ${longTime(ms)}`, timedOut: true })) }),
          Effect.ensuring(Effect.sync(() => waiting.delete(id))),
        );
        if (message.error) return yield* new SiteHostFailed({ message: message.error.message ?? "an error", timedOut: message.error.timedOut === true ? true : undefined });
        return message.result;
      });
    // The session is up once its container answers: a request either kind answers, which changes nothing.
    yield* request("files.list", {}, START_MS);

    const run = (command: string, seconds: number) => Effect.map(request("run", { command, seconds }, seconds * 1000 + MARGIN_MS), (result) => result as { output: string; exit: number | null });
    const readOut = (path: string, file: string, ms: number) =>
      Effect.acquireUseRelease(
        Effect.try({ try: () => openSync(file, "w"), catch: (error) => new SiteHostFailed({ message: `${file} could not be written: ${(error as Error).message}` }) }),
        (fd) =>
          Effect.gen(function* () {
            let written = 0;
            const said = (yield* request("read", { path }, ms, (bytes) => (written += writeSync(fd, bytes)))) as { bytes?: number };
            if (said.bytes !== written) return yield* new SiteHostFailed({ message: `${path} came out of the site host short: ${written} of its ${said.bytes} bytes` });
            return written;
          }),
        (fd) => Effect.sync(() => closeSync(fd)),
      );
    /** What the page asks of a login of `policy`, read by the bridge with no login in hand. */
    const asksOf = (policy: LoginPolicy, alerts: "place" | "page") =>
      request("browser.asks", { ...policy, alerts }, SIGN_IN_CALL_MS).pipe(
        Effect.mapError(ofThisVersion),
        Effect.flatMap((result) => answered<SignInLook>(result, (said) => typeof said.ready === "boolean")),
      );
    const browser = (width: number, height: number) =>
      Effect.gen(function* () {
        yield* request("browser.start", { width, height }, BROWSER_CALL_MS);
        return {
          navigate: (url: string) => Effect.map(request("browser.navigate", { url }, BROWSER_CALL_MS), (result) => result as { refusal?: string }),
          look: (options: { query?: string; all?: boolean; screenshot?: boolean } = {}) => Effect.map(request("browser.look", options, BROWSER_CALL_MS), (result) => result as Look),
          click: (ref: string) => Effect.asVoid(request("browser.click", { ref }, BROWSER_CALL_MS)),
          login: (site: string, job: string, alerts: "place" | "page" = "place") =>
            Effect.gen(function* () {
              const dataDir = yield* Effect.try({ try: () => archiveFolder(), catch: (error) => new SiteHostFailed({ message: (error as Error).message }) });
              return yield* signInThrough(
                {
                  look: (policy) => asksOf(policy, alerts),
                  type: (sealed) => Effect.flatMap(request("browser.login", { site, sealed, alerts }, SIGN_IN_CALL_MS), (result) => answered<SignInAnswer>(result, (said) => said.status === "accepted" || said.status === "stopped")),
                },
                { dataDir, site, job, via: "session" },
              ).pipe(Effect.provide(notifierLayer(() => {}, "Life archive vault")), Effect.mapError((refused) => (refused instanceof SiteHostFailed ? refused : new SiteHostFailed({ message: refused.message }))));
            }),
          asks: (site: string, alerts: "place" | "page" = "place") =>
            Effect.gen(function* () {
              const policy = yield* Effect.try({ try: () => policyOf(ruleOf(site)), catch: (error) => new SiteHostFailed({ message: (error as Error).message }) });
              return yield* asksOf(policy, alerts);
            }),
        } satisfies SignInBrowser;
      });
    const files = Effect.map(request("files.list", {}, START_MS), (result) => (result as { files: Array<{ name: string; size: number }> }).files);
    const remove = (name: string) => Effect.asVoid(request("files.remove", { name }, START_MS));
    return { run, readOut, files, remove, browser } satisfies SignInSession;
  });
