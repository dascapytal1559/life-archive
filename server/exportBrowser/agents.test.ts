// An agent's session on the export browser (agents.ts), on a scratch archive's made-up browser (fixtures/madeUpBrowser.ts):
// it holds the browser for its minutes, so a job meanwhile steps aside naming it; it answers a sign-in with the words it
// said and its end, never two at once, and one still under way as it ends; a release is answered only once the browser
// is quit and its hold given back; its minutes running out end it as a release does; and the card fill looks in the
// browser only while it holds it. No test opens an app or a real browser: the browser, its window
// and the sign-in are made up.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Exit, Fiber } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { lockTool } from "../fileLock.ts";
import { madeUpBrowser, scratchBrowser } from "../fixtures/madeUpBrowser.ts";
import { checkoutBrowser } from "../siteHost/cardFill.ts";
import { VaultRefused } from "../siteHost/vault.ts";
import { type AgentSession, askSession, axiEnvironment, liveSession, serveSession, SESSION_FILE, type SessionOptions, type SignInHere, SOCKET_FILE } from "./agents.ts";
import { type ExportBrowser, jobProcesses } from "./browser.ts";
import { HOLDER_FILE, takeExportBrowser } from "./hold.ts";

let scratch: string;
let browser: ExportBrowser;
beforeEach(async () => {
  // A short folder: a socket's path has a bound (104 bytes on macOS).
  scratch = await mkdtemp(join(tmpdir(), "agents-"));
  browser = await scratchBrowser(join(scratch, "data"));
});
afterEach(() => rm(scratch, { recursive: true, force: true }));

/** For the tests that start and quit browsers, each many programs run one after another: a computer three times as busy as one that takes 9 seconds over it took 30. */
const STARTS_MS = 120_000;

/** A made-up sign-in: it says a step, then ends as `site` says (a site named "stops" stops), slowly enough to overlap. */
const madeUpSignIn: SignInHere = (site, say) =>
  Effect.gen(function* () {
    say(`  looked at ${site}'s sign-in page`);
    if (site === "hangs") return yield* Effect.never;
    if (site === "uncleared") return yield* Effect.die(new Error("the browser would not quit"));
    yield* Effect.sleep("150 millis");
    if (site === "stops") return yield* new VaultRefused({ message: `${site}: stopped at /ap/mfa: the page asks for a code` });
    return `${site}: accepted`;
  });

/** A session started in this process: its log, the note it was ready with, and its fiber (why it ended). */
async function session(options: Partial<SessionOptions> = {}) {
  const log: string[] = [];
  let ready: AgentSession | null = null;
  const fiber = Effect.runFork(serveSession(browser, {
    who: "albert",
    minutes: 20,
    waitSeconds: 0,
    dataDir: join(scratch, "data"),
    log: (line) => log.push(line),
    ready: (note) => (ready = note),
    prepare: async () => {},
    signIn: () => madeUpSignIn,
    quitMs: 5000,
    ...options,
  }));
  await Effect.runPromise(Effect.gen(function* () {
    while (ready === null && fiber.pollUnsafe() === undefined) yield* Effect.sleep("20 millis");
  }));
  return { log, ready: ready as AgentSession | null, fiber };
}

