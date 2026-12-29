// The jellyfin connector, on a made-up Jellyfin only (../fixtures/jellyfin.ts), never a real one: which plays are
// viewings (bursts of starts one sitting, a sample left, a stretch cut by the next play, one left paused overnight
// counting nothing, a film over two evenings (after a sample the evening before, the window sliding on), a rewatch, one still playing, another user's plays left); a play's film
// found by its item, or by its title when Jellyfin gave the item a new id, the longest title that fits; a stand-in
// stop kept, so a film played again leaves its earlier viewing and marks the next a rewatch; the import
// through the core's host into the diary (a film he logged takes Jellyfin's time unless he stated one, Letterboxd's
// copy and Jellyfin's one viewing, a film he never logged a viewing of its own, an import again changing nothing, a
// copy of Jellyfin's he took out staying out, and the import's lines); and live: no key said once and Jellyfin asked
// nothing, a pass's copies and checkpoint, a pass with nothing new a checkpoint alone, a refused key said once and not
// offered again.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterAll, beforeAll } from "vitest";
import { addDays, wallClock } from "life-archive/sdk/server.ts";
import { NO_FILTERS, testingLifeArchive, validateEvent, type ConnectorEvent } from "life-archive/sdk/testing.ts";
import { MEDIA_KINDS, type FilmWatchEvent } from "../events.ts";
import { fakeJellyfin, madeUpEpisode, madeUpFilm, OTHER, OWNER, play, signIn, stop } from "../fixtures/jellyfin.ts";
import mediaModule from "../module.ts";
import { readingCatalogue, watchRow } from "../server/calendar.ts";
import { Diary, sameViewing, timedCopy, type Watch } from "../server/diary.ts";
import { removeEntry } from "../server/entries.ts";
import { watchFacts } from "../server/log.ts";
import { FILMS_TAB } from "../server/tabs.ts";
import type { ActivityEntry } from "./jellyfin/api.ts";
import { changesSince, filmsOf, jellyfinConnector, KEY_LOOK_EVERY_MS, POLL_EVERY_HOURS, standInsOf, TALLIES } from "./jellyfin/read.ts";
import { STAND_IN_SETTLED_MS, viewingsOf, type Film } from "./jellyfin/viewings.ts";

const KEY = "made-up-jellyfin-key";
const NOW = wallClock("2026-12-05", "12:00");
const day = "2026-11-15";
const next = addDays(day, 1);

const HARBOUR = madeUpFilm("aaaa0000aaaa0000aaaa0000aaaa0001", "Quiet harbour", 2023, 100, "900001");
const LANTERN = madeUpFilm("aaaa0000aaaa0000aaaa0000aaaa0002", "The lantern keeper", 2019, 120, "900002");
const UP = madeUpFilm("aaaa0000aaaa0000aaaa0000aaaa0003", "Up", 2011, 90);
const LOOK_UP = madeUpFilm("aaaa0000aaaa0000aaaa0000aaaa0004", "Look up", 2020, 95, "900004");
const EPISODE = madeUpEpisode("eeee0000eeee0000eeee0000eeee0001", "A made-up show - Pilot");

/** The film of an item, as filmsOf finds one Jellyfin still has. */
const film = (item: typeof HARBOUR): Film => ({ key: item.ProviderIds?.Tmdb ? `tmdb:${item.ProviderIds.Tmdb}` : `jellyfin:${item.Id}`, title: item.Name, year: item.ProductionYear ?? null, tmdb: item.ProviderIds?.Tmdb ?? null, runtimeMinutes: Math.round(item.RunTimeTicks! / 600_000_000) });

/** Viewings of `entries`, each play's film found among `items` by its id. */
function viewings(entries: ActivityEntry[], items = [HARBOUR, LANTERN, UP, LOOK_UP, EPISODE]) {
  const { filmOf } = filmsOf(entries, items, []);
  return viewingsOf(entries, OWNER.Id, filmOf);
}

