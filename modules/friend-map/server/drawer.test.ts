// The chat a message's drawer opens (chat.ts) over a made-up archive, through the archive's server's door: a chat
// around a message and its pages either way, each page kept in the trail of content reads with the surface viewer, and
// nothing read for a request it refuses.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sendJson, transaction } from "life-archive/sdk/server.ts";
import { CHATS_API, type ChatPage } from "../wire.ts";
import { archiveServer, CONTENT_API, CONVERSATION_PAGE } from "life-archive/sdk/testing.ts";
import { openTestArchive, type TestArchive } from "../testing/archive.ts";
import { archiveHandler, viewerHandler } from "../testing/routes.ts";
import { ImportSession } from "./write.ts";
import type { ImportedEvent } from "../events.ts";

let dir: string;
let archive: TestArchive;
let server: Server;
let port: number;
let viewer: { reads: ReturnType<TestArchive["reads"]> };

/** A made-up chat of 100 messages a minute apart from 1 March, Mia Wong's even and the captain's odd. */
const START = Date.parse("2026-03-01T09:00:00+11:00");
const said = (n: number) => `made-up line ${n}`;
const CHAT: ImportedEvent[] = [
  { kind: "account", key: "Riley Self", keyKind: "name", displayName: "Riley Self", isSelf: true },
  { kind: "account", key: "Mia Wong", keyKind: "name", displayName: "Mia Wong" },
  { kind: "conversation", id: "direct:Mia Wong", type: "direct", title: "Mia Wong", members: ["Riley Self", "Mia Wong"] },
  ...Array.from({ length: 100 }, (_, n): ImportedEvent => ({
    kind: "message", id: `m${n}`, idKind: "platform", conversation: "direct:Mia Wong", sender: n % 2 ? "Riley Self" : "Mia Wong",
    isFromSelf: n % 2 === 1, sentAt: START + n * 60_000, type: "text", text: said(n), raw: {},
  })),
];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-content-"));
  archive = await openTestArchive(join(dir, "data"));
  transaction(archive.db, () => {
    const source = Number(archive.db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('messenger', 'test', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
    const session = new ImportSession(archive.db, "messenger", source, "export");
    for (const event of CHAT) session.apply(event);
  });
  archive.calendar.rebuild();
  viewer = { reads: archive.reads() };
  server = archiveServer({
    hosts: [],
    viewer: {
      api: viewerHandler(() => viewer.reads), page: (_req, res) => sendJson(res, 404, {}),
      // The chats are friend map's, at its mount under the content routes (chat.ts).
      mounts: [{ path: CHATS_API, handler: archiveHandler(archive) }],
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.close();
  archive.close();
  await rm(dir, { recursive: true, force: true });
});

// The trail is the core's, in the calendar's file (archive/contentLog.ts).
beforeEach(() => void archive.calendarDb.exec("DELETE FROM content_read"));

function get<T>(path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: T }> {
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port, path, headers: { "sec-fetch-site": "same-origin", ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString()) as T }));
    }).on("error", reject).end();
  });
}

const messageId = (n: number) => (archive.db.prepare("SELECT id FROM message WHERE platform_message_id = ?").get(`m${n}`) as { id: number }).id;
const trail = () => archive.contentLog.list().map(({ surface, reader, what, scope, reads }) => ({ surface, reader, what, scope, reads }));
const texts = (page: ChatPage) => page.messages.map((m) => m.text);
const lines = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => said(from + i));

describe("a chat opened from a message's drawer", () => {
  it("opens around the message, pages older and newer from there, and keeps the reads as one row of the trail", async () => {
    const id = messageId(50);
    const first = await get<ChatPage>(`${CONTENT_API}/messages/${id}/chat`);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ conversation: { platform: "messenger", app: "Messenger", type: "direct", title: "Mia Wong" }, focus: id });
    expect(texts(first.body)).toEqual(lines(50 - CONVERSATION_PAGE / 2, 50 + CONVERSATION_PAGE / 2));
    expect(first.body.messages.find((m) => m.id === id)).toMatchObject({ sender: "Mia Wong", fromSelf: false });

    const older = await get<ChatPage>(`${CONTENT_API}/messages/${id}/chat?before=${first.body.before}`);
    expect(texts(older.body)).toEqual(lines(0, 30));
    expect([older.body.before, older.body.after, older.body.focus]).toEqual([null, null, null]);
    const newer = await get<ChatPage>(`${CONTENT_API}/messages/${id}/chat?after=${first.body.after}`);
    expect(texts(newer.body)).toEqual(lines(70, 100));
    expect([newer.body.before, newer.body.after]).toEqual([null, null]);

    expect(trail()).toEqual([
      { surface: "viewer", reader: null, what: "conversation", scope: { conversation: first.body.conversation.id, message: id }, reads: 3 },
    ]);
  });

  it("refuses what it cannot read, and reads nothing for it", async () => {
    const id = messageId(3);
    expect((await get(`${CONTENT_API}/messages/${id}/chat`, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await get(`${CONTENT_API}/messages/${id}/chat?before=yesterday`)).status).toBe(400);
    expect((await get(`${CONTENT_API}/messages/${id}/chat?before=1:1&after=1:1`)).status).toBe(400);
    expect((await get(`${CONTENT_API}/messages/999999/chat`)).status).toBe(404);
    expect(trail()).toEqual([]);
  });

  it("is never read by the drawer itself, which says the row's metadata alone", async () => {
    const row = await get<{ row: { id: string } }>(`/life-archive/api/messages/row?id=${messageId(7)}`);
    expect(row.status).toBe(200);
    expect(JSON.stringify(row.body)).not.toContain(said(7));
    expect(trail()).toEqual([]);
  });
});
