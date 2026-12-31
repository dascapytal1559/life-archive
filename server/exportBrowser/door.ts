// The agents' door to the export browser (docs/data.md's "The agents' browser"): the address an agent's session hands
// its agent in place of the browser's own DevTools port. A relay on loopback, byte for byte, from the door's port to
// DevTools' (Chrome builds the WebSocket address it answers with from the request's Host, so a client that came in at
// the door stays at the door), owned by the session's holder (agents.ts), open only while the session lasts.
//
// While the vault types a sign-in, the holder shuts it (fence.ts): every connection it relays is cut, and one that comes
// meanwhile is held unanswered, its bytes kept, until the door opens again and lets it through. So the agent's own
// tools, which reconnect by themselves, can neither read the page nor record its requests while a login is typed; a
// command the agent sends meanwhile waits rather than fails. The door holds no one off DevTools' own port: that is the
// connection check's (clients.ts).
//
// A plain native helper (docs/effect.md, "Which side of the rule"): a handle its holder closes in the scope that opened
// it.

import { type AddressInfo, connect, createServer, type Server, type Socket } from "node:net";

/** What a shut said: how many of the door's connections it cut. */
export interface Shut {
  readonly cut: number;
}

/** What an opening said: how many connections were held while it was shut, and are let through now. */
export interface Opened {
  readonly held: number;
}

export interface Door {
  /** The port it listens at, on 127.0.0.1. */
  readonly port: number;
  /** Every connection it relays cut, and new ones held unanswered until it opens. A door shut already says it cut none. */
  readonly shut: () => Shut;
  /** Connections held while it was shut let through, and new ones relayed again. */
  readonly open: () => Opened;
  /** Whether it is shut now. */
  readonly isShut: () => boolean;
  /** How many connections it relays now: none while it is shut. */
  readonly relaying: () => number;
  /** How many it holds now, unanswered. */
  readonly holding: () => number;
  /** Every connection cut, held ones too, and the port let go. */
  readonly close: () => Promise<void>;
}

/**
 * The door at 127.0.0.1:`port`, relaying to DevTools at 127.0.0.1:`devtoolsPort` (see the top), open. Fails when the
 * port cannot be listened at (something else has it).
 */
export async function openDoor(port: number, devtoolsPort: number): Promise<Door> {
  /** Each relayed client, with the connection to DevTools it is joined to. */
  const relayed = new Map<Socket, Socket>();
  let held: Socket[] = [];
  let shut = false;

  const cut = (client: Socket) => {
    const devtools = relayed.get(client);
    relayed.delete(client);
    client.destroy();
    devtools?.destroy();
  };

  const relay = (client: Socket) => {
    const devtools = connect(devtoolsPort, "127.0.0.1");
    relayed.set(client, devtools);
    client.pipe(devtools);
    devtools.pipe(client);
    const end = () => cut(client);
    client.on("close", end);
    devtools.on("error", end);
    devtools.on("close", end);
  };

  const server: Server = createServer((client) => {
    client.on("error", () => client.destroy());
    if (!shut) return relay(client);
    // Held: nothing read, so what it sent waits in its socket until it is let through.
    client.pause();
    held.push(client);
    client.once("close", () => (held = held.filter((one) => one !== client)));
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", fail);
      done();
    });
  });

  return {
    port: (server.address() as AddressInfo).port,
    shut: () => {
      if (shut) return { cut: 0 };
      shut = true;
      const clients = [...relayed.keys()];
      for (const client of clients) cut(client);
      return { cut: clients.length };
    },
    open: () => {
      if (!shut) return { held: 0 };
      shut = false;
      const waiting = held.filter((client) => !client.destroyed);
      held = [];
      for (const client of waiting) {
        relay(client);
        client.resume();
      }
      return { held: waiting.length };
    },
    isShut: () => shut,
    relaying: () => relayed.size,
    holding: () => held.length,
    close: async () => {
      for (const client of [...relayed.keys()]) cut(client);
      for (const client of held) client.destroy();
      held = [];
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