it.skipIf(lockTool() === null)("holds the browser for the agent: a job steps aside naming it, sign-ins are answered one at a time, and a release is answered once the browser is quit", { timeout: STARTS_MS }, async () => {
  await madeUpBrowser(browser, scratch);
  const { log, ready, fiber } = await session();
  expect(ready).toEqual({ for: "albert", pid: process.pid, port: browser.port, door: browser.doorPort, since: expect.any(String), until: expect.any(String) });
  expect(Date.parse(ready!.until) - Date.parse(ready!.since)).toBe(20 * 60_000);
  expect(await liveSession(browser)).toEqual(ready);
  // The agent is handed the door, never DevTools' own port.
  expect(axiEnvironment(ready!.door)).toEqual(["export CHROME_DEVTOOLS_AXI_SESSION=export-browser", `export CHROME_DEVTOOLS_AXI_BROWSER_URL=http://127.0.0.1:${browser.doorPort}`, "export CHROME_DEVTOOLS_AXI_BRIDGE_TIMEOUT_MS=180000"]);

  // A job meanwhile steps aside, naming the session.
  const aside = await Effect.runPromiseExit(Effect.scoped(takeExportBrowser(browser, { job: "a made-up round", waitSeconds: 0, log: () => {} })));
  const busy = Exit.isFailure(aside) ? (aside.cause.reasons[0] as { error?: { message: string } }).error : undefined;
  expect(busy?.message).toMatch(/^a made-up round steps aside: the export browser is held by albert's session on the agents' browser \(process \d+, since .+\)$/);

  // Two sign-ins at once: each answered with what it said and how it ended, the second after the first.
  const first: string[] = [];
  const second: string[] = [];
  const [signedIn, stopped] = await Promise.all([
    askSession(browser, { do: "sign-in", site: "amazon-main" }, (line) => first.push(line)),
    askSession(browser, { do: "sign-in", site: "stops" }, (line) => second.push(line)),
  ]);
  expect(signedIn).toEqual({ ok: true, message: "amazon-main: accepted" });
  expect(first).toEqual(["  looked at amazon-main's sign-in page"]);
  expect(stopped).toEqual({ ok: false, message: "stops: stopped at /ap/mfa: the page asks for a code" });
  expect(second).toEqual(["  looked at stops's sign-in page"]);
  expect(log.filter((line) => line.startsWith("a sign-in"))).toHaveLength(2);
  expect(log.indexOf("the sign-in to amazon-main ended signed in") === log.indexOf("a sign-in to stops") - 1 || log.indexOf("the sign-in to stops stopped") === log.indexOf("a sign-in to amazon-main") - 1).toBe(true);

  // A request it does not know is refused.
  expect(await askSession(browser, { do: "unknown" } as never, () => {})).toEqual({ ok: false, message: "that is no request: sign-in <site> or release" });

  // A sign-in under way as the session ends is answered, not left open.
  let looking: () => void = () => {};
  const looked = new Promise<void>((done) => (looking = done));
  const cutShort = askSession(browser, { do: "sign-in", site: "hangs" }, () => looking());
  await looked;

  // A release: answered once the browser is quit and the hold given back, its note and socket gone.
  const released = await askSession(browser, { do: "release" }, () => {});
  expect(released).toEqual({ ok: true, message: "released: the export browser is quit and its hold given back" });
  expect(await cutShort).toEqual({ ok: false, message: "the session ended before this was answered" });
  expect(await jobProcesses(browser)).toEqual([]);
  expect(existsSync(join(browser.folder, HOLDER_FILE))).toBe(false);
  expect(existsSync(join(browser.folder, SESSION_FILE))).toBe(false);
  expect(existsSync(join(browser.folder, SOCKET_FILE))).toBe(false);
  expect(await Effect.runPromise(Fiber.join(fiber))).toBe("albert released it");
  expect(await liveSession(browser)).toBeNull();
  expect(await askSession(browser, { do: "release" }, () => {})).toBeNull();
});

// An SSH session asks for a free port; the client must be able to forward the door named in the ready message.
it.skipIf(lockTool() === null)("announces a reachable session door when the system chooses its port", { timeout: STARTS_MS }, async () => {
  browser = { ...browser, doorPort: 0 };
  await madeUpBrowser(browser, scratch);
  const { ready, fiber } = await session({ linked: true });
  try {
    expect(ready!.door).toBeGreaterThan(0);
    expect(ready!.door).not.toBe(browser.port);
    const answer = await fetch(`http://127.0.0.1:${ready!.door}/json/version`);
    expect(await answer.json()).toEqual({ webSocketDebuggerUrl: `ws://127.0.0.1:${browser.port}/devtools` });
  } finally {
    await Effect.runPromise(Fiber.interrupt(fiber));
  }
});

