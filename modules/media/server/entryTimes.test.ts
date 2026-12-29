// The time of day of his own film and book entries (entries.ts), by start_here's "Times on anything you log", on a folder
// of the test's own, a made-up web and made-up titles: a film or book told with no time is at when he told it, as time
// told; a stated time stays his; untimed, or logged for another day than the one he told it on, is on its day with no
// time; a book's time is on its finished day, else its begun day, and marking it finished is told then; when he told
// it is kept; the calendar row, the table and the tool all say it.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, dayKey, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import { MCP_PATH, NO_FILTERS, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { mediaEvents } from "../calendarKinds.ts";
import mediaModule from "../module.ts";
import { madeUpWeb } from "../testing/web.ts";
import { mediaAgents } from "./agents.ts";
import { readingCatalogue, readRow, watchRow } from "./calendar.ts";
import { Diary, EntryRefused, timeRank } from "./diary.ts";
import { finishEntry, logEntry, type LogInput } from "./entries.ts";
import { finishInputOf } from "./writeRoutes.ts";
import { BOOKS_TAB, FILMS_TAB } from "./tabs.ts";

/** When the made-up messages arrive: a fixed instant, its day and time as the archive's clock reads them. */
const NOW = Date.parse("2026-11-12T10:30:00Z");
const DAY = dayKey(NOW);
const AT = timeOfDay(NOW);

let root: string;
let life: TestingLifeArchive;
let door: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
const web = madeUpWeb();

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-media-times-"));
  life = await testingLifeArchive(root, { ...mediaModule, agents: (context) => mediaAgents(context, { web, folder: context.folder, tmdb: null, now: Date.now }) });
  const testing = testingDoor(life);
  keys = testing.keys;
  const key = testing.keys.add("made-up-agent", ["write:media"], Date.now());
  door = createServer((req, res) => void testing.handler(req, res));
  door.listen(0, "127.0.0.1");
  await once(door, "listening");
  url = `http://127.0.0.1:${(door.address() as AddressInfo).port}${MCP_PATH}|${key}`;
}, 60_000);

