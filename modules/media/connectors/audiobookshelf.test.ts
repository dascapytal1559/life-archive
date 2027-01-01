// The audiobookshelf connector, on a made-up Audiobookshelf only (../fixtures/audiobookshelf.ts), never a real one: what
// his listens come to (a book begun, finished and its minutes, its sittings; one marked finished before he listened to it
// here, and one never listened to); the import through the core's host into the diary and its tables, with the Listen
// link, a reading he logged joined, and an edition looked up after; and live: a read at the connect, one at once as he
// listens and one once it settles, a dropped connection made again and read, a late listen nothing was said of found by
// the hourly read, and a refused key said once and not offered again.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterAll, beforeAll } from "vitest";
import { addDays, wallClock } from "life-archive/sdk/server.ts";
import { NO_FILTERS, testingLifeArchive, validateEvent, type ConnectorEvent } from "life-archive/sdk/testing.ts";
import { MEDIA_KINDS } from "../events.ts";
import { fakeAudiobookshelf, finished, listen, madeUpBook } from "../fixtures/audiobookshelf.ts";
import mediaModule from "../module.ts";
import { readingCatalogue, readRow } from "../server/calendar.ts";
import { Diary } from "../server/diary.ts";
import { lookEditionsUp } from "../server/editions.ts";
import { lookingFor } from "../server/log.ts";
import { listenCell } from "../server/shelf.ts";
import { BOOKS_TAB, LISTENING_TAB } from "../server/tabs.ts";
import { madeUpWeb } from "../testing/web.ts";
import { listeningOf, shelfOf } from "./audiobookshelf/listening.ts";
import { audiobookshelfConnector, BACKUP_EVERY_MS, BUSY_EVERY_MS, dueAt, KEY_LOOK_EVERY_MS, RECONNECT_MS, SETTLED_MS, TALLIES, type AudiobookshelfEvent } from "./audiobookshelf/read.ts";
import { SILENT_MS } from "./audiobookshelf/socket.ts";

const KEY = "made-up-audiobookshelf-key";
const day = "2026-11-15";
const next = addDays(day, 1);

// 790 minutes is the made-up catalogue's second edition's length, whose narrator is Kim Near.
const LIGHTHOUSE = madeUpBook("item-1", "The long way to the lighthouse", "Selma Hand", 790);
const WEATHERS = madeUpBook("item-2", "A field guide to small weathers", "Ruth Fixture", 300, "b0madeup09");
const UNHEARD = madeUpBook("item-3", "Notes from a quiet street", "Lew Moxie", 200);

describe("what his listens come to", () => {
  it("is each book from its first listen to when it was finished, its minutes every listen's, each a sitting; a mark from before he listened here is no finish, and a book never listened to is none", () => {
    const sessions = [
      listen("s2", LIGHTHOUSE, next, "00:20", 45),
      listen("s1", LIGHTHOUSE, day, "21:00", 30),
      listen("s3", LIGHTHOUSE, next, "08:00", 0.5),
      listen("s4", WEATHERS, next, "09:00", 20),
      { ...listen("s5", WEATHERS, next, "10:00", 20), mediaType: "podcast" },
    ];
    const progress = [finished(LIGHTHOUSE, next, "01:05"), finished(WEATHERS, day, "12:00"), finished(UNHEARD, day, "12:00")];
    const { books, sittings, tooShort, podcasts } = listeningOf(sessions, progress, shelfOf([LIGHTHOUSE, WEATHERS, UNHEARD]).books);
    expect(books).toEqual([
      { kind: "book-read", id: "item-1", title: "The long way to the lighthouse", authors: ["Selma Hand"], format: "audio", started: day, finished: next, time: "01:05", listenedMinutes: 75 },
      { kind: "book-read", id: "item-2", title: "A field guide to small weathers", authors: ["Ruth Fixture"], format: "audio", asin: "B0MADEUP09", started: next, time: "09:00", listenedMinutes: 20 },
    ]);
    expect(sittings.map((s) => [s.id, s.book, s.day, s.time, s.minutes])).toEqual([["s1", "item-1", day, "21:00", 30], ["s2", "item-1", next, "00:20", 45], ["s4", "item-2", next, "09:00", 20]]);
    expect([tooShort, podcasts]).toEqual([1, 1]);
    for (const event of [shelfOf([LIGHTHOUSE, WEATHERS]), ...books, ...sittings]) expect(validateEvent(event, MEDIA_KINDS)).toEqual({ event });
  });
});

