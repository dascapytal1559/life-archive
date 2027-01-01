// The media module's made-up films and books, for the tests and `npm run testing-data`: a few films watched over the
// last weeks (one a rewatch, one with Letterboxd's copy beside it, one only Letterboxd keeps, one still pending; two
// with Jellyfin's play beside them, one at Jellyfin's time and one at the time he stated, and one Jellyfin alone), a
// print book finished, an audiobook with its edition and one being read (Audiobookshelf's copy of the audiobook with its
// sittings, and one it alone keeps, with the server's shelf), each with a made-up poster or cover drawn
// here as a small PNG. Every title, name and id is made up; none is anyone's.

import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { deflateSync, crc32 } from "node:zlib";
import { addDays, dayKey, wallClock } from "life-archive/sdk/server.ts";
import { artFolder } from "../server/art.ts";
import { Diary } from "../server/diary.ts";
import { keepShelf } from "../server/shelf.ts";

/** A PNG of `width` by `height`, a gradient from `top` to `bottom` with a band of `band` a third of the way down. */
export function posterPng(width: number, height: number, top: [number, number, number], bottom: [number, number, number], band: [number, number, number]): Uint8Array {
  const rows: number[] = [];
  for (let y = 0; y < height; y++) {
    rows.push(0);
    const t = y / (height - 1);
    const inBand = y > height * 0.3 && y < height * 0.38;
    for (let x = 0; x < width; x++) {
      const colour = inBand && x > width * 0.15 && x < width * 0.85 ? band : top.map((c, i) => Math.round(c + (bottom[i]! - c) * t));
      rows.push(...colour);
    }
  }
  const chunk = (type: string, data: Uint8Array) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", new Uint8Array())]);
}

/** Keeps a made-up picture in the testing folder's art folder; its name. */
async function keep(folder: string, png: Uint8Array): Promise<string> {
  const name = `${createHash("sha256").update(png).digest("hex").slice(0, 32)}.png`;
  await mkdir(artFolder(folder), { recursive: true });
  await writeFile(join(artFolder(folder), name), png);
  return name;
}

const FILMS = [
  { title: "Quiet harbour", year: 2023, directors: ["Ida Quill"], runtime: 104, tmdb: "900001", slug: "quiet-harbour", colours: [[28, 52, 92], [210, 140, 90], [244, 220, 170]] },
  { title: "The lantern keeper", year: 2019, directors: ["Nora Kettle"], runtime: 121, tmdb: "900002", slug: "the-lantern-keeper", colours: [[20, 20, 30], [120, 40, 50], [250, 190, 80]] },
  { title: "Salt and static", year: 2025, directors: ["Hal Ink", "Opal Grey"], runtime: 96, tmdb: "900003", slug: "salt-and-static", colours: [[60, 110, 120], [230, 230, 220], [30, 40, 60]] },
  { title: "Paper moons over the bay", year: 2008, directors: ["Walt Roe"], runtime: 88, tmdb: "900004", slug: "paper-moons-over-the-bay", colours: [[90, 70, 140], [20, 20, 50], [240, 240, 255]] },
] as const;

