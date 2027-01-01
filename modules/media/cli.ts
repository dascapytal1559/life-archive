// The media module's command (README.md): `npm run module -- media <what>`.
//
//   film "<title>" [--year Y]                    looks a film up: year, directors, length, ids, its Letterboxd page
//   book "<title>" [--author A]                  looks a book up, and its audiobook editions on Audible
//   watch "<title>" [--year Y] [--date D] [--time HH:MM | --untimed] [--rating R] [--rewatch] [--liked] [--note "..."]
//                                                logs a viewing (today unless --date), looked up, on the calendar at once
//   read "<title>" [--author A] [--format print|ebook|audio] [--asin X] [--started D] [--date D] [--time HH:MM | --untimed] [--rating R] [--note "..."]
//                                                logs a reading: --date the day finished (today unless --started alone)
//                                                Either at --time, the time he said, else at now (time told) when the
//                                                day is today, else, or --untimed, on its day with no time
//                                                (start_here's "Times on anything you log"; server/entries.ts)
//   finish <n> [--date D] [--time HH:MM | --untimed]
//                                                marks his reading n finished (today unless --date), its time as
//                                                watch and read take one
//   remove film|book <n>                         takes his entry n out for good, or Jellyfin's copy n of a viewing (list's
//                                                numbers), which no later sync brings back
//   list [--limit N]                             his entries and the copies, newest first, never a note
//   pending [--out FILE] [--with-notes]          writes the Letterboxd import file of what Letterboxd has no copy of yet
//   letterboxd <username>                        sets his profile for the letterboxd-rss connector and switches it on
//   jellyfin <server> <user>                     names his Jellyfin server and user for the jellyfin connector and
//                                                switches it on (its API key is JELLYFIN_API_KEY, in .env.local)
//   audiobookshelf <server> <user>               names his Audiobookshelf server and user (settings.json's media) for the
//                                                audiobookshelf connector and the Listen links, and switches it on (its
//                                                API key is AUDIOBOOKSHELF_API_KEY, in .env.local)
//   status                                       what the module holds, and what is set up
//
// The lookups, the writes and pending --with-notes are the archive's running server's (server/writeRoutes.ts, at
// LIFE_ARCHIVE_URL), so an entry from here is kept, looked up and put on the calendar by the one process that keeps the
// calendar, as an agent's media_log is, and a read of his notes is kept in the trail by the one process that keeps it;
// each request names this command's archive's folder, and a server keeping another answers 503. list, pending (without
// his notes) and status read the module's database here, read-only; letterboxd and jellyfin write their connector's
// settings file, audiobookshelf its switch there and the module's own settings (settings.ts).
// A module's command: the SDK's command.ts first (the pinned Node, the settings), then the SDK for the rest.

import { DATA_OPTION } from "life-archive/sdk/command.ts";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { ARCHIVE_FOLDER_HEADER, archiveFolder, archiveUrl, atomicWrite, changeSettings, envSetting, isMissingFile, readerFromEnvironment } from "life-archive/sdk/server.ts";
import { KEY_SETTING as AUDIOBOOKSHELF_KEY } from "./connectors/audiobookshelf/read.ts";
import { KEY_SETTING } from "./connectors/jellyfin/read.ts";
import { USERNAME } from "./connectors/letterboxd-rss/read.ts";
import { readingCatalogue } from "./server/calendar.ts";
import { MEDIA, MEDIA_DATABASE } from "./server/db.ts";
import { Diary } from "./server/diary.ts";
import { importCsv } from "./server/letterboxd.ts";
import { stars } from "./server/tabs.ts";
import { audiobookshelfAddress, mediaSettings } from "./settings.ts";
import { MEDIA_API } from "./wire.ts";

