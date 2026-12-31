// The agents' browser (agents.ts; docs/data.md's "The agents' browser"): `npm run export-browser -- <word> ...`.
//
//   take --for <agent> [--minutes <n>] [--wait <minutes>]
//                        the export browser, the agent's for a session (at most SESSION_MINUTES, the default): its hold
//                        taken by a holder of its own, started apart (`hold`), which this waits for; then the minutes it
//                        is the agent's, and chrome-devtools-axi's environment for it, through the agents' door
//                        (door.ts), never DevTools' own port. A job holding it is waited for up
//                        to --wait minutes (0, the default: it says who holds it, and stops). The agent's own session,
//                        taken already, is answered as it is.
//   sign-in <site>       the vault's login for `site` typed in the session's browser by its holder (the site's rule must
//                        name the job agent-browser): how it ended, never a value
//   tick [<address>]     reCAPTCHA's "I'm not a robot" box ticked in the session's browser, through the agents' door
//                        (tick.ts), in the tab whose address holds <address> when more than one has a box; a puzzle is
//                        the owner's, and fails it
//   release              the session ended: the browser quit and its hold given back
//   status               who holds the browser, and until when
//
// With LIFE_ARCHIVE_BROWSER_SSH, the same commands reach the holder over SSH. The internal commands are:
//   hold ...             the local holder, started apart by `take`
//   link ...             the client's connection and forwards for a remote session
//   linked ...           the remote holder, until release, expiry or disconnect
//   holder-status        the host's own hold when the client has no linked session
//
// Each says what it does; a failure is one line, ERROR first, and exit 1.

import "../onPinnedNode.ts";
import "../onSettings.ts";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { isAlive } from "../alive.ts";
import { run } from "../childProcess.ts";
import { archiveFolder, ownArchiveSetting } from "../dataHome.ts";
import { runMain } from "../effectRuntime.ts";
import { whileArchiveOpen } from "../volume/onVolume.ts";
import { AGENT_NAME, type ClientSession, askSession, AXI_BRIDGE_TIMEOUT_MS, axiEnvironment, axiVariables, handBackToAxi, liveSession, serveSession, SESSION_MINUTES, sessionLog, SOCKET_FILE } from "./agents.ts";
import { exportBrowser } from "./browser.ts";
import { HOLDER_FILE } from "./hold.ts";
import { link, linkedSession, linkFolder, LOCAL_DOOR, whileLinked } from "./link.ts";
import { archiveSsh } from "./ssh.ts";
import { tickBox } from "./tick.ts";

const USAGE = `usage: npm run export-browser -- take --for <agent> [--minutes <1-${SESSION_MINUTES}>] [--wait <minutes>]
       npm run export-browser -- sign-in <site> | tick [<part of a tab's address>] | release | status`;

const { positionals, values } = parseArgs({ allowPositionals: true, options: { for: { type: "string" }, minutes: { type: "string" }, wait: { type: "string" } } });
const [command, argument] = positionals;

function usage(): never {
  console.error(USAGE);
  process.exit(2);
}

/** A whole number option within its bounds, or the usage. */
const count = (given: string | undefined, fallback: number, least: number, most: number): number => {
  if (given === undefined) return fallback;
  const n = Number(given);
  return Number.isInteger(n) && n >= least && n <= most ? n : usage();
};

const who = () => (values.for && AGENT_NAME.test(values.for) ? values.for : usage());
const minutes = () => count(values.minutes, SESSION_MINUTES, 1, SESSION_MINUTES);
const waitMinutes = () => count(values.wait, 0, 0, 60);

const host = ownArchiveSetting("LIFE_ARCHIVE_BROWSER_SSH");
const browser = () => exportBrowser(archiveFolder());
const current = () => host ? linkedSession(host) : liveSession(browser());

/** A time of day, as the session's end is said. */
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** How to use the browser while `session` holds it, after `first`, the line that says whose it is. */
const howTo = (first: string, session: ClientSession) => [
  `${first} Drive it with chrome-devtools-axi under:`,
  ...axiEnvironment(session.door),
  "An \"I'm not a robot\" box is ticked with: npm run export-browser -- tick (a puzzle is the owner's to solve)",
  "Before you release it, stop that axi session (chrome-devtools-axi stop, in the same environment). Release it with: npm run export-browser -- release",
].join("\n");

/** The session's words for the agent it is: whose, until when, and its holder. */
const yours = (session: ClientSession, already: boolean) =>
  howTo(`${already ? "It is already yours" : "The export browser is yours"}, ${session.for}, until ${clock(session.until)} (process ${session.pid}).`, session);

/** The holder started apart, its first line read: the session it holds, or why it could not. */
const startHolder = (agent: string, holdMinutes: number, waitingMinutes: number) =>
  new Promise<{ session: ClientSession } | { failed: string }>((done) => {
    const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), host ? "link" : "hold", "--for", agent, "--minutes", String(holdMinutes), "--wait", String(waitingMinutes)], {
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    let text = "";
    let answer: { session: ClientSession } | { failed: string } | null = null;
    child.stdout!.on("data", (chunk: Buffer) => {
      text += chunk.toString("utf8");
      for (let end = text.indexOf("\n"); end >= 0 && answer === null; end = text.indexOf("\n")) {
        const line = JSON.parse(text.slice(0, end)) as { say?: string; ready?: ClientSession; failed?: string };
        text = text.slice(end + 1);
        if (line.say) console.log(line.say);
        if (line.ready) answer = { session: line.ready };
        if (line.failed) answer = { failed: line.failed };
      }
      if (answer === null) return;
      child.stdout!.destroy();
      child.unref();
      done(answer);
    });
    child.once("exit", (code) => done(answer ?? { failed: `the holder ended (${code ?? "on a signal"}) before it held the browser` }));
  });

