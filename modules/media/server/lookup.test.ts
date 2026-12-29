// The lookups, over a made-up web (../testing/web.ts) alone: a film found keyless through Wikidata and Wikipedia, the
// year picking one of two of a title, its poster kept in the archive's folder; TMDB first when a token or a key is set
// (the token as a Bearer header, never in the query), Wikidata its fallback and its Letterboxd id; a title asked twice
// asked of the web once; a failed lookup said and never kept; a book and its audiobook editions (a podcast left out).

import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openModuleDatabase } from "life-archive/sdk/testing.ts";
import { madeUpWeb } from "../testing/web.ts";
import { artFolder } from "./art.ts";
import { Catalogue } from "./catalogue.ts";
import { MEDIA_DATABASE } from "./db.ts";
import { tmdbAccess } from "./lookup/films.ts";

let root: string;
let db: DatabaseSync;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-media-lookup-"));
  db = openModuleDatabase(join(root, "media.sqlite"), MEDIA_DATABASE).db;
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

const NOW = Date.parse("2026-11-14T00:00:00Z");

describe("a film", () => {
  it("is found with no key through Wikidata and Wikipedia, the year asked picking it, its poster kept here", async () => {
    const web = madeUpWeb();
    const catalogue = new Catalogue(db, { web, folder: root, tmdb: null, now: () => NOW });
    const { found, failed } = await catalogue.findFilm("Quiet harbour", 2023);
    expect(failed).toBeNull();
    expect(found).toMatchObject({ title: "Quiet harbour", year: 2023, directors: ["Ida Quill"], runtimeMinutes: 104, tmdb: "900001", imdb: "tt9000001", wikidata: "Q900001", letterboxd: "quiet-harbour", source: "wikidata" });
    expect(found!.posterFile).toMatch(/^[0-9a-f]{32}\.png$/);
    expect(existsSync(join(artFolder(root), found!.posterFile!))).toBe(true);
    // Without the year, Wikidata's own order picks the other film of that title.
    const older = await new Catalogue(db, { web: madeUpWeb(), folder: root, tmdb: null, now: () => NOW }).findFilm("Quiet harbour", 1999);
    expect(older.found).toMatchObject({ year: 1999, tmdb: "900002", directors: [] });
  });

  it("is asked of the web once: again it is the catalogue's", async () => {
    const web = madeUpWeb();
    const catalogue = new Catalogue(db, { web, folder: root, tmdb: null, now: () => NOW });
    await catalogue.findFilm("Quiet harbour", 2023);
    const asked = web.asked.length;
    expect((await catalogue.findFilm("quiet  HARBOUR", null)).found?.tmdb).toBe("900001");
    expect(web.asked.length).toBe(asked);
    // A title no source knows is asked once too.
    expect((await catalogue.findFilm("Nothing of the sort", null)).found).toBeNull();
    const after = web.asked.length;
    expect((await catalogue.findFilm("Nothing of the sort", null)).found).toBeNull();
    expect(web.asked.length).toBe(after);
  });

  it("whose lookup failed is said, never kept, and asked again next time", async () => {
    const down = new Catalogue(db, { web: madeUpWeb({ down: ["www.wikidata.org"] }), folder: root, tmdb: null, now: () => NOW });
    const first = await down.findFilm("Quiet harbour", 2023);
    expect(first).toEqual({ found: null, failed: "www.wikidata.org answered HTTP 429" });
    const up = await new Catalogue(db, { web: madeUpWeb(), folder: root, tmdb: null, now: () => NOW }).findFilm("Quiet harbour", 2023);
    expect(up.found?.tmdb).toBe("900001");
  });

  it("is found through TMDB first with its read access token, sent as a Bearer header and never in the query", async () => {
    const web = madeUpWeb();
    const tmdb = tmdbAccess((name) => ({ TMDB_READ_ACCESS_TOKEN: "made-up-token", TMDB_API_KEY: "made-up-key" })[name]);
    const { found } = await new Catalogue(db, { web, folder: root, tmdb, now: () => NOW }).findFilm("Quiet harbour", 2023);
    expect(found).toMatchObject({ title: "Quiet harbour", directors: ["Ida Quill"], tmdb: "900001", imdb: "tt9000001", wikidata: "Q900001", letterboxd: "quiet-harbour", source: "tmdb" });
    const toTmdb = web.asked.filter((a) => a.url.host === "api.themoviedb.org");
    expect(toTmdb.length).toBe(2);
    for (const { url, headers } of toTmdb) {
      expect(headers.authorization).toBe("Bearer made-up-token");
      expect(url.searchParams.has("api_key")).toBe(false);
    }
  });

  it("is asked of TMDB with its API key in the query when there is no token", async () => {
    const web = madeUpWeb();
    const tmdb = tmdbAccess((name) => ({ TMDB_API_KEY: "made-up-key" })[name as "TMDB_API_KEY"]);
    await new Catalogue(db, { web, folder: root, tmdb, now: () => NOW }).findFilm("Quiet harbour", 2023);
    const search = web.asked.find((a) => a.url.pathname === "/3/search/movie")!;
    expect(search.url.searchParams.get("api_key")).toBe("made-up-key");
    expect(search.headers.authorization).toBeUndefined();
    expect(tmdbAccess(() => undefined)).toBeNull();
  });

  it("falls back to Wikidata when TMDB is down", async () => {
    const tmdb = { token: "made-up-token", key: null };
    const { found, failed } = await new Catalogue(db, { web: madeUpWeb({ down: ["api.themoviedb.org"] }), folder: root, tmdb, now: () => NOW }).findFilm("Quiet harbour", 2023);
    expect(failed).toBeNull();
    expect(found).toMatchObject({ tmdb: "900001", source: "wikidata" });
  });

  it("whose TMDB lookup failed is said, never kept as none, though Wikidata has none either", async () => {
    const tmdb = { token: "made-up-token", key: null };
    const down = await new Catalogue(db, { web: madeUpWeb({ down: ["api.themoviedb.org"] }), folder: root, tmdb, now: () => NOW }).findFilm("Nothing of the sort", null);
    expect(down.found).toBeNull();
    expect(down.failed).toMatch(/api\.themoviedb\.org/);
    const web = madeUpWeb();
    const up = await new Catalogue(db, { web, folder: root, tmdb, now: () => NOW }).findFilm("Nothing of the sort", null);
    expect(up).toEqual({ found: null, failed: null });
    expect(web.asked.some((a) => a.url.host === "api.themoviedb.org")).toBe(true);
  });
});

