// The map (mapWork.ts, mapStore.ts, mapHttp.ts, mapCli.ts) on a made-up archive of a test's own: each item described
// by a stand-in AI from what is known of it (its picture shown, never his caption), embedded by a made-up embedder
// (testing/embedder.ts), clustered and named, served to the page and searched by a feeling; the made-up set beside his
// items, never mixed. Every item is made up.

import { Readable } from "node:stream";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Context, Effect } from "effect";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Ai, type Question, ServiceDownError, UnavailableError } from "life-archive/sdk/server.ts";
import { serve } from "life-archive/sdk/testing.ts";
import { MADE_UP_MAP } from "../fixtures/madeUpMap.ts";
import { stripesPng } from "../fixtures/inspirations.ts";
import type { MapAnswer, MapItem, MapSearchAnswer, MapStatus } from "../mapWire.ts";
import { wordsEmbedder, wordsVector, type WordsEmbedder } from "../testing/embedder.ts";
import { newTestInspirations, type TestInspirations } from "../testing/open.ts";
import { Embedder } from "./embedder.ts";
import { keepFile } from "./files.ts";
import { inspirationsRoute } from "./http.ts";
import { DESCRIBE_INSTRUCTIONS } from "./mapAi.ts";
import { feelCommand, mapCommand } from "./mapCli.ts";
import { DESCRIBE_TRIES } from "./mapStore.ts";
import { basisOf, itemParts, PART_WEIGHTS, soundName, soundWords } from "./mapText.ts";
import { mapSearch, mapStatus } from "./mapHttp.ts";
import { clusterOnce, describeOnce, embedOnce, newMapWorkState, type MapKept } from "./mapWork.ts";

const NOW = Date.parse("2026-11-12T09:00:00+11:00");

/** A stand-in model: each question answered by `answer` (a JSON value, or an Error thrown), each question noted. */
function standIn(answer: (question: Question) => unknown, asked: Question[] = []): Ai & { asked: Question[] } {
  return {
    model: "made-up-model",
    asked,
    ask: async (question) => {
      asked.push(question);
      const next = answer(question);
      if (next instanceof Error) throw next;
      return JSON.stringify(next);
    },
  };
}

