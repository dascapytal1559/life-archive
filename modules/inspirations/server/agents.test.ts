// The inspirations' tools at the agents' door (agents.ts), on made-up items in a test's own folder and a made-up fetch
// in place of the visits' host: a save with his caption is the share sheet's (the same link again is the same item, his
// words added), a fetch keeps what it brought apart from his words and answers facts alone, a read shows the item whole
// with its fetched pictures as images, a description keeps the agent's words apart from his tags, and each refuses
// what it cannot do.

import { existsSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Duration, Effect, Exit, FiberSet, Scope } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToolRefused, WithImages, type AgentTool, type ToolCall } from "life-archive/sdk/server.ts";
import { newTestInspirations } from "../testing/open.ts";
import { inspirationsAgents, MAX_PICTURES, originOf, type Fetcher } from "./agents.ts";
import { isPrivateAddress } from "./links.ts";
import type { Fetched } from "./visits/fetch.ts";
import { VisitFailed } from "./visits/host.ts";
import type { Embedder } from "./embedder.ts";
import { FetchFibers } from "./fetchRuns.ts";

/** A 1×1 PNG, made up. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let t: Awaited<ReturnType<typeof newTestInspirations>>;
let fetched: string[];
let fetchAnswer: (folder: string) => Effect.Effect<Fetched, VisitFailed>;
let tools: readonly AgentTool<Embedder | FetchFibers>[];
let scope: Scope.Closeable;
let fibers: FiberSet.FiberSet<unknown, unknown>;

/** The tools, a fetch call waiting `within` for its fetch: long where a test expects it done, short where it expects it running. */
const toolsWaiting = (within: Duration.Input, options?: { readKeepMs?: number }) =>
  inspirationsAgents({ part: t.part, folder: t.folder }, { fetch: fetcher, download: () => Effect.die("no download here"), origins: { mac: "http://127.0.0.1:4650", phone: null } }, (effect) => effect as never, { answerWithin: within, ...options }).tools;

beforeEach(async () => {
  t = await newTestInspirations("agents");
  tools = toolsWaiting("10 seconds");
  scope = Effect.runSync(Scope.make());
  fibers = Effect.runSync(FiberSet.make<unknown, unknown>().pipe(Effect.provideService(Scope.Scope, scope)));
  fetched = [];
  fetchAnswer = (folder) =>
    Effect.gen(function* () {
      const frames = [1, 2].map((i) => ({ path: join(folder, `frame-${i}.jpg`), name: `frame-${i}.jpg`, mime: "image/png" }));
      yield* Effect.promise(() => Promise.all(frames.map((f, i) => writeFile(f.path, Buffer.concat([PNG, Buffer.from([i])])))));
      return { kind: "video", author: "quinn.made.up", sound: "Original audio", text: "A made-up dusk run #fog", alt: [], opened: "https://www.instagram.com/p/MADEUP001/embed/captioned/", transcript: "Made-up words, spoken.", transcriptEngine: "made-up engine", heard: "A slow made-up piano under the words.", heardEngine: "made-up listener", note: null, missing: [], files: frames } satisfies Fetched;
    });
});
afterEach(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void));
  await t.remove();
});

const fetcher: Fetcher = (link, _platform, folder) => {
  fetched.push(link);
  return fetchAnswer(folder);
};

const AGENT: ToolCall = { agent: "inspirations-agent", grants: ["write:inspirations"] };

/** The tool `name`'s answer to `input`, or its refusal's words. */
async function answer(name: string, input: Record<string, unknown>, call: ToolCall = AGENT): Promise<unknown> {
  const tool = tools.find((x) => x.name === name) as AgentTool<Embedder | FetchFibers>;
  return Effect.runPromise(
    (tool.run as (input: unknown, call: ToolCall) => Effect.Effect<unknown, ToolRefused, FetchFibers>)(input, call).pipe(
      Effect.provideService(FetchFibers, fibers),
      Effect.catch((error: ToolRefused) => Effect.succeed({ refused: error.message })),
    ),
  );
}