const USAGE = `Usage: npm run module -- media <what>
  film "<title>" [--year Y] | book "<title>" [--author A]     look a film or a book (and its audiobooks) up
  watch "<title>" [--year Y] [--date D] [--time HH:MM | --untimed] [--rating R] [--rewatch] [--liked] [--note "..."]
  read "<title>" [--author A] [--format print|ebook|audio] [--asin X] [--started D] [--date D] [--time HH:MM | --untimed] [--rating R] [--note "..."]
  finish <n> [--date D] [--time HH:MM | --untimed] | remove film|book <n> | list [--limit N]
  pending [--out FILE] [--with-notes] | letterboxd <username> | jellyfin <server> <user> | audiobookshelf <server> <user> | status`;

/**
 * An entry's time of day as a line says it: " at 21:30", " at 21:30 (time told)" for one he gave no time, " at 21:30
 * (from <where>)" for one read from his recorded data, or nothing.
 */
const atText = (logged: { time?: string; timeBasis?: string; timeSource?: string }) =>
  logged.time === undefined ? "" : ` at ${logged.time}${logged.timeBasis === "message_received" ? " (time told)" : logged.timeSource !== undefined ? ` (from ${logged.timeSource})` : ""}`;

/** Why nothing was done, said and the command stopped. */
class Stop extends Error {}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ...DATA_OPTION,
    year: { type: "string" }, date: { type: "string" }, rating: { type: "string" }, rewatch: { type: "boolean" }, liked: { type: "boolean" },
    author: { type: "string" }, format: { type: "string" }, asin: { type: "string" }, started: { type: "string" }, note: { type: "string" },
    limit: { type: "string" }, out: { type: "string" }, "with-notes": { type: "boolean" }, help: { type: "boolean", short: "h" },
    time: { type: "string" }, untimed: { type: "boolean" },
  },
});
const [what, ...rest] = positionals;
const folder = archiveFolder();

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);

function number(value: unknown, option: string): number | undefined {
  const given = text(value);
  if (given === undefined) return undefined;
  const n = Number(given);
  if (!Number.isFinite(n)) throw new Stop(`--${option} is a number, not ${JSON.stringify(given)}`);
  return n;
}

/** The archive's server's answer to `method` `path` (under the module's routes), as JSON; Stop with why it could not. */
async function server(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const base = archiveUrl().replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${base}${MEDIA_API}${path}`, {
      method,
      headers: { [ARCHIVE_FOLDER_HEADER]: encodeURIComponent(folder), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    throw new Stop(`the archive's server is not answering at ${base} (${(error as Error).message}): start it (npm start, or as this Mac runs it) and try again`);
  }
  const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status === 404 && answer.error === undefined) throw new Stop(`the archive's server at ${base} has no media module on: switch it on ("modules": {"media": true}) and restart it`);
  if (!response.ok) throw new Stop(String(answer.error ?? `the archive's server answered HTTP ${response.status}`));
  return answer;
}

const say = (value: unknown) => console.log(JSON.stringify(value, null, 2));

/** The module's database, read-only; Stop when the server has not made it yet. */
function database(): DatabaseSync {
  const file = join(folder, "modules", MEDIA, MEDIA_DATABASE.file);
  if (!existsSync(file)) throw new Stop(`there is no ${file} yet: the archive's server makes it as it starts with the media module on`);
  return new DatabaseSync(file, { readOnly: true });
}

const feedSettings = join(folder, "connectors", "letterboxd-rss.json");
const jellyfinSettings = join(folder, "connectors", "jellyfin.json");
const audiobookshelfSwitch = join(folder, "connectors", "audiobookshelf.json");

/** A connector's settings file, {} when there is none. */
async function readSettings(file: string): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    return {};
  }
}

/** Sets some of a connector's settings, keeping the rest. */
async function updateSettings(file: string, change: Record<string, unknown>): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await atomicWrite(file, `${JSON.stringify({ ...(await readSettings(file)), ...change }, null, 2)}\n`);
}

