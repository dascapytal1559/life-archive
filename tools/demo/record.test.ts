// What the demo's recorder keeps of a server's answers (record.ts's recorderAt), over a made-up server: an answer as it
// was given, whatever it says short of the server's own failure, which stops the build rather than being kept as a page's
// answer; and a file, or that there is none.

import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { recorderAt, type Recorded } from "./record.ts";

const ANSWERS: Record<string, [status: number, body: string]> = {
  "/pond": [200, '{"depth":2}'],
  "/gone": [404, '{"error":"no pond"}'],
  "/failed": [500, '{"error":"the pond\'s database is locked"}'],
  "/starting": [503, '{"error":"not yet"}'],
  "/reeds.png": [200, "made-up picture"],
};

let server: Server;
let recorded: Recorded;
let recorder: ReturnType<typeof recorderAt>;

beforeAll(async () => {
  server = createServer((req, res) => {
    const [status, body] = ANSWERS[req.url!] ?? [404, "{}"];
    res.writeHead(status).end(body);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  recorded = { answers: new Map(), files: new Map() };
  recorder = recorderAt(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, "/made-up", false, recorded);
});
afterAll(() => server.close());

it("keeps an answer as it was given, a refusal among them, and never the server's own failure", async () => {
  expect(await recorder.json("/pond")).toEqual({ depth: 2 });
  expect(await recorder.json("/gone")).toEqual({ error: "no pond" });
  expect([...recorded.answers.values()].map(({ status }) => status)).toEqual([200, 404]);
  await expect(recorder.json("/failed")).rejects.toThrow("GET /failed answered 500");
  await expect(recorder.json("/starting")).rejects.toThrow("GET /starting answered 503");
  expect(recorded.answers.size).toBe(2);
});

it("keeps a file, says there is none, and fails on the server's own failure", async () => {
  expect(await recorder.file("/reeds.png")).toBe(true);
  expect(await recorder.file("/no-reeds.png")).toBe(false);
  await expect(recorder.file("/starting")).rejects.toThrow("answered 503");
  expect([...recorded.files.keys()]).toEqual(["/reeds.png"]);
});
