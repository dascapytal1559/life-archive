// A made-up Audiobookshelf for the audiobookshelf connector's tests (../connectors/audiobookshelf.test.ts), never a real
// one: its user, listens, progress and books over its API, and its socket, on 127.0.0.1 under /audiobookshelf. It answers
// only a request, or a socket, that gives its key, and records what it was asked. The socket speaks the little of
// Socket.IO the connector does (../connectors/audiobookshelf/socket.ts), over WebSocket frames written here.
//
//   madeUpBook          an audiobook of its library
//   listen              one listen of it, at a local time
//   fakeAudiobookshelf  the server; `tell` sends an event to every connection, `drop` cuts them

import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { wallClock } from "life-archive/sdk/server.ts";
import type { LibraryItem, ListeningSession, MediaProgress } from "../connectors/audiobookshelf/api.ts";

/** An audiobook of the library: its id, title, author, length in minutes and ASIN. */
export function madeUpBook(id: string, title: string, author: string, minutes: number, asin: string | null = null): LibraryItem {
  return { id, media: { duration: minutes * 60, numAudioFiles: 1, metadata: { title, authorName: author, asin } } };
}

/** `minutes` of `book` listened to, from `day` `time` local. */
export const listen = (id: string, book: LibraryItem, day: string, time: string, minutes: number): ListeningSession => ({
  id, libraryItemId: book.id, mediaType: "book", displayTitle: book.media.metadata.title, displayAuthor: book.media.metadata.authorName ?? null,
  timeListening: minutes * 60, startedAt: wallClock(day, time),
});

/** `book` marked finished at `day` `time` local. */
export const finished = (book: LibraryItem, day: string, time: string): MediaProgress => ({ libraryItemId: book.id, mediaItemType: "book", isFinished: true, finishedAt: wallClock(day, time) });

/** One text message as the WebSocket frame a server sends. */
function frame(message: string): Buffer {
  const body = Buffer.from(message);
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 0xff]);
  return Buffer.concat([head, body]);
}

/** The text messages in `bytes`, a client's whole frames (masked; each shorter than 64 KB), null for its goodbye. */
function messagesIn(bytes: Buffer): Array<string | null> {
  const messages: Array<string | null> = [];
  for (let at = 0; at + 6 <= bytes.length; ) {
    const short = bytes[at + 1]! & 0x7f;
    const head = at + (short === 126 ? 4 : 2);
    const length = short === 126 ? bytes.readUInt16BE(at + 2) : short;
    const mask = bytes.subarray(head, head + 4);
    const body = bytes.subarray(head + 4, head + 4 + length).map((byte, i) => byte ^ mask[i % 4]!);
    messages.push((bytes[at]! & 0x0f) === 8 ? null : Buffer.from(body).toString());
    at = head + 4 + length;
  }
  return messages;
}

/** A made-up Audiobookshelf with `key` for its user `user`, holding `books`, with his `sessions` and `progress`; a page of listens at most `page`. */
export async function fakeAudiobookshelf(options: { key: string; books: LibraryItem[]; sessions: ListeningSession[]; progress?: MediaProgress[]; user?: string; page?: number }) {
  const state = { key: options.key, books: options.books, sessions: options.sessions, progress: options.progress ?? [] };
  /** Each API request's path, and each socket's messages. */
  const asked: string[] = [];
  const said: string[] = [];
  const joined = new Set<Socket>();
  const sockets = new Set<Socket>();
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    asked.push(`${url.pathname}${url.search}`);
    const answer = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${state.key}`) return answer(401, {});
    switch (url.pathname) {
      case "/audiobookshelf/api/me":
        return answer(200, { username: options.user ?? "Riley", mediaProgress: state.progress });
      case "/audiobookshelf/api/me/listening-sessions": {
        // The latest played first, as Audiobookshelf gives them: a listen synced late is not at the front.
        const all = [...state.sessions].sort((a, b) => b.startedAt - a.startedAt);
        const size = Math.min(Number(url.searchParams.get("itemsPerPage") ?? 10), options.page ?? Infinity);
        const page = Number(url.searchParams.get("page") ?? 0);
        return answer(200, { total: all.length, numPages: Math.ceil(all.length / size), page, itemsPerPage: size, sessions: all.slice(page * size, (page + 1) * size) });
      }
      case "/audiobookshelf/api/libraries":
        return answer(200, { libraries: [{ id: "books", mediaType: "book" }, { id: "podcasts", mediaType: "podcast" }] });
      case "/audiobookshelf/api/libraries/books/items":
        return answer(200, { results: state.books, total: state.books.length });
      default:
        return answer(404, {});
    }
  });
  server.on("upgrade", (req, socket: Socket) => {
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    asked.push(req.url ?? "");
    sockets.add(socket);
    socket.on("close", () => (sockets.delete(socket), joined.delete(socket)));
    socket.on("error", () => {});
    socket.write(frame('0{"sid":"made-up","upgrades":[],"pingInterval":25000,"pingTimeout":20000}'));
    socket.on("data", (bytes) => {
      for (const message of messagesIn(bytes)) {
        if (message === null) return void socket.end();
        said.push(message);
        if (message === "40") socket.write(frame('40{"sid":"made-up"}'));
        else if (message === `42${JSON.stringify(["auth", state.key])}`) {
          joined.add(socket);
          socket.write(frame('42["init",{"userId":"made-up"}]'));
        } else if (message.startsWith('42["auth"')) socket.write(frame('42["auth_failed",{"message":"Invalid API key"}]'));
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const send = (message: string) => joined.forEach((socket) => socket.write(frame(message)));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/audiobookshelf`,
    asked,
    said,
    state,
    /** How many reads of the whole record there were. */
    reads: () => asked.filter((path) => path === "/audiobookshelf/api/me").length,
    connections: () => joined.size,
    /** Tells each connection of an event, with a payload the connector is never to read. */
    tell: (event: string) => send(`42${JSON.stringify([event, { made: "up" }])}`),
    ping: () => send("2"),
    drop: () => sockets.forEach((socket) => socket.destroy()),
    close: () => new Promise<void>((resolve) => (sockets.forEach((socket) => socket.destroy()), server.close(() => resolve()))),
  };
}
