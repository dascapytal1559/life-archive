// The signed-in browser's forwarder and its token (cdp.ts), on this Mac's loopback with a made-up DevTools: a
// connection whose first request bears the token reaches DevTools, that request and what follows with it; any other is
// answered 401 and DevTools never sees it; and a bridge's attach (browser.ts) bears the token in both the request for
// the browser's address and the WebSocket's; and a connection given deadlines (the card fill's) is refused when the
// browser lets no connection in, or does not answer, in its time, and sends nothing more after. No browser, no host.

import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Tab } from "./browser.ts";
import { bearsToken, Cdp, forwarder, forwarderToken, MAX_HEAD_BYTES, Refused, TOKEN_HEADER } from "./cdp.ts";

const TOKEN = "made-up-forwarder-token-0123456789abcdef0123456789";
const scratch = mkdtempSync(join(tmpdir(), "forwarder-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const head = (...lines: string[]) => Buffer.from(`GET /json/version HTTP/1.1\r\nHost: 10.0.0.2:9223\r\n${lines.map((line) => `${line}\r\n`).join("")}\r\n`);

describe("whether a request's head bears the forwarder's token", () => {
  it("is true for its own header with the token, whatever the header's case", () => {
    expect(bearsToken(head(`${TOKEN_HEADER}: ${TOKEN}`), TOKEN)).toBe(true);
    expect(bearsToken(head(`X-DevTools-Token:${TOKEN}  `), TOKEN)).toBe(true);
  });

  it("is false for another token, one cut short, another header, or none", () => {
    expect(bearsToken(head(`${TOKEN_HEADER}: ${TOKEN.replace(/.$/, "0")}`), TOKEN)).toBe(false);
    expect(bearsToken(head(`${TOKEN_HEADER}: ${TOKEN.slice(1)}`), TOKEN)).toBe(false);
    expect(bearsToken(head(`authorization: ${TOKEN}`), TOKEN)).toBe(false);
    expect(bearsToken(head(), TOKEN)).toBe(false);
  });

  it("waits for the head's end, and gives up on one past its most", () => {
    expect(bearsToken(Buffer.from(`GET / HTTP/1.1\r\n${TOKEN_HEADER}: ${TOKEN}\r\n`), TOKEN)).toBeNull();
    expect(bearsToken(Buffer.alloc(MAX_HEAD_BYTES + 1, "a"), TOKEN)).toBe(false);
  });
});

describe("the forwarder's token file", () => {
  it("is read without its spaces, and refused when it is missing or too short to be one", () => {
    writeFileSync(join(scratch, "token"), `${TOKEN}\n`);
    expect(forwarderToken(join(scratch, "token"))).toBe(TOKEN);
    writeFileSync(join(scratch, "short"), "made-up\n");
    expect(() => forwarderToken(join(scratch, "short"))).toThrow("too short to be one");
    expect(() => forwarderToken(join(scratch, "none"))).toThrow("cannot be read");
  });
});

const listening = (server: Server) => new Promise<number>((done) => server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)));

/** A made-up DevTools that answers each connection with what it was sent so far, noting each connection. */
async function madeUpDevtools() {
  const seen: string[] = [];
  const server = createServer((socket) => {
    seen.push("connected");
    socket.on("data", (chunk) => socket.write(`echo ${chunk.toString("latin1")}`));
  });
  return { server, seen, port: await listening(server) };
}

/** What a connection to the forwarder at `port` was answered after sending `bytes`, once the forwarder had sent something. */
const exchange = (port: number, bytes: Buffer) =>
  new Promise<string>((done, fail) => {
    const socket = connect(port, "127.0.0.1", () => socket.write(bytes));
    let said = "";
    socket.on("data", (chunk) => {
      said += chunk.toString("latin1");
      socket.end();
    });
    socket.on("close", () => done(said));
    socket.on("error", fail);
  });