describe("which plays are viewings", () => {
  it("is a sitting of a film's bursts, at its first start, once it counts 60% of the film; a sample and another user's plays left", () => {
    const first = play(HARBOUR, day, "20:58");
    const entries = [
      signIn(day, "20:50"),
      // A sample of another film, dropped after two minutes.
      play(LANTERN, day, "20:55"), stop(LANTERN, day, "20:57"),
      // Seeks and a change of subtitles start the play again: one sitting.
      first, stop(HARBOUR, day, "20:59"), play(HARBOUR, day, "21:00"), play(HARBOUR, day, "21:30"), stop(HARBOUR, day, "22:40"),
      // Another user's play is no viewing of his.
      play(HARBOUR, day, "21:00", OTHER), stop(HARBOUR, day, "22:45", OTHER),
    ];
    const { events, othersPlays, tooShort } = viewings(entries);
    expect(events).toEqual([{ kind: "film-watch", id: `jellyfin/${first.Id}`, title: "Quiet harbour", year: 2023, tmdb: "900001", day, time: "20:58", rewatch: false }]);
    for (const event of events) expect(validateEvent(event, MEDIA_KINDS)).toEqual({ event });
    expect(othersPlays).toBe(1);
    expect(tooShort).toBe(1);
  });

  it("ends a stretch at the next play of anything, so a late stop of another film counts nothing for it", () => {
    // A film begun, then another put on a minute later and watched; the first's stop only comes as the client closes.
    const entries = [play(UP, day, "21:00"), play(LANTERN, day, "21:01"), stop(UP, day, "23:00"), stop(LANTERN, day, "23:00")];
    expect(viewings(entries).events.map((e) => [e.title, e.time])).toEqual([["The lantern keeper", "21:01"]]);
  });

  it("counts nothing for a stretch left paused overnight, and nothing yet for one still playing", () => {
    expect(viewings([play(UP, day, "23:00"), stop(UP, addDays(day, 2), "09:00")]).events).toEqual([]);
    expect(viewings([play(UP, day, "21:00")]).events).toEqual([]);
  });

  it("never dates a later watch to a stretch over the limit: neither in its sitting nor by beginning the window short sittings are added over", () => {
    // Begun and never stopped, and nothing else played until it is watched in full days later, which cuts the stretch.
    const watched = play(UP, addDays(day, 4), "20:00");
    const full = [play(UP, day, "21:00"), watched, stop(UP, addDays(day, 4), "21:30")];
    expect(viewings(full).events.map((e) => [e.id, e.day, e.time])).toEqual([[`jellyfin/${watched.Id}`, addDays(day, 4), "20:00"]]);
    // Watched the next day in two halves, apart: a viewing at the first of them.
    const half = play(UP, next, "10:00");
    const halves = [play(UP, day, "23:00"), half, stop(UP, next, "10:30"), play(UP, next, "15:00"), stop(UP, next, "15:30")];
    expect(viewings(halves).events.map((e) => [e.id, e.day, e.time])).toEqual([[`jellyfin/${half.Id}`, next, "10:00"]]);
  });

  it("adds a film watched over two evenings together, at the first; a rewatch a week later is a viewing of its own", () => {
    const first = play(LANTERN, day, "21:00");
    const again = play(LANTERN, addDays(day, 7), "20:00");
    const entries = [first, stop(LANTERN, day, "21:45"), play(LANTERN, next, "20:30"), stop(LANTERN, next, "21:20"), again, stop(LANTERN, addDays(day, 7), "22:00")];
    expect(viewings(entries).events.map((e) => [e.id, e.day, e.time, e.rewatch])).toEqual([
      [`jellyfin/${first.Id}`, day, "21:00", false],
      [`jellyfin/${again.Id}`, addDays(day, 7), "20:00", true],
    ]);
  });

  it("slides the window short sittings are added over: a sample, then a film over the next two evenings, is a viewing at the first evening", () => {
    // 60 minutes of Quiet harbour's 100 make a viewing: 8 sampled, then 45 a day later and 50 the evening after.
    const evening = play(HARBOUR, next, "21:00");
    const entries = [
      play(HARBOUR, day, "20:00"), stop(HARBOUR, day, "20:08"),
      evening, stop(HARBOUR, next, "21:45"),
      play(HARBOUR, addDays(day, 2), "21:00"), stop(HARBOUR, addDays(day, 2), "21:50"),
    ];
    const { events, tooShort } = viewings(entries);
    expect(events.map((e) => [e.id, e.day, e.time])).toEqual([[`jellyfin/${evening.Id}`, next, "21:00"]]);
    expect(tooShort).toBe(1);
  });

  it("ends a stretch whose stop was never logged when Jellyfin last saw the film played, for one it marks watched to the end", () => {
    // The client was closed: no stop, and the next play days later.
    const begun = play(UP, day, "20:50");
    const entries = [begun, play(LANTERN, addDays(day, 3), "20:00")];
    expect(viewings(entries).events).toEqual([]);
    const { filmOf } = filmsOf(entries, [UP, LANTERN], []);
    const { events } = viewingsOf(entries, OWNER.Id, filmOf, [{ film: film(UP), at: wallClock(day, "22:30") }]);
    expect(events.map((e) => [e.id, e.time])).toEqual([[`jellyfin/${begun.Id}`, "20:50"]]);
  });

  describe("a stand-in stop, kept", () => {
    const mark = (item: typeof UP, on: string, time: string) => ({ film: film(item), at: wallClock(on, time) });
    /** `entries` read as at the evening of `on`'s next day, the films `finished` and the stops `kept`. */
    const read = (entries: ActivityEntry[], finished: Array<{ film: Film; at: number }>, kept: Array<{ start: number; at: number }>, now = wallClock(addDays(day, 30), "12:00")) => {
      const { filmOf } = filmsOf(entries, [UP, LANTERN], []);
      return viewingsOf(entries, OWNER.Id, filmOf, finished, { kept, settledBefore: now - STAND_IN_SETTLED_MS });
    };
    const begun = play(UP, day, "20:50");
    const other = play(LANTERN, addDays(day, 3), "20:00");
    const first = [begun, other];

    it("is found once, and read again after the film is played again it leaves the earlier viewing and marks the next a rewatch", () => {
      const read1 = read(first, [mark(UP, day, "22:30")], []);
      expect(read1.events.map((e) => [e.id, e.rewatch])).toEqual([[`jellyfin/${begun.Id}`, false]]);
      expect(read1.standIns).toEqual([{ start: begun.Id, at: wallClock(day, "22:30") }]);
      // Played again ten days on: Jellyfin's last played time moves to it, the earlier one gone from everywhere but the cursor.
      const again = play(UP, addDays(day, 10), "20:00");
      const entries = [...first, again, stop(UP, addDays(day, 10), "21:40")];
      const read2 = read(entries, [mark(UP, addDays(day, 10), "21:40")], read1.standIns);
      expect(read2.events.map((e) => [e.id, e.rewatch])).toEqual([[`jellyfin/${begun.Id}`, false], [`jellyfin/${again.Id}`, true]]);
      expect(read2.standIns).toEqual(read1.standIns);
      // And again: nothing changes.
      expect(read(entries, [mark(UP, addDays(day, 10), "21:40")], read2.standIns)).toEqual(read2);
      // What cannot be got back: with no cursor, the earlier viewing is not read, and the next is no rewatch.
      expect(read(entries, [mark(UP, addDays(day, 10), "21:40")], []).events.map((e) => [e.id, e.rewatch])).toEqual([[`jellyfin/${again.Id}`, false]]);
    });

    it("stays when the film is played again before anything else, whose last played time is the instant before its own start", () => {
      const read1 = read([begun], [mark(UP, day, "22:30")], []);
      expect(read1.standIns).toEqual([{ start: begun.Id, at: wallClock(day, "22:30") }]);
      // Jellyfin sets the last played time as a play begins, just before its log has the start.
      const again = play(UP, addDays(day, 10), "20:00");
      const entries = [begun, again, stop(UP, addDays(day, 10), "21:40")];
      const read2 = read(entries, [{ film: film(UP), at: wallClock(addDays(day, 10), "20:00") - 5 }], read1.standIns);
      expect(read2.events.map((e) => [e.id, e.rewatch])).toEqual([[`jellyfin/${begun.Id}`, false], [`jellyfin/${again.Id}`, true]]);
      expect(read2.standIns).toEqual(read1.standIns);
    });

    it("is kept once Jellyfin has not seen the film played for a while, not while it may still be playing", () => {
      const playing = wallClock(day, "21:40");
      expect(read(first, [mark(UP, day, "21:40")], [], playing + 60_000).standIns).toEqual([]);
      expect(read(first, [mark(UP, day, "21:40")], [], playing + STAND_IN_SETTLED_MS).standIns).toEqual([{ start: begun.Id, at: playing }]);
    });

    it("never overrides a stop the log holds, and leaves with its start", () => {
      // The stop was logged late, long after the stand-in: it is the stretch's end.
      const entries = [begun, stop(UP, day, "22:40")];
      const kept = [{ start: begun.Id, at: wallClock(day, "21:00") }];
      expect(read(entries, [], kept).events.map((e) => e.id)).toEqual([`jellyfin/${begun.Id}`]);
      expect(read(entries, [], []).events.map((e) => e.id)).toEqual([`jellyfin/${begun.Id}`]);
      // A start the log no longer holds takes its stop with it.
      expect(read([other], [], [{ start: begun.Id, at: wallClock(day, "22:30") }]).standIns).toEqual([]);
    });
  });

  it("puts a play begun after midnight on its own date and time", () => {
    const late = play(UP, next, "00:20");
    expect(viewings([late, stop(UP, next, "01:50")]).events.map((e) => [e.day, e.time])).toEqual([[next, "00:20"]]);
  });
});

