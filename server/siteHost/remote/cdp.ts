// Chrome's DevTools protocol, as the site host's containers speak it (browser.ts): over the pipe of a Chromium they
// launched (--remote-debugging-pipe, each message ended by a NUL byte), or over a WebSocket to one already running
// (the signed-in set's browser, browserd.ts, reached through its forwarder). Requests answered by id, events given to
// listeners, and every request still waiting failed when the connection ends.
//
// A connection may be given deadlines (CdpDeadlines; the card fill's, ../cardFill.ts): for its WebSocket to open (a
// browser that hangs lets nothing in), and for each request's answer. A request not answered in its time ends the
// connection: every request waiting fails, and none is sent after, so a step given up on never goes on typing behind
// its caller's back.
//
// The forwarder answers only a connection whose first request bears its token (TOKEN_HEADER): a file of the host's
// that the browser and the bridges alone can read (FORWARDER_TOKEN, made by the deploy), so no other program on the
// host, and no page in the browser, drives it.
//
// Plain TypeScript run by Node's own type stripping, with no package (session.ts says why).

import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import type { Readable, Writable } from "node:stream";

/** The header a connection to the signed-in browser's forwarder bears its token in. */
export const TOKEN_HEADER = "x-devtools-token";
/** Where the forwarder's token is, in the browser's container and the bridges' (the host's forwarder/token, read only). */
export const FORWARDER_TOKEN = process.env.SITE_BROWSER_TOKEN_FILE ?? "/forwarder/token";
/** The most a request's head may hold before the forwarder gives up on it. */
export const MAX_HEAD_BYTES = 16 * 1024;

/** The forwarder's token, from `file`: refused when it cannot be read or is too short to be one. */
export function forwarderToken(file: string = FORWARDER_TOKEN): string {
  let token: string;
  try {
    token = readFileSync(file, "utf8").trim();
  } catch {
    throw new Refused(`the signed-in browser's token cannot be read at ${file}: the deploy makes it`);
  }
  if (token.length < 32) throw new Refused(`the signed-in browser's token at ${file} is too short to be one: the deploy makes it`);
  return token;
}

/**
 * Whether the head of the first request on a connection to the forwarder (its bytes so far) bears `token`: null while
 * the head has not ended, and false when it ended without it, bears another, or has grown past MAX_HEAD_BYTES.
 */
export function bearsToken(head: Buffer, token: string): boolean | null {
  const end = head.indexOf("\r\n\r\n");
  if (end < 0) return head.length > MAX_HEAD_BYTES ? false : null;
  const wanted = Buffer.from(token);
  for (const line of head.subarray(0, end).toString("latin1").split("\r\n").slice(1)) {
    const colon = line.indexOf(":");
    if (colon < 0 || line.slice(0, colon).trim().toLowerCase() !== TOKEN_HEADER) continue;
    const said = Buffer.from(line.slice(colon + 1).trim(), "latin1");
    return said.length === wanted.length && timingSafeEqual(said, wanted);
  }
  return false;
}

/** A refusal said to this Mac as it is; `timedOut` when a step ran past its time. */
export class Refused extends Error {
  readonly timedOut: boolean;
  constructor(message: string, timedOut = false) {
    super(message);
    this.timedOut = timedOut;
  }
}

/** The browser's own answer to a request, an error: what it said (no node of the id given, a session it no longer has). */
export class BrowserError extends Refused {
  readonly said: string;
  constructor(said: string) {
    super(`the browser: ${said}`);
    this.said = said;
  }
}

/**
 * The signed-in browser's forwarder (browserd.ts listens with it): a connection whose first request bears `token` is
 * joined to DevTools on the loopback's `devtoolsPort`, byte for byte, that request with it; any other is answered 401
 * and closed, and DevTools never sees it, nor one that sends no whole head within `headMs`.
 */
export function forwarder({ token, devtoolsPort, headMs = 10_000 }: { token: string; devtoolsPort: number; headMs?: number }): Server {
  return createServer((client) => {
    let head = Buffer.alloc(0);
    const timer = setTimeout(() => client.destroy(), headMs);
    client.on("error", () => client.destroy());
    client.on("close", () => clearTimeout(timer));
    const read = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const bears = bearsToken(head, token);
      if (bears === null) return;
      client.off("data", read);
      clearTimeout(timer);
      if (!bears) return void client.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      client.pause();
      const devtools = connect(devtoolsPort, "127.0.0.1", () => {
        devtools.write(head);
        client.pipe(devtools).pipe(client);
        client.resume();
      });
      const close = () => {
        client.destroy();
        devtools.destroy();
      };
      client.on("close", close);
      devtools.on("error", close);
      devtools.on("close", close);
    };
    client.on("data", read);
  });
}

type Listener = (method: string, params: Record<string, unknown>, sessionId?: string) => void;

