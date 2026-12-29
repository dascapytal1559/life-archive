// inspirations_fetch through the agents' real door (the testing SDK's toolsDoor), driven by the official MCP client with a limit
// on each call, as an agent's client has one (Claude Code gives up on an MCP request after 60 s, saying "The operation
// timed out."), and a made-up fetch that outlasts it, as a video's fetch on the visits' host can. It is the reproduction
// of the inspirations agent's first run, scaled down: there the fetch of a video took 64 s, the agent was told it timed
// out, and the fetch went on to finish and be kept. Here every call answers within the limit, a slow fetch answers that
// it is still running and goes on by itself, calling again waits for that same fetch, and one done is never repeated.

import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Context, Effect, Exit, FiberSet, Scope } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MCP_PATH, toolsDoor } from "life-archive/sdk/testing.ts";
import { newTestInspirations } from "../testing/open.ts";
import { wordsEmbedder } from "../testing/embedder.ts";
import { inspirationsAgents } from "./agents.ts";
import { Embedder } from "./embedder.ts";
import { FetchFibers } from "./fetchRuns.ts";
import type { Fetched } from "./visits/fetch.ts";

/** The client's limit on one call, standing in for Claude Code's 60 s; the tool waits less than it. */
const CLIENT_LIMIT_MS = 4000;
const ANSWER_WITHIN_MS = 1000;
const KEY = "la_mcp_made-up-test-key";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let t: Awaited<ReturnType<typeof newTestInspirations>>;
let server: Server;
let client: Client;
let fetches: number;
let release: () => void;
let scope: Scope.Closeable;

beforeEach(async () => {
  t = await newTestInspirations("fetch-at-door");
  t.part.store.capture({ link: "https://www.instagram.com/p/MADEUP001/", caption: "made up", origin: "share-sheet", savedAt: 1, now: 1 });
  fetches = 0;
  // A fetch that lasts until the test lets it end, longer than the client's limit.
  const fetcher = (_link: string, _platform: string, folder: string) =>
    Effect.gen(function* () {
      fetches++;
      yield* Effect.promise(() => new Promise<void>((resolve) => (release = resolve)));
      const path = join(folder, "frame-1.jpg");
      yield* Effect.promise(() => writeFile(path, PNG));
      return { kind: "video", author: "quinn.made.up", sound: null, text: "Made-up words", alt: [], opened: "https://www.instagram.com/p/MADEUP001/embed/captioned/", transcript: "Made-up speech", transcriptEngine: "made-up", heard: null, heardEngine: null, note: null, missing: [], files: [{ path, name: "frame-1.jpg", mime: "image/png" }] } satisfies Fetched;
    });
  const agents = inspirationsAgents({ part: t.part, folder: t.folder }, { fetch: fetcher, download: () => Effect.die("no download here"), origins: { mac: "http://127.0.0.1:4650", phone: null } }, (effect) => effect as never, { answerWithin: `${ANSWER_WITHIN_MS} millis` });
  scope = Effect.runSync(Scope.make());
  const fibers = Effect.runSync(FiberSet.make<unknown, unknown>().pipe(Effect.provideService(Scope.Scope, scope)));
  const handler = toolsDoor("inspirations", agents, { key: KEY, agent: "inspirations-agent", grants: ["write:inspirations"], context: Context.make(FetchFibers, fibers).pipe(Context.add(Embedder, wordsEmbedder())) });
  server = createServer((req, res) => void handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers: { authorization: `Bearer ${KEY}` } } }));
});

afterEach(async () => {
  release?.();
  await client?.close();
  server?.close();
  await Effect.runPromise(Scope.close(scope, Exit.void));
  await t.remove();
});

/** A tool's answer as JSON, within the client's limit (it throws "Request timed out" past it), and how long it took. */
async function call(name: string, args: Record<string, unknown>): Promise<{ answer: Record<string, unknown>; isError: boolean; ms: number }> {
  const started = Date.now();
  const result = await client.callTool({ name, arguments: args }, { timeout: CLIENT_LIMIT_MS });
  const text = (result.content as Array<{ type: string; text?: string }>).find((c) => c.type === "text")!.text!;
  return { answer: result.isError ? { error: text } : JSON.parse(text), isError: result.isError === true, ms: Date.now() - started };
}