/** A stand-in that describes by the words it is given, and names each cluster by its number. */
const describer = () =>
  standIn((question) =>
    question.instructions === DESCRIBE_INSTRUCTIONS
      ? { description: `A calm scene: ${/Title: (.*)/.exec(question.prompt)![1]}, soft grey light, slow.` }
      : { clusters: [...question.prompt.matchAll(/Cluster (\d+) \(/g)].map(([, n]) => ({ n: Number(n), name: `neighbourhood ${n}`, blurb: `What holds ${n} together.` })) });

let opened: TestInspirations & { remove(): Promise<void> };
let kept: MapKept;
let embedder: WordsEmbedder;

/** Keeps a made-up item, its preview settled: his words, the post's, a title, and a picture when asked for. */
async function item(fields: { title: string; caption?: string; description?: string; picture?: boolean; link: string }) {
  const files = fields.picture ? [await keepFile(opened.folder, Readable.from([stripesPng(8, 8, [[200, 120, 40], [20, 40, 90]])]), "picture.png", "image/png")] : [];
  const { id } = opened.part.store.capture({ link: fields.link, files, caption: fields.caption ?? "", title: fields.title, description: fields.description ?? null, origin: "cli", savedAt: NOW, now: NOW });
  opened.part.store.setPreview(id, "done");
  return id;
}

const run = <A>(effect: Effect.Effect<A, unknown>) => Effect.runPromise(effect as Effect.Effect<A>);

beforeEach(async () => {
  opened = await newTestInspirations("map");
  kept = { map: opened.part.map, folder: opened.folder };
  embedder = wordsEmbedder();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(async () => {
  vi.useRealTimers();
  await opened.remove();
});

describe("the descriptions", () => {
  it("are written one at a time from what is known of an item, its picture shown, never his caption", async () => {
    const id = await item({ link: "https://blog.example.com/fog", title: "Fog over the bay at dawn", caption: "we could paint this", description: "Slow morning, grey water.", picture: true });
    const ai = describer();
    const state = newMapWorkState();
    expect(await run(describeOnce(kept, ai, state, { describeEveryMs: 15_000 }))).toBe(1);
    const [question] = ai.asked;
    expect(question!.prompt).toContain("Title: Fog over the bay at dawn");
    expect(question!.prompt).toContain("Its own words: Slow morning, grey water.");
    expect(question!.prompt).not.toContain("we could paint this");
    expect(question!.images).toHaveLength(1);
    expect(question!.images![0]).toMatch(new RegExp(`^${opened.folder}/files/.+\\.png$`));
    const [real] = kept.map.realItems(id);
    expect(real!.words.description).toBe("A calm scene: Fog over the bay at dawn, soft grey light, slow.");
    expect(real!.description).toMatchObject({ state: "done", model: "made-up-model" });
    // Paced: nothing more until its time, and nothing left to describe after.
    await item({ link: "https://blog.example.com/neon", title: "Neon rain" });
    expect(await run(describeOnce(kept, ai, state))).toBe(0);
    state.describeAfter = 0;
    expect(await run(describeOnce(kept, ai, state))).toBe(1);
    state.describeAfter = 0;
    expect(await run(describeOnce(kept, ai, state))).toBe(0);
    expect(ai.asked).toHaveLength(2);
  });

  it("wait for an item's preview to settle, and are written again when what is known of it changes", async () => {
    const id = await item({ link: "https://blog.example.com/a", title: "A tiled kitchen" });
    opened.part.store.setPreview(id, "pending");
    const ai = describer();
    expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(0);
    opened.part.store.setPreview(id, "done", { description: "Green tiles, morning sun." });
    expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(1);
    expect(ai.asked[0]!.prompt).toContain("Green tiles, morning sun.");
  });

  it("rest the whole pass when the AI service itself cannot answer, the item untouched", async () => {
    const id = await item({ link: "https://blog.example.com/a", title: "A tiled kitchen" });
    const state = newMapWorkState();
    const lines: string[] = [];
    await run(describeOnce(kept, standIn(() => new ServiceDownError("Codex has reached the ChatGPT plan's usage limit for now: try again later")), state, { restMs: 600_000, log: (line) => lines.push(line) }));
    expect(state.restUntil).toBe(NOW + 600_000);
    expect(kept.map.realItems(id)[0]!.description).toBeNull();
    expect(lines[0]).toMatch(/descriptions rest for 10 min/);
    const ai = describer();
    state.describeAfter = 0;
    expect(await run(describeOnce(kept, ai, state))).toBe(0);
    expect(ai.asked).toHaveLength(0);
  });

  it("count an item's own failure against it, try again after a growing wait, and give up after a few", async () => {
    const id = await item({ link: "https://blog.example.com/a", title: "A tiled kitchen" });
    const ai = standIn(() => "not json");
    for (let tries = 1; tries <= DESCRIBE_TRIES; tries++) {
      vi.setSystemTime(NOW + tries * 24 * 3_600_000);
      expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(1);
      expect(kept.map.realItems(id)[0]!.description).toMatchObject({ state: "failed", tries });
    }
    vi.setSystemTime(NOW + 30 * 24 * 3_600_000);
    expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(0);
    expect(kept.map.describeFailedAgain()).toBe(1);
    expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(1);
  });

  it("are an agent's, where an agent took the item in on the visits' host, and the AI is not asked", async () => {
    const id = await item({ link: "https://blog.example.com/a", title: "A tiled kitchen" });
    opened.part.seen.describe(id, "inspirations-agent", "Green tiles in low morning sun, a slow, calm kitchen.", ["tiles"], NOW);
    const ai = describer();
    expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(0);
    expect(ai.asked).toHaveLength(0);
    const [real] = kept.map.realItems(id);
    expect(real!.words.description).toBe("Green tiles in low morning sun, a slow, calm kitchen.");
    expect(itemParts(real!.words).find((p) => p.kind === "description")!.text).toBe("Green tiles in low morning sun, a slow, calm kitchen.");
  });

  it("carry its sound as a fetch heard and named it, never what was said in it", async () => {
    const id = await item({ link: "https://x.com/i/status/1234567890", title: "A made-up music-box game" });
    opened.part.seen.describe(id, "inspirations-agent", "A cosy room in pastel light.", ["cosy"], NOW);
    opened.part.seen.keepSeen(id, "inspirations-agent", {
      opened: "https://x.com/i/status/1234567890",
      kind: "video",
      sound: "Lanterns, by Quinn Madeup",
      text: "Made-up post words",
      transcript: "Made-up spoken words",
      heard: "Slow ambient music: a music box over a soft pad, calm.",
      heardEngine: "made-up listener",
      files: [],
    }, NOW);
    const [real] = kept.map.realItems(id);
    const description = itemParts(real!.words).find((p) => p.kind === "description")!.text;
    expect(description).toBe("A cosy room in pastel light.\n\nIts sound, Lanterns, by Quinn Madeup: Slow ambient music: a music box over a soft pad, calm.");
    expect(itemParts(real!.words).map((p) => p.text).join("\n")).not.toMatch(/Made-up (post|spoken) words/);
  });

  it("show the AI a picture it can read when the item's first is one it cannot (an iPhone's HEIC)", async () => {
    const files = [
      await keepFile(opened.folder, Readable.from([Buffer.from("not a picture Codex reads")]), "photo.heic", "image/heic"),
      await keepFile(opened.folder, Readable.from([stripesPng(8, 8, [[200, 120, 40], [20, 40, 90]])]), "photo.png", "image/png"),
    ];
    const { id } = opened.part.store.capture({ link: "https://blog.example.com/heic", files, caption: "", title: "Harbour at dusk", description: null, origin: "cli", savedAt: NOW, now: NOW });
    opened.part.store.setPreview(id, "done");
    const ai = describer();
    expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(1);
    expect(ai.asked[0]!.images).toHaveLength(1);
    expect(ai.asked[0]!.images![0]).toMatch(/\.png$/);
  });

  it("are not asked for an item nothing is known of", async () => {
    const id = await item({ link: "https://www.instagram.com/p/AbC123xyz/", title: "Instagram save AbC123xyz" });
    const ai = describer();
    expect(await run(describeOnce(kept, ai, newMapWorkState()))).toBe(1);
    expect(ai.asked).toHaveLength(0);
    expect(kept.map.realItems(id)[0]!.description).toMatchObject({ state: "none" });
  });
});

describe("the item's words", () => {
  it("leave out a bulk import's stand-in for a post's words, for the map and the AI alike", async () => {
    const id = await item({ link: "https://www.instagram.com/p/AbC123xyz/", title: "Instagram save AbC123xyz", description: "Instagram reel saved by someone; bulk import, title, author and caption not yet filled." });
    const [real] = kept.map.realItems(id);
    expect(real!.words.postText).toBeNull();
    expect(itemParts(real!.words)).toEqual([]);
  });

  it("weigh his caption most, leave out what is empty and an import's stand-in title, and share the weight out", () => {
    const parts = itemParts({ caption: "we could do this", title: "Instagram save AbC", postText: "Layers first.", description: null, tags: ["art"], aiTags: ["art", "watercolour-painting"] });
    expect(parts.map((p) => p.kind)).toEqual(["caption", "post", "tags"]);
    const total = PART_WEIGHTS.caption + PART_WEIGHTS.post + PART_WEIGHTS.tags;
    expect(parts[0]!.weight).toBeCloseTo(PART_WEIGHTS.caption / total, 6);
    expect(parts.find((p) => p.kind === "tags")!.text).toBe("About: art, watercolour painting");
    expect(parts.reduce((sum, p) => sum + p.weight, 0)).toBeCloseTo(1, 6);
    expect(basisOf("m", parts)).not.toBe(basisOf("m", itemParts({ caption: "we could do this!", title: null, postText: "Layers first.", description: null, tags: ["art"], aiTags: ["art", "watercolour-painting"] })));
  });

  it("say its sound in its description, alone when it has none, and leave out a sound named only Original audio", () => {
    const words = { caption: "", title: null, postText: null, description: null, tags: [], aiTags: [] };
    expect(soundWords({ name: null, heard: "Rain on a tin roof, steady." })).toBe("Its sound: Rain on a tin roof, steady.");
    expect(soundWords({ name: "Lanterns", heard: null })).toBe("Its sound, Lanterns.");
    expect(soundWords({ name: "quinn.made.up · Original audio", heard: null })).toBe("");
    expect(soundWords({ name: "Original audio", heard: "Speech over a light beat." })).toBe("Its sound: Speech over a light beat.");
    expect(soundWords(null)).toBe("");
    expect(itemParts({ ...words, sound: { name: null, heard: "Rain on a tin roof, steady." } })).toEqual([{ kind: "description", text: "Its sound: Rain on a tin roof, steady.", weight: 1 }]);
    expect(itemParts({ ...words, sound: { name: "Original audio", heard: null } })).toEqual([]);
  });

  it("name a fetched sound by the page's own line, but by the track read off it when the page says only Original audio", () => {
    expect(soundName("Lanterns, by Quinn Madeup", "Slow Clouds")).toBe("Lanterns, by Quinn Madeup");
    expect(soundName("Original audio", "Slow Clouds")).toBe("Slow Clouds");
    expect(soundName("quinn.made.up · Original audio", "Slow Clouds")).toBe("Slow Clouds");
    expect(soundName("quinn.made.up · Original audio", null)).toBe("quinn.made.up · Original audio");
    expect(soundName(null, "Slow Clouds")).toBe("Slow Clouds");
    expect(soundName(null, null)).toBeNull();
  });
});

describe("the vectors and the map", () => {
  it("embed every item, again when its words change, and let go of a hidden one's", async () => {
    const a = await item({ link: "https://blog.example.com/a", title: "Rain on the tram window", caption: "cosy rainy evening" });
    const b = await item({ link: "https://blog.example.com/b", title: "Neon street at night" });
    expect(await run(embedOnce(kept, embedder, "real"))).toBe(2);
    expect(await run(embedOnce(kept, embedder, "real"))).toBe(0);
    expect(embedder.asked).toContain("cosy rainy evening");
    opened.part.store.setCaption(a, "a cosy rainy evening at home", NOW);
    expect(await run(embedOnce(kept, embedder, "real"))).toBe(1);
    opened.part.store.setHidden(b, true, NOW);
    await run(embedOnce(kept, embedder, "real"));
    expect([...kept.map.vectors("real").keys()]).toEqual([a]);
    embedder.why = "the model is not here";
    opened.part.store.setCaption(a, "changed", NOW);
    expect(await run(embedOnce(kept, embedder, "real"))).toBe(0);
  });

  it("let go of the vector of an item left with nothing to place it by, and count, map and search only the items that have words", async () => {
    const titles = ["Rain on the tram window", "Rain on a cosy window seat", "Neon street at night"];
    for (const [n, title] of titles.entries()) await item({ link: `https://blog.example.com/${n}`, title });
    const bare = await item({ link: "https://www.instagram.com/p/AbC123xyz/", title: "Instagram save AbC123xyz", caption: "rain and neon" });
    expect(await run(embedOnce(kept, embedder, "real"))).toBe(4);
    opened.part.store.setCaption(bare, "", NOW);
    expect(itemParts(kept.map.realItems(bare)[0]!.words)).toEqual([]);
    await run(embedOnce(kept, embedder, "real"));
    expect([...kept.map.vectors("real").keys()]).not.toContain(bare);
    expect(mapStatus(kept.map, embedder, "real", NOW)).toMatchObject({ items: 3, embedded: 3 });
    expect(await run(clusterOnce(kept, describer(), embedder, "real"))).toBe(1);
    expect(kept.map.map("real")!.points.map((p) => p.item)).not.toContain(bare);
  });

  it("is not made again from a few items after a change of model, only once every item has the new model's vector", async () => {
    const titles = ["Rain on the tram window", "Rain on a cosy window seat", "Rainy window and tea", "Neon street at night", "Neon signs at night"];
    for (const [n, title] of titles.entries()) await item({ link: `https://blog.example.com/${n}`, title });
    const ai = describer();
    while ((await run(embedOnce(kept, embedder, "real"))) > 0);
    expect(await run(clusterOnce(kept, ai, embedder, "real"))).toBe(1);
    const next = wordsEmbedder("another made-up model");
    vi.setSystemTime(NOW + 2 * 3_600_000);
    for (const id of [...kept.map.vectors("real").keys()].slice(0, 3)) {
      const words = kept.map.realItems(id)[0]!.words;
      kept.map.putVector("real", id, next.model, basisOf(next.model, itemParts(words)), wordsVector(words.title!), NOW);
    }
    expect(await run(clusterOnce(kept, ai, next, "real"))).toBe(0);
    expect(kept.map.map("real")!.model).toBe(embedder.model);
    // A search meanwhile ranks the new model's vectors alone, and places none in the old model's clusters.
    const meanwhile = await run(mapSearch(kept.map, next, "real", "rain on a window"));
    expect(meanwhile.hits.length).toBe(3);
    expect(meanwhile.hits.every((hit) => hit.cluster === null)).toBe(true);
    expect(meanwhile.clusters).toEqual([]);
    while ((await run(embedOnce(kept, next, "real"))) > 0);
    expect(await run(clusterOnce(kept, ai, next, "real"))).toBe(1);
    expect(kept.map.map("real")!).toMatchObject({ model: next.model, items: 5 });
  });

  it("is made once every item is embedded, named by the AI from each cluster's nearest members, again once changes settle, and when asked", async () => {
    const titles = ["Rain on the tram window", "Rain on a cosy window seat", "Rainy window and tea", "Neon street at night", "Neon signs at night"];
    for (const [n, title] of titles.entries()) await item({ link: `https://blog.example.com/${n}`, title });
    const ai = describer();
    while ((await run(embedOnce(kept, embedder, "real"))) > 0);
    const last = await item({ link: "https://blog.example.com/5", title: "Neon night drive" });
    expect(await run(clusterOnce(kept, ai, embedder, "real", { settleMs: 60_000 }))).toBe(0);
    await run(embedOnce(kept, embedder, "real"));
    expect(await run(clusterOnce(kept, ai, embedder, "real", { settleMs: 60_000 }))).toBe(1);
    const made = kept.map.map("real")!;
    expect(made).toMatchObject({ k: 2, items: 6, namedBy: "made-up-model", askedAt: null });
    expect(made.clusters.map((c) => c.name)).toEqual(["neighbourhood 0", "neighbourhood 1"]);
    const rainy = made.points.filter((p) => p.item <= 3).map((p) => p.cluster);
    expect(new Set(rainy).size).toBe(1);
    expect(made.points.filter((p) => p.item > 3).every((p) => p.cluster !== rainy[0])).toBe(true);
    expect(ai.asked.at(-1)!.prompt).toContain("Cluster 0 (3 items); its nearest members:");
    // Nothing changed: not made again. A change is waited on until it settles.
    expect(await run(clusterOnce(kept, ai, embedder, "real", { settleMs: 60_000 }))).toBe(0);
    opened.part.store.setCaption(last, "neon and rain at night", NOW);
    await run(embedOnce(kept, embedder, "real"));
    expect(await run(clusterOnce(kept, ai, embedder, "real", { settleMs: 60_000 }))).toBe(0);
    vi.setSystemTime(NOW + 61_000);
    expect(await run(clusterOnce(kept, ai, embedder, "real", { settleMs: 60_000 }))).toBe(1);
    // And when asked.
    expect(kept.map.askMap("real", NOW)).toBe(true);
    expect(await run(clusterOnce(kept, standIn(() => new UnavailableError("no AI model is named")), embedder, "real", { settleMs: 60_000 }))).toBe(1);
    expect(kept.map.map("real")!.namedBy).toBe("their tags");
  });

  it("keeps the made-up set apart from his items: its own vectors and map, from its fixture", async () => {
    await item({ link: "https://blog.example.com/a", title: "Rain on the tram window" });
    while ((await run(embedOnce(kept, embedder, "made-up"))) > 0);
    expect(kept.map.vectors("made-up").size).toBe(MADE_UP_MAP.length);
    expect(kept.map.vectors("real").size).toBe(0);
    vi.setSystemTime(NOW + 10 * 60_000);
    expect(await run(clusterOnce(kept, describer(), embedder, "made-up"))).toBe(1);
    expect(kept.map.map("made-up")!.points).toHaveLength(MADE_UP_MAP.length);
    expect(kept.map.map("real")).toBeNull();
  });
});

describe("the routes and the commands", () => {
  let server: Server;
  let port: number;

  beforeAll(() => {
    vi.useRealTimers();
  });

  /** Fills a map of his items and of the made-up set, as the server's work would. */
  async function filled() {
    for (const [n, title] of ["Rain on the tram window", "Rain on a cosy window seat", "Neon street at night", "Neon signs at night"].entries()) {
      await item({ link: `https://blog.example.com/${n}`, title, caption: n === 0 ? "rainy evening, calm" : "" });
    }
    for (const set of ["real", "made-up"] as const) {
      while ((await run(embedOnce(kept, embedder, set))) > 0);
      vi.setSystemTime(Date.now() + 10 * 60_000);
      await run(clusterOnce(kept, describer(), embedder, set));
    }
  }

  async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, method, path, headers: body === undefined ? {} : { "content-type": "application/json", origin: `http://127.0.0.1:${port}` } }, (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(text) as T }));
      });
      req.on("error", reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }

  beforeEach(async () => {
    await filled();
    const handler = serve(Context.make(Embedder, embedder), inspirationsRoute(opened.part, opened.folder));
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterAll(() => vi.useRealTimers());

  it("serve the map of either set: its status, clusters and points", async () => {
    const real = await call<MapAnswer>("GET", "/life-archive/api/inspirations/map");
    expect(real.status).toBe(200);
    expect(real.body.status).toMatchObject({ set: "real", items: 4, embedded: 4, described: { done: 0, waiting: 4, failed: 0, none: 0 }, embedder: { model: "made-up words model", unavailable: null } });
    expect(real.body.points).toHaveLength(4);
    expect(real.body.points.find((p) => p.name === "Rain on the tram window")).toMatchObject({ captioned: true });
    expect(real.body.clusters.reduce((sum, c) => sum + c.size, 0)).toBe(4);
    const madeUp = await call<MapAnswer>("GET", "/life-archive/api/m/inspirations/map?set=made-up");
    expect(madeUp.body.points).toHaveLength(MADE_UP_MAP.length);
    expect((await call<{ error: string }>("GET", "/life-archive/api/inspirations/map?set=everyone")).status).toBe(400);
  });

  it("open one item of either set, the made-up one with its colours for a picture", async () => {
    const first = MADE_UP_MAP[0]!;
    const madeUp = await call<MapItem>("GET", `/life-archive/api/inspirations/map/items/${first.n}?set=made-up`);
    expect(madeUp.body).toMatchObject({ set: "made-up", caption: first.caption, description: { text: first.description, model: "made up" }, picture: { colours: first.colours } });
    expect(madeUp.body.cluster).not.toBeNull();
    const real = await call<MapItem>("GET", "/life-archive/api/inspirations/map/items/1");
    expect(real.body).toMatchObject({ set: "real", name: "Rain on the tram window", caption: "rainy evening, calm", description: null, link: "https://blog.example.com/0" });
    expect((await call("GET", "/life-archive/api/inspirations/map/items/999")).status).toBe(404);
  });

  it("search by a feeling: the nearest items first, each with its cluster, and the clusters they sit in", async () => {
    const found = await call<MapSearchAnswer>("GET", `/life-archive/api/inspirations/map/search?q=${encodeURIComponent("neon night")}`);
    expect(found.body.hits.slice(0, 2).map((h) => h.name).sort()).toEqual(["Neon signs at night", "Neon street at night"]);
    expect(found.body.hits[0]!.score).toBeGreaterThan(found.body.hits.at(-1)!.score);
    expect(found.body.clusters[0]!.hits).toBeGreaterThan(0);
    expect(embedder.asked.at(-1)).toBe("neon night");
    expect((await call("GET", "/life-archive/api/inspirations/map/search?q=")).status).toBe(400);
    embedder.why = "the model is not here";
    expect(await call("GET", "/life-archive/api/inspirations/map/search?q=calm")).toMatchObject({ status: 409, body: { error: "the model is not here" } });
  });

  it("make a map again when the page asks, a write from the page alone", async () => {
    const asked = await call<MapStatus>("POST", "/life-archive/api/inspirations/map/again", { set: "made-up" });
    expect(asked.body.map).toMatchObject({ stale: true });
    expect(kept.map.map("made-up")!.askedAt).not.toBeNull();
    const refused = await new Promise<number>((resolve) => {
      const req = request({ host: "127.0.0.1", port, method: "POST", path: "/life-archive/api/inspirations/map/again", headers: { "content-type": "application/json" } }, (res) => resolve(res.statusCode!));
      req.end("{}");
    });
    expect(refused).toBe(403);
  });

  it("say where the map stands, and search it, from the command line", async () => {
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    try {
      await mapCommand(kept.map, undefined, {});
      // Its status names the model on this Mac, which made none of these (the test's made-up model did).
      expect(lines[0]).toBe("His items' map: 4 items, 0 embedded (onnx-community/embeddinggemma-300m-ONNX (q8)).");
      expect(lines[1]).toBe("Described by the AI: 0 done, 4 waiting, 0 given up on, 0 with nothing to describe.");
      expect(lines[2]).toMatch(/^2 clusters of 4 items, made .*, named by made-up-model; stale, made again soon:$/);
      lines.length = 0;
      await feelCommand(kept.map, ["neon", "night"], { "made-up": false, limit: "2" }, (use) => Effect.runPromise(use(embedder) as Effect.Effect<never>));
      expect(lines[0]).toBe('Nearest "neon night" in his items:');
      expect(lines).toHaveLength(4);
      expect(lines[1]).toMatch(/^ {3}1\. \d\.\d{3} {2}#[34] {2}Neon (street|signs) at night {2}\[neighbourhood \d\]$/);
      await expect(mapCommand(kept.map, "describe", {})).rejects.toThrow(/--failed/);
      await expect(feelCommand(kept.map, ["neon"], { "made-up": false, limit: "ten" }, (use) => Effect.runPromise(use(embedder) as Effect.Effect<never>))).rejects.toThrow(/--limit/);
    } finally {
      log.mockRestore();
    }
  });
});