describe("when the record is next read", () => {
  it("is at once on a first change, at most once a minute while more come, once settled after the last, and every hour", () => {
    expect(dueAt({ busyAt: null, changedAt: null, readAt: 0 })).toBe(BACKUP_EVERY_MS);
    expect(dueAt({ busyAt: null, changedAt: 5_000, readAt: 0 })).toBe(5_000);
    // Read at 5 s, then changes every 20 s: not before 65 s.
    expect(dueAt({ busyAt: 5_000, changedAt: 60_000, readAt: 5_000 })).toBe(5_000 + BUSY_EVERY_MS);
    // None since 25 s: once settled.
    expect(dueAt({ busyAt: 5_000, changedAt: 25_000, readAt: 5_000 })).toBe(25_000 + SETTLED_MS);
  });
});

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-audiobookshelf-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("naming the server", () => {
  it("writes it as the connector's source too, without which the host cannot start it", async () => {
    const folder = join(root, "named");
    await mkdir(folder);
    const command = fileURLToPath(new URL("../cli.ts", import.meta.url));
    await promisify(execFile)(process.execPath, [command, "audiobookshelf", "https://books.example.org:13378", "riley", "--data", folder], {
      // The tests' own settings file is never written: the command changes the folder's.
      env: { ...process.env, LIFE_ARCHIVE_SETTINGS: undefined },
    });
    expect(JSON.parse(await readFile(join(folder, "connectors", "audiobookshelf.json"), "utf8"))).toEqual({ source: "https://books.example.org:13378/audiobookshelf", enabled: true });
  });
});