it("answers within the client's limit while a fetch outlasts it, waits for that same fetch when called again, and never repeats one done", async () => {
  const first = await call("inspirations_fetch", { id: 1 });
  expect(first.ms).toBeLessThan(CLIENT_LIMIT_MS);
  expect(first.answer).toMatchObject({ id: 1, state: "running", startedByThisCall: true });

  const again = await call("inspirations_fetch", { id: 1 });
  expect(again.answer).toMatchObject({ id: 1, state: "running", startedByThisCall: false });
  expect(fetches).toBe(1);

  const reading = await call("inspirations_read", { id: 1, pictures: false });
  expect(reading.answer).toMatchObject({ fetched: null, fetchState: { state: "running" } });

  // The fetch ends while the agent waits on it: the call answers what it got.
  const waiting = call("inspirations_fetch", { id: 1 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  release();
  expect((await waiting).answer).toMatchObject({ id: 1, state: "done", kind: "video", author: "quinn.made.up", pictures: 1, transcriptCharacters: 14 });

  const done = await call("inspirations_fetch", { id: 1 });
  expect(done.answer).toMatchObject({ id: 1, state: "done", pictures: 1 });
  expect(fetches).toBe(1);
  expect((await call("inspirations_read", { id: 1, pictures: false })).answer).toMatchObject({ fetched: { kind: "video" }, fetchState: null });
}, 20_000);

it("lets a key with no grants read an unsaved post over MCP with images, waiting on slow fetches without saving to Inspirations", async () => {
  const openKey = "la_mcp_made-up-open-key";
  const openFetches: string[] = [];
  let finishOpen: () => void = () => {};
  const openAgents = inspirationsAgents(
    { part: t.part, folder: t.folder },
    {
      fetch: (link, _platform, folder) =>
        Effect.gen(function* () {
          openFetches.push(link);
          yield* Effect.promise(() => new Promise<void>((resolve) => (finishOpen = resolve)));
          const path = join(folder, "frame-1.jpg");
          yield* Effect.promise(() => writeFile(path, PNG));
          return { kind: "video", author: "quinn.made.up", sound: null, text: "Made-up X words", alt: [], opened: "https://api.fxtwitter.com/status/999", transcript: "Made-up X speech", transcriptEngine: "made-up", heard: null, heardEngine: null, note: null, missing: [], files: [{ path, name: "frame-1.jpg", mime: "image/png" }] } satisfies Fetched;
        }),
      download: () => Effect.die("no download here"),
      origins: { mac: "http://127.0.0.1:4650", phone: null },
    },
    (effect) => effect as never,
    { answerWithin: `${ANSWER_WITHIN_MS} millis` },
  );
  const fibers = Effect.runSync(FiberSet.make<unknown, unknown>().pipe(Effect.provideService(Scope.Scope, scope)));
  const openHandler = toolsDoor("inspirations", openAgents, { key: openKey, agent: "open-agent", grants: [], context: Context.make(FetchFibers, fibers).pipe(Context.add(Embedder, wordsEmbedder())) });
  const openServer = createServer((req, res) => void openHandler(req, res));
  openServer.listen(0, "127.0.0.1");
  await once(openServer, "listening");
  const openClient = new Client({ name: "open-test", version: "0" });
  try {
    await openClient.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(openServer.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers: { authorization: `Bearer ${openKey}` } } }));
    const listed = (await openClient.listTools()).tools.find((tool) => tool.name === "inspirations_read_post");
    expect(listed?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });

    const running = await openClient.callTool({ name: "inspirations_read_post", arguments: { link: "https://x.com/made_up/status/999" } }, { timeout: CLIENT_LIMIT_MS });
    expect(running.isError).toBeFalsy();
    expect(JSON.parse((running.content as Array<{ type: string; text?: string }>)[0]!.text!)).toMatchObject({ state: "running", startedByThisCall: true, link: "https://x.com/i/status/999" });

    finishOpen();
    const done = await openClient.callTool({ name: "inspirations_read_post", arguments: { link: "https://x.com/made_up/status/999" } }, { timeout: CLIENT_LIMIT_MS });
    expect(done.isError).toBeFalsy();
    const parts = done.content as Array<{ type: string; text?: string; mimeType?: string; data?: string }>;
    expect(JSON.parse(parts.find((p) => p.type === "text")!.text!)).toMatchObject({ state: "done", source: "temporary", savedInspirationId: null, author: "quinn.made.up", text: "Made-up X words", transcript: "Made-up X speech", pictures: 1 });
    expect(parts.filter((p) => p.type === "image")).toHaveLength(1);
    expect(openFetches).toEqual(["https://x.com/i/status/999"]);
    expect(t.part.store.idOfLink("https://x.com/i/status/999")).toBeNull();
  } finally {
    finishOpen();
    await openClient.close();
    openServer.close();
  }
}, 20_000);
