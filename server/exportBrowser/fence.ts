// The fence (docs/data.md's "The agents' browser", "Signing in"): how an agent's session's holder has the vault type a
// sign-in into the browser its agent drives, with no agent connected to read it, by accident or in the network log its
// tools keep of every request while they are attached. In order, every time:
//
//   1. the agents' door shut (door.ts): every connection the agent has through it cut, and new ones held unanswered;
//   2. the holder's own tab taken, straight at DevTools' port, its requests that carry a body watched from now;
//   3. the check (clients.ts): nothing but this holder connected to DevTools' port, not even past the door; and the
//      check seeing this holder's own connection, or it is not trusted to see another's;
//   4. the sign-in, the check asked again before each value is typed and each thing is sent (signIn.ts's guard);
//   5. its requests let end: every one with a body sent while it ran (a login is sent in one, and a redirect that keeps
//      its body sends it again, as the same request) has ended before the door opens, so none reaches a tool that comes
//      back through it. One still going past SETTLE_MS is cancelled and the tab sent to about:blank, and one going on
//      even so (RequestWatch's cancel says which can) is said to be, CANCEL_MS later, as the door opens;
//   6. the door opened, and connections held meanwhile let through;
//   7. the agent's tool handed its tab back (`handBack`): it came back with every tab under a new id and none selected.
//      A tab left blank is given an address of its own first (findableAddress), to be told from other blank tabs.
//
// Only then does the sign-in answer. A check that finds another connection, or any step that fails, types nothing more
// and says why; the door opens again however it ended (a scope's finalizers, which run on a failure and an
// interruption too), and it is never typed into with the door open.
//
// What the fence does not do: keep out an agent with a shell that sets out to break the rules. Such a one can open
// DevTools' own port between two checks, or read the vault's files as its owner can.

import { Effect, Exit } from "effect";
import type { RequestWatch } from "../siteHost/remote/browser.ts";
import { VaultRefused } from "../siteHost/vault.ts";
import { type Client, clientsOf } from "./clients.ts";
import type { Door } from "./door.ts";

/** How long a sign-in's requests are given to end, once it has, before they are cancelled and its tab sent to about:blank. */
export const SETTLE_MS = 30_000;
/** How long they are given to end once cancelled. */
const CANCEL_MS = 5_000;

/** The holder's own tab, as the fence uses it (siteHost/remote/browser.ts's Tab). */
export interface FenceTab {
  /** Its address, which no other tab shares when it is blank. */
  readonly findableAddress: () => Promise<string>;
  readonly watchRequests: () => Promise<RequestWatch>;
  readonly detach: () => void;
}

/** The agent's tool given the sign-in's tab back, the tab at `address`: words saying how it went. */
export type HandBack = (address: string) => Promise<string>;

