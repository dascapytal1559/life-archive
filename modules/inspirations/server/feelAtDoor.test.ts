// inspirations_feel through the agents' real door (the testing SDK's toolsDoor), driven by the official MCP client, on
// made-up items embedded by the made-up embedder and clustered as the server's work would: a feeling finds the nearest
// items with their links, his captions and clusters, and every cluster with its size; it is open, so a key with no
// grant calls it, as it does inspirations_read, but no write; and what the visits' host fetched of an item (its post's
// words, its transcript) never comes back from it.

import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Context, Effect, Exit, FiberSet, Scope } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Ai } from "life-archive/sdk/server.ts";
import { MCP_PATH, toolsDoor } from "life-archive/sdk/testing.ts";
import { wordsEmbedder, type WordsEmbedder } from "../testing/embedder.ts";
import { newTestInspirations } from "../testing/open.ts";
import { inspirationsAgents } from "./agents.ts";
import { Embedder } from "./embedder.ts";
import { FetchFibers } from "./fetchRuns.ts";
import { clusterOnce, embedOnce } from "./mapWork.ts";

const KEY = "la_mcp_made-up-test-key";
const SEEN_TEXT = "Made-up post words seen on the visits' host";
const SEEN_SPEECH = "Made-up transcript spoken in the reel";

/** A stand-in that names each cluster by its number. */
const namer: Ai = {
  model: "made-up-model",
  ask: async (question) =>
    JSON.stringify({ clusters: [...question.prompt.matchAll(/Cluster (\d+) \(/g)].map(([, n]) => ({ n: Number(n), name: `neighbourhood ${n}`, blurb: "made up" })) }),
};

let t: Awaited<ReturnType<typeof newTestInspirations>>;
let embedder: WordsEmbedder;
let scope: Scope.Closeable;
let server: Server;
let client: Client;

beforeEach(async () => {
  t = await newTestInspirations("feel-at-door");
  embedder = wordsEmbedder();
  for (const [n, title] of ["Rain on the tram window", "Rain on a cosy window seat", "Neon street at night", "Neon signs at night"].entries()) {
    const { id } = t.part.store.capture({ link: `https://blog.example.com/${n}`, caption: n === 2 ? "electric, for the club scene" : "", title, description: null, origin: "cli", savedAt: 1, now: 1 });
    t.part.store.setPreview(id, "done");
  }
  t.part.seen.keepSeen(3, "inspirations-agent", { kind: "video", author: "quinn.made.up", sound: null, text: SEEN_TEXT, opened: "https://blog.example.com/2", transcript: SEEN_SPEECH, transcriptEngine: "made-up", note: null, files: [] }, 2);
  const kept = { map: t.part.map, folder: t.folder };
  while ((await Effect.runPromise(embedOnce(kept, embedder, "real") as Effect.Effect<number>)) > 0);
  await Effect.runPromise(clusterOnce(kept, namer, embedder, "real") as Effect.Effect<unknown>);

  const agents = inspirationsAgents({ part: t.part, folder: t.folder }, { fetch: () => Effect.die("no fetch here"), download: () => Effect.die("no download here"), origins: { mac: "http://127.0.0.1:4650", phone: null } }, (effect) => effect as never);
  scope = Effect.runSync(Scope.make());
  const fibers = Effect.runSync(FiberSet.make<unknown, unknown>().pipe(Effect.provideService(Scope.Scope, scope)));
  const handler = toolsDoor("inspirations", agents, { key: KEY, agent: "inspirations-agent", grants: [], context: Context.make(Embedder, embedder).pipe(Context.add(FetchFibers, fibers)) });
  server = createServer((req, res) => void handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers: { authorization: `Bearer ${KEY}` } } }));
});

afterEach(async () => {
  await client?.close();
  server?.close();
  await Effect.runPromise(Scope.close(scope, Exit.void));
  await t.remove();
});

const textOf = (result: Awaited<ReturnType<Client["callTool"]>>) => (result.content as Array<{ type: string; text: string }>).map((c) => c.text).join("\n");

it("finds his items by a feeling, with their links, captions and clusters, and every cluster's size, by a key with no grant", async () => {
  const result = await client.callTool({ name: "inspirations_feel", arguments: { words: "neon night", limit: 2 } });
  expect(result.isError).toBeFalsy();
  const answer = JSON.parse(textOf(result)) as {
    words: string;
    items: Array<{ id: number; link: string; name: string; caption: string; cluster: string | null; score: number }>;
    clusters: Array<{ name: string; size: number; found: number }>;
  };
  expect(answer.words).toBe("neon night");
  expect(answer.items).toHaveLength(2);
  expect(answer.items.map((i) => i.name).sort()).toEqual(["Neon signs at night", "Neon street at night"]);
  const club = answer.items.find((i) => i.id === 3)!;
  expect(club).toMatchObject({ link: "https://blog.example.com/2", caption: "electric, for the club scene", cluster: expect.stringMatching(/^neighbourhood \d$/) });
  expect(answer.items[0]!.score).toBeGreaterThanOrEqual(answer.items[1]!.score);
  expect(answer.clusters.reduce((sum, c) => sum + c.size, 0)).toBe(4);
  expect(answer.clusters.reduce((sum, c) => sum + c.found, 0)).toBe(2);
  expect(embedder.asked.at(-1)).toBe("neon night");
  // What the visits' host fetched is content: never in a feeling's answer.
  const all = textOf(await client.callTool({ name: "inspirations_feel", arguments: { words: "made up post words transcript spoken", limit: 30 } }));
  expect(all).not.toContain(SEEN_TEXT);
  expect(all).not.toContain(SEEN_SPEECH);
});

it("offers the same key every read (open) and no write, and refuses a feeling with no words", async () => {
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  expect(names).toContain("inspirations_feel");
  expect(names).toContain("inspirations_read");
  expect(names).toContain("inspirations_read_post");
  expect(names).not.toContain("inspirations_describe");
  await expect(client.callTool({ name: "inspirations_describe", arguments: { id: 3, description: "made up", words: [] } })).rejects.toThrow(/not found/);
  const empty = await client.callTool({ name: "inspirations_feel", arguments: { words: "" } });
  expect(empty.isError).toBe(true);
});