describe("the import into the diary", () => {
  it("puts each book in Books and each sitting in Listening, joins a reading he logged at the time it was finished, links every audiobook the server holds, and finds the edition after", async () => {
    const dataDir = join(root, "archive");
    const fake = await fakeAudiobookshelf({
      key: KEY, page: 2, books: [LIGHTHOUSE, WEATHERS],
      sessions: [listen("s1", LIGHTHOUSE, day, "21:00", 30), listen("s2", LIGHTHOUSE, next, "20:00", 45), listen("s3", LIGHTHOUSE, next, "22:00", 0.2)],
      progress: [finished(LIGHTHOUSE, next, "20:45")],
    });
    const life = await testingLifeArchive(dataDir, mediaModule);
    try {
      const db = life.module.db!;
      const diary = new Diary(db);
      const own = { bookId: null, asin: null, format: "audio" as const, rating: 4.5, note: "", loggedBy: "test", why: null, now: wallClock(next, "23:00") };
      // The same finish logged by hand, with no time; and an Audible listening from before the server, of a book it holds.
      const logged = [
        diary.addRead({ ...own, title: "The long way to the lighthouse", authors: [], started: null, finished: next }),
        diary.addRead({ ...own, title: "A field guide to small weathers", authors: [], started: null, finished: addDays(day, -30) }),
      ];
      life.module.context.calendar.push(logged.map((read) => readRow(read, readingCatalogue(db))));

      const connector = audiobookshelfConnector({ keyOf: () => KEY, where: () => ({ server: fake.url, user: "riley" }) });
      const events: ConnectorEvent<AudiobookshelfEvent>[] = [];
      await Effect.runPromise(connector.history!({ sources: [], config: {}, mediaDir: dataDir, emit: async (event: ConnectorEvent<AudiobookshelfEvent>) => void events.push(event) } as never) as Effect.Effect<void, Error>);
      expect(events.filter((event) => event.kind === "tally")).toEqual([{ kind: "tally", name: TALLIES.tooShort, count: 1 }]);
      const source = { id: null as never, platform: "audiobookshelf", kind: "live" as const, seenAt: own.now, folder: dataDir };
      const apply = () => {
        const { counts, rows } = mediaModule.connectors!.apply(events as never, db, source);
        life.module.context.calendar.push([...rows]);
        return counts.events;
      };
      expect(apply()).toEqual({ book_read: { added: 1, updated: 0, unchanged: 0 }, book_sitting: { added: 2, updated: 0, unchanged: 0 } });
      expect(life.archive.calendar.drift()).toEqual([]);

      const ask = { offset: 0, limit: 100, sort: "when", direction: "asc" as const, after: null };
      const books = () => BOOKS_TAB.rows(life.reads(), NO_FILTERS, ask).rows;
      // One reading, his and Audiobookshelf's, at the time it was finished there.
      expect(books().map((row) => [row.cells.book, row.cells.when, row.cells.rating, row.cells.kept])).toEqual([
        ["A field guide to small weathers", expect.any(String), "★★★★½", "Your diary"],
        ["The long way to the lighthouse", wallClock(next, "20:45"), "★★★★½", "Your diary, Audiobookshelf"],
      ]);
      const rows = LISTENING_TAB.rows(life.reads(), NO_FILTERS, ask).rows;
      expect(rows.map((row) => [row.cells.book, row.cells.when, row.cells.listened])).toEqual([
        ["The long way to the lighthouse", wallClock(day, "21:00"), 30 * 60],
        ["The long way to the lighthouse", wallClock(next, "20:00"), 45 * 60],
      ]);
      // Every audiobook the server holds is linked, whoever kept its reading.
      const shelved = (life.reads().calendar.prepare("SELECT facts ->> '$.shelf_item' AS item FROM event WHERE kind = 'book_read' ORDER BY at").all() as Array<{ item: string }>).map(({ item }) => item);
      expect([...new Set(shelved)]).toEqual(["item-2", "item-1"]);
      expect(listenCell("item-1", "https://books.example.org/audiobookshelf")).toEqual({ url: "https://books.example.org/audiobookshelf/item/item-1", label: "Listen" });
      expect(listenCell(null, "https://books.example.org/audiobookshelf")).toBeNull();

      // The server names no ASIN: the edition of its length is found, and a later import keeps it.
      const web = madeUpWeb();
      expect(await lookEditionsUp(db, lookingFor(dataDir, web), life.module.context.calendar, new Set())).toBe(false);
      expect(diary.readByKey("audiobookshelf", "item-1")).toMatchObject({ asin: "B0MADEUP02" });
      expect(LISTENING_TAB.rows(life.reads(), NO_FILTERS, ask).rows[0]!.cells.cover).toMatch(/\/art\//);
      expect(apply()).toEqual({ book_read: { added: 0, updated: 0, unchanged: 1 }, book_sitting: { added: 0, updated: 0, unchanged: 2 } });
      expect(life.archive.calendar.drift()).toEqual([]);
    } finally {
      life.close();
      await fake.close();
    }
  });
});

describe("the audiobookshelf connector, live", () => {
  const until = (done: () => boolean) =>
    Effect.promise(async () => {
      for (let i = 0; i < 400 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
      expect(done()).toBe(true);
    });
  const settle = Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 60)));
  const sittingsIn = (written: ConnectorEvent<AudiobookshelfEvent>[]) => written.filter((event) => event.kind === "book-sitting").map((event) => (event as { id: string; minutes: number }).id);
  const states = (written: ConnectorEvent<AudiobookshelfEvent>[]) => written.filter((event) => event.kind === "state").map((event) => (event as { state: string }).state);

  /** The connector running against `fake`, and what it wrote. */
  const running = (fake: { url: string }, options: { keyOf?: () => string; silentMs?: number } = {}) =>
    Effect.gen(function* () {
      const written: ConnectorEvent<AudiobookshelfEvent>[] = [];
      const connector = audiobookshelfConnector({ keyOf: () => KEY, where: () => ({ server: fake.url, user: "Riley" }), silentMs: 1e12, ...options });
      const fiber = yield* connector.sync!({
        sources: [], config: {}, mediaDir: join(root, "live"), cursor: null, onCommand: () => {}, emit: async (event) => void written.push(event),
      }).pipe(Effect.forkChild({ startImmediately: true }));
      return { written, fiber };
    });

  it.effect("reads at the connect, at once as he listens and again once it settles, writing only what changed; the key never in an address", () =>
    Effect.gen(function* () {
      const first = listen("s1", LIGHTHOUSE, day, "21:00", 5);
      const fake = yield* Effect.promise(() => fakeAudiobookshelf({ key: KEY, books: [LIGHTHOUSE], sessions: [first] }));
      const { written, fiber } = yield* running(fake);
      yield* until(() => states(written).includes("connected"));
      expect(states(written)).toEqual(["connecting", "connected"]);
      expect(written.filter((event) => event.kind !== "state").map((event) => event.kind)).toEqual(["book-shelf", "book-read", "book-sitting", "checkpoint"]);

      written.length = 0;
      fake.state.sessions = [first, listen("s2", LIGHTHOUSE, next, "08:00", 2)];
      fake.ping();
      fake.tell("items_updated");
      fake.tell("user_item_progress_updated");
      yield* until(() => written.some((event) => event.kind === "checkpoint"));
      expect(sittingsIn(written)).toEqual(["s2"]);
      expect(fake.reads()).toBe(2);
      expect(fake.said).toContain("3");

      // More of the same sitting, told at once: read once it settles, not for each.
      fake.state.sessions = [first, listen("s2", LIGHTHOUSE, next, "08:00", 4)];
      fake.tell("user_item_progress_updated");
      fake.tell("user_session_closed");
      yield* settle;
      expect(fake.reads()).toBe(2);
      written.length = 0;
      yield* TestClock.adjust(SETTLED_MS);
      yield* until(() => written.some((event) => event.kind === "checkpoint"));
      expect(sittingsIn(written)).toEqual(["s2"]);
      expect(fake.reads()).toBe(3);
      expect(JSON.stringify(fake.asked)).not.toContain(KEY);
      yield* Fiber.interrupt(fiber);
      yield* until(() => fake.connections() === 0);
      yield* Effect.promise(() => fake.close());
    }));

  it.effect("connects again when the connection drops or goes silent, and reads what happened meanwhile", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakeAudiobookshelf({ key: KEY, books: [LIGHTHOUSE], sessions: [] }));
      const { written, fiber } = yield* running(fake, { silentMs: SILENT_MS });
      yield* until(() => states(written).includes("connected"));
      written.length = 0;
      fake.drop();
      yield* until(() => states(written).includes("error"));
      fake.state.sessions = [listen("s1", LIGHTHOUSE, day, "21:00", 5)];
      yield* TestClock.adjust(RECONNECT_MS.first);
      yield* until(() => states(written).includes("connected"));
      expect(sittingsIn(written)).toEqual(["s1"]);

      written.length = 0;
      yield* TestClock.adjust(SILENT_MS);
      yield* until(() => written.some((event) => event.kind === "state" && /went silent/.test(event.detail ?? "")));
      yield* Fiber.interrupt(fiber);
      yield* Effect.promise(() => fake.close());
    }));

  it.effect("finds a listen synced late, of which nothing was said, at the hourly read, though it is not the newest", () =>
    Effect.gen(function* () {
      const newest = listen("s9", LIGHTHOUSE, next, "21:00", 5);
      const fake = yield* Effect.promise(() => fakeAudiobookshelf({ key: KEY, books: [LIGHTHOUSE], sessions: [newest], page: 1 }));
      const { written, fiber } = yield* running(fake);
      yield* until(() => states(written).includes("connected"));
      written.length = 0;
      fake.state.sessions = [newest, listen("late", LIGHTHOUSE, day, "07:00", 20)];
      yield* TestClock.adjust(BACKUP_EVERY_MS - 1_000);
      yield* settle;
      expect(fake.reads()).toBe(1);
      yield* TestClock.adjust(2_000);
      yield* until(() => written.some((event) => event.kind === "checkpoint"));
      expect(sittingsIn(written)).toEqual(["late"]);
      // The book began with it.
      expect(written.find((event) => event.kind === "book-read")).toMatchObject({ started: day, time: "07:00", listenedMinutes: 25 });
      yield* Fiber.interrupt(fiber);
      yield* Effect.promise(() => fake.close());
    }));

  it.effect("says a refused key once, and offers another only once it changes", () =>
    Effect.gen(function* () {
      const fake = yield* Effect.promise(() => fakeAudiobookshelf({ key: KEY, books: [], sessions: [] }));
      let key = "another-made-up-key";
      const { written, fiber } = yield* running(fake, { keyOf: () => key });
      yield* until(() => states(written).includes("logged-out"));
      const asked = fake.asked.length;
      yield* TestClock.adjust(KEY_LOOK_EVERY_MS * 3);
      yield* settle;
      expect(fake.asked).toHaveLength(asked);
      expect(states(written)).toEqual(["connecting", "logged-out"]);
      key = KEY;
      yield* TestClock.adjust(KEY_LOOK_EVERY_MS);
      yield* until(() => states(written).includes("connected"));
      expect(JSON.stringify(written)).not.toContain("made-up-key");
      yield* Fiber.interrupt(fiber);
      yield* Effect.promise(() => fake.close());
    }));
});