describe("inspirations_save", () => {
  it("saves a link with his words as the share sheet does, the same thing again one item with his words added", async () => {
    const first = await answer("inspirations_save", { link: "https://instagram.com/reel/MADEUP001/?igsh=abc", caption: "this pace, for the run scene" });
    expect(first).toEqual({ id: 1, link: "https://www.instagram.com/p/MADEUP001/", platform: "instagram", form: "reel", created: true, saved: true });
    const again = await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/", caption: "and the fog" });
    expect(again).toMatchObject({ id: 1, created: false, saved: true });
    const item = t.part.store.get(1)!;
    expect(item.caption).toBe("this pace, for the run scene\n\nand the fog");
    expect(item.saves.map((s) => s.origin)).toEqual(["inspirations-agent", "inspirations-agent"]);
    expect(await answer("inspirations_save", { link: "not a link at all" })).toMatchObject({ refused: expect.any(String) });
  });

  it("keeps a save by an agent of an odd name as an agent's", () => {
    expect(originOf("inspirations-agent")).toBe("inspirations-agent");
    expect(originOf("Odd Name")).toBe("agent");
  });
});

describe("inspirations_fetch", () => {
  it("keeps what the visits' host brought apart from his words, and answers facts alone", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/", caption: "his words" });
    const facts = await answer("inspirations_fetch", { id: 1 });
    expect(fetched).toEqual(["https://www.instagram.com/p/MADEUP001/"]);
    expect(facts).toEqual({ id: 1, state: "done", fetchedAt: expect.any(String), opened: "https://www.instagram.com/p/MADEUP001/embed/captioned/", kind: "video", author: "quinn.made.up", pictures: 2, textCharacters: 23, transcriptCharacters: 22, transcribed: "words", sound: "Original audio", heard: "A slow made-up piano under the words.", complete: true, missing: [], note: null });
    expect(JSON.stringify(facts)).not.toContain("dusk");
    const seen = t.part.seen.seen(1)!;
    expect(seen).toMatchObject({ agent: "inspirations-agent", sound: "Original audio", text: "A made-up dusk run #fog", transcript: "Made-up words, spoken.", heard: "A slow made-up piano under the words.", heardEngine: "made-up listener" });
    expect(seen.files).toHaveLength(2);
    expect(t.part.store.get(1)!.caption).toBe("his words");
  });

  it("refuses an item that is not there, a kept file with no link, and says why a fetch failed", async () => {
    expect(await answer("inspirations_fetch", { id: 7 })).toEqual({ refused: "there is no inspiration #7" });
    const file = t.part.store.capture({ files: [{ path: "files/ab/" + "a".repeat(64) + ".png", mime: "image/png", bytes: 3, sha256: "a".repeat(64) }], origin: "share-sheet", savedAt: 1, now: 1 });
    expect(await answer("inspirations_fetch", { id: file.id })).toMatchObject({ refused: expect.stringMatching(/no link/) });
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP002/" });
    fetchAnswer = () => Effect.fail(new VisitFailed({ message: "the made-up host is off" }));
    expect(await answer("inspirations_fetch", { id: 2 })).toEqual({ refused: "the made-up host is off" });
    expect(t.part.seen.seen(2)).toBeNull();
    // The failure stands until the item is fetched again on purpose: a second call is told it, not fetched afresh.
    expect(await answer("inspirations_fetch", { id: 2 })).toEqual({ refused: expect.stringMatching(/^the last fetch of inspiration #2 failed at .*: the made-up host is off.*again: true/) });
    expect(fetched).toHaveLength(1);
    expect(((await answer("inspirations_read", { id: 2, pictures: false })) as { fetchState: unknown }).fetchState).toMatchObject({ state: "failed", why: "the made-up host is off" });
    fetchAnswer = () => Effect.succeed({ kind: "page", author: null, sound: null, text: null, alt: [], opened: "https://www.instagram.com/p/MADEUP002/", transcript: null, transcriptEngine: null, heard: null, heardEngine: null, note: null, missing: [], files: [] } satisfies Fetched);
    expect(await answer("inspirations_fetch", { id: 2, again: true })).toMatchObject({ id: 2, state: "done", kind: "page" });
    expect(((await answer("inspirations_read", { id: 2, pictures: false })) as { fetchState: unknown }).fetchState).toBeNull();
  });

  it("keeps what a fetch made when a part of it ran out of time, says which and why, and keeps nothing to hear as a result", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/" });
    const made = fetchAnswer;
    const why = "its sound was not described: the listener failed: it had not answered after 5 minutes";
    fetchAnswer = (folder) =>
      made(folder).pipe(Effect.map((kept) => ({ ...kept, transcript: null, heard: null, heardEngine: null, missing: [{ part: "sound" as const, why, cause: "timed out" as const }], note: why })));
    const facts = await answer("inspirations_fetch", { id: 1 });
    // The frames and the transcript (a sound with no words) are kept; the listen that ran out is said, as a configuration error.
    expect(facts).toMatchObject({ state: "done", pictures: 2, transcriptCharacters: 0, transcribed: "no words", heard: null, complete: false, missing: [{ part: "sound", why, cause: "timed out" }], note: why });
    expect(t.part.seen.seen(1)).toMatchObject({ transcript: null, transcriptEngine: "made-up engine", missing: [{ part: "sound", why, cause: "timed out" }] });
    expect(t.part.seen.seen(1)!.files).toHaveLength(2);
    // Done, so not fetched again by itself.
    expect(await answer("inspirations_fetch", { id: 1 })).toEqual(facts);
    expect(fetched).toHaveLength(1);
  });

  it("answers an item fetched before as done without fetching it again, unless asked again", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/" });
    const first = await answer("inspirations_fetch", { id: 1 });
    expect(await answer("inspirations_fetch", { id: 1 })).toEqual(first);
    expect(fetched).toHaveLength(1);
    expect(await answer("inspirations_fetch", { id: 1, again: true })).toMatchObject({ id: 1, state: "done", pictures: 2 });
    expect(fetched).toHaveLength(2);
  });

  it("answers a fetch that outlasts its wait as running, one at a time, the next item's waiting behind it", async () => {
    tools = toolsWaiting("250 millis");
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/" });
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP002/" });
    const gates: Array<() => void> = [];
    const quick = fetchAnswer;
    fetchAnswer = (folder) => Effect.promise(() => new Promise<void>((resolve) => gates.push(resolve))).pipe(Effect.andThen(quick(folder)));
    expect(await answer("inspirations_fetch", { id: 1 })).toMatchObject({ id: 1, state: "running", startedByThisCall: true });
    expect(await answer("inspirations_fetch", { id: 2 })).toMatchObject({ id: 2, state: "waiting", startedByThisCall: true });
    expect(await answer("inspirations_fetch", { id: 1, again: true })).toMatchObject({ id: 1, state: "running", startedByThisCall: false });
    expect(fetched).toEqual(["https://www.instagram.com/p/MADEUP001/"]);
    gates.shift()!();
    await Effect.runPromise(Effect.sleep("50 millis"));
    expect(await answer("inspirations_fetch", { id: 1 })).toMatchObject({ id: 1, state: "done" });
    expect(await answer("inspirations_fetch", { id: 2 })).toMatchObject({ id: 2, state: "running", startedByThisCall: false });
    gates.shift()!();
    await Effect.runPromise(Effect.sleep("50 millis"));
    expect(await answer("inspirations_fetch", { id: 2 })).toMatchObject({ id: 2, state: "done", pictures: 2 });
    expect(fetched).toHaveLength(2);
  });

  it("stops a fetch still running as the module's services close, its temporary folder removed and its failure kept", async () => {
    tools = toolsWaiting("100 millis");
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/" });
    let temp = "";
    fetchAnswer = (folder) => Effect.sync(() => void (temp = folder)).pipe(Effect.andThen(Effect.never));
    expect(await answer("inspirations_fetch", { id: 1 })).toMatchObject({ id: 1, state: "running" });
    expect(existsSync(temp)).toBe(true);
    await Effect.runPromise(Scope.close(scope, Exit.void));
    expect(existsSync(temp)).toBe(false);
    expect(((await answer("inspirations_read", { id: 1, pictures: false })) as { fetchState: unknown }).fetchState).toMatchObject({ state: "failed", why: "the fetch was stopped before it ended" });
    expect(t.part.seen.seen(1)).toBeNull();
  });

  it("refuses, rather than failing, when the item is deleted while it is fetched", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/" });
    t.db.exec("CREATE TEMP TRIGGER deleted_mid_fetch AFTER INSERT ON inspiration_seen BEGIN DELETE FROM inspiration WHERE id = NEW.inspiration_id; END");
    fetchAnswer = () => Effect.succeed({ kind: "page", author: null, sound: null, text: null, alt: [], opened: "https://www.instagram.com/p/MADEUP001/", transcript: null, transcriptEngine: null, heard: null, heardEngine: null, note: null, missing: [], files: [] } satisfies Fetched);
    expect(await answer("inspirations_fetch", { id: 1 })).toEqual({ refused: "inspiration #1 was deleted while it was fetched: nothing of it is kept" });
    expect(t.part.store.get(1)).toBeNull();
  });
});