it.skipIf(lockTool() === null)("ends when a sign-in leaves the browser unfit to hand back, telling the agent why", { timeout: STARTS_MS }, async () => {
  await madeUpBrowser(browser, scratch);
  const { fiber } = await session();
  const why = "the sign-in to uncleared failed, and the browser is not handed back: the browser would not quit";
  expect(await askSession(browser, { do: "sign-in", site: "uncleared" }, () => {})).toEqual({ ok: false, message: `${why}. The session ends.` });
  expect(await Effect.runPromise(Fiber.join(fiber))).toBe(why);
  expect(await jobProcesses(browser)).toEqual([]);
});

it.skipIf(lockTool() === null)("ends when its minutes run out, as a release does, and steps aside at once from a job that holds the browser", { timeout: STARTS_MS }, async () => {
  await madeUpBrowser(browser, scratch);
  const { fiber } = await session({ minutes: 1 / 60 });
  expect(await Effect.runPromise(Fiber.join(fiber))).toBe("its 0 minutes ran out");
  expect(await jobProcesses(browser)).toEqual([]);
  expect(await liveSession(browser)).toBeNull();

  // A job holds it: the session steps aside, naming it, and is never ready.
  await madeUpBrowser(browser, scratch);
  const round = Effect.runFork(Effect.scoped(Effect.gen(function* () {
    yield* takeExportBrowser(browser, { job: "a made-up round", waitSeconds: 0, log: () => {}, quitMs: 5000 });
    yield* Effect.never;
  })));
  try {
    await Effect.runPromise(Effect.gen(function* () {
      while (!existsSync(join(browser.folder, HOLDER_FILE))) yield* Effect.sleep("20 millis");
    }));
    const { ready, fiber: aside } = await session();
    expect(ready).toBeNull();
    const exit = await Effect.runPromiseExit(Fiber.join(aside));
    const busy = Exit.isFailure(exit) ? (exit.cause.reasons[0] as { error?: { message: string } }).error : undefined;
    expect(busy?.message).toMatch(/^albert's session on the agents' browser steps aside: the export browser is held by a made-up round/);
    expect(await liveSession(browser)).toBeNull();
  } finally {
    await Effect.runPromise(Fiber.interrupt(round));
  }
});

it("counts a session only while its process holds the hold", async () => {
  const note: AgentSession = { for: "albert", pid: process.pid, port: browser.port, door: browser.doorPort, since: "2026-12-10T00:00:00.000Z", until: "2026-12-10T00:20:00.000Z" };
  await mkdir(browser.folder, { recursive: true });
  await writeFile(join(browser.folder, SESSION_FILE), JSON.stringify(note));
  // The hold's note names another process (a round's): no agent's session holds it.
  await writeFile(join(browser.folder, HOLDER_FILE), JSON.stringify({ job: "a made-up round", pid: process.ppid, since: note.since }));
  expect(await liveSession(browser)).toBeNull();
  // So the card fill is refused: no other browser is looked in (the owner's browser direction: never his everyday Chrome).
  await expect(checkoutBrowser(browser)).rejects.toThrow(/^no agent's session holds the export browser/);
  await writeFile(join(browser.folder, HOLDER_FILE), JSON.stringify({ job: "albert's session on the agents' browser", pid: process.pid, since: note.since }));
  expect(await liveSession(browser)).toEqual(note);

  // The card fill looks in the browser while the session holds it: refused while its DevTools is silent...
  await expect(checkoutBrowser(browser)).rejects.toThrow("albert's session holds the export browser, but its DevTools does not answer");
  // ...and at its DevTools once it answers.
  const made = await madeUpBrowser(browser, scratch);
  try {
    expect(await checkoutBrowser(browser)).toBe(`ws://127.0.0.1:${browser.port}/devtools`);
  } finally {
    made.child.kill();
  }
});