describe("a book", () => {
  it("is the work Open Library keeps, with its cover, and its audiobooks are Audible's editions of it, a podcast left out", async () => {
    const web = madeUpWeb();
    const catalogue = new Catalogue(db, { web, folder: root, tmdb: null, now: () => NOW });
    const book = (await catalogue.findBook("The long way to the lighthouse", null)).found!;
    expect(book).toMatchObject({ title: "The long way to the lighthouse", authors: ["Selma Hand"], year: 2021, pages: 412, openLibrary: "/works/OL900002W", isbn: "9780000000002" });
    expect(book.coverFile).toMatch(/^[0-9a-f]{32}\.jpg$/);
    const editions = (await catalogue.findAudiobooks(book.title, "Selma Hand", book.id)).found!;
    expect(editions.map((e) => [e.asin, e.narrators, e.lengthMinutes, e.bookId])).toEqual([
      ["B0MADEUP01", ["Dee Quiet"], 812, book.id],
      ["B0MADEUP02", ["Kim Near"], 790, book.id],
    ]);
    expect(editions[0]!.coverFile).toMatch(/\.jpg$/);
    // An edition by its ASIN is the catalogue's once kept.
    const asked = web.asked.length;
    expect((await catalogue.findAudiobook("B0MADEUP02", book.id)).found?.narrators).toEqual(["Kim Near"]);
    expect(web.asked.length).toBe(asked);
  });
});