afterAll(async () => {
  door?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

/** Logs as the tool and the command do, told at `now` (NOW unless given). */
const log = (input: LogInput, now = NOW) => logEntry(life.module.db!, { web, folder: root, tmdb: null, now: () => now }, input, "made-up-agent", dayKey(now));
const diary = () => new Diary(life.module.db!);

describe("a film's time of day", () => {
  it("is when he told it when he states none, marked as time told, its row at that minute", async () => {
    const done = await log({ kind: "film", title: "Made-up harbour lights" });
    expect(done.answer.logged).toMatchObject({ day: DAY, time: AT, timeBasis: "message_received" });
    const watch = diary().watch((done.answer.logged as { entry: number }).entry)!;
    expect([watch.day, watch.time, watch.timeBasis, watch.loggedAt]).toEqual([DAY, AT, "message_received", NOW]);
    expect(done.row).toMatchObject({ at: wallClock(DAY, AT), day: DAY, toldAt: NOW, timeBasis: "message_received", facts: { timed: true } });
  });

  it("is the time he states, as said, whenever he told it", async () => {
    const done = await log({ kind: "film", title: "Made-up evening matinee", time: "19:05" });
    expect(done.answer.logged).toMatchObject({ day: DAY, time: "19:05", timeBasis: "user_stated" });
    expect(done.row).toMatchObject({ at: wallClock(DAY, "19:05"), timeBasis: "user_stated", toldAt: NOW });
  });

  it("is a time read from his recorded data when he asks for that, saying where, and comes before Jellyfin's as his stated one does", async () => {
    const source = "a made-up player's history: play 41 began 20:10";
    const done = await log({ kind: "film", title: "Made-up recorded feature", time: "20:10", timeSource: source });
    expect(done.answer.logged).toMatchObject({ day: DAY, time: "20:10", timeBasis: "data_recorded", timeSource: source });
    const watch = diary().watch((done.answer.logged as { entry: number }).entry)!;
    expect([watch.time, watch.timeBasis, watch.timeSource]).toEqual(["20:10", "data_recorded", source]);
    // A time he gave: before a source's recorded play, as a stated one is; the moment he told it after.
    expect([timeRank(watch), timeRank({ ...watch, origin: "jellyfin" }), timeRank({ ...watch, timeBasis: "message_received" })]).toEqual([0, 1, 2]);
    expect(done.row).toMatchObject({ at: wallClock(DAY, "20:10"), timeBasis: "data_recorded", timeSource: source, toldAt: NOW });
    // One he only told the archive of says no source; a source with no time is refused, logging nothing.
    expect((await log({ kind: "film", title: "Made-up told feature" })).row).not.toHaveProperty("timeSource");
    const before = diary().watches().length;
    await expect(log({ kind: "film", title: "Made-up sourceless", timeSource: source })).rejects.toThrow(/give `time` with `timeSource`/);
    expect(diary().watches()).toHaveLength(before);
  });

  it("is none when his words put it earlier, or it is logged for another day, its row on its day alone", async () => {
    const earlier = await log({ kind: "film", title: "Made-up morning reel", untimed: true });
    const yesterday = await log({ kind: "film", title: "Made-up late show", day: addDays(DAY, -1) });
    for (const done of [earlier, yesterday]) {
      expect(done.answer.logged).not.toHaveProperty("time");
      expect(done.row.timeBasis).toBeUndefined();
      expect(done.row.facts.timed).toBe(false);
      expect(done.row.at).toBe(wallClock(done.row.day, "00:00"));
      expect(done.row.toldAt).toBe(NOW);
    }
    expect([earlier.row.day, yesterday.row.day]).toEqual([DAY, addDays(DAY, -1)]);
  });

  it("is when his message arrived when told says so, kept as when he told it", async () => {
    const arrived = NOW - 90_000;
    const done = await log({ kind: "film", title: "Made-up arrival", told: new Date(arrived).toISOString() });
    expect(done.answer.logged).toMatchObject({ time: timeOfDay(arrived), timeBasis: "message_received" });
    expect(done.row.toldAt).toBe(arrived);
  });

  it("is on the day his message arrived when no day is given, though the call comes after midnight", async () => {
    const arrived = Date.parse("2026-11-19T23:50:00+11:00");
    const later = Date.parse("2026-11-20T00:10:00+11:00");
    const film = await log({ kind: "film", title: "Made-up midnight feature", told: new Date(arrived).toISOString() }, later);
    expect(film.answer.logged).toMatchObject({ day: dayKey(arrived), time: timeOfDay(arrived), timeBasis: "message_received" });
    const book = await log({ kind: "book", title: "Made-up night reading", told: new Date(arrived).toISOString() }, later);
    expect(book.answer.logged).toMatchObject({ finished: dayKey(arrived), time: timeOfDay(arrived), timeBasis: "message_received" });
  });

  it("refuses a stated time with untimed, a time that is none, and a told still to come, logging nothing", async () => {
    const before = diary().watches().length;
    const refusal = (input: LogInput) => log(input).then(() => null, (error: unknown) => error);
    expect(await refusal({ kind: "film", title: "Made-up refusal", time: "19:00", untimed: true })).toBeInstanceOf(EntryRefused);
    expect(await refusal({ kind: "film", title: "Made-up refusal", time: "7pm" })).toBeInstanceOf(EntryRefused);
    expect(await refusal({ kind: "film", title: "Made-up refusal", told: new Date(NOW + 3_600_000).toISOString() })).toBeInstanceOf(EntryRefused);
    expect(diary().watches()).toHaveLength(before);
  });
});

describe("a book's time of day", () => {
  it("is on the day it was finished, else the day it was begun", async () => {
    // Begun today and not finished: its time is today's, when he told it; begun on an earlier day, none.
    const begun = await log({ kind: "book", title: "A made-up almanac", started: DAY });
    expect(begun.answer.logged).toMatchObject({ started: DAY, finished: null, time: AT, timeBasis: "message_received" });
    const begunEarlier = await log({ kind: "book", title: "A made-up almanac, volume two", started: addDays(DAY, -5) });
    expect(begunEarlier.answer.logged).toMatchObject({ started: addDays(DAY, -5), finished: null });
    expect(begunEarlier.answer.logged).not.toHaveProperty("time");
    const done = await log({ kind: "book", title: "A made-up atlas", started: addDays(DAY, -9), day: DAY, time: "08:15" });
    expect(done.answer.logged).toMatchObject({ started: addDays(DAY, -9), finished: DAY, time: "08:15", timeBasis: "user_stated" });
    expect(done.row).toMatchObject({ day: DAY, at: wallClock(DAY, "08:15"), timeBasis: "user_stated" });
  });

  it("is told again when it is marked finished: its time then on the day finished, else none", async () => {
    const begun = await log({ kind: "book", title: "A made-up primer", started: addDays(DAY, -3), untimed: true });
    const id = (begun.answer.logged as { entry: number }).entry;
    const later = NOW + 600_000;
    const today = finishEntry(life.module.db!, id, DAY, {}, DAY, later)!;
    expect(today.finished).toMatchObject({ finished: DAY, time: timeOfDay(later), timeBasis: "message_received" });
    expect(readRow(diary().read(id)!, readingCatalogue(life.module.db!))).toMatchObject({ at: wallClock(DAY, timeOfDay(later)), timeBasis: "message_received" });
    const another = await log({ kind: "book", title: "A made-up sequel", started: addDays(DAY, -6), untimed: true });
    const other = (another.answer.logged as { entry: number }).entry;
    expect(finishEntry(life.module.db!, other, addDays(DAY, -1), {}, DAY, later)!.finished).not.toHaveProperty("time");
  });

  it("takes the time he states for its finish, or none when his words put it earlier, as logging does", async () => {
    const later = NOW + 600_000;
    const first = (await log({ kind: "book", title: "A made-up almanac", started: addDays(DAY, -4), untimed: true })).answer.logged as { entry: number };
    // "Finished it at 08:10."
    expect(finishEntry(life.module.db!, first.entry, DAY, { time: "08:10" }, DAY, later)!.finished).toMatchObject({ finished: DAY, time: "08:10", timeBasis: "user_stated" });
    // "Finished it this morning", told at night: on its day with no time, not at the moment told.
    const second = (await log({ kind: "book", title: "A made-up bestiary", started: addDays(DAY, -4), untimed: true })).answer.logged as { entry: number };
    const morning = finishEntry(life.module.db!, second.entry, DAY, { untimed: true }, DAY, later)!;
    expect(morning.finished).toMatchObject({ finished: DAY });
    expect(morning.finished).not.toHaveProperty("time");
    expect(() => finishEntry(life.module.db!, second.entry, DAY, { time: "08:10", untimed: true }, DAY, later)).toThrow(/not both/);
  });

  it("reads a finishing request's day and time as logging's, refusing what it does not know", () => {
    expect(finishInputOf(null, DAY)).toEqual({ day: DAY, at: {} });
    expect(finishInputOf({ day: addDays(DAY, -1), time: "08:10", told: "2026-11-12T21:00:00+11:00" }, DAY)).toEqual({ day: addDays(DAY, -1), at: { time: "08:10", told: "2026-11-12T21:00:00+11:00" } });
    expect(finishInputOf({ untimed: true }, DAY)).toEqual({ day: DAY, at: { untimed: true } });
    expect(() => finishInputOf({ rating: 4 }, DAY)).toThrow(/rating is no field of a finish/);
    expect(() => finishInputOf({ untimed: "yes" }, DAY)).toThrow(/untimed is a boolean/);
  });
});

describe("the tables and the tool", () => {
  it("show a timed entry's moment in its When, and a day alone for one with none", async () => {
    await log({ kind: "book", title: "A made-up diary", started: DAY, time: "21:00" });
    life.module.context.calendar.replace([...diary().watches().map((w) => watchRow(w, readingCatalogue(life.module.db!))), ...diary().reads().map((r) => readRow(r, readingCatalogue(life.module.db!)))]);
    const page = { offset: 0, limit: 100, sort: "when", direction: "asc" as const, after: null };
    const films = FILMS_TAB.rows(life.reads(), NO_FILTERS, page).rows;
    expect(films.find((r) => r.cells.film === "Made-up evening matinee")!.cells.when).toBe(wallClock(DAY, "19:05"));
    expect(typeof films.find((r) => r.cells.film === "Made-up morning reel")!.cells.when).toBe("string");
    const books = BOOKS_TAB.rows(life.reads(), NO_FILTERS, page).rows;
    expect(books.find((r) => r.cells.book === "A made-up atlas")!.cells.when).toBe(wallClock(DAY, "08:15"));
    expect(books.find((r) => r.cells.book === "A made-up atlas")!.cells.timed).toBe(1);
    expect(films.find((r) => r.cells.film === "Made-up morning reel")!.cells.timed).toBeNull();
    // A book begun and not finished, at the time he gave: its When says so, and its card is at it.
    const begun = books.find((r) => r.cells.book === "A made-up diary")!;
    expect(begun.cells).toMatchObject({ when: "Begun 12 Nov 2026, 9:00 pm", timed: 1 });
    expect(mediaEvents("books", [begun])[0]).toMatchObject({ at: wallClock(DAY, "21:00") });
    expect(mediaEvents("books", [begun])[0]).toMatchObject({ allDay: false });
  });

  it("media_log takes time, untimed and told as start_here says, and refuses a stated time with untimed", async () => {
    const [address, key] = url.split("|") as [string, string];
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
    await client.connect(new StreamableHTTPClientTransport(new URL(address), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    const call = async (args: Record<string, unknown>) => {
      const result = await client.callTool({ name: "media_log", arguments: args });
      return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
    };
    const told = await call({ kind: "film", title: "Made-up door film" });
    const stated = await call({ kind: "film", title: "Made-up door film two", time: "06:01" });
    const both = await call({ kind: "film", title: "Made-up door film three", time: "00:01", untimed: true });
    const late = wallClock("2026-11-13", "00:30");
    const small = await call({ kind: "film", title: "Made-up small-hours film", day: "2026-11-12", told: new Date(late).toISOString() });
    const smallLogged = keys.calls({ agent: "made-up-agent", last: 1 })[0]?.arguments;
    const book = await call({ kind: "book", title: "Made-up small-hours read", day: "2026-11-12", told: new Date(late).toISOString() });
    const bookLogged = keys.calls({ agent: "made-up-agent", last: 1 })[0]?.arguments;
    // media_list reads a day as media_log takes one: the 12th's small hours are the 12th's, not the 13th's.
    const list = async (day: string) => {
      const result = await client.callTool({ name: "media_list", arguments: { from: day, to: day } });
      return (JSON.parse((result.content as Array<{ text: string }>).map((c) => c.text).join("\n")) as { entries: Array<{ title: string; day?: string; finished?: string; time?: string }> }).entries;
    };
    const twelfth = await list("2026-11-12");
    const thirteenth = await list("2026-11-13");
    await client.close();
    // Answered as logged: the archive's day, its small hours after the 12th's evening, though the diary keeps the 13th's date.
    expect(JSON.parse(small.text).logged).toMatchObject({ day: "2026-11-12", time: "00:30", timeBasis: "message_received" });
    expect(smallLogged).toMatchObject({ op: "media_log", kind: "film", day: "2026-11-12", time: "00:30" });
    expect(bookLogged).toMatchObject({ op: "media_log", kind: "book", day: "2026-11-12", time: "00:30" });
    expect(JSON.parse(book.text).logged).toMatchObject({ finished: "2026-11-12", time: "00:30", timeBasis: "message_received" });
    expect(twelfth.filter(({ title }) => title.includes("small-hours")).map(({ title, day, finished, time }) => ({ title, day: day ?? finished, time })).sort((a, b) => a.title.localeCompare(b.title))).toEqual([
      { title: "Made-up small-hours film", day: "2026-11-12", time: "00:30" },
      { title: "Made-up small-hours read", day: "2026-11-12", time: "00:30" },
    ]);
    expect(thirteenth.map((entry) => entry.title)).not.toContain("Made-up small-hours film");
    expect(JSON.parse(told.text).logged).toMatchObject({ timeBasis: "message_received", time: expect.stringMatching(/^\d\d:\d\d$/) });
    expect(JSON.parse(stated.text).logged).toMatchObject({ time: "06:01", timeBasis: "user_stated" });
    expect([both.isError, both.text]).toEqual([true, expect.stringMatching(/not both/)]);
  });
});