describe("a play's film", () => {
  it("is its item, else the film of the title its entry names when Jellyfin gave the item a new id, the longest that fits; else none", () => {
    const moved = { ...play(LOOK_UP, day, "20:00"), ItemId: "dddd0000dddd0000dddd0000dddd0001" };
    const movedUp = { ...play(UP, day, "22:00"), ItemId: "dddd0000dddd0000dddd0000dddd0002" };
    const gone = { ...play(madeUpFilm("cccc", "A film since removed", 2001, 100), day, "23:00") };
    const episode = play(EPISODE, day, "19:00");
    const kept = play(HARBOUR, day, "18:00");
    const { filmOf, unknown } = filmsOf([moved, movedUp, gone, episode, kept], [HARBOUR, EPISODE], [HARBOUR, UP, LOOK_UP]);
    expect(filmOf(moved)?.title).toBe("Look up");
    expect(filmOf(movedUp)?.title).toBe("Up");
    expect(filmOf(gone)).toBeNull();
    expect(filmOf(episode)).toBeNull();
    expect(filmOf(kept)).toEqual(film(HARBOUR));
    expect(unknown).toBe(1);
  });
});

describe("one viewing of Jellyfin's and another's copy", () => {
  it("is the same film on the same day, or a day apart between Jellyfin's and another source's; never two days, nor a day between two others, nor two plays of Jellyfin's (viewingCopies.test.ts has the cases of several copies)", () => {
    const copy = (origin: string, on: string) => ({ origin, day: on, tmdb: "900001", title: "Quiet harbour", year: 2023 });
    expect(sameViewing(copy("jellyfin", next), copy("letterboxd", day))).toBe(true);
    expect(sameViewing(copy("media", next), copy("jellyfin", day))).toBe(true);
    expect(sameViewing(copy("jellyfin", addDays(day, 2)), copy("letterboxd", day))).toBe(false);
    expect(sameViewing(copy("media", next), copy("letterboxd", day))).toBe(false);
    expect(sameViewing(copy("jellyfin", next), copy("jellyfin", day))).toBe(false);
    expect(sameViewing(copy("jellyfin", day), copy("jellyfin", day))).toBe(false);
  });
});

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-jellyfin-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the import into the diary", () => {
  it("gives a film he logged Jellyfin's time unless he stated one, joins Letterboxd's copy, and keeps a film he never logged as a viewing of its own; one taken out stays out", async () => {
    const dataDir = join(root, "archive");
    const harbour = play(HARBOUR, day, "20:58");
    const lantern = play(LANTERN, day, "18:00");
    const up = play(UP, next, "21:10");
    // Watched to the end with the client closed: no stop logged, only when Jellyfin last saw it played.
    const lookUp = play(LOOK_UP, addDays(day, 2), "20:00");
    const fake = await fakeJellyfin({
      key: KEY,
      page: 3,
      items: [HARBOUR, LANTERN, UP, LOOK_UP],
      entries: [harbour, stop(HARBOUR, day, "22:40"), lantern, stop(LANTERN, day, "20:00"), up, stop(UP, next, "22:45"), play(UP, next, "21:00", OTHER), lookUp],
      played: [{ item: LOOK_UP, lastPlayed: new Date(wallClock(addDays(day, 2), "21:40")).toISOString() }],
    });
    const life = await testingLifeArchive(dataDir, mediaModule);
    const before = process.env.JELLYFIN_API_KEY;
    process.env.JELLYFIN_API_KEY = KEY;
    try {
      const db = life.module.db!;
      const diary = new Diary(db);
      const own = { filmId: null, rating: null, rewatch: false, liked: false, note: "", loggedBy: "test", why: null, now: NOW };
      // Quiet harbour logged with no time; The lantern keeper at the time he stated.
      const logged = [
        diary.addWatch({ ...own, title: "Quiet harbour", year: 2023, tmdb: "900001", day }),
        diary.addWatch({ ...own, title: "The lantern keeper", year: 2019, tmdb: "900002", day, time: "19:30", timeBasis: "user_stated" }),
      ];
      life.module.context.calendar.push(logged.map((watch) => watchRow(watch, readingCatalogue(db))));
      // Letterboxd's copy of Quiet harbour.
      const letterboxd = diary.copyWatch("letterboxd", { kind: "film-watch", id: "letterboxd-watch-1", title: "Quiet harbour", year: 2023, tmdb: "900001", day, rewatch: false }, null, null, NOW);
      // Letterboxd's copy of Up, on the evening before Jellyfin's date for it: he logged the day he began it.
      const upCopy = diary.copyWatch("letterboxd", { kind: "film-watch", id: "letterboxd-watch-2", title: "Up", year: 2011, day, rewatch: false }, null, null, NOW);
      life.module.context.calendar.push([letterboxd.watch, upCopy.watch].map((watch) => watchRow(watch, readingCatalogue(db))));

      await mkdir(join(dataDir, "connectors"), { recursive: true });
      await writeFile(join(dataDir, "connectors", "jellyfin.json"), JSON.stringify({ enabled: true, source: fake.url, user: "Riley" }));
      const first = await life.archive.importHistory("jellyfin", undefined);
      expect(first.counts.events).toEqual({ film_watch: { added: 4, updated: 0, unchanged: 0 } });
      expect(first.counts.tallies).toEqual({ [TALLIES.others]: 1 });
      expect(first.said).toEqual([
        "Jellyfin: 4 viewings new or changed: 3 of a film already logged (your diary or Letterboxd), 1 new viewing.",
        "Their times: 3 shown at the time Jellyfin played them; 1 keeps the time you gave.",
      ]);
      expect(fake.asked.every((asked) => asked.authorized)).toBe(true);
      expect(JSON.stringify(fake.asked)).not.toContain(KEY);

      const rows = FILMS_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).rows;
      expect(rows.map((row) => [row.cells.film, row.cells.when, row.cells.timed, row.cells.kept])).toEqual([
        // The time he stated stands.
        ["The lantern keeper", wallClock(day, "19:30"), 1, "Your diary, Jellyfin"],
        // His entry had no time: Jellyfin's is the viewing's, and Letterboxd's copy is the same viewing.
        ["Quiet harbour", wallClock(day, "20:58"), 1, "Your diary, Jellyfin, Letterboxd"],
        // Logged on Letterboxd for the day before Jellyfin's date: one viewing, at Jellyfin's time.
        ["Up", wallClock(next, "21:10"), 1, "Jellyfin, Letterboxd"],
        // A film he never logged: Jellyfin's viewing alone.
        ["Look up", wallClock(addDays(day, 2), "20:00"), 1, "Jellyfin"],
      ]);

      // The tools answer a viewing at the same time: Jellyfin's, saying so, or the one he stated.
      const [harbourEntry, lanternEntry] = logged;
      expect(watchFacts(harbourEntry, timedCopy([harbourEntry, ...diary.copiesOf(harbourEntry)]))).toMatchObject({ day, time: "20:58", timeFrom: "jellyfin" });
      // Letterboxd's copy of Up is on the day before Jellyfin's: the tools answer Jellyfin's day with its time, as the Films table does.
      expect(watchFacts(upCopy.watch, timedCopy([upCopy.watch, ...diary.copiesOf(upCopy.watch)]))).toMatchObject({ day: next, time: "21:10", timeFrom: "jellyfin" });
      expect(watchFacts(lanternEntry, timedCopy([lanternEntry, ...diary.copiesOf(lanternEntry)]))).toMatchObject({ time: "19:30", timeBasis: "user_stated" });

      const again = await life.archive.importHistory("jellyfin", undefined);
      expect(again.counts.events).toEqual({ film_watch: { added: 0, updated: 0, unchanged: 4 } });
      expect(again.said).toEqual(["Jellyfin: no viewing new or changed."]);
      expect(life.archive.calendar.drift()).toEqual([]);

      // Asked for in December 2026: a wrong viewing of Jellyfin's can be taken out, and stays out though Jellyfin gives
      // it at every read. Letterboxd's copy is not to be taken out here.
      const take = (watch: Watch) => removeEntry(db, "film", watch.id, NOW, (key) => life.module.context.calendar.forget([key]));
      expect(take(upCopy.watch)).toBeNull();
      expect(take(diary.watchByKey("jellyfin", `jellyfin/${lookUp.Id}`)!)).toMatchObject({ title: "Look up" });
      const afterRemoval = await life.archive.importHistory("jellyfin", undefined);
      expect(afterRemoval.counts.events).toEqual({ film_watch: { added: 0, updated: 0, unchanged: 4 } });
      const shown = FILMS_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).rows;
      expect(shown.map((row) => row.cells.film)).toEqual(["The lantern keeper", "Quiet harbour", "Up"]);
      expect(life.archive.calendar.drift()).toEqual([]);

      // A key Jellyfin refuses fails the import, saying what to do, never the key.
      fake.state.key = "another-made-up-key";
      await expect(life.archive.importHistory("jellyfin", undefined)).rejects.toThrow(/Jellyfin refused the archive's API key \(401\)/);
    } finally {
      if (before === undefined) delete process.env.JELLYFIN_API_KEY;
      else process.env.JELLYFIN_API_KEY = before;
      life.close();
      await fake.close();
    }
  });
});