describe("the forwarder", () => {
  it("joins a connection bearing the token to DevTools, its first request with it", async () => {
    const devtools = await madeUpDevtools();
    const front = forwarder({ token: TOKEN, devtoolsPort: devtools.port });
    const port = await listening(front);
    try {
      const said = await exchange(port, head(`${TOKEN_HEADER}: ${TOKEN}`));
      expect(said).toMatch(/^echo GET \/json\/version HTTP\/1\.1\r\n/);
      expect(devtools.seen).toEqual(["connected"]);
    } finally {
      front.close();
      devtools.server.close();
    }
  });

  it("answers 401 to a connection without it, or with another, and never opens DevTools for one", async () => {
    const devtools = await madeUpDevtools();
    const front = forwarder({ token: TOKEN, devtoolsPort: devtools.port });
    const port = await listening(front);
    try {
      for (const bytes of [head(), head(`${TOKEN_HEADER}: not-the-token`), Buffer.from(`PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n`)]) {
        expect(await exchange(port, bytes)).toBe("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      }
      expect(devtools.seen).toEqual([]);
    } finally {
      front.close();
      devtools.server.close();
    }
  });

  it("closes a connection that sends no whole head in its time, DevTools unopened", async () => {
    const devtools = await madeUpDevtools();
    const front = forwarder({ token: TOKEN, devtoolsPort: devtools.port, headMs: 100 });
    const port = await listening(front);
    try {
      expect(await exchange(port, Buffer.from(`GET / HTTP/1.1\r\n${TOKEN_HEADER}: ${TOKEN}\r\n`))).toBe("");
      expect(devtools.seen).toEqual([]);
    } finally {
      front.close();
      devtools.server.close();
    }
  });
});

describe("a bridge's attach to the signed-in browser", () => {
  it("bears the token in its request for the browser's address and in its WebSocket's", async () => {
    const tokens: Array<string | undefined> = [];
    const server = createHttpServer((request, response) => {
      tokens.push(request.headers[TOKEN_HEADER] as string | undefined);
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ webSocketDebuggerUrl: "ws://10.0.0.2:9223/devtools/browser/made-up" }));
    });
    server.on("upgrade", (request, socket) => {
      tokens.push(request.headers[TOKEN_HEADER] as string | undefined);
      socket.destroy();
    });
    const port = await new Promise<number>((done) => server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)));
    try {
      await expect(Tab.attach(`127.0.0.1:${port}`, null, TOKEN)).rejects.toThrow("could not be reached");
      expect(tokens).toEqual([TOKEN, TOKEN]);
    } finally {
      server.close();
    }
  });
});

describe("a connection with deadlines", () => {
  /** A made-up DevTools on the loopback: with `opens` false it never answers the WebSocket's opening (a browser asking its owner to allow it); else it opens it and answers nothing, counting the frames that come. */
  async function silent(opens: boolean) {
    let frames = 0;
    const server = createHttpServer();
    server.on("upgrade", (request, socket) => {
      if (!opens) return;
      const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      // Each frame the client sends: a text frame's first byte is 0x81.
      socket.on("data", (chunk: Buffer) => void (chunk[0] === 0x81 && frames++));
      socket.on("error", () => {});
    });
    const port = await new Promise<number>((done) => server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)));
    return { address: `ws://127.0.0.1:${port}/devtools/browser/made-up`, frames: () => frames, close: () => (server.closeAllConnections(), server.close()) };
  }

  it("is refused, timed out, when the browser lets no connection in within its time", async () => {
    const browser = await silent(false);
    try {
      const refused = await Cdp.overSocket(browser.address, {}, { openMs: 200 }).then(() => null, (error: unknown) => error);
      expect(refused).toBeInstanceOf(Refused);
      expect((refused as Refused).message).toMatch(/let no connection in within 0\.2 seconds/);
      expect((refused as Refused).timedOut).toBe(true);
    } finally {
      browser.close();
    }
  });

  it("ends when a request is not answered in its time: what waits fails, and nothing is sent after", async () => {
    const browser = await silent(true);
    try {
      const cdp = await Cdp.overSocket(browser.address, {}, { openMs: 2000, answerMs: 200 });
      const first = cdp.send("DOM.getDocument").then(() => null, (error: unknown) => error);
      const second = cdp.send("DOM.describeNode", { nodeId: 1 }).then(() => null, (error: unknown) => error);
      for (const refused of [await first, await second]) {
        expect(refused).toBeInstanceOf(Refused);
        expect((refused as Refused).message).toBe("the browser did not answer DOM.getDocument within 0.2 seconds, so nothing more was sent to it");
        expect((refused as Refused).timedOut).toBe(true);
      }
      await new Promise((done) => setTimeout(done, 50));
      const sentBefore = browser.frames();
      await expect(cdp.send("Input.insertText", { text: "made-up" })).rejects.toThrow(/did not answer DOM\.getDocument/);
      await new Promise((done) => setTimeout(done, 50));
      expect(browser.frames()).toBe(sentBefore);
    } finally {
      browser.close();
    }
  });
});