/** Writes the made-up catalogue and diary into the module's database `db` and its pictures into `folder`, relative to `now`. */
export async function writeMadeUpMedia(db: DatabaseSync, folder: string, now = Date.now()): Promise<void> {
  const today = dayKey(now);
  const filmIds: number[] = [];
  for (const film of FILMS) {
    const [top, bottom, band] = film.colours.map((c) => [...c] as [number, number, number]);
    const poster = await keep(folder, posterPng(40, 60, top!, bottom!, band!));
    const { lastInsertRowid } = db
      .prepare("INSERT INTO film (title, year, directors, runtime_minutes, tmdb, letterboxd, poster_file, source, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'wikidata', ?)")
      .run(film.title, film.year, JSON.stringify(film.directors), film.runtime, film.tmdb, film.slug, poster, now);
    filmIds.push(Number(lastInsertRowid));
  }
  const diary = new Diary(db);
  const own = { liked: false, note: "", loggedBy: "testing-data", why: null, now };
  const film = (i: number) => ({ filmId: filmIds[i]!, title: FILMS[i]!.title, year: FILMS[i]!.year, tmdb: FILMS[i]!.tmdb });
  diary.addWatch({ ...own, ...film(0), day: addDays(today, -20), rating: 4.5, rewatch: false, liked: true, note: "A made-up note on a made-up film." });
  // One with the time he said, one at when he told it (time told: he said none), the rest on their days with no time.
  diary.addWatch({ ...own, ...film(1), day: addDays(today, -9), rating: 3, rewatch: false, time: "20:30", timeBasis: "user_stated" });
  // A time told is when he told it: its told-at is that same instant.
  diary.addWatch({ ...own, ...film(0), day: addDays(today, -2), rating: 5, rewatch: true, time: "22:47", timeBasis: "message_received", now: wallClock(addDays(today, -2), "22:47") });
  // Letterboxd's copy of the first viewing, and one viewing only Letterboxd keeps (logged there alone).
  diary.copyWatch("letterboxd", { kind: "film-watch", id: "letterboxd-review-1001", title: FILMS[0].title, year: FILMS[0].year, tmdb: FILMS[0].tmdb, day: addDays(today, -20), rating: 4.5, rewatch: false, liked: true }, filmIds[0]!, null, now);
  diary.copyWatch("letterboxd", { kind: "film-watch", id: "letterboxd-watch-1002", title: FILMS[2].title, year: FILMS[2].year, tmdb: FILMS[2].tmdb, day: addDays(today, -14), rating: 2.5, rewatch: false }, filmIds[2]!, null, now);
  diary.addWatch({ ...own, ...film(3), day: addDays(today, -30), rating: null, rewatch: false });
  // Jellyfin's plays: of the first viewing, which takes its time; of the one at the time he stated, which keeps his; and
  // one no diary has.
  const played = (i: number, id: string, day: string, time: string) =>
    diary.copyWatch("jellyfin", { kind: "film-watch", id, title: FILMS[i]!.title, year: FILMS[i]!.year, tmdb: FILMS[i]!.tmdb, day, time, rewatch: false }, filmIds[i]!, null, now);
  played(0, "jellyfin/9001", addDays(today, -20), "20:05");
  played(1, "jellyfin/9002", addDays(today, -9), "20:41");
  played(3, "jellyfin/9003", addDays(today, -6), "21:15");

  const cover = (colours: [number, number, number][]) => keep(folder, posterPng(40, 60, colours[0]!, colours[1]!, colours[2]!));
  const print = db
    .prepare("INSERT INTO book (title, authors, year, pages, open_library, cover_file, source, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, 'openlibrary', ?)")
    .run("A field guide to small weathers", JSON.stringify(["Ruth Fixture"]), 2017, 288, "/works/OL900001W", await cover([[200, 210, 190], [90, 120, 80], [40, 50, 30]]), now);
  const listened = db
    .prepare("INSERT INTO book (title, authors, year, pages, open_library, cover_file, source, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, 'openlibrary', ?)")
    .run("The long way to the lighthouse", JSON.stringify(["Selma Hand"]), 2021, 412, "/works/OL900002W", await cover([[15, 30, 60], [60, 140, 190], [250, 240, 200]]), now);
  db.prepare("INSERT INTO audiobook (asin, book_id, title, authors, narrators, length_minutes, version, publisher, language, released, cover_file, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "B0MADEUP01", Number(listened.lastInsertRowid), "The long way to the lighthouse", JSON.stringify(["Selma Hand"]), JSON.stringify(["Dee Quiet"]), 812, "unabridged", "Audiohouse", "english", "2021-04-02",
    await cover([[10, 25, 55], [80, 160, 200], [250, 230, 160]]), now,
  );
  const book = { rating: null, note: "", loggedBy: "testing-data", why: null, now };
  diary.addRead({ ...book, bookId: Number(print.lastInsertRowid), asin: null, title: "A field guide to small weathers", authors: ["Ruth Fixture"], format: "print", started: addDays(today, -40), finished: addDays(today, -18), rating: 4 });
  diary.addRead({ ...book, bookId: Number(listened.lastInsertRowid), asin: "B0MADEUP01", title: "The long way to the lighthouse", authors: ["Selma Hand"], format: "audio", started: addDays(today, -12), finished: addDays(today, -3), rating: 4.5 });
  diary.addRead({ ...book, bookId: null, asin: null, title: "Notes from a quiet street", authors: ["Lew Moxie"], format: "ebook", started: addDays(today, -4), finished: null });

  // Audiobookshelf's: the same audiobook, finished at a time and listened to over its days; one begun, which no diary has.
  const LIGHTHOUSE = { id: "made-up-item-1", title: "The long way to the lighthouse", authors: ["Selma Hand"], asin: "B0MADEUP01", minutes: 812 };
  const COMPASS = { id: "made-up-item-2", title: "The compass in the kitchen drawer", authors: ["Opal Grey"], asin: "B0MADEUP03", minutes: 405 };
  keepShelf(db, [LIGHTHOUSE, COMPASS]);
  db.prepare("INSERT INTO audiobook (asin, title, authors, narrators, length_minutes, version, publisher, language, released, cover_file, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    COMPASS.asin, COMPASS.title, JSON.stringify(COMPASS.authors), JSON.stringify(["Kim Near"]), COMPASS.minutes, "unabridged", "Audiohouse", "english", "2024-08-13",
    await cover([[120, 60, 40], [230, 180, 120], [60, 30, 30]]), now,
  );
  // Each sitting's days ago, time and minutes.
  const heard = (of: typeof LIGHTHOUSE, sittings: ReadonlyArray<readonly [number, string, number]>, done: { finished: string; time: string } | null) => {
    diary.copyRead("audiobookshelf", {
      kind: "book-read", id: of.id, title: of.title, authors: of.authors, format: "audio", asin: of.asin, started: addDays(today, -sittings[0]![0]),
      ...(done ?? { time: sittings[0]![1] }), listenedMinutes: sittings.reduce((sum, [, , minutes]) => sum + minutes, 0),
    }, null, null, now);
    sittings.forEach(([ago, time, minutes], i) => diary.copySitting("audiobookshelf", { kind: "book-sitting", id: `${of.id}-${i}`, book: of.id, title: of.title, day: addDays(today, -ago), time, minutes }, null, now));
  };
  heard(LIGHTHOUSE, [[12, "07:40", 48], [10, "18:05", 95], [9, "07:35", 52], [7, "14:10", 160], [5, "18:20", 74], [4, "10:00", 180], [3, "16:30", 203]], { finished: addDays(today, -3), time: "19:53" });
  heard(COMPASS, [[2, "07:42", 41], [1, "18:10", 66]], null);
}
