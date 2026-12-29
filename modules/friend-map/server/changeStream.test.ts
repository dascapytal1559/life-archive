// The page's change stream (/api/archive/events): its events on TestClock, where it starts (the handshake's since, a
// reconnect's Last-Event-ID), and its end when the page closes it.

import { openTestArchive, type TestArchive } from "../testing/archive.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber, Stream } from "effect";
import { TestClock } from "effect/testing";
import { afterAll, beforeAll } from "vitest";
import { archiveHandler } from "../testing/routes.ts";
import type { Contract } from "../contract.ts";
import { changeEvents, pointOf, versionsAt, WATCH_MS, type Versions } from "./http.ts";

describe("the change events", () => {
  it.effect("look every WATCH_MS: people when anyone's people changed, else messages when only the links did", () =>
    Effect.gen(function* () {
      const now: Versions = { people: "1", links: "1" };
      const seen: string[] = [];
      const fiber = yield* changeEvents(() => ({ ...now })).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event))),
        Effect.forkChild({ startImmediately: true }),
      );
      // Its first look is where it starts from: nothing to say, then nothing while nothing changes.
      yield* TestClock.adjust(WATCH_MS);
      expect(seen).toEqual([]);

      now.links = "2";
      yield* TestClock.adjust(WATCH_MS - 1);
      expect(seen).toEqual([]);
      yield* TestClock.adjust(1);
      expect(seen).toEqual(['id: 1.2\nevent: messages\ndata: "2"\n\n']);

      now.people = "2";
      now.links = "3";
      yield* TestClock.adjust(WATCH_MS);
      expect(seen.at(-1)).toBe('id: 2.3\nevent: people\ndata: "2"\n\n');
      yield* TestClock.adjust(10 * WATCH_MS);
      expect(seen).toHaveLength(2);
      yield* Fiber.interrupt(fiber);
    }));

  it.effect("from where they start: a change made before their first look is told of at it", () =>
    Effect.gen(function* () {
      const seen: string[] = [];
      const fiber = yield* changeEvents(() => ({ people: "4", links: "9" }), { people: "3", links: "9" }).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event))),
        Effect.forkChild({ startImmediately: true }),
      );
      yield* TestClock.adjust(WATCH_MS);
      expect(seen).toEqual(['id: 4.9\nevent: people\ndata: "4"\n\n']);
      yield* TestClock.adjust(10 * WATCH_MS);
      expect(seen).toHaveLength(1);
      yield* Fiber.interrupt(fiber);
    }));

  it("write where they start as the handshake's since and an event's id, and read it back", () => {
    expect(pointOf({ people: "12", links: "40" })).toBe("12.40");
    expect(versionsAt("12.40")).toEqual({ people: "12", links: "40" });
    for (const not of ["", "12", "12.", ".40", "12.40.1", "a.b", "12,40"]) expect(versionsAt(not), not).toBeNull();
  });
});

describe("the change stream", () => {
  let dataDir: string;
  let archive: TestArchive;
  let server: Server;
  let base: string;
  /** Each request's handler, settled once it has answered. */
  const answered: Array<Promise<void>> = [];

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "life-archive-change-stream-"));
    archive = await openTestArchive(dataDir);
    const handler = archiveHandler(archive);
    server = createServer((req, res) => void answered.push(handler(req, res)));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/archive`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    archive.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  const OPENED = ": watching people\n\n";

  /** The first event the stream `response` brings within a few looks, its opening comment passed over; "" for none. */
  async function firstEvent(response: Response): Promise<string> {
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    const give = setTimeout(() => void reader.cancel(), 3 * WATCH_MS);
    let text = "";
    while (!text.slice(OPENED.length).includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) break;
      text += value;
    }
    clearTimeout(give);
    void reader.cancel();
    return text.slice(OPENED.length);
  }

  it.live("tells of a change made after the handshake, before the stream opened, from the handshake's since; a reconnect from the last event it heard", () =>
    Effect.promise(async () => {
      const { since } = (await (await fetch(`${base}/contract`)).json()) as Contract;
      expect(since).toBe(pointOf({ people: archive.people.version(), links: archive.people.linksVersion() }));
      // An edit from the CLI, while the page is still on its way to opening the stream.
      archive.people.add({ name: "Ada Sample" });
      const event = await firstEvent(await fetch(`${base}/events?since=${since}`));
      const now = pointOf({ people: archive.people.version(), links: archive.people.linksVersion() });
      expect(event).toMatch(new RegExp(`^id: ${now.replace(".", "\\.")}\nevent: people\n`));
      // A browser reconnecting says the last event it heard, which wins over the address's since: from there, nothing new.
      const abort = new AbortController();
      const reconnected = await fetch(`${base}/events?since=${since}`, { headers: { "last-event-id": now }, signal: abort.signal });
      const reader = reconnected.body!.pipeThrough(new TextDecoderStream()).getReader();
      expect((await reader.read()).value).toBe(OPENED);
      const next = reader.read();
      const quiet = await Promise.race([next.then(() => false), new Promise<boolean>((resolve) => setTimeout(() => resolve(true), WATCH_MS + 300))]);
      expect(quiet).toBe(true);
      abort.abort();
      await next.catch(() => {});
      // One that is not where a stream starts is refused.
      expect((await fetch(`${base}/events?since=yesterday`)).status).toBe(400);
    }));

  it.live("ends when the page closes it", () =>
    Effect.promise(async () => {
      const abort = new AbortController();
      const response = await fetch(`${base}/events`, { signal: abort.signal });
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      expect((await reader.read()).value).toBe(": watching people\n\n");
      const handled = answered.at(-1)!;
      let ended = false;
      void handled.then(() => (ended = true));
      await new Promise((resolve) => setTimeout(resolve, WATCH_MS + 200));
      expect(ended).toBe(false);
      abort.abort();
      await handled;
      expect(ended).toBe(true);
    }));
});
