import { existsSync } from "node:fs";
import { appendFile, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ConnectorEvent, SyncOptions } from "life-archive/sdk/connector.ts";
import { Fiber, runBackground, runPromise } from "life-archive/sdk/server.ts";
import { testingLifeArchive } from "life-archive/sdk/testing.ts";
import { manifest as grokBotManifest } from "../connectors/grok-bot/manifest.ts";
import { grokBotChats } from "../connectors/grok-bot/read.ts";
import type { AiUsageEvent } from "../events.ts";
import { manifest as llmSessionsManifest } from "../connectors/llm-sessions/manifest.ts";
import { claudeCode } from "../connectors/llm-sessions/read.ts";
import { BOTS, pebbleEntries, writeChat, writeGrokBotFixture } from "../fixtures/grok-bot.ts";
import { moreOfTalk, PROJECT, SESSIONS, TEXTS, writeLlmSessionsFixture } from "../fixtures/llm-sessions.ts";
import aiUsage from "../module.ts";
import { readLlmContent } from "./content.ts";
import { type ConversationConnector, conversationConnector, type WatchFolder } from "./conversations.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-conversations-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Waits for `done`, looking again every 20 ms, for as long as the test's own time limit lets it. */
async function until(done: () => boolean | Promise<boolean>): Promise<void> {
  while (!(await done())) await new Promise((resolve) => setTimeout(resolve, 20));
}

/**
 * A watch the test tells of each change itself, in place of macOS's file events, which arrive seconds late on a busy
 * machine: what the connector does with a change is tested here, not when the system says of one.
 */
function handedWatch() {
  const watched = new Map<string, (name: string | null) => void>();
  const watch: WatchFolder = (path, changed) => {
    if (!existsSync(path)) throw Object.assign(new Error(`no folder ${path}`), { code: "ENOENT" });
    watched.set(path, changed);
    return { close: () => watched.delete(path) };
  };
  /** Tells the watch of the folder that holds `file` that it changed, as the system would. */
  const tell = (file: string) => {
    const folder = [...watched.keys()].find((path) => file.startsWith(`${path}${sep}`));
    if (folder === undefined) throw new Error(`no folder watched holds ${file}`);
    watched.get(folder)!(relative(folder, file));
  };
  return { watch, tell };
}

/** The made-up session file grown by one more prompt, as an agent writes it (its last, unfinished line cut first). */
async function growTalk(talk: string): Promise<void> {
  await truncate(talk, (await readFile(talk)).lastIndexOf(0x0a) + 1);
  await appendFile(talk, moreOfTalk());
}

/**
 * Runs a connector's sync with quick timings until stopped (interrupted, as its process's edge stops it); its events,
 * a wait for what they come to (looked at as each is written), and how to stop it.
 */
function sync(connector: ConversationConnector, source: string, copiesDir: string, cursor: unknown, config: Record<string, unknown> = {}) {
  const events: ConnectorEvent<AiUsageEvent>[] = [];
  const waits = new Set<{ done: () => boolean; resolve: () => void }>();
  const options: SyncOptions<AiUsageEvent> = {
    sources: [source], mediaDir: join(dir, "media"), copiesDir, cursor, onCommand: () => {},
    config: { settleMs: 50, maxWaitMs: 300, rescanMs: 60_000, ...config },
    emit: async (event) => {
      events.push(event);
      for (const wait of waits) if (wait.done()) (waits.delete(wait), wait.resolve());
    },
  };
  const running = runBackground(connector.sync!(options).pipe(Effect.orDie));
  /** Resolves once `done` is true of the events written. */
  const writes = (done: () => boolean) => new Promise<void>((resolve) => (done() ? resolve() : waits.add({ done, resolve })));
  // At least, never exactly: when a slow first pass has let a change settle, a second pass, with nothing to read,
  // can follow within a millisecond or two.
  const batches = () => events.filter((e) => e.kind === "checkpoint").length;
  return { events, writes, batches, stop: () => runPromise(Fiber.interrupt(running)) };
}

