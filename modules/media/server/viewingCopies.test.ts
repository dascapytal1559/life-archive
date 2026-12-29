// Which copies are one viewing (diary.ts's sameViewing and firstCopies; tabs.ts's SAME_VIEWING says the same in SQL over
// the calendar): the same cases, made up, through the diary and through the Films table, which must answer alike; two
// plays of Jellyfin's never one viewing, neither directly nor through a diary entry or Letterboxd's copy, which belongs
// to the play on its own day, else the one a day apart; and media_list, which picks a viewing by the day it answers with.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, wallClock } from "life-archive/sdk/server.ts";
import { MCP_PATH, NO_FILTERS, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import mediaModule from "../module.ts";
import { ORIGIN_NAMES, readingCatalogue, watchRow } from "./calendar.ts";
import { OWN } from "./db.ts";
import { Diary, firstCopies, sameViewing, timedCopy } from "./diary.ts";
import { FILMS_TAB } from "./tabs.ts";

/** A made-up day, and the ones around it. */
const DAY = "2026-11-27";
const at = (days: number) => addDays(DAY, days);

let root: string;
let life: TestingLifeArchive;
let door: Server;
let url: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-media-copies-"));
  life = await testingLifeArchive(root, mediaModule);
  const testing = testingDoor(life);
  const key = testing.keys.add("made-up-reader", [], Date.now());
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

const diary = () => new Diary(life.module.db!);

/** A copy of Quiet harbour, kept by `origin` for `day` (a number of days from DAY) at `time`, if it has one. */
interface Copy {
  origin: "own" | "letterboxd" | "jellyfin";
  day: number;
  time?: string;
}

/** Keeps `copies` in an empty diary and its calendar, in the order given (a copy kept first is the earlier). */
function keep(copies: readonly Copy[], title = "Quiet harbour", tmdb = "900001") {
  const db = life.module.db!;
  db.exec("DELETE FROM film_watch");
  const own = { filmId: null, rating: null, rewatch: false, liked: false, note: "", loggedBy: "test", why: null, now: Date.parse("2026-12-01T00:00:00Z") };
  copies.forEach((copy, i) => {
    if (copy.origin === "own") diary().addWatch({ ...own, title, year: 2023, tmdb, day: at(copy.day), ...(copy.time ? { time: copy.time, timeBasis: "user_stated" as const } : {}) });
    else diary().copyWatch(copy.origin, { kind: "film-watch", id: `${copy.origin}-${i}`, title, year: 2023, tmdb, day: at(copy.day), ...(copy.time ? { time: copy.time } : {}), rewatch: false }, null, null, own.now);
  });
  life.module.context.calendar.replace(diary().watches().map((watch) => watchRow(watch, readingCatalogue(db))));
}

/** What a viewing is, as the Films table says it and as the diary says it: who keeps it, and the moment it is at (null for a day alone). */
type Viewing = [string, number | null];

/** The viewings the diary's copies make: each first copy with its copies. */
function inTheDiary(): Viewing[] {
  const all = diary().watches();
  return firstCopies(all, (a, b) => sameViewing(a, b, all))
    .map((first): Viewing => {
      const copies = [first, ...diary().copiesOf(first)];
      const origins = [...new Set(copies.map((copy) => copy.origin))].sort((a, b) => Number(a !== OWN) - Number(b !== OWN) || a.localeCompare(b));
      const timed = timedCopy(copies);
      return [origins.map((origin) => ORIGIN_NAMES[origin] ?? origin).join(", "), timed === null ? null : wallClock(timed.day, timed.time!)];
    })
    .sort(byKept);
}

/** The viewings the Films table shows. */
function inTheTable(): Viewing[] {
  return FILMS_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null })
    .rows.map((row): Viewing => [String(row.cells.kept), typeof row.cells.when === "number" ? row.cells.when : null])
    .sort(byKept);
}

