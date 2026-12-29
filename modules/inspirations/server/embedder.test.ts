import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { wordsVector } from "../testing/embedder.ts";
import { EmbedProcess, type EmbedProcessOptions } from "./embedder.ts";

const STAND_IN = fileURLToPath(new URL("../testing/fakeEmbedProcess.ts", import.meta.url));
const opened: EmbedProcess[] = [];

/** An EmbedProcess over the stand-in, behaving as `mode` says (testing/fakeEmbedProcess.ts). */
function standIn(mode: "ok" | "broken" | "crash" | "hang", options: EmbedProcessOptions = {}): EmbedProcess {
  const process_ = new EmbedProcess({ command: [process.execPath, "--no-warnings", STAND_IN, mode], ...options });
  opened.push(process_);
  return process_;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((one) => one.close()));
});

describe("the embeddings model's process", () => {
  it("starts on the first request, answers each text's vector in order, and keeps running for the next", async () => {
    const embedder = standIn("ok");
    expect(embedder.running()).toBe(false);
    const vectors = await embedder.embed(["rain on the window", "neon night drive"], "document");
    expect(vectors.map((v) => Array.from(v))).toEqual([Array.from(wordsVector("rain on the window")), Array.from(wordsVector("neon night drive"))]);
    expect(embedder.running()).toBe(true);
    expect(await embedder.embed([], "query")).toEqual([]);
    expect((await embedder.embed(["calm"], "query"))).toHaveLength(1);
  });

  it("lets its process go when nothing is asked for a while, and starts it again when asked", async () => {
    const embedder = standIn("ok", { idleMs: 50 });
    await embedder.embed(["one"], "document");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(embedder.running()).toBe(false);
    expect(await embedder.embed(["two"], "document")).toHaveLength(1);
  });

  it("says why when it will not start, and does not try again until a while has passed", async () => {
    let now = 1000;
    const embedder = standIn("broken", { now: () => now, retryMs: 60_000 });
    await expect(embedder.embed(["one"], "document")).rejects.toThrow(/the embeddings model stopped \(exit 3\): no model here/);
    expect(embedder.unavailable()).toMatch(/no model here/);
    await expect(embedder.embed(["one"], "document")).rejects.toThrow(/no model here/);
    now += 60_000;
    expect(embedder.unavailable()).toBeNull();
  });

  it("answers a request its process died under with why, and starts afresh for the next", async () => {
    const embedder = standIn("crash");
    await expect(embedder.embed(["one"], "document")).rejects.toThrow(/stopped \(exit 5\)/);
    expect(embedder.running()).toBe(false);
    expect(embedder.unavailable()).toBeNull();
  });

  it("starts a fresh process for a request that comes as an idle one is let go, rather than write to the one stopping", async () => {
    const embedder = standIn("ok");
    await embedder.embed(["one"], "document");
    void (embedder as unknown as { stop(): Promise<void> }).stop();
    expect(embedder.running()).toBe(false);
    expect(await embedder.embed(["two"], "document")).toHaveLength(1);
    expect(embedder.running()).toBe(true);
  });

  it("kills a process that does not answer in time, and starts afresh for the next request", async () => {
    const embedder = standIn("hang", { requestMs: 200 });
    await expect(embedder.embed(["one"], "document")).rejects.toThrow(/took more than/);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(embedder.running()).toBe(false);
    expect(embedder.unavailable()).toBeNull();
  });

  it("once closed, stops its process and answers nothing more", async () => {
    const embedder = standIn("ok");
    await embedder.embed(["one"], "document");
    await embedder.close();
    expect(embedder.running()).toBe(false);
    await expect(embedder.embed(["two"], "document")).rejects.toThrow(/stopped/);
  });
});