export interface Fence<T extends FenceTab> {
  readonly door: Door;
  /** The browser's DevTools port, which the door relays to. */
  readonly devtoolsPort: number;
  /** The holder's own tab, taken straight at `devtoolsPort`. */
  readonly tab: () => Promise<T>;
  readonly handBack: HandBack;
  /** Where each step is said. */
  readonly say: (line: string) => void;
  /** Who is connected to `devtoolsPort` (clients.ts's clientsOf, unless a test's). */
  readonly clients?: (port: number) => Promise<Client[]>;
  /** SETTLE_MS, unless a test's. */
  readonly settleMs?: number;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const refused = (error: unknown) => (error instanceof VaultRefused ? error : new VaultRefused({ message: error instanceof Error ? error.message : String(error) }));

/** Processes, by name and number, in words. */
const named = (clients: readonly Client[]): string =>
  [...new Map(clients.map((client) => [client.pid ?? client.command, client])).values()].map((client) => (client.pid === null ? client.command : `${client.command || "a process"} (process ${client.pid})`)).join(", ");

/**
 * `sign` run inside the fence (see the top), handed the holder's tab and the check to ask before each value and send:
 * what it answered, or why it stopped. Fails with VaultRefused when the check finds another connection before anything
 * is typed, or the tab cannot be had.
 */
export const fenced = <T extends FenceTab, A, R>(fence: Fence<T>, sign: (tab: T, guard: () => Promise<void>) => Effect.Effect<A, VaultRefused, R>): Effect.Effect<A, VaultRefused, R> =>
  Effect.gen(function* () {
    const { door, devtoolsPort, say } = fence;
    const clients = fence.clients ?? clientsOf;
    const settleMs = fence.settleMs ?? SETTLE_MS;
    /** What the door said: how many connections it cut, and held meanwhile. */
    let cut = 0;
    let held = 0;
    /** Where the tab was as the fence ended. */
    let address = null as string | null;

    const check = async () => {
      if (!door.isShut() || door.relaying() > 0) throw new Error("the agents' door is not shut");
      const seen = await clients(devtoolsPort);
      if (!seen.some((client) => client.pid === process.pid)) throw new Error("the check of who is connected to the browser's DevTools did not see even this holder's own connection, so it cannot be trusted to see another's");
      const others = seen.filter((client) => client.pid !== process.pid);
      if (others.length > 0) throw new Error(`another program is connected to the browser's DevTools, past the agents' door: ${named(others)}. Stop it (a script, or a tool pointed at the browser's own port) and sign in again`);
    };

    const exit = yield* Effect.exit(Effect.scoped(Effect.gen(function* () {
      // 1. The door shut, and opened again however this ends (6).
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          ({ cut } = door.shut());
          say(`the agents' door is shut: ${cut === 0 ? "no connection of the agent's was open" : `${plural(cut, "connection")} of the agent's cut`}, and a new one waits until it opens`);
        }),
        () => Effect.sync(() => {
          ({ held } = door.open());
          say(`the agents' door is open again${held > 0 ? `: ${plural(held, "connection")} held meanwhile let through` : ""}`);
        }),
      );
      // 2. The holder's tab and its watch; as it is let go, the sign-in's requests let end first (5).
      const { tab } = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: async () => {
            const taken = await fence.tab();
            try {
              return { tab: taken, watch: await taken.watchRequests() };
            } catch (error) {
              taken.detach();
              throw error;
            }
          },
          catch: refused,
        }),
        ({ tab: taken, watch }) => Effect.promise(async () => {
          watch.stop();
          const going = watch.going();
          if (going > 0) say(`waiting for the sign-in's ${plural(going, "request")} on its way to end before the door opens`);
          if (!(await watch.settled(settleMs))) {
            const late = plural(watch.going(), "request");
            say(`the sign-in's ${late} still on its way after ${settleMs / 1000} seconds: cancelled, and the tab sent to about:blank`);
            await watch.cancel();
            if (await watch.settled(CANCEL_MS)) say(`the browser says the sign-in's ${late} ended`);
            else say(`the sign-in's ${plural(watch.going(), "request")} had not ended ${CANCEL_MS / 1000} seconds after that, and may still be going as the door opens`);
          }
          address = await taken.findableAddress().catch(() => null);
          watch.end();
          taken.detach();
        }),
      );
      // 3. Nothing else connected.
      yield* Effect.tryPromise({ try: check, catch: (error) => refused(new Error(`nothing was typed: ${error instanceof Error ? error.message : String(error)}`)) });
      say("nothing but this holder is connected to the browser's DevTools");
      // 4. The sign-in, checked again before each value and send.
      return yield* sign(tab, check);
    })));

    // 7. The agent's tool given its tab back, when the door cut or held a connection of its.
    const at = address;
    if (!Exit.hasInterrupts(exit) && cut + held > 0 && at) {
      say(yield* Effect.promise(() => fence.handBack(at).catch((error: unknown) => `the agent's tool could not be handed its tab back: ${error instanceof Error ? error.message : String(error)}`)));
    }
    return yield* exit;
  });