async function run(): Promise<void> {
  const title = rest.join(" ").trim();
  switch (what) {
    case "film":
    case "book": {
      if (!title) throw new Stop(`name the ${what}: npm run module -- media ${what} "<title>"`);
      const query = new URLSearchParams({ kind: what, title });
      if (text(values.year)) query.set("year", text(values.year)!);
      if (text(values.author)) query.set("author", text(values.author)!);
      return say(await server("GET", `/lookup?${query}`));
    }
    case "watch": {
      const answer = await server("POST", "/entries", {
        kind: "film", title, ...pick({ year: number(values.year, "year"), day: text(values.date), time: text(values.time), rating: number(values.rating, "rating"), note: text(values.note) }),
        ...(values.rewatch ? { rewatch: true } : {}), ...(values.liked ? { liked: true } : {}), ...(values.untimed ? { untimed: true } : {}),
      });
      const logged = answer.logged as { entry: number; title: string; year: number | null; day: string; time?: string; timeBasis?: string; rating: number | null; rewatch: boolean };
      const film = answer.film as { directors: string[]; ids: { tmdb: string | null }; poster: boolean; letterboxdUrl?: string } | null;
      console.log(`Logged film ${logged.entry}: ${logged.title}${logged.year ? ` (${logged.year})` : ""} on ${logged.day}${atText(logged)}${logged.rating ? `, ${stars(logged.rating)}` : ""}${logged.rewatch ? ", a rewatch" : ""}.`);
      console.log(film ? `Found${film.directors.length ? `: ${film.directors.join(", ")}` : ""}${film.ids.tmdb ? `, TMDB ${film.ids.tmdb}` : ""}${film.poster ? ", poster kept" : ", no poster"}${film.letterboxdUrl ? `, ${film.letterboxdUrl}` : ""}.` : `${String(answer.notFound)}.`);
      return;
    }
    case "read": {
      const answer = await server("POST", "/entries", {
        kind: "book", title,
        ...pick({ author: text(values.author), format: text(values.format), asin: text(values.asin), started: text(values.started), day: text(values.date), time: text(values.time), rating: number(values.rating, "rating"), note: text(values.note) }),
        ...(values.untimed ? { untimed: true } : {}),
      });
      const logged = answer.logged as { entry: number; title: string; authors: string[]; format: string; started: string | null; finished: string | null; time?: string; timeBasis?: string };
      console.log(`Logged book ${logged.entry}: ${logged.title}${logged.authors.length ? ` by ${logged.authors.join(", ")}` : ""} (${logged.format})${logged.finished ? `, finished ${logged.finished}` : `, begun ${logged.started}`}${atText(logged)}.`);
      const edition = answer.edition as { asin: string; narrators: string[]; lengthMinutes: number | null; version: string | null } | undefined;
      if (edition) console.log(`Edition ${edition.asin}: narrated by ${edition.narrators.join(", ") || "no one named"}, ${edition.lengthMinutes ?? "?"} minutes, ${edition.version ?? "version not said"}.`);
      const others = (answer.otherEditions ?? []) as Array<{ asin: string; narrators: string[]; lengthMinutes: number | null }>;
      if (others.length > 0) console.log(`Other editions: ${others.map((e) => `${e.asin} (${e.narrators.join(", ")}, ${e.lengthMinutes ?? "?"} min)`).join("; ")}. Remove it and log again with --asin for another.`);
      for (const failed of (answer.lookupFailed ?? []) as string[]) console.log(`A lookup failed: ${failed}.`);
      return;
    }
    case "finish": {
      if (!/^\d+$/.test(rest[0] ?? "")) throw new Stop("give the reading's number: npm run module -- media finish <n> [--date D] [--time HH:MM | --untimed]");
      const answer = await server("POST", `/entries/book/${rest[0]}/finish`, { ...pick({ day: text(values.date), time: text(values.time) }), ...(values.untimed ? { untimed: true } : {}) });
      const finished = answer.finished as { finished: string; time?: string; timeBasis?: string };
      return console.log(`Book ${rest[0]} finished ${finished.finished}${atText(finished)}.`);
    }
    case "remove": {
      const [kind, n] = rest;
      if ((kind !== "film" && kind !== "book") || !/^\d+$/.test(n ?? "")) throw new Stop("npm run module -- media remove film|book <n>");
      const answer = await server("DELETE", `/entries/${kind}/${n}`);
      return console.log(`Removed ${kind} ${n}: ${(answer.removed as { title: string }).title}.`);
    }
    case "list": {
      const db = database();
      try {
        const diary = new Diary(db);
        const limit = number(values.limit, "limit") ?? 30;
        const lines = [
          ...diary.watches().map((w) => ({ day: w.day, line: `${w.day}  film ${String(w.id).padStart(4)}  ${w.origin.padEnd(10)}  ${w.title}${w.year ? ` (${w.year})` : ""}  ${stars(w.rating) ?? ""}${w.rewatch ? "  rewatch" : ""}` })),
          ...diary.reads().map((r) => ({ day: (r.finished ?? r.started)!, line: `${(r.finished ?? r.started)!}  book ${String(r.id).padStart(4)}  ${r.origin.padEnd(10)}  ${r.title}  ${r.format}${r.finished ? "" : "  (reading)"}  ${stars(r.rating) ?? ""}` })),
        ].sort((a, b) => b.day.localeCompare(a.day));
        for (const { line } of lines.slice(0, limit)) console.log(line.trimEnd());
        return console.log(`${lines.length} entries and copies${lines.length > limit ? `, the newest ${limit} shown (--limit for more)` : ""}.`);
      } finally {
        db.close();
      }
    }
    case "pending": {
      const notes = values["with-notes"] === true;
      const { viewings, csv } = notes ? await pendingWithNotes() : pendingHere();
      const out = text(values.out) ?? join(folder, "modules", MEDIA, "letterboxd-import.csv");
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, csv);
      console.log(`${viewings} ${viewings === 1 ? "viewing" : "viewings"} Letterboxd has no copy of yet, written to ${out}.`);
      if (viewings > 0) console.log(`Upload it at https://letterboxd.com/import/ (signed in). Once the feed or an export brings their copies back, they are no longer pending.${notes ? " It holds your notes as reviews, which Letterboxd shows to anyone." : ""}`);
      return;
    }
    case "letterboxd": {
      const username = rest[0]?.trim() ?? "";
      if (!USERNAME.test(username)) throw new Stop("give your Letterboxd username: npm run module -- media letterboxd <username>");
      await updateSettings(feedSettings, { username, enabled: true });
      console.log(`The letterboxd-rss connector reads https://letterboxd.com/${username}/rss/ (the profile must be public), and is switched on.`);
      return console.log("The archive's server reads it at its next start, then every 3 hours; npm run archive -- import letterboxd-rss reads it now.");
    }
    case "jellyfin": {
      const [server = "", ...name] = rest;
      const user = name.join(" ").trim();
      if (!/^https?:\/\/[^\s/]+(:\d+)?\/?$/.test(server) || user === "") throw new Stop("give your Jellyfin server and user: npm run module -- media jellyfin http://<server>:8096 <user>");
      await updateSettings(jellyfinSettings, { source: server.replace(/\/+$/, ""), user, enabled: true });
      console.log(`The jellyfin connector reads the films ${user} played on ${server.replace(/\/+$/, "")}, and is switched on.`);
      if (!envSetting(KEY_SETTING)) console.log(`It needs the archive's own API key: make one in Jellyfin's Dashboard > API Keys and put it in .env.local as ${KEY_SETTING}; until then it waits, saying so.`);
      return console.log("The archive's server reads it at its next start, then every 15 minutes; npm run archive -- import jellyfin reads it now (--dry-run to see what it would do first).");
    }
    case "audiobookshelf": {
      const [given = "", ...name] = rest;
      const user = name.join(" ").trim();
      const address = audiobookshelfAddress(given);
      if (address === null || user === "") throw new Stop("give your Audiobookshelf server and user: npm run module -- media audiobookshelf https://<server>:13378 <user>");
      changeSettings(folder, (written) => ({ ...written, [MEDIA]: { ...(written[MEDIA] as Record<string, unknown> | undefined), audiobookshelf: { server: address, user } } }));
      // The host starts no connector without a source; the connector reads its server from the module's settings.
      await updateSettings(audiobookshelfSwitch, { source: address, enabled: true });
      console.log(`The audiobookshelf connector reads what ${user} listens to on ${address}, and is switched on; the Books table's Listen links open there.`);
      if (!envSetting(AUDIOBOOKSHELF_KEY)) console.log(`It needs the archive's own API key: make one in Audiobookshelf's Settings > API Keys, for ${user}, and put it in .env.local as ${AUDIOBOOKSHELF_KEY}; until then it waits, saying so.`);
      return console.log("The archive's server connects to it at its next start, and reads each listen as it happens; npm run archive -- import audiobookshelf reads it now (--dry-run to see what it would do first).");
    }
    case "status": {
      const db = database();
      try {
        const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
        console.log(`Viewings: ${count("SELECT count(*) AS n FROM film_watch WHERE origin = 'media'")} of yours, ${count("SELECT count(*) AS n FROM film_watch WHERE origin = 'letterboxd'")} copies from Letterboxd, ${count("SELECT count(*) AS n FROM film_watch WHERE origin = 'jellyfin'")} from Jellyfin; ${new Diary(db).pending().length} pending for Letterboxd.`);
        console.log(`Readings: ${count("SELECT count(*) AS n FROM book_read WHERE origin = 'media'")} of yours, ${count("SELECT count(*) AS n FROM book_read WHERE origin = 'audible'")} copies from Audible, ${count("SELECT count(*) AS n FROM book_read WHERE origin = 'audiobookshelf'")} from Audiobookshelf in ${count("SELECT count(*) AS n FROM book_sitting")} sittings; ${count("SELECT count(*) AS n FROM shelf_book")} audiobooks on its shelf.`);
        console.log(`Catalogue: ${count("SELECT count(*) AS n FROM film")} films, ${count("SELECT count(*) AS n FROM book")} books, ${count("SELECT count(*) AS n FROM audiobook")} audiobook editions.`);
      } finally {
        db.close();
      }
      const feed = (await readSettings(feedSettings)).username ?? null;
      console.log(feed ? `Letterboxd feed: ${String(feed)}.` : "Letterboxd feed: no username yet (npm run module -- media letterboxd <username>).");
      const played = await readSettings(jellyfinSettings);
      const key = envSetting(KEY_SETTING) ? "its API key set" : `no API key yet (${KEY_SETTING} in .env.local)`;
      const shelf = mediaSettings().audiobookshelf;
      console.log(shelf ? `Audiobookshelf: ${shelf.user} on ${shelf.server}, ${envSetting(AUDIOBOOKSHELF_KEY) ? "its API key set" : `no API key yet (${AUDIOBOOKSHELF_KEY} in .env.local)`}.` : "Audiobookshelf: no server yet (npm run module -- media audiobookshelf <server> <user>).");
      return console.log(played.source && played.user ? `Jellyfin: ${String(played.user)} on ${String(played.source)}, ${key}.` : "Jellyfin: no server yet (npm run module -- media jellyfin <server> <user>).");
    }
    default:
      console.log(USAGE);
      if (what !== undefined && what !== "help" && !values.help) process.exitCode = 1;
  }
}

/** The Letterboxd import file of what is pending, without his notes, from the module's database here. */
function pendingHere(): { viewings: number; csv: string } {
  const db = database();
  try {
    const pending = new Diary(db).pending();
    return { viewings: pending.length, csv: importCsv(pending, readingCatalogue(db), { notes: false }) };
  } finally {
    db.close();
  }
}

/** The Letterboxd import file with his notes as reviews, from the archive's server, which keeps the read in the trail. */
async function pendingWithNotes(): Promise<{ viewings: number; csv: string }> {
  const reader = readerFromEnvironment();
  const answer = await server("GET", `/letterboxd/pending-with-notes${reader ? `?${new URLSearchParams({ reader })}` : ""}`);
  return { viewings: Number(answer.viewings), csv: String(answer.csv) };
}

/** The fields given, those left out dropped. */
function pick(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

try {
  await run();
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(`Nothing done: ${error.message}`);
  process.exitCode = 1;
}
