// Audiobookshelf's socket, held open by the audiobookshelf connector (read.ts): it says when the owner listens, so the
// archive reads then rather than asking on a clock. It is Socket.IO (version 5) over Engine.IO (version 4), of which
// this speaks the little it needs over Node's own WebSocket, at <server>/socket.io/?EIO=4&transport=websocket:
//
//   the server's "0{...}"      it is open: answered "40", joining
//   its "40{...}"              joined: answered 42["auth", key], the archive's API key, never in the address
//   its 42["init", ...]        the key is good: the connection is made
//   its 42["auth_failed", ..]  the key is refused
//   its "2"                    a ping, every 25 seconds: answered "3", or it hangs up
//   its 42["<event>", ...]     something happened. LISTENED's are the owner's listening; what an event carries is never
//                              read: the record is (api.ts)

import { Clock, Duration, Effect, Queue } from "effect";

/** The events that say the owner's listening or progress changed: to a user's own connections alone. */
export const LISTENED: ReadonlySet<string> = new Set(["user_item_progress_updated", "user_session_closed", "user_updated"]);

/** How long a connection may say nothing before it is taken for dead: two of the server's pings and some. */
export const SILENT_MS = 60_000;

/** What a held connection says: the key was taken, the owner listened. */
export type Said = "connected" | "listened";

/** How a connection ended: the key refused, or anything else, in words. */
export interface Ended {
  refused: boolean;
  why: string;
}

/** An event's name and nothing else of it, or null for a message that is no event. */
function eventOf(message: string): string | null {
  if (!message.startsWith("42")) return null;
  try {
    const parsed = JSON.parse(message.slice(2)) as unknown;
    return Array.isArray(parsed) && typeof parsed[0] === "string" ? parsed[0] : null;
  } catch {
    return null;
  }
}

/**
 * Holds one connection to the Audiobookshelf at `server` with `key`, telling `onSaid` what it says, until it ends; how
 * it ended. One that says nothing for `silentMs` (the computer slept, the network went) has. Interrupted, it hangs up.
 */
export const holdSocket = (server: string, key: string, onSaid: (said: Said) => void, silentMs = SILENT_MS): Effect.Effect<Ended> =>
  Effect.gen(function* () {
    const heard = yield* Queue.unbounded<Ended | null>();
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const ws = new WebSocket(`${server.replace(/^http/, "ws")}/socket.io/?EIO=4&transport=websocket`);
        const end = (refused: boolean, why: string) => void Queue.offerUnsafe(heard, { refused, why });
        ws.onmessage = ({ data }) => {
          const message = String(data);
          Queue.offerUnsafe(heard, null);
          if (message.startsWith("0")) ws.send("40");
          else if (message === "2") ws.send("3");
          else if (message.startsWith("40")) ws.send(`42${JSON.stringify(["auth", key])}`);
          else if (message.startsWith("41") || message.startsWith("44")) end(false, "Audiobookshelf closed the connection");
          else {
            const event = eventOf(message);
            if (event === "auth_failed") end(true, "over its socket");
            else if (event === "init") onSaid("connected");
            else if (event !== null && LISTENED.has(event)) onSaid("listened");
          }
        };
        // An error is always followed by the close, which ends it.
        ws.onerror = () => end(false, "Audiobookshelf's socket did not answer");
        ws.onclose = () => end(false, "the connection to Audiobookshelf dropped");
        return ws;
      }),
      (ws) =>
        Effect.sync(() => {
          ws.onmessage = ws.onclose = ws.onerror = null;
          ws.close();
        }),
    );
    let last = yield* Clock.currentTimeMillis;
    while (true) {
      const now = yield* Clock.currentTimeMillis;
      const next = yield* Queue.take(heard).pipe(Effect.timeoutOption(Duration.millis(Math.max(0, last + silentMs - now))));
      if (next._tag === "None") return { refused: false, why: "Audiobookshelf's socket went silent" };
      if (next.value !== null) return next.value;
      last = yield* Clock.currentTimeMillis;
    }
  }).pipe(Effect.scoped);
