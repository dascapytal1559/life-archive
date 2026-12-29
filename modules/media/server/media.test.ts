// The media module end to end, on a folder of the test's own and a made-up web (../testing/web.ts): an agent logs a
// film and an audiobook at the MCP door (looked up, on the calendar at once, the note in neither the answer nor the
// calendar); the Films table shows the viewing with its poster, pending for Letterboxd until Letterboxd's export,
// imported through the core's host, brings its copy back, when one row says both keep it; a film only Letterboxd has
// is a row of its own; the import file holds only what is pending; the route serves the poster, the import file and a
// note (kept in the trail); media_remove takes an entry out of the diary and the calendar; and the calendar is what a
// rebuild makes from the diary.

import { execFile } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, dayKey } from "life-archive/sdk/server.ts";
import { Context, MCP_PATH, NO_FILTERS, serve, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import mediaModule from "../module.ts";
import { madeUpWeb } from "../testing/web.ts";
import { PENDING_URL } from "../wire.ts";
import { mediaAgents } from "./agents.ts";
import { mediaRows } from "./calendar.ts";
import { mediaRoute } from "./http.ts";
import { BOOKS_TAB, FILMS_TAB } from "./tabs.ts";

const run = promisify(execFile);
const CLI = fileURLToPath(new URL("../cli.ts", import.meta.url));

let root: string;
let life: TestingLifeArchive;
let door: Server;
let page: Server;
let url: string;
let pageUrl: string;
let writerKey: string;
let factsKey: string;

const NOW = Date.parse("2026-11-20T01:00:00Z");
const today = dayKey(NOW);
const watched = addDays(today, -3);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  root = await mkdtemp(join(tmpdir(), "life-archive-media-"));
  const web = madeUpWeb();
  // The module as the server loads it, its lookups asking the made-up web.
  life = await testingLifeArchive(root, { ...mediaModule, agents: (context) => mediaAgents(context, { web, folder: context.folder, tmdb: null, now: () => NOW }) });
  const testing = testingDoor(life);
  factsKey = testing.keys.add("tester", [], NOW);
  writerKey = testing.keys.add("journal-agent", ["write:media"], NOW);
  door = createServer((req, res) => void testing.handler(req, res));
  door.listen(0, "127.0.0.1");
  await once(door, "listening");
  url = `http://127.0.0.1:${(door.address() as AddressInfo).port}${MCP_PATH}`;
  page = createServer(serve(Context.empty(), mediaRoute(life.module.db!, root, life.archive.contentLog, life.module.context.calendar, { web, folder: root, tmdb: null, now: () => NOW })));
  page.listen(0, "127.0.0.1");
  await once(page, "listening");
  pageUrl = `http://127.0.0.1:${(page.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  door?.close();
  page?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

const rows = (tab: typeof FILMS_TAB) => tab.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).rows;

describe("the media module", () => {
  let filmEntry: number;

  it("offers its writes only to a key granted write:media", async () => {
    const facts = await connect(factsKey);
    const names = (await facts.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["media_lookup", "media_list"]));
    expect(names).not.toContain("media_log");
    await facts.close();
  });

  it("logs a film from an agent: looked up, on the calendar at once, pending for Letterboxd, the note kept but never answered", async () => {
    const client = await connect(writerKey);
    const logged = await call(client, "media_log", { kind: "film", title: "Quiet harbour", year: 2023, day: watched, rating: 4.5, liked: true, note: "A made-up note, private words.", why: "watched a film" });
    await client.close();
    expect(logged.isError).toBe(false);
    const answer = JSON.parse(logged.text);
    expect(answer.logged).toMatchObject({ kind: "film", title: "Quiet harbour", year: 2023, day: watched, rating: 4.5, liked: true, note: true });
    expect(answer.film).toMatchObject({ directors: ["Ida Quill"], ids: { tmdb: "900001", letterboxd: "quiet-harbour" }, letterboxdUrl: "https://letterboxd.com/film/quiet-harbour/", poster: true });
    expect(logged.text).not.toContain("private words");
    filmEntry = answer.logged.entry;

    const [row] = rows(FILMS_TAB);
    expect(row!.cells).toMatchObject({ film: "Quiet harbour", year: "2023", directors: "Ida Quill", rating: "★★★★½", kept: "Your diary" });
    expect(String(row!.cells.poster)).toMatch(/^\/life-archive\/api\/m\/media\/art\/[0-9a-f]{32}\.png$/);
    expect(JSON.stringify(mediaRows(life.module.db!))).not.toContain("private words");
  });

  it("refuses what it cannot place, and logs nothing", async () => {
    const client = await connect(writerKey);
    const later = await call(client, "media_log", { kind: "film", title: "Quiet harbour", day: addDays(today, 2) });
    const rating = await call(client, "media_log", { kind: "film", title: "Quiet harbour", rating: 4.2 });
    const mixed = await call(client, "media_log", { kind: "film", title: "Quiet harbour", format: "audio" });
    await client.close();
    expect([later.isError, rating.isError, mixed.isError]).toEqual([true, true, true]);
    expect(later.text).toMatch(/after today/);
    expect(rating.text).toMatch(/halves/);
    expect(rows(FILMS_TAB)).toHaveLength(1);
  });

  it("logs an audiobook as its edition, naming the others it chose among", async () => {
    const client = await connect(writerKey);
    const logged = JSON.parse((await call(client, "media_log", { kind: "book", title: "The long way to the lighthouse", format: "audio", day: watched, rating: 4 })).text);
    await client.close();
    expect(logged.logged).toMatchObject({ kind: "book", format: "audio", asin: "B0MADEUP01", finished: watched, authors: ["Selma Hand"] });
    expect(logged.edition).toMatchObject({ narrators: ["Dee Quiet"], lengthMinutes: 812 });
    expect(logged.otherEditions.map((e: { asin: string }) => e.asin)).toEqual(["B0MADEUP02"]);
    const [row] = rows(BOOKS_TAB);
    expect(row!.cells).toMatchObject({ book: "The long way to the lighthouse", authors: "Selma Hand", format: "Audiobook", narrators: "Dee Quiet", length: 812 * 60, rating: "★★★★" });
    expect(String(row!.cells.cover)).toMatch(/\/art\/[0-9a-f]{32}\.jpg$/);
  });

  it("writes the Letterboxd import file of what is pending, and its notes only when asked", async () => {
    const csv = await (await fetch(`${pageUrl}${PENDING_URL}`)).text();
    expect(csv).toBe(`Title,Year,tmdbID,imdbID,WatchedDate,Rating,Rewatch,Review\r\nQuiet harbour,2023,900001,tt9000001,${watched},4.5,false,\r\n`);
    const withNotes = await (await fetch(`${pageUrl}${PENDING_URL}?notes=1`)).text();
    expect(withNotes).toContain('"A made-up note, private words."');
    expect(life.archive.contentLog.list({ limit: 5 }).map((r) => r.what)).toContain("media-notes-export");
  });

  it("joins Letterboxd's copy from its export to the viewing, so it is no longer pending; a film only Letterboxd keeps is a row of its own", async () => {
    const exported = join(root, "platform-exports", "letterboxd", today);
    await mkdir(exported, { recursive: true });
    await writeFile(
      join(exported, "diary.csv"),
      [
        "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date",
        `${watched},Quiet harbour,2023,https://boxd.it/made01,4.5,,,${watched}`,
        `${addDays(today, -10)},"Salt and static, again",2025,https://boxd.it/made02,2,Yes,,${addDays(today, -10)}`,
        ",,,,,,,",
      ].join("\n"),
    );
    await writeFile(join(exported, "reviews.csv"), `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n${watched},Quiet harbour,2023,https://boxd.it/made01,4.5,,"Made-up words of a review.",,${watched}\n`);
    await mkdir(join(exported, "deleted"), { recursive: true });
    await writeFile(join(exported, "deleted", "diary.csv"), `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n${watched},Gone film,2001,https://boxd.it/made03,1,,,${watched}\n`);
    await mkdir(join(root, "connectors"), { recursive: true });
    await writeFile(join(root, "connectors", "letterboxd-export.json"), JSON.stringify({ enabled: true }));

    const first = await life.archive.importHistory("letterboxd-export", exported);
    expect(first.counts.events).toEqual({ film_watch: { added: 2, updated: 0, unchanged: 0 } });
    expect(first.counts.tallies).toEqual({ "letterboxd-rows-not-read": 1 });
    const again = await life.archive.importHistory("letterboxd-export", exported);
    expect(again.counts.events).toEqual({ film_watch: { added: 0, updated: 0, unchanged: 2 } });

    const films = rows(FILMS_TAB);
    expect(films.map((r) => [r.cells.film, r.cells.kept, r.cells.rewatch])).toEqual([
      ["Salt and static, again", "Letterboxd", "Rewatch"],
      ["Quiet harbour", "Your diary, Letterboxd", null],
    ]);
    // The copy keeps its review's length, never its words.
    expect(JSON.stringify(mediaRows(life.module.db!))).not.toContain("Made-up words");
    const pending = await (await fetch(`${pageUrl}${PENDING_URL}`)).text();
    expect(pending).toBe("Title,Year,tmdbID,imdbID,WatchedDate,Rating,Rewatch,Review\r\n");
  });

  it("lists each viewing and reading once, however many copies keep it", async () => {
    // A second Letterboxd copy of a viewing only Letterboxd has (as the feed's and the export's keys differ), and
    // Audible's copy of his audiobook.
    const again = join(root, "platform-exports", "letterboxd", addDays(today, -1));
    await mkdir(again, { recursive: true });
    await writeFile(join(again, "diary.csv"), `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n${addDays(today, -10)},"Salt and static, again",2025,https://boxd.it/made04,2,Yes,,${addDays(today, -10)}\n`);
    expect((await life.archive.importHistory("letterboxd-export", again)).counts.events).toEqual({ film_watch: { added: 1, updated: 0, unchanged: 0 } });
    const listened = join(root, "platform-exports", "audible", today);
    await mkdir(listened, { recursive: true });
    await writeFile(join(listened, "listening.csv"), `Start Date,Product Name,ASIN,Event Duration Milliseconds\n${watched}T08:00:00Z,The long way to the lighthouse,B0MADEUP01,1200000\n`);
    await writeFile(join(root, "connectors", "audible-export.json"), JSON.stringify({ enabled: true }));
    expect((await life.archive.importHistory("audible-export", listened)).counts.events).toEqual({ book_read: { added: 1, updated: 0, unchanged: 0 } });

    const client = await connect(factsKey);
    const listed = JSON.parse((await call(client, "media_list", { from: addDays(today, -20), to: today })).text);
    await client.close();
    expect(listed.entries.map((e: { title: string; keptIn: string[] }) => [e.title, e.keptIn])).toEqual([
      ["Quiet harbour", ["media", "letterboxd"]],
      ["The long way to the lighthouse", ["media", "audible"]],
      ["Salt and static, again", ["letterboxd"]],
    ]);
  });

  it("serves a poster, and a note only as its drawer asks, each read kept in the trail", async () => {
    const poster = String(rows(FILMS_TAB).find((r) => r.cells.film === "Quiet harbour")!.cells.poster);
    const picture = await fetch(`${pageUrl}${poster}`);
    expect(picture.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await picture.arrayBuffer()).slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
    expect((await fetch(`${pageUrl}/life-archive/api/m/media/art/..%2F..%2Fmedia.sqlite`)).status).toBe(404);
    const note = await (await fetch(`${pageUrl}/life-archive/api/m/media/notes/film/${filmEntry}`)).json();
    expect(note).toMatchObject({ title: "Quiet harbour", text: "A made-up note, private words." });
    expect(life.archive.contentLog.list({ limit: 5 }).map((r) => r.what)).toContain("media-note");
    expect((await fetch(`${pageUrl}/life-archive/api/m/media/notes/film/${filmEntry}`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  });

  it("keeps the calendar as a rebuild from the diary would make it, and takes an entry out of both with media_remove", async () => {
    const calendarRows = () =>
      life.reads().calendar.prepare("SELECT origin, native_id, facts FROM event WHERE module = 'media' ORDER BY origin, native_id").all() as Array<{ origin: string; native_id: string; facts: string }>;
    const fromDiary = mediaRows(life.module.db!).map((r) => [r.origin, r.nativeId]).sort();
    expect(calendarRows().map((r) => [r.origin, r.native_id]).sort()).toEqual(fromDiary);
    const client = await connect(writerKey);
    const removed = await call(client, "media_remove", { kind: "film", entry: filmEntry });
    const copy = await call(client, "media_remove", { kind: "film", entry: 9999 });
    await client.close();
    expect(removed.isError).toBe(false);
    expect(copy.isError).toBe(true);
    expect(calendarRows().some((r) => r.native_id === `watch/${filmEntry}`)).toBe(false);
    expect(rows(FILMS_TAB).find((r) => r.cells.film === "Quiet harbour")!.cells.kept).toBe("Letterboxd");
  });
});

describe("npm run module -- media (cli.ts, run as a process)", () => {
  /** The command's real entry point, on this test's folder, asking this test's server. */
  const media = async (args: string[], data = root, env: Record<string, string> = {}) => {
    try {
      const { stdout, stderr } = await run(process.execPath, ["--no-warnings", CLI, ...args], { env: { ...process.env, LIFE_ARCHIVE_DATA: data, LIFE_ARCHIVE_URL: pageUrl, ...env } });
      return { code: 0, out: stdout, err: stderr };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, out: failed.stdout, err: failed.stderr };
    }
  };

  it("looks a film up through the archive's server", async () => {
    const found = await media(["film", "Quiet harbour", "--year", "2023"]);
    expect(found.code).toBe(0);
    expect(JSON.parse(found.out).film).toMatchObject({ title: "Quiet harbour", year: 2023, directors: ["Ida Quill"], ids: { tmdb: "900001" } });
  });

  it("logs an audiobook by its edition, on the calendar at once, and takes it out again", async () => {
    const logged = await media(["read", "The long way to the lighthouse", "--asin", "B0MADEUP02", "--date", watched, "--rating", "3.5"]);
    expect(logged.err).toBe("");
    expect(logged.out).toMatch(/^Logged book (\d+): The long way to the lighthouse by Selma Hand \(audio\), finished /);
    expect(logged.out).toContain("Edition B0MADEUP02: narrated by Kim Near, 790 minutes, unabridged.");
    const entry = /^Logged book (\d+)/.exec(logged.out)![1]!;
    expect(rows(BOOKS_TAB).map((r) => r.cells.narrators)).toContain("Kim Near");
    expect((await media(["status"])).out).toMatch(/Readings: 2 of yours/);
    const removed = await media(["remove", "book", entry]);
    expect(removed.out).toBe(`Removed book ${entry}: The long way to the lighthouse.\n`);
    expect(rows(BOOKS_TAB).map((r) => r.cells.narrators)).not.toContain("Kim Near");
  });

  it("writes pending with his notes through the archive's server, which keeps the read in the trail", async () => {
    const logged = await media(["watch", "Quiet harbour", "--year", "2023", "--date", addDays(today, -1), "--note", "More made-up words, for the import file."]);
    expect(logged.err).toBe("");
    const entry = /^Logged film (\d+)/.exec(logged.out)![1]!;
    const cliReads = () => life.archive.contentLog.list({ limit: 50 }).filter((r) => r.surface === "cli");
    const out = join(root, "pending-with-notes.csv");

    const plain = await media(["pending", "--out", out]);
    expect(plain.out).toMatch(/^1 viewing Letterboxd has no copy of yet/);
    expect(await readFile(out, "utf8")).not.toContain("More made-up words");
    expect(cliReads()).toEqual([]);

    const written = await media(["pending", "--out", out, "--with-notes"], root, { LIFE_ARCHIVE_READER: "made-up-agent" });
    expect(written.err).toBe("");
    expect(written.out).toMatch(/^1 viewing Letterboxd has no copy of yet, written to .*It holds your notes as reviews/s);
    expect(await readFile(out, "utf8")).toContain('"More made-up words, for the import file."');
    expect(cliReads()).toEqual([expect.objectContaining({ reader: "made-up-agent", what: "media-notes-export", scope: { pending: true } })]);

    expect((await media(["remove", "film", entry])).code).toBe(0);
  });

  it("says the archive's server is needed for pending with his notes, and writes nothing without it", async () => {
    const out = join(root, "pending-unwritten.csv");
    const down = await media(["pending", "--out", out, "--with-notes"], root, { LIFE_ARCHIVE_URL: "http://127.0.0.1:9" });
    expect(down.code).toBe(1);
    expect(down.err).toMatch(/^Nothing done: the archive's server is not answering at http:\/\/127\.0\.0\.1:9/);
    expect(existsSync(out)).toBe(false);
  });

  it("says what was asked wrong, and never writes into an archive its folder does not name", async () => {
    const wrong = await media(["watch", "Quiet harbour", "--rating", "4.2"]);
    expect(wrong.code).toBe(1);
    expect(wrong.err).toMatch(/^Nothing done: a rating is 0.5 to 5 in halves/);
    const elsewhere = await media(["watch", "Quiet harbour"], join(root, "another-archive"));
    expect(elsewhere.code).toBe(1);
    expect(elsewhere.err).toMatch(/the archive is not available: this archive's server keeps the archive at /);
    const notesElsewhere = await media(["pending", "--with-notes"], join(root, "another-archive"));
    expect(notesElsewhere.code).toBe(1);
    expect(notesElsewhere.err).toMatch(/the archive is not available: this archive's server keeps the archive at /);
  });
});
