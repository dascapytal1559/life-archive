// The media module's routes that look up and write (http.ts hands them on), what `npm run module -- media` (cli.ts) asks of the
// archive's running server, so an entry logged at the terminal is kept, looked up and put on the calendar by the one
// process that keeps the calendar, as one an agent logs is (entries.ts), and a read of his notes is kept in the trail
// by the one process that keeps it:
//
//   GET    MEDIA_API/lookup?kind=film|book&title=..[&year=..][&author=..]   a film or book looked up, nothing logged
//   POST   MEDIA_API/entries                     an entry logged (entries.ts's LogInput as JSON, `by` who asked)
//   POST   MEDIA_API/entries/book/:id/finish     his reading finished ({"day": "YYYY-MM-DD"}, today when left out), its
//                                                time as logging takes one ("time", "untimed", "told"), else the moment
//                                                asked when that is on that day (entries.ts)
//   DELETE MEDIA_API/entries/:kind/:id           one of his entries, or Jellyfin's copy of a viewing, taken out
//   GET    MEDIA_API/letterboxd/pending-with-notes[?reader=..]   the Letterboxd import file with his notes as reviews,
//                                                as {"viewings": n, "csv": "..."}, the read kept in the trail (logged:
//                                                media-notes-export, from the cli, by `reader`, the agent it names)
//
// Each is the console's own page's or the terminal's (fromOwnPage: never another site's), and a request naming another
// archive's folder (ARCHIVE_FOLDER_HEADER, which cli.ts sends) is answered 503, so a command on a testing folder never
// writes into the real archive whatever server LIFE_ARCHIVE_URL names.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { ARCHIVE_FOLDER_HEADER, calendarDayOf, Clock, Effect, ForbiddenError, fromOwnPage, InvalidInputError, NotFoundError, readJson, sameFolder, sendJson, type ModuleLive } from "life-archive/sdk/server.ts";
import { readingCatalogue } from "./calendar.ts";
import type { Looking } from "./catalogue.ts";
import { Diary, EntryRefused } from "./diary.ts";
import { finishEntry, logEntry, lookupEntry, removeEntry, type FinishedAt, type LogInput } from "./entries.ts";
import { importCsv } from "./letterboxd.ts";

/** `work`, whose EntryRefused is the request's mistake (400). */
const refused = <T>(work: () => Promise<T> | T) =>
  Effect.tryPromise({ try: async () => work(), catch: (error) => error }).pipe(
    Effect.catch((error) => (error instanceof EntryRefused ? Effect.fail(new InvalidInputError(error.message)) : Effect.die(error))),
  );

const KEYS: Record<keyof LogInput, "string" | "number" | "boolean"> = {
  kind: "string", title: "string", year: "number", author: "string", day: "string", started: "string", format: "string", asin: "string",
  rating: "number", rewatch: "boolean", liked: "boolean", note: "string", why: "string", time: "string", untimed: "boolean", told: "string", timeSource: "string",
};

/** A logging request's body as LogInput, refusing a field it does not know or of the wrong type. */
export function logInputOf(body: unknown): { input: LogInput; by: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new EntryRefused("the body is a JSON object");
  const { by, ...rest } = body as Record<string, unknown>;
  for (const [key, value] of Object.entries(rest)) {
    const type = KEYS[key as keyof LogInput];
    if (!type) throw new EntryRefused(`${key} is no field of an entry`);
    if (typeof value !== type) throw new EntryRefused(`${key} is a ${type}`);
  }
  if (rest.kind !== "film" && rest.kind !== "book") throw new EntryRefused("kind is film or book");
  if (typeof rest.title !== "string") throw new EntryRefused("title is missing");
  // The name an entry carries of who logged it when the request gives none: the command's, kept as it has been written
  // in every entry since (it is a writer's name in the data, not a line to type, which is `npm run module -- media`).
  return { input: rest as unknown as LogInput, by: typeof by === "string" && by.trim() !== "" ? by.trim() : "npm run media" };
}