const byKept = (a: Viewing, b: Viewing) => a[0].localeCompare(b[0]) || (a[1] ?? 0) - (b[1] ?? 0);

describe("which copies are one viewing", () => {
  // Each case: the copies, and the viewings they make; the diary and the table must both say it.
  const cases: Array<{ name: string; copies: Copy[]; viewings: Viewing[] }> = [
    {
      name: "a diary entry for the 27th, plays on the 27th and the 28th: the entry is of the play on its own day, the 28th's is a viewing of its own",
      copies: [{ origin: "own", day: 0 }, { origin: "jellyfin", day: 0, time: "20:00" }, { origin: "jellyfin", day: 1, time: "20:58" }],
      viewings: [["Your diary, Jellyfin", wallClock(at(0), "20:00")], ["Jellyfin", wallClock(at(1), "20:58")]],
    },
    {
      name: "the same, the play of the 28th kept first",
      copies: [{ origin: "jellyfin", day: 1, time: "20:58" }, { origin: "jellyfin", day: 0, time: "20:00" }, { origin: "own", day: 0 }],
      viewings: [["Your diary, Jellyfin", wallClock(at(0), "20:00")], ["Jellyfin", wallClock(at(1), "20:58")]],
    },
    {
      name: "a play begun after midnight, a diary entry for the evening before: one viewing",
      copies: [{ origin: "own", day: 0 }, { origin: "jellyfin", day: 1, time: "00:20" }],
      viewings: [["Your diary, Jellyfin", wallClock(at(1), "00:20")]],
    },
    {
      name: "a play on the day before the entry (logged next day): one viewing",
      copies: [{ origin: "letterboxd", day: 1 }, { origin: "jellyfin", day: 0, time: "21:10" }],
      viewings: [["Jellyfin, Letterboxd", wallClock(at(0), "21:10")]],
    },
    {
      name: "a diary entry a day from two plays, one either side: the earlier play's",
      copies: [{ origin: "own", day: 0 }, { origin: "jellyfin", day: 1, time: "00:30" }, { origin: "jellyfin", day: -1, time: "21:00" }],
      viewings: [["Your diary, Jellyfin", wallClock(at(-1), "21:00")], ["Jellyfin", wallClock(at(1), "00:30")]],
    },
    {
      name: "two plays on one day and an entry that day: the earlier play's; the later is a viewing of its own",
      copies: [{ origin: "own", day: 0 }, { origin: "jellyfin", day: 0, time: "21:00" }, { origin: "jellyfin", day: 0, time: "14:00" }],
      viewings: [["Your diary, Jellyfin", wallClock(at(0), "14:00")], ["Jellyfin", wallClock(at(0), "21:00")]],
    },
    {
      name: "the entry and Letterboxd's copy of one evening, a play that evening and one the next: two plays, never one viewing through the entry",
      copies: [{ origin: "own", day: 0 }, { origin: "letterboxd", day: 0 }, { origin: "jellyfin", day: 0, time: "20:00" }, { origin: "jellyfin", day: 1, time: "20:58" }],
      viewings: [["Your diary, Jellyfin, Letterboxd", wallClock(at(0), "20:00")], ["Jellyfin", wallClock(at(1), "20:58")]],
    },
    {
      name: "a viewing logged on each evening, a play on each: two viewings, each with its own",
      copies: [{ origin: "own", day: 0 }, { origin: "jellyfin", day: 0, time: "20:00" }, { origin: "letterboxd", day: 1 }, { origin: "jellyfin", day: 1, time: "20:58" }],
      viewings: [["Your diary, Jellyfin", wallClock(at(0), "20:00")], ["Jellyfin, Letterboxd", wallClock(at(1), "20:58")]],
    },
    {
      name: "two plays a day apart and no diary entry: two viewings",
      copies: [{ origin: "jellyfin", day: 0, time: "20:00" }, { origin: "jellyfin", day: 1, time: "20:00" }],
      viewings: [["Jellyfin", wallClock(at(0), "20:00")], ["Jellyfin", wallClock(at(1), "20:00")]],
    },
    {
      name: "an entry two days from a play, and two sources a day apart that are not Jellyfin's: not copies of one",
      copies: [{ origin: "own", day: 0 }, { origin: "jellyfin", day: 2, time: "20:00" }, { origin: "letterboxd", day: 1 }],
      viewings: [["Jellyfin, Letterboxd", wallClock(at(2), "20:00")], ["Your diary", null]],
    },
  ];

  for (const { name, copies, viewings } of cases) {
    it(`${name}`, () => {
      keep(copies);
      const expected = [...viewings].sort(byKept);
      expect(inTheDiary()).toEqual(expected);
      expect(inTheTable()).toEqual(expected);
    });
  }

  it("is of the same film only: another film's play the same day is another viewing, by TMDB's id, else by title", () => {
    const copy = (origin: string, day: string, tmdb: string | null, title = "Quiet harbour", year: number | null = 2023) => ({ origin, day, tmdb, title, year });
    expect(sameViewing(copy("own", DAY, "900001"), copy("jellyfin", DAY, "900002"))).toBe(false);
    expect(sameViewing(copy("own", DAY, null), copy("jellyfin", DAY, null, "QUIET  Harbour"))).toBe(true);
    expect(sameViewing(copy("own", DAY, null), copy("jellyfin", DAY, null, "The lantern keeper"))).toBe(false);
    expect(sameViewing(copy("own", DAY, null, "Quiet harbour", 2020), copy("jellyfin", DAY, null))).toBe(false);
    // A play of another film a day nearer is no competitor.
    const harbour = copy("jellyfin", at(1), "900001");
    expect(sameViewing(copy("own", DAY, "900001"), harbour, [harbour, copy("jellyfin", DAY, "900002")])).toBe(true);
  });
});