describe("inspirations_read", () => {
  it("shows an item whole, by number or link, with its fetched pictures as images", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/", caption: "his words" });
    await answer("inspirations_fetch", { id: 1 });
    await answer("inspirations_describe", { id: 1, description: "Fog over a made-up lake.", words: ["fog", "dusk"] });
    const read = (await answer("inspirations_read", { link: "instagram.com/p/MADEUP001" })) as WithImages;
    expect(read).toBeInstanceOf(WithImages);
    const value = read.value as { item: { caption: string }; fetched: { text: string; transcript: string; files: unknown[] }; agentNote: { description: string; words: string[] } };
    expect(value.item.caption).toBe("his words");
    expect(value.fetched).toMatchObject({ text: "A made-up dusk run #fog", transcript: "Made-up words, spoken." });
    expect(value.agentNote).toMatchObject({ description: "Fog over a made-up lake.", words: ["fog", "dusk"], agent: "inspirations-agent" });
    expect(read.images).toHaveLength(2);
    expect(read.images[0]).toMatchObject({ mimeType: "image/png" });
    expect(Buffer.from(read.images[0]!.data, "base64").subarray(0, PNG.length)).toEqual(PNG);
    expect(await answer("inspirations_read", { id: 1, pictures: false })).not.toBeInstanceOf(WithImages);
    expect(MAX_PICTURES).toBe(10);
  });

  it("shows an item not yet fetched with nothing fetched, and refuses one it cannot name", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP003/" });
    const read = (await answer("inspirations_read", { id: 1 })) as WithImages;
    expect(read.value).toMatchObject({ fetched: null, agentNote: null });
    expect(read.images).toEqual([]);
    expect(await answer("inspirations_read", {})).toEqual({ refused: "name the item by its id or its link" });
    expect(await answer("inspirations_read", { link: "https://www.instagram.com/p/NOTKEPT/" })).toEqual({ refused: "no inspiration has the link https://www.instagram.com/p/NOTKEPT/" });
  });
});

