// The command's request to the archive's server (post.ts), to a server of the test's own on a spare port: what it sends,
// what it answers, and a server that stops before it answers.

import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it } from "vitest";
import { post } from "./post.ts";

let server: Server;
const serve = async (answer: RequestListener) => {
  server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/made-up`;
};
afterEach(() => {
  server.closeAllConnections();
  server.close();
});

it("sends the body as JSON and answers the status and what was said, an error's too", async () => {
  const url = await serve((req, res) => {
    let said = "";
    req.on("data", (chunk) => (said += chunk));
    req.on("end", () => res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ method: req.method, type: req.headers["content-type"], said: JSON.parse(said) })));
  });
  expect(await post(url, { day: "2026-12-01" })).toEqual({ status: 503, json: { method: "POST", type: "application/json", said: { day: "2026-12-01" } } });
});

it("fails when the server stops before it answers, or answers no JSON", async () => {
  await expect(post(await serve((req) => req.socket.destroy()), {})).rejects.toThrow();
  server.close();
  await expect(post(await serve((_req, res) => res.writeHead(502).end("bad gateway")), {})).rejects.toThrow("the server answered 502, and no JSON");
});