/** A finishing request's body: its day (`today` when left out) and its time as logging takes one, refusing a field it does not know or of the wrong type. */
export function finishInputOf(body: unknown, today: string): { day: string; at: FinishedAt } {
  if (body === null || body === undefined) return { day: today, at: {} };
  if (typeof body !== "object" || Array.isArray(body)) throw new EntryRefused("the body is a JSON object");
  const kinds: Record<string, "string" | "boolean"> = { day: "string", time: "string", untimed: "boolean", told: "string", timeSource: "string" };
  for (const [key, value] of Object.entries(body)) {
    if (!kinds[key]) throw new EntryRefused(`${key} is no field of a finish: it takes day, time, untimed and told`);
    if (typeof value !== kinds[key]) throw new EntryRefused(`${key} is a ${kinds[key]}`);
  }
  const { day, ...at } = body as { day?: string } & FinishedAt;
  return { day: day ?? today, at };
}

/** Answers `req` when it is one of these routes (`path` under MEDIA_API); null when it is none of them. */
export function writeRoute(
  path: string,
  url: URL,
  req: IncomingMessage,
  res: ServerResponse,
  { db, folder, trail, calendar, looking }: { db: DatabaseSync; folder: string; trail: ModuleLive["contentLog"]; calendar: ModuleLive["calendar"]; looking: Looking },
): Effect.Effect<void, InvalidInputError | ForbiddenError | NotFoundError> | null {
  const entry = /^\/entries\/(film|book)\/(\d+)(\/finish)?$/.exec(path);
  const known =
    ((path === "/lookup" || path === "/letterboxd/pending-with-notes") && req.method === "GET") ||
    (path === "/entries" && req.method === "POST") ||
    (entry !== null && (entry[3] ? req.method === "POST" && entry[1] === "book" : req.method === "DELETE"));
  if (!known) return null;
  return Effect.gen(function* () {
    yield* fromOwnPage(req);
    const asked = req.headers[ARCHIVE_FOLDER_HEADER];
    if (typeof asked === "string" && !sameFolder(decodeURIComponent(asked), folder)) {
      return sendJson(res, 503, { error: `the archive is not available: this archive's server keeps the archive at ${folder}, not ${decodeURIComponent(asked)}` });
    }
    const now = yield* Clock.currentTimeMillis;
    // The archive's day (06:00 to 06:00), as the tools take it: at 00:40 it is still the evening before's.
    const today = calendarDayOf(now);
    if (path === "/lookup") {
      const kind = url.searchParams.get("kind");
      if (kind !== "film" && kind !== "book") return yield* new InvalidInputError("kind is film or book");
      const year = url.searchParams.get("year");
      const author = url.searchParams.get("author");
      const answer = yield* refused(() =>
        lookupEntry(db, looking, { kind, title: url.searchParams.get("title") ?? "", ...(year ? { year: Number(year) } : {}), ...(author ? { author } : {}) }),
      );
      return sendJson(res, 200, answer);
    }
    if (path === "/letterboxd/pending-with-notes") {
      const reader = url.searchParams.get("reader")?.trim() || null;
      trail.record({ surface: "cli", reader, what: "media-notes-export", scope: { pending: true } });
      const pending = new Diary(db).pending();
      return sendJson(res, 200, { viewings: pending.length, csv: importCsv(pending, readingCatalogue(db), { notes: true }) });
    }
    if (path === "/entries") {
      const body = yield* readJson(req);
      const done = yield* refused(async () => {
        const { input, by } = logInputOf(body);
        return logEntry(db, looking, input, by, today);
      });
      calendar.push([done.row]);
      return sendJson(res, 200, done.answer);
    }
    const [, kind, id] = entry!;
    if (entry![3]) {
      const body = yield* readJson(req);
      const done = yield* refused(() => {
        const { day, at } = finishInputOf(body, today);
        return finishEntry(db, Number(id), day, at, today, now);
      });
      if (done === null) return yield* new NotFoundError(`there is no reading ${id} of his own`);
      calendar.push([done.row]);
      return sendJson(res, 200, { finished: done.finished });
    }
    const removed = removeEntry(db, kind as "film" | "book", Number(id), now, (key) => calendar.forget([key]));
    if (removed === null) return yield* new NotFoundError(`there is no ${kind} entry ${id} of his own${kind === "film" ? " or from Jellyfin" : ""}`);
    return sendJson(res, 200, { removed });
  });
}