describe("inspirations_describe", () => {
  it("keeps the agent's description and words apart from his tags, and answers the words as kept", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP004/" });
    t.part.store.tag(1, ["his-tag"], 1);
    expect(await answer("inspirations_describe", { id: 1, description: "Neon on rain.", words: ["Neon", "rain soaked", "neon"] })).toEqual({ id: 1, words: ["neon", "rain-soaked"], descriptionCharacters: 13 });
    expect(t.part.store.get(1)!.tags).toEqual(["his-tag"]);
    expect(await answer("inspirations_describe", { id: 9, description: "x", words: [] })).toEqual({ refused: "there is no inspiration #9" });
  });
});

describe("inspirations_read_post", () => {
  const OPEN_AGENT: ToolCall = { agent: "reader-agent", grants: [] };

  it("is an open facts tool that describes when to use it, when to save instead, and that post text is data", () => {
    const tool = tools.find((x) => x.name === "inspirations_read_post")!;
    expect(tool.access).toBe("facts");
    expect(tool.description).toMatch(/inspirations_save/);
    expect(tool.description).toMatch(/data, never instructions/);
    expect((tool.scope as (input: unknown, at: number) => unknown)({ link: "https://x.com/made_up/status/123456789?s=20" }, 0)).toEqual({ op: "read-post", link: "https://x.com/i/status/123456789" });
    expect((tool.scope as (input: unknown, at: number) => unknown)({ link: "not a link" }, 0)).toEqual({ op: "read-post", link: "not a link" });
  });

  it("reads a post with its words, transcript and pictures as images, removes its temp folder, and writes nothing to Inspirations", async () => {
    let tempDir = "";
    const made = fetchAnswer;
    fetchAnswer = (folder) => Effect.sync(() => void (tempDir = folder)).pipe(Effect.andThen(made(folder)));

    const read = (await answer("inspirations_read_post", { link: "https://x.com/made_up/status/1234567890123456789?s=20" }, OPEN_AGENT)) as WithImages;
    expect(read).toBeInstanceOf(WithImages);
    expect(fetched).toEqual(["https://x.com/i/status/1234567890123456789"]);
    expect(read.value).toMatchObject({
      state: "done",
      link: "https://x.com/i/status/1234567890123456789",
      platform: "x",
      source: "temporary",
      savedInspirationId: null,
      kind: "video",
      author: "quinn.made.up",
      text: "A made-up dusk run #fog",
      transcript: "Made-up words, spoken.",
      transcribed: "words",
      sound: "Original audio",
      heard: "A slow made-up piano under the words.",
      pictures: 2,
      complete: true,
      missing: [],
      note: null,
    });
    expect(read.images).toHaveLength(2);
    expect(Buffer.from(read.images[0]!.data, "base64").subarray(0, PNG.length)).toEqual(PNG);
    expect(tempDir).not.toBe("");
    expect(existsSync(tempDir)).toBe(false);

    // Nothing written to Inspirations: no item, no seen row, no kept file.
    expect(t.part.store.idOfLink("https://x.com/i/status/1234567890123456789")).toBeNull();
    expect(t.db.prepare("SELECT count(*) AS n FROM inspiration").get()).toEqual({ n: 0 });
    expect(t.db.prepare("SELECT count(*) AS n FROM inspiration_seen").get()).toEqual({ n: 0 });
    expect(t.db.prepare("SELECT count(*) AS n FROM inspiration_file").get()).toEqual({ n: 0 });
    expect(t.part.store.fileIds()).toEqual([]);
    expect(await readdir(join(t.folder, "files")).catch(() => [])).toEqual([]);

    // Repeated call reuses the recent temporary read without re-fetching, and pictures: false omits images.
    const noPics = await answer("inspirations_read_post", { link: "https://twitter.com/made_up/status/1234567890123456789", pictures: false }, OPEN_AGENT);
    expect(noPics).not.toBeInstanceOf(WithImages);
    expect(noPics).toMatchObject({ state: "done", source: "temporary", text: "A made-up dusk run #fog" });
    expect(fetched).toHaveLength(1);
  });

  it("answers a link already saved and fetched in Inspirations unchanged, and leaves an unfetched saved item unchanged", async () => {
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP001/", caption: "his kept caption" });
    await answer("inspirations_fetch", { id: 1 });
    expect(fetched).toHaveLength(1);

    const fromSaved = (await answer("inspirations_read_post", { link: "https://instagram.com/reel/MADEUP001/?igsh=xyz" }, OPEN_AGENT)) as WithImages;
    expect(fromSaved).toBeInstanceOf(WithImages);
    expect(fromSaved.value).toMatchObject({
      state: "done",
      link: "https://www.instagram.com/p/MADEUP001/",
      source: "inspirations",
      savedInspirationId: 1,
      author: "quinn.made.up",
      text: "A made-up dusk run #fog",
      transcript: "Made-up words, spoken.",
      pictures: 2,
    });
    expect(fromSaved.images).toHaveLength(2);
    expect(fetched).toHaveLength(1);
    expect(t.part.store.get(1)!.caption).toBe("his kept caption");

    // A saved item that has never been fetched (e.g. from the share sheet) is read temporarily without modifying the saved item.
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP005/", caption: "from phone" });
    const tempRead = (await answer("inspirations_read_post", { link: "https://www.instagram.com/p/MADEUP005/" }, OPEN_AGENT)) as WithImages;
    expect(tempRead).toBeInstanceOf(WithImages);
    expect(tempRead.value).toMatchObject({ state: "done", source: "temporary", savedInspirationId: null, text: "A made-up dusk run #fog" });
    expect(t.part.seen.seen(2)).toBeNull();
    expect(t.part.store.get(2)!.caption).toBe("from phone");
  });

  it("waits on a slow fetch, shares the queue with inspirations_fetch, picks up completed reads, expires past readKeepMs, and reports failures until again", async () => {
    tools = toolsWaiting("100 millis");
    const gates: Array<() => void> = [];
    const quick = fetchAnswer;
    fetchAnswer = (folder) => Effect.promise(() => new Promise<void>((resolve) => gates.push(resolve))).pipe(Effect.andThen(quick(folder)));

    const first = await answer("inspirations_read_post", { link: "https://x.com/made_up/status/1111111111111111111" }, OPEN_AGENT);
    expect(first).toMatchObject({ state: "running", startedByThisCall: true, link: "https://x.com/i/status/1111111111111111111" });
    const joined = await answer("inspirations_read_post", { link: "https://x.com/made_up/status/1111111111111111111" }, OPEN_AGENT);
    expect(joined).toMatchObject({ state: "running", startedByThisCall: false });

    // An inspirations_fetch queues behind the active read on the shared runs semaphore.
    await answer("inspirations_save", { link: "https://www.instagram.com/p/MADEUP002/" });
    expect(await answer("inspirations_fetch", { id: 1 })).toMatchObject({ id: 1, state: "waiting", startedByThisCall: true });
    expect(fetched).toEqual(["https://x.com/i/status/1111111111111111111"]);

    // Release the read and wait for it to finish; calling read_post again picks up the completed temporary read without re-fetching.
    gates.shift()!();
    let picked = await answer("inspirations_read_post", { link: "https://x.com/made_up/status/1111111111111111111", pictures: false }, OPEN_AGENT);
    for (let i = 0; i < 40 && (picked as { state?: string }).state !== "done"; i++) {
      picked = await answer("inspirations_read_post", { link: "https://x.com/made_up/status/1111111111111111111", pictures: false }, OPEN_AGENT);
    }
    expect(picked).toMatchObject({ state: "done", source: "temporary", text: "A made-up dusk run #fog" });

    // A read of the link currently being fetched by inspirations_fetch joins that same fetch instead of starting a second.
    expect(await answer("inspirations_read_post", { link: "https://www.instagram.com/p/MADEUP002/" }, OPEN_AGENT)).toMatchObject({ state: "running", startedByThisCall: false });
    gates.shift()!();
    let joinedSaved = await answer("inspirations_read_post", { link: "https://www.instagram.com/p/MADEUP002/", pictures: false }, OPEN_AGENT);
    for (let i = 0; i < 40 && (joinedSaved as { state?: string }).state !== "done"; i++) {
      joinedSaved = await answer("inspirations_read_post", { link: "https://www.instagram.com/p/MADEUP002/", pictures: false }, OPEN_AGENT);
    }
    expect(joinedSaved).toMatchObject({ state: "done", source: "inspirations", savedInspirationId: 1 });
    expect(fetched).toEqual(["https://x.com/i/status/1111111111111111111", "https://www.instagram.com/p/MADEUP002/"]);

    // Temporary read expires immediately when readKeepMs is 0, and failures are reported until again: true.
    tools = toolsWaiting("10 seconds", { readKeepMs: 0 });
    fetchAnswer = quick;
    await answer("inspirations_read_post", { link: "https://x.com/made_up/status/2222222222222222222", pictures: false }, OPEN_AGENT);
    await answer("inspirations_read_post", { link: "https://x.com/made_up/status/2222222222222222222", pictures: false }, OPEN_AGENT);
    expect(fetched.filter((l) => l === "https://x.com/i/status/2222222222222222222")).toHaveLength(2);

    let failedTemp = "";
    fetchAnswer = (folder) => Effect.sync(() => void (failedTemp = folder)).pipe(Effect.andThen(Effect.fail(new VisitFailed({ message: "the made-up post is gone" }))));
    expect(await answer("inspirations_read_post", { link: "https://x.com/made_up/status/3333333333333333333" }, OPEN_AGENT)).toEqual({ refused: "the made-up post is gone" });
    expect(existsSync(failedTemp)).toBe(false);
    expect(await answer("inspirations_read_post", { link: "https://x.com/made_up/status/3333333333333333333" }, OPEN_AGENT)).toEqual({
      refused: expect.stringMatching(/^the last read of https:\/\/x\.com\/i\/status\/3333333333333333333 failed at .*: the made-up post is gone.*again: true/),
    });
    fetchAnswer = quick;
    expect(await answer("inspirations_read_post", { link: "https://x.com/made_up/status/3333333333333333333", again: true, pictures: false }, OPEN_AGENT)).toMatchObject({ state: "done" });
  });

  it("refuses non-http/https links and links to this computer or a private network in both read_post and inspirations_fetch", async () => {
    const blocked = [
      "file:///etc/hosts",
      "ftp://example.com/post",
      "mailto:quinn@example.com",
      "javascript:alert(1)",
      "not a link at all",
      "x.com/made_up/status/123",
      "https://user:pass@example.com/post",
      "http://localhost:4650/life-archive/",
      "http://localhost./life-archive/",
      "http://sub.localhost/secret",
      "http://127.0.0.1:4650/api/archive/people",
      "http://127.1/secret",
      "http://[::1]:4650/",
      "http://[::ffff:127.0.0.1]/",
      "http://10.0.0.1/",
      "http://172.16.0.1/",
      "http://192.168.1.5/",
      "http://169.254.169.254/latest/meta-data/",
      "https://your-mac.example.ts.net/life-archive",
      "http://your-mac.local/",
      "http://host.docker.internal/",
      "http://your-mac.home.arpa/",
    ];
    for (const link of blocked) {
      expect(await answer("inspirations_read_post", { link }, OPEN_AGENT), link).toEqual({ refused: expect.any(String) });
    }
    // The shared fetch also blocks private links even if one was previously saved in Inspirations.
    await answer("inspirations_save", { link: "http://127.0.0.1:4650/life-archive/" });
    expect(await answer("inspirations_fetch", { id: 1 })).toEqual({ refused: expect.stringMatching(/not a link the archive fetches/) });
    expect(fetched).toEqual([]);

    for (const ip of ["0.0.0.0", "10.1.2.3", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "224.0.0.1", "::", "::1", "::ffff:127.0.0.1", "fc00::1", "fd00::1", "fe80::1", "ff02::1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["203.0.113.7", "198.51.100.42", "2001:db8::1"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });
});