const take = Effect.gen(function* () {
  const agent = who();
  const held = yield* Effect.promise(current);
  if (held?.for === agent) return yield* Effect.sync(() => console.log(yours(held, true)));
  const started = yield* Effect.promise(() => startHolder(agent, minutes(), waitMinutes()));
  if ("failed" in started) return yield* Effect.fail({ message: started.failed });
  yield* Effect.sync(() => console.log(yours(started.session, false)));
});

/** The holder (see the top): its words to `take` on its output until it holds the browser or cannot, then only to its log. */
const hold = Effect.gen(function* () {
  const linked = command === "linked";
  let talking = true;
  process.stdout.on("error", () => (talking = false));
  const tell = (line: object) => {
    if (talking) process.stdout.write(`${JSON.stringify(line)}\n`);
  };
  if (command === "link") {
    if (!host) return usage();
    return yield* link(host, process.argv.slice(3), tell).pipe(Effect.catch((error) => Effect.sync(() => {
      tell({ failed: error.message });
      process.exitCode = 1;
    })));
  }
  const held = browser();
  const toLog = sessionLog(held);
  const log = (line: string) => {
    void toLog(line);
    tell({ say: line });
  };
  const serve = serveSession(linked ? { ...held, doorPort: 0 } : held, {
    linked,
    who: who(),
    minutes: minutes(),
    waitSeconds: waitMinutes() * 60,
    dataDir: archiveFolder(),
    log,
    ready: (session) => {
      tell({ ready: { ...session, port: undefined }, ...(linked ? { socket: join(held.folder, SOCKET_FILE) } : {}) });
      talking = false;
    },
  });
  const why = yield* (linked ? whileLinked(serve) : serve).pipe(Effect.catch((error) => Effect.sync(() => {
    void toLog(error.message);
    tell({ failed: error.message });
    process.exitCode = 1;
    return null;
  })));
  if (why) void toLog(`ended: ${why}`);
});

const noSession = "no agent's session holds the export browser: take it first (npm run export-browser -- take --for <agent>)";

/** A request asked of the session's holder; `none` is said when no session answers, a failure unless it is a release's. */
const ask = (request: Parameters<typeof askSession>[1], none: string) =>
  Effect.gen(function* () {
    const target = host ? { folder: linkFolder(host) } : browser();
    const select = host ? handBackToAxi(axiVariables(LOCAL_DOOR)) : undefined;
    const answer = yield* Effect.promise(() => askSession(target, request, (line) => console.log(line), select));
    if (answer === null && request.do === "release") return console.log(none);
    if (answer === null) return yield* Effect.fail({ message: none });
    if (!answer.ok) return yield* Effect.fail({ message: answer.message });
    console.log(answer.message);
  });

const tick = Effect.gen(function* () {
  const session = yield* Effect.promise(current);
  if (!session) return yield* Effect.fail({ message: noSession });
  console.log(
    yield* Effect.tryPromise({
      try: () => tickBox(session.door, { address: argument, connectMs: AXI_BRIDGE_TIMEOUT_MS }),
      catch: (error) => ({ message: error instanceof Error ? error.message : String(error) }),
    }),
  );
});

const status = Effect.gen(function* () {
  const session = command === "holder-status" ? null : yield* Effect.promise(current);
  if (session) return console.log(howTo(`The export browser is ${session.for}'s, in a session until ${clock(session.until)} (process ${session.pid}, since ${clock(session.since)}).`, session));
  if (host) {
    const args = yield* Effect.try({ try: () => archiveSsh(host, "exportBrowser", ["holder-status"]), catch: (error) => error as Error });
    return console.log((yield* run("ssh", args)).stdout.trim());
  }
  const held = browser();
  const holder = yield* Effect.promise(async () => {
    try {
      return JSON.parse(await readFile(join(held.folder, HOLDER_FILE), "utf8")) as { job?: string; pid?: number; since?: string };
    } catch {
      return null;
    }
  });
  console.log(holder?.pid && isAlive(holder.pid) ? `The export browser is held by ${holder.job} (process ${holder.pid}, since ${holder.since}).` : "No one holds the export browser.");
});

const program = (): Effect.Effect<unknown, { message: string }> => {
  switch (command) {
    case "take":
      return take;
    case "link":
    case "linked":
    case "hold":
      if (host && command !== "link") return usage();
      return hold;
    case "sign-in":
      return ask({ do: "sign-in", site: argument ?? usage() }, noSession);
    case "tick":
      return tick;
    case "release":
      return ask({ do: "release" }, "No agent's session holds the export browser: there is nothing to release.");
    case "holder-status":
    case "status":
      if (host && command === "holder-status") return usage();
      return status;
    default:
      return usage();
  }
};

await runMain(
  (host ? Effect.suspend(program) : whileArchiveOpen(Effect.suspend(program))).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        console.error(`ERROR ${error.message}`);
        process.exitCode = 1;
      }),
    ),
  ),
);