describe("an agent's conversations, live", () => {
  it("reads every conversation when it starts, then only what changes, a couple of seconds after it settles", async () => {
    const store = join(dir, "store");
    const files = await writeLlmSessionsFixture(store);
    const copies = join(dir, "llm", "claude-code");
    const handed = handedWatch();
    const connector = conversationConnector(llmSessionsManifest, claudeCode, handed.watch);
    const live = sync(connector, store, copies, null, { projects: [PROJECT] });
    await live.writes(() => live.batches() >= 1);
    const first = live.events.filter((e) => e.kind === "llm-session").map((e) => (e as { id: string }).id);
    expect(first).toEqual([SESSIONS.talk, SESSIONS.continued]);

    // The session going on: a pass of its file alone, the other sessions not read again.
    const seen = live.events.length;
    const sessionsSince = () => live.events.slice(seen).filter((e) => e.kind === "llm-session").map((e) => (e as { id: string }).id);
    await growTalk(files.talk);
    handed.tell(files.talk);
    await live.writes(() => sessionsSince().length > 0 && live.events.at(-1)?.kind === "checkpoint");
    const second = live.events.slice(seen);
    expect(sessionsSince()).toEqual([SESSIONS.talk]);
    expect(second.find((e) => e.kind === "tally" && e.name === "conversations that grew, their copies brought up to date")).toBeTruthy();
    const cursor = (second.findLast((e) => e.kind === "checkpoint") as { cursor: { files: Record<string, number> } }).cursor;
    expect(cursor.files["-home-sample-Projects-firstmate/0a1b2c3d-0000-4000-8000-000000000001.jsonl"]).toBe((await readFile(files.talk)).length);
    expect(live.events.find((e) => e.kind === "state")).toEqual({ kind: "state", state: "connecting", detail: "reading every conversation" });
    expect(live.events.filter((e) => e.kind === "state").at(-1)).toEqual({ kind: "state", state: "connected", detail: "watching 1 of 1 folder" });
    await live.stop();

    // Started again from its bookmarks, it reads nothing that has not changed since.
    const again = sync(connector, store, copies, cursor, { projects: [PROJECT] });
    await again.writes(() => again.batches() >= 1);
    expect(again.events.filter((e) => e.kind === "llm-session" || e.kind === "llm-turn")).toEqual([]);
    await again.stop();
  });

  it("follows a Grok Bot chat as the app writes it whole", async () => {
    const cache = join(dir, "cache");
    const chats = await writeGrokBotFixture(cache);
    const handed = handedWatch();
    const live = sync(conversationConnector(grokBotManifest, grokBotChats, handed.watch), cache, join(dir, "llm", "grok-bot"), null);
    await live.writes(() => live.batches() >= 1);
    const seen = live.events.length;
    await writeChat(cache, BOTS.pebble, pebbleEntries({ finished: true }));
    handed.tell(chats.pebble);
    await live.writes(() => live.events.slice(seen).some((e) => e.kind === "llm-turn") && live.events.at(-1)?.kind === "checkpoint");
    const reply = live.events.slice(seen).find((e) => e.kind === "llm-turn" && e.id === `${BOTS.pebble}/a12`);
    expect(reply).toMatchObject({ role: "reply", answers: "human" });
    await live.stop();
  });

  // In the server, the connector hears of a change through the system's own watch, whose events can come seconds late
  // on a busy machine; so here it looks again every fifth of a second, and the change is found by its own pass all the same.
  it("runs in the archive's server: a change is in the index, and readable, within seconds", async () => {
    const store = join(dir, "store");
    const files = await writeLlmSessionsFixture(store);
    const life = await testingLifeArchive(join(dir, "data"), aiUsage);
    const { archive } = life;
    const db = life.module.db!;
    try {
      await archive.host.setEnabled("llm-sessions", true);
      const settings = join(dir, "data", "connectors", "llm-sessions.json");
      await writeFile(settings, JSON.stringify({ enabled: true, source: store, projects: [PROJECT], settleMs: 50, maxWaitMs: 300, rescanMs: 200 }));
      archive.startLive(undefined, { checkEveryMs: 50 });
      const count = (kind: string) => (db.prepare("SELECT count(*) AS n FROM event WHERE kind = ?").get(kind) as { n: number }).n;
      await until(() => count("llm_prompt") === 5);
      await growTalk(files.talk);
      await until(() => count("llm_prompt") === 6);
      // Read back from the archive's copy, through the content path.
      const talk = (db.prepare("SELECT id FROM event WHERE native_id = ?").get(SESSIONS.talk) as { id: number }).id;
      expect(readLlmContent(db, join(dir, "data"), talk)!.turns.map((t) => t.text)).toContain(TEXTS.writing);
      // Its bookmarks are kept with what it read; one live source for the whole run.
      const state = db.prepare("SELECT cursor_json FROM connector_state WHERE connector = 'llm-sessions'").get() as { cursor_json: string };
      expect(Object.keys(JSON.parse(state.cursor_json).files)).toHaveLength(5);
      expect(db.prepare("SELECT count(*) AS n FROM source WHERE connector = 'llm-sessions'").get()).toEqual({ n: 1 });
    } finally {
      await archive.stopLive();
      life.close();
    }
  }, 90_000);
});