describe("media_list", () => {
  /** What media_list answers for `from` to `to`: each film's title, the day it answers with and its time. */
  async function list(from: string, to: string) {
    const [address, key] = url.split("|") as [string, string];
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
    await client.connect(new StreamableHTTPClientTransport(new URL(address), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    const result = await client.callTool({ name: "media_list", arguments: { from, to } });
    await client.close();
    const answer = JSON.parse((result.content as Array<{ text: string }>).map((c) => c.text).join("\n")) as { entries: Array<{ day: string; time?: string; keptIn: string[] }> };
    return answer.entries.map((entry) => [entry.day, entry.time, entry.keptIn.join(",")]);
  }

  it("picks a viewing by the day it answers with: that of its timed copy, not its first copy's", async () => {
    // Told on the 28th, played at 23:30 on the 27th: it answers on the 27th, and the range of the 28th does not hold it.
    keep([{ origin: "own", day: 1 }, { origin: "jellyfin", day: 0, time: "23:30" }]);
    expect(await list(at(1), at(1))).toEqual([]);
    expect(await list(at(0), at(0))).toEqual([[at(0), "23:30", "media,jellyfin"]]);
    // Told on the 27th, played after midnight on the 28th: it answers on the 27th, the small hours being the evening before's.
    keep([{ origin: "own", day: 0 }, { origin: "jellyfin", day: 1, time: "00:20" }]);
    expect(await list(at(1), at(1))).toEqual([]);
    expect(await list(at(0), at(0))).toEqual([[at(0), "00:20", "media,jellyfin"]]);
    // The evening of the 27th and that of the 28th: two answers, one in each range.
    keep([{ origin: "own", day: 0 }, { origin: "jellyfin", day: 0, time: "20:00" }, { origin: "jellyfin", day: 1, time: "20:58" }]);
    expect(await list(at(0), at(0))).toEqual([[at(0), "20:00", "media,jellyfin"]]);
    expect(await list(at(1), at(1))).toEqual([[at(1), "20:58", "jellyfin"]]);
  });
});