describe("the jellyfin connector, live", () => {
  const until = (done: () => boolean) =>
    Effect.promise(async () => {
      for (let i = 0; i < 400 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    });

  it.effect("waits for a key, saying so once and asking Jellyfin nothing; then writes its copies, then only a checkpoint; a refused key is said once and not offered again", () =>
    Effect.gen(function* () {
      const harbour = play(HARBOUR, day, "20:58");
      const fake = yield* Effect.promise(() => fakeJellyfin({ key: KEY, items: [HARBOUR], entries: [harbour, stop(HARBOUR, day, "22:40")] }));
      let key: string | undefined;
      const written: ConnectorEvent<FilmWatchEvent>[] = [];
      const fiber = yield* jellyfinConnector(() => key).sync!({
        sources: [fake.url], config: { user: "Riley" }, mediaDir: join(root, "live"), cursor: null, onCommand: () => {},
        emit: async (event) => void written.push(event),
      }).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(() => written.length > 0);
      yield* TestClock.adjust(KEY_LOOK_EVERY_MS * 3);
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(written).toEqual([{ kind: "state", state: "logged-out", detail: "no Jellyfin API key yet: make one in Jellyfin's Dashboard > API Keys and put it in .env.local as JELLYFIN_API_KEY" }]);
      expect(fake.asked).toEqual([]);

      key = KEY;
      written.length = 0;
      yield* TestClock.adjust(KEY_LOOK_EVERY_MS);
      yield* until(() => written.some((e) => e.kind === "state"));
      const copy = { kind: "film-watch", id: `jellyfin/${harbour.Id}`, title: "Quiet harbour", year: 2023, tmdb: "900001", day, time: "20:58", rewatch: false };
      expect(written.filter((e) => e.kind !== "state")).toEqual([copy, { kind: "checkpoint", cursor: changesSince([copy as FilmWatchEvent], null).cursor }]);
      expect(written.at(-1)).toMatchObject({ kind: "state", state: "connected", detail: expect.stringMatching(/^last read \d{4}-\d\d-\d\d \d\d:\d\d, 1 viewing of films$/) });

      written.length = 0;
      yield* TestClock.adjust(POLL_EVERY_HOURS * 3_600_000);
      yield* until(() => written.some((e) => e.kind === "checkpoint"));
      expect(written.filter((e) => e.kind !== "state")).toEqual([{ kind: "checkpoint", cursor: changesSince([copy as FilmWatchEvent], null).cursor }]);

      fake.state.key = "another-made-up-key";
      written.length = 0;
      yield* TestClock.adjust(POLL_EVERY_HOURS * 3_600_000);
      yield* until(() => written.some((e) => e.kind === "state"));
      expect(written).toEqual([{ kind: "state", state: "logged-out", detail: expect.stringMatching(/^Jellyfin refused the archive's API key \(401\)/) }]);
      const asked = fake.asked.length;
      yield* TestClock.adjust(KEY_LOOK_EVERY_MS * 5);
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(fake.asked).toHaveLength(asked);
      yield* Fiber.interrupt(fiber);
      yield* Effect.promise(() => fake.close());
    }));

  it.effect("keeps a stand-in stop in its cursor: a film played again leaves its earlier viewing and the next is a rewatch; a cursor from before holds no stop", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      expect(standInsOf({ viewings: {} })).toEqual([]);
      expect(standInsOf(null)).toEqual([]);
      expect(standInsOf({ viewings: {}, standIns: [{ start: 3, at: 4 }, { start: "x" }, null] })).toEqual([{ start: 3, at: 4 }]);
      const begun = play(UP, day, "20:50");
      const entries = [begun, play(LANTERN, addDays(day, 3), "20:00"), stop(LANTERN, addDays(day, 3), "20:01")];
      // The client was closed: no stop, only when Jellyfin last saw the film played.
      const played = [{ item: UP, lastPlayed: new Date(wallClock(day, "22:30")).toISOString() }];
      const fake = yield* Effect.promise(() => fakeJellyfin({ key: KEY, items: [UP, LANTERN], entries, played }));
      const written: ConnectorEvent<FilmWatchEvent>[] = [];
      const fiber = yield* jellyfinConnector(() => KEY).sync!({
        // A cursor from before stops were kept.
        sources: [fake.url], config: { user: "Riley" }, mediaDir: join(root, "stops"), cursor: { viewings: {} }, onCommand: () => {},
        emit: async (event) => void written.push(event),
      }).pipe(Effect.forkChild({ startImmediately: true }));
      /** Once a pass has written its checkpoint: the copies it wrote, as their id and whether a rewatch. */
      const pass = () =>
        until(() => written.some((e) => e.kind === "checkpoint")).pipe(
          Effect.map(() => written.filter((e): e is FilmWatchEvent => e.kind === "film-watch").map((e) => [e.id, e.rewatch])),
        );
      expect(yield* pass()).toEqual([[`jellyfin/${begun.Id}`, false]]);
      expect(written.find((e) => e.kind === "checkpoint")).toMatchObject({ cursor: { standIns: [{ start: begun.Id, at: wallClock(day, "22:30") }] } });
      // Played again: Jellyfin's last played time moves on.
      const again = play(UP, addDays(day, 10), "20:00");
      fake.state.entries = [...entries, again, stop(UP, addDays(day, 10), "21:40")];
      played[0] = { item: UP, lastPlayed: new Date(wallClock(addDays(day, 10), "21:40")).toISOString() };
      written.length = 0;
      yield* TestClock.adjust(POLL_EVERY_HOURS * 3_600_000);
      expect(yield* pass()).toEqual([[`jellyfin/${again.Id}`, true]]);
      expect(Object.keys((written.find((e) => e.kind === "checkpoint") as { cursor: { viewings: object } }).cursor.viewings)).toEqual([`jellyfin/${begun.Id}`, `jellyfin/${again.Id}`]);
      yield* Fiber.interrupt(fiber);
      yield* Effect.promise(() => fake.close());
    }));

  it.effect("says it is not set up without a server or a user, and asks nothing", () =>
    Effect.gen(function* () {
      const written: ConnectorEvent<FilmWatchEvent>[] = [];
      const fiber = yield* jellyfinConnector(() => KEY).sync!({
        sources: [], config: {}, mediaDir: join(root, "none"), cursor: null, onCommand: () => {},
        emit: async (event) => void written.push(event),
      }).pipe(Effect.forkChild({ startImmediately: true }));
      yield* until(() => written.length > 0);
      expect(written).toEqual([{ kind: "state", state: "logged-out", detail: "no Jellyfin server or user yet: npm run module -- media jellyfin <server> <user>" }]);
      yield* Fiber.interrupt(fiber);
    }));
});
