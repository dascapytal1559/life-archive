// The fence (fence.ts) and the agents' door (door.ts), over real sockets on loopback: a stand-in for DevTools' port (a
// plain TCP server: the fence reads only who is connected to it), the door in front of it, and the system's own answer
// to who is connected (clients.ts). The tab and the sign-in are stand-ins; a program of another process connected
// straight to the port is a child of the test's. No browser: the trial on a throwaway Chrome is in the task's report.

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { connect, createServer, type Server, type Socket } from "node:net";
import { Effect, Exit } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { freePort } from "../fixtures/madeUpBrowser.ts";
import type { RequestWatch } from "../siteHost/remote/browser.ts";
import { VaultRefused } from "../siteHost/vault.ts";
import { type Door, openDoor } from "./door.ts";
import { type Fence, type FenceTab, fenced } from "./fence.ts";

const asked = ["darwin", "linux"].includes(process.platform);

let devtools: Server;
let devtoolsPort: number;
/** Every connection the stand-in DevTools took, with what it was sent. */
let taken: Array<{ socket: Socket; got: string }>;
let door: Door;
const children: ChildProcess[] = [];
const sockets: Socket[] = [];

beforeEach(async () => {
  taken = [];
  devtools = createServer((socket) => {
    const one = { socket, got: "" };
    taken.push(one);
    socket.on("data", (chunk) => (one.got += chunk.toString("utf8")));
    socket.on("error", () => {});
  });
  devtoolsPort = await freePort();
  devtools.listen(devtoolsPort, "127.0.0.1");
  await once(devtools, "listening");
  door = await openDoor(await freePort(), devtoolsPort);
});

afterEach(async () => {
  for (const child of children.splice(0)) child.kill();
  for (const socket of sockets.splice(0)) socket.destroy();
  await door.close();
  for (const { socket } of taken) socket.destroy();
  devtools.close();
});

/** Until `test` holds, waiting on each connection the stand-in DevTools takes and each byte it is sent. */
async function until(test: () => boolean): Promise<void> {
  while (!test()) await Promise.race([once(devtools, "connection"), ...taken.map(({ socket }) => once(socket, "data"))]);
}

/** A connection from this process (the holder's own, or an agent's through the door): open once DevTools has it. */
async function connection(port: number): Promise<Socket> {
  const before = taken.length;
  const socket = connect(port, "127.0.0.1");
  socket.on("error", () => {});
  sockets.push(socket);
  await once(socket, "connect");
  if (port === devtoolsPort || !door.isShut()) await until(() => taken.length > before);
  return socket;
}

/** A program of another process connected straight to DevTools' port, past the door: its pid, once DevTools has it. */
async function another(): Promise<number> {
  const before = taken.length;
  const child = spawn(process.execPath, ["-e", `require("node:net").connect(${devtoolsPort}, "127.0.0.1"); setInterval(() => {}, 1000)`], { stdio: "ignore" });
  children.push(child);
  await until(() => taken.length > before);
  return child.pid!;
}

/** A watch of the stand-in tab's requests: `going` on their way (none unless said) until `ended` is called. */
function madeUpWatch(log: string[], going = 0): { watch: RequestWatch; ended: () => void } {
  let done = () => {};
  const watch: RequestWatch = {
    stop: () => log.push("watch stopped"),
    going: () => going,
    settled: () => (going === 0 ? Promise.resolve(true) : new Promise((settle) => (done = () => settle(true)))),
    cancel: async () => {},
    end: () => {},
  };
  return { watch, ended: () => ((going = 0), log.push(`its request ended, the door ${door.isShut() ? "shut" : "open"}`), done()) };
}

/** The fence on the stand-ins: the holder's tab a connection of this process's straight to DevTools. */
function fence(log: string[], watch: RequestWatch, ownConnection = true): Fence<FenceTab> {
  return {
    door,
    devtoolsPort,
    tab: async () => {
      const own = ownConnection ? await connection(devtoolsPort) : null;
      return { findableAddress: async () => "https://example.com/signed-in", watchRequests: async () => watch, detach: () => (own?.destroy(), log.push("tab let go")) };
    },
    handBack: async (address) => `handed back ${address}, the door ${door.isShut() ? "shut" : "open"}`,
    say: (line) => log.push(line),
    settleMs: 60_000,
  };
}

const failure = (exit: Exit.Exit<unknown, VaultRefused>) => (Exit.isFailure(exit) ? (exit.cause.reasons[0] as { error?: VaultRefused }).error?.message : undefined);

