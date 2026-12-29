// What an agent saw of an inspiration and what it made of it (seen.ts), on made-up items in a test's own folder: kept
// apart from his caption and tags, replaced when fetched or described again, its pictures kept files of role `seen`
// (which the second migration allows) that stand in for an item's picture when it has no other, check-data's word, and a
// fetch kept before its missing parts were, read by its note.

import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newTestInspirations } from "../testing/open.ts";
import { keepFile } from "./files.ts";
import { INSPIRATIONS_DATABASE } from "./db.ts";
import { cleanWords, SEEN_LIMITS, SeenStore, withAgentNote } from "./seen.ts";
import { inspirationProblems } from "./store.ts";

let t: Awaited<ReturnType<typeof newTestInspirations>>;
beforeEach(async () => {
  t = await newTestInspirations("seen");
});
afterEach(async () => {
  await t.remove();
});

const NOW = Date.parse("2026-11-12T09:00:00Z");
const picture = (bytes: string) => keepFile(t.folder, Readable.from([Buffer.from(bytes)]), "picture-1.png", "image/png");
const capture = (link: string, caption = "") => t.part.store.capture({ link, caption, origin: "share-sheet", savedAt: NOW, now: NOW }).id;

describe("what was seen", () => {
  it("keeps the post's words, transcript and pictures apart from his caption, in place of the last fetch", async () => {
    const id = capture("https://www.instagram.com/p/MADEUP001/", "the light on the water");
    const first = await picture("first made-up picture");
    t.part.seen.keepSeen(id, "inspirations-agent", { opened: "https://www.instagram.com/p/MADEUP001/embed/captioned/", kind: "video", author: "  quinn.made.up ", text: "Dusk run\n\n\n#madeup", transcript: "Hello there.", transcriptEngine: "made-up engine", note: null, files: [first] }, NOW);
    const seen = t.part.seen.seen(id)!;
    expect(seen).toMatchObject({ agent: "inspirations-agent", kind: "video", author: "quinn.made.up", text: "Dusk run\n\n#madeup", transcript: "Hello there.", transcriptEngine: "made-up engine", note: null });
    expect(seen.files).toHaveLength(1);
    expect(t.part.store.get(id)!.caption).toBe("the light on the water");
    expect(t.part.store.get(id)!.files.map((f) => f.role)).toEqual(["seen"]);
    // With no picture of its own, the fetched one stands for it on the page.
    expect(t.part.store.get(id)!.image).toEqual({ fileId: seen.files[0]!.id });

    const second = await picture("second made-up picture");
    const third = await picture("third made-up picture");
    t.part.seen.keepSeen(id, "inspirations-agent", { opened: "https://www.instagram.com/p/MADEUP001/embed/captioned/", kind: "pictures", files: [second, third] }, NOW + 1000);
    const again = t.part.seen.seen(id)!;
    expect(again).toMatchObject({ kind: "pictures", author: null, text: null, transcript: null, at: NOW + 1000 });
    expect(again.files).toHaveLength(2);
    expect(t.part.store.get(id)!.files.filter((f) => f.role === "seen")).toHaveLength(2);
    expect(inspirationProblems(t.db, t.folder, () => true)).toEqual([]);
  });

  it("keeps what its sound is like and what heard it, sends it to the page with its name, and drops the engine of nothing heard", () => {
    const id = capture("https://x.com/i/status/1234567890");
    expect(withAgentNote(t.part.store.existing(id), t.part.seen).sound).toBeNull();
    t.part.seen.keepSeen(id, "inspirations-agent", {
      opened: "https://x.com/i/status/1234567890",
      kind: "video",
      sound: "Lanterns, by Quinn Madeup",
      heard: "  Slow ambient music:\n a soft piano  and a music box, calm. ",
      heardEngine: "made-up listener",
      files: [],
    }, NOW);
    expect(t.part.seen.seen(id)).toMatchObject({ sound: "Lanterns, by Quinn Madeup", heard: "Slow ambient music: a soft piano and a music box, calm.", heardEngine: "made-up listener" });
    expect(withAgentNote(t.part.store.existing(id), t.part.seen).sound).toEqual({ name: "Lanterns, by Quinn Madeup", heard: "Slow ambient music: a soft piano and a music box, calm.", engine: "made-up listener" });
    t.part.seen.keepSeen(id, "inspirations-agent", { opened: "https://x.com/i/status/1234567890", kind: "video", heard: "   ", heardEngine: "made-up listener", files: [] }, NOW + 1);
    expect(t.part.seen.seen(id)).toMatchObject({ heard: null, heardEngine: null });
    expect(withAgentNote(t.part.store.existing(id), t.part.seen).sound).toBeNull();
  });

  it("cuts a long post short, and refuses an item that is not there or a kind that is not one", () => {
    const id = capture("https://www.instagram.com/p/MADEUP002/");
    t.part.seen.keepSeen(id, "a", { opened: "https://example.com/", kind: "page", text: "x".repeat(SEEN_LIMITS.text + 50), files: [] }, NOW);
    expect(t.part.seen.seen(id)!.text).toHaveLength(SEEN_LIMITS.text);
    expect(() => t.part.seen.keepSeen(9999, "a", { opened: "https://example.com/", kind: "page", files: [] }, NOW)).toThrow(/no inspiration #9999/);
    expect(() => t.part.seen.keepSeen(id, "a", { opened: "https://example.com/", kind: "reel" as never, files: [] }, NOW)).toThrow(/not one of/);
    expect(t.part.seen.seen(capture("https://www.instagram.com/p/MADEUP003/"))).toBeNull();
  });
});

describe("the agent's note", () => {
  it("keeps its description and words apart from his tags, replaced when written again", () => {
    const id = capture("https://www.instagram.com/p/MADEUP004/", "this colour");
    t.part.store.tag(id, ["mine"], NOW);
    const note = t.part.seen.describe(id, "inspirations-agent", "  A slow pan over wet tarmac at dusk.  ", ["Dusk", "dusk", "wet tarmac", "  ", "slow-motion"], NOW);
    expect(note.words).toEqual(["dusk", "wet-tarmac", "slow-motion"]);
    expect(t.part.seen.note(id)).toEqual({ description: "A slow pan over wet tarmac at dusk.", words: ["dusk", "wet-tarmac", "slow-motion"], agent: "inspirations-agent", at: NOW });
    expect(t.part.store.get(id)!.tags).toEqual(["mine"]);
    t.part.seen.describe(id, "inspirations-agent", "Again.", ["neon"], NOW + 1);
    expect(t.part.seen.note(id)).toMatchObject({ description: "Again.", words: ["neon"] });
    expect(() => t.part.seen.describe(id, "a", "   ", [], NOW)).toThrow(/empty/);
    expect(() => t.part.seen.describe(id, "a", "x".repeat(SEEN_LIMITS.description + 1), [], NOW)).toThrow(/at most/);
    expect(t.part.seen.note(capture("https://www.instagram.com/p/MADEUP005/"))).toBeNull();
  });

  it("is sent to the page with the item, and is null for an item no agent described", () => {
    const id = capture("https://www.instagram.com/p/MADEUP007/");
    expect(withAgentNote(t.part.store.existing(id), t.part.seen).agentNote).toBeNull();
    t.part.seen.describe(id, "inspirations-agent", "Fog.", ["fog"], NOW);
    expect(withAgentNote(t.part.store.existing(id), t.part.seen).agentNote).toEqual({ description: "Fog.", words: ["fog"], agent: "inspirations-agent", at: NOW });
  });

  it("keeps at most twelve words, and check-data names one not written as a tag", () => {
    expect(cleanWords(Array.from({ length: 20 }, (_, i) => `word ${i}`))).toHaveLength(12);
    const id = capture("https://www.instagram.com/p/MADEUP006/");
    t.db.prepare("INSERT INTO inspiration_agent_tag (inspiration_id, name, rank) VALUES (?, 'Not  Clean', 0)").run(id);
    expect(inspirationProblems(t.db, t.folder, () => true)).toEqual([`agent's word "Not  Clean": it is not written the way the app writes tags`]);
  });
});

describe("a fetch kept before its missing parts were", () => {
  it("is read as lacking what its note says; one whose note said only that its sound had no words lacked nothing", () => {
    const db = new DatabaseSync(":memory:");
    const migrations = INSPIRATIONS_DATABASE.migrations;
    for (const migration of migrations.slice(0, -1)) db.exec(migration);
    const insert = db.prepare("INSERT INTO inspiration (id, link, platform, form, created_at) VALUES (?, ?, 'instagram', 'reel', 1)");
    const seen = db.prepare("INSERT INTO inspiration_seen (inspiration_id, at, agent, opened, kind, note) VALUES (?, 1, 'inspirations-agent', 'https://www.instagram.com/p/MADEUP001/embed/captioned/', 'video', ?)");
    const NO_WORDS = "no transcript: its sound has no words the transcriber heard (music or other sounds only)";
    const FAILED = "no transcript: the transcriber failed: made up";
    for (const [id, note] of [[1, NO_WORDS], [2, FAILED], [3, null]] as const) {
      insert.run(id, `https://www.instagram.com/p/MADEUP00${id}/`);
      seen.run(id, note);
    }
    db.exec(migrations.at(-1)!);
    const store = new SeenStore(db);
    expect(store.seen(1)).toMatchObject({ transcript: null, transcriptEngine: "NVIDIA Nemotron 3.5 Transcribe, on this Mac", note: null, missing: [] });
    expect(store.seen(2)).toMatchObject({ transcriptEngine: null, note: FAILED, missing: null });
    expect(store.seen(3)).toMatchObject({ note: null, missing: null });
    db.close();
  });
});