/** How long a connection waits (see the top); a deadline not given is none. */
export interface CdpDeadlines {
  /** For its WebSocket to open. */
  readonly openMs?: number;
  /** For each request's answer: past it, the connection ends. */
  readonly answerMs?: number;
}

const seconds = (ms: number) => `${Math.round(ms / 100) / 10} seconds`;

export class Cdp {
  private next = 1;
  private readonly waiting = new Map<number, { done: (result: Record<string, unknown>) => void; fail: (error: Error) => void; timer: ReturnType<typeof setTimeout> | null }>();
  private readonly listeners = new Set<Listener>();
  private readonly write: (text: string) => void;
  private readonly answerMs: number | null;
  private ended: { why: string; timedOut: boolean } | null = null;

  private constructor(write: (text: string) => void, answerMs: number | null = null) {
    this.write = write;
    this.answerMs = answerMs;
  }

  /** Over a launched Chromium's pipe: `input` its fd 3, `output` its fd 4. */
  static overPipe(input: Writable, output: Readable): Cdp {
    const cdp = new Cdp((text) => input.write(`${text}\0`));
    let buffer = "";
    output.setEncoding("utf8");
    output.on("data", (chunk: string) => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf("\0")) >= 0) {
        cdp.receive(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
      }
    });
    output.on("close", () => cdp.end("the browser stopped"));
    return cdp;
  }

  /**
   * Over a WebSocket to a browser's DevTools address (`ws://.../devtools/browser/...`), once it is open, its opening
   * request bearing `headers`, within `deadlines` (see the top).
   */
  static async overSocket(address: string, headers: Record<string, string> = {}, deadlines: CdpDeadlines = {}): Promise<Cdp> {
    const socket = new WebSocket(address, { headers } as never);
    await new Promise<void>((done, fail) => {
      const timer = deadlines.openMs === undefined ? null : setTimeout(() => {
        fail(new Refused(`the browser's DevTools at ${address} let no connection in within ${seconds(deadlines.openMs!)}`, true));
        socket.close();
      }, deadlines.openMs);
      socket.addEventListener("open", () => (timer && clearTimeout(timer), done()), { once: true });
      socket.addEventListener("error", () => (timer && clearTimeout(timer), fail(new Refused(`the browser's DevTools could not be reached at ${address}`))), { once: true });
    });
    const cdp = new Cdp((text) => socket.send(text), deadlines.answerMs ?? null);
    socket.addEventListener("message", (event) => cdp.receive(String(event.data)));
    socket.addEventListener("close", () => cdp.end("the browser's DevTools connection closed"));
    cdp.close = () => socket.close();
    return cdp;
  }

  /** Closes the connection (a WebSocket's); a pipe closes with its browser. */
  close: () => void = () => {};

  private end(why: string, timedOut = false): void {
    this.ended ??= { why, timedOut };
    for (const { fail, timer } of this.waiting.values()) {
      if (timer) clearTimeout(timer);
      fail(new Refused(why, timedOut));
    }
    this.waiting.clear();
  }

  private receive(raw: string): void {
    let message: { id?: number; result?: Record<string, unknown>; error?: { message?: string }; method?: string; params?: Record<string, unknown>; sessionId?: string };
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof message.id === "number") {
      const waiter = this.waiting.get(message.id);
      this.waiting.delete(message.id);
      if (!waiter) return;
      if (waiter.timer) clearTimeout(waiter.timer);
      if (message.error) waiter.fail(new BrowserError(message.error.message ?? "an error"));
      else waiter.done(message.result ?? {});
    } else if (message.method) for (const listen of this.listeners) listen(message.method, message.params ?? {}, message.sessionId);
  }

  /** A request's answer; with an answer deadline, one not answered in time ends the connection (see the top). */
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    if (this.ended) return Promise.reject(new Refused(this.ended.why, this.ended.timedOut));
    const id = this.next++;
    return new Promise((done, fail) => {
      const answerMs = this.answerMs;
      const timer = answerMs === null ? null : setTimeout(() => {
        this.end(`the browser did not answer ${method} within ${seconds(answerMs)}, so nothing more was sent to it`, true);
        this.close();
      }, answerMs);
      this.waiting.set(id, { done, fail, timer });
      this.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  /** Every event `method` of `sessionId` from now on, each handed to `listen`, until the answer is called. */
  on(method: string, sessionId: string | undefined, listen: (params: Record<string, unknown>) => void): () => void {
    const listener: Listener = (said, params, from) => {
      if (said === method && from === sessionId) listen(params);
    };
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The first event `method` of `sessionId` within `ms`; null when none came. */
  once(method: string, sessionId: string, ms: number): Promise<Record<string, unknown> | null> {
    return new Promise((done) => {
      const listen: Listener = (said, params, from) => {
        if (said !== method || from !== sessionId) return;
        this.listeners.delete(listen);
        clearTimeout(timer);
        done(params);
      };
      const timer = setTimeout(() => {
        this.listeners.delete(listen);
        done(null);
      }, ms);
      this.listeners.add(listen);
    });
  }
}