it("relays through the door, cuts its connections and holds new ones while it is shut, and lets them through once it opens", async () => {
  const agent = await connection(door.port);
  agent.write("before ");
  await until(() => taken.some(({ got }) => got === "before "));
  expect(door.relaying()).toBe(1);

  expect(door.shut()).toEqual({ cut: 1 });
  await once(agent, "close");
  // A connection while it is shut gets nowhere: DevTools never sees it, nor what it sends.
  const seenBefore = taken.length;
  const held = await connection(door.port);
  held.write("held");
  while (door.holding() === 0) await new Promise((next) => setImmediate(next));
  expect(door.relaying()).toBe(0);
  expect(taken.length).toBe(seenBefore);

  expect(door.open()).toEqual({ held: 1 });
  await until(() => taken.some(({ got }) => got === "held"));
  expect(door.relaying()).toBe(1);
});

it.skipIf(!asked)("types nothing while another program is connected straight to DevTools, and opens the door again however it ends", { timeout: 30_000 }, async () => {
  await connection(door.port); // the agent, through the door
  const pid = await another();
  const log: string[] = [];
  let signed = false;
  const exit = await Effect.runPromiseExit(fenced(fence(log, madeUpWatch(log).watch), () => Effect.sync(() => void (signed = true))));
  expect(signed).toBe(false);
  expect(failure(exit)).toMatch(new RegExp(`^nothing was typed: another program is connected to the browser's DevTools, past the agents' door: .*\\(process ${pid}\\)`));
  expect(door.isShut()).toBe(false);
  expect(log.at(-1)).toBe("handed back https://example.com/signed-in, the door open");

  // A check that cannot see even the holder's own connection is not trusted: nothing typed.
  children.splice(0).forEach((child) => child.kill());
  const blind = await Effect.runPromiseExit(fenced(fence([], madeUpWatch([]).watch, false), () => Effect.sync(() => void (signed = true))));
  expect(signed).toBe(false);
  expect(failure(blind)).toMatch(/^nothing was typed: the check .* did not see even this holder's own connection/);
  expect(door.isShut()).toBe(false);
});

// The owner's words: no agent sees what they typed. A tab that could not be cleared of it (handBack.ts) is a defect.
it("keeps the door shut for good when the tab may still hold what its owner typed, interrupted or not, and hands nothing back", async () => {
  await connection(door.port);
  const uncleared = Effect.acquireRelease(Effect.void, () => Effect.die(new Error("the browser would not quit")));
  for (const during of [Effect.void, Effect.interrupt]) {
    const log: string[] = [];
    const alone = { ...fence(log, madeUpWatch(log).watch), clients: async () => [{ pid: process.pid, command: "node" }] };
    await Effect.runPromiseExit(fenced(alone, () => Effect.scoped(Effect.andThen(uncleared, during))));
    expect(door.isShut()).toBe(true);
    expect(log.join("\n")).not.toContain("handed back");
    door.open();
  }
});

it.skipIf(!asked)("checks before each value, and keeps the door shut until the sign-in's requests have ended, then opens it and hands the tab back", { timeout: 30_000 }, async () => {
  await connection(door.port);
  const log: string[] = [];
  const { watch, ended } = madeUpWatch(log, 1);
  // The sign-in: a first value typed, its request on its way as it ends, then answered.
  const exit = await Effect.runPromiseExit(fenced(fence(log, watch), (_tab, guard) =>
    Effect.promise(async () => {
      await guard();
      log.push(`typed, the door ${door.isShut() ? "shut" : "open"}`);
      setImmediate(ended);
      return "accepted";
    })));
  expect(Exit.isSuccess(exit) && exit.value).toBe("accepted");
  expect(log.filter((line) => !line.startsWith("the agents' door") && !line.startsWith("nothing but") && !line.startsWith("waiting for"))).toEqual([
    "typed, the door shut",
    "watch stopped",
    "its request ended, the door shut",
    "tab let go",
    "handed back https://example.com/signed-in, the door open",
  ]);

  // Another program connects between two values: the next is not typed, and the door opens again.
  let second = false;
  const midway = await Effect.runPromiseExit(fenced(fence([], madeUpWatch([]).watch), (_tab, guard) =>
    Effect.tryPromise({
      try: async () => {
        await guard();
        await another();
        await guard();
        second = true;
      },
      catch: (error) => new VaultRefused({ message: (error as Error).message }),
    })));
  expect(second).toBe(false);
  expect(failure(midway)).toMatch(/^another program is connected to the browser's DevTools/);
  expect(door.isShut()).toBe(false);
});
