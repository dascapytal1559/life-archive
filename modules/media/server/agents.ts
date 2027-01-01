// The media module's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   media_log     write  logs a film he watched or a book he read or listened to, from his words, at its time by
//                        start_here's "Times on anything you log" (entries.ts): the film or book
//                        looked up (poster or cover, ids; an audiobook's narrator, length and ASIN), the entry kept in
//                        his diary and on the Events calendar at once. Answers the entry's number and what was found
//   media_remove  write  takes one of his entries out for good, by its number: the undo of media_log; or a viewing
//                        Jellyfin has wrong, which its later reads then leave out
//   media_lookup  facts  looks a film or a book (and its audiobook editions) up without logging anything
//   media_list    facts  the viewings and readings over a range of days, each with the sources that keep a copy,
//                        whether Letterboxd has it yet, and his note on it: his own writing, open to public and held
//                        back, which any key reads directly (the privacy policy)
//
// The writes need `write:media`; the reads, like all of the module (open), are open to every key. A title is a label,
// as a calendar's is; his note stays off the calendar, read in its drawer on the Events pages and by media_list.

import { addDays, calendarDayOf, Clock, defineTool, Effect, entryTimeFields, envSetting, placedOnDay, Schema, statedTime, ToolRefused, type ModuleAgents, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import type { Looking } from "./catalogue.ts";
import { Diary, EntryRefused, firstCopies, sameReading, sameViewing, timedCopy } from "./diary.ts";
import { loggedDay, logEntry, lookupEntry, removeEntry, type LogInput } from "./entries.ts";
import { lookingFor, readDay, readFacts, watchDay, watchFacts } from "./log.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const Day = Schema.String.check(Schema.isPattern(DAY));

/** The most entries one media_list answers. */
const MOST = 200;

/**
 * How many days beyond the range media_list asked for its viewings' copies are looked at: a viewing answers with its timed
 * copy's day, which is at most a day before that copy's date (the small hours are the evening before's), and its copies are
 * at most a day apart from one another (diary.ts's sameViewing), so a viewing answered in the range has copies at most so far outside it.
 */
const EDGE_DAYS = 3;

/** `work`, which throws EntryRefused for what was asked wrong, as a refusal the agent is told after `nothing`. */
const refusing = <T>(work: () => Promise<T>, nothing = "nothing logged"): Effect.Effect<T, ToolRefused> =>
  Effect.tryPromise({ try: work, catch: (error) => error }).pipe(
    Effect.catch((error) => (error instanceof EntryRefused ? Effect.fail(new ToolRefused({ message: `${nothing}: ${error.message}` })) : Effect.die(error))),
  );

/** Where media_log put its entry, for its line in the call log: its day and time as placed, or as asked when that is refused. */
function placedLog(input: Pick<LogInput, "kind" | "day" | "started" | "told" | "time" | "untimed" | "timeSource">, at: number): { day?: string; time?: string; untimed?: true } {
  let day: string;
  try {
    day = loggedDay(input, calendarDayOf(at), at);
  } catch {
    return input.day === undefined ? {} : { day: input.day };
  }
  return placedOnDay({ day, ...(input.time === undefined ? {} : { time: input.time }), ...(input.untimed === undefined ? {} : { untimed: input.untimed }), ...(input.told === undefined ? {} : { told: input.told }), ...(input.timeSource === undefined ? {} : { timeSource: input.timeSource }) }, at);
}

/** The media module's tools, over its database and the calendar the core lends it; `looking` the lookups (a test's own). */
export function mediaAgents({ db, calendar, folder }: ModuleStore & ModuleLive, looking: Looking = lookingFor(folder)): ModuleAgents {
  const diary = new Diary(db);
  return {
    about:
      "The owner's films and books: each film he watched and book he read or listened to (an audiobook as its own edition, by ASIN), looked up with its poster or cover, his rating and note, and the copies Letterboxd's diary, Jellyfin, Audible's export and Audiobookshelf keep of them, with each sitting of an audiobook Audiobookshelf recorded; the Films, Books and Listening tables on the Events page.",
    tools: [
      defineTool({
        name: "media_log",
        title: "Log a film watched or a book read",
        description:
          "Logs a film the owner watched (`kind` film: its `title`, the `year` when he said it or to tell two films apart, the `day` he watched it, his `rating` 0.5 to 5 in halves, `rewatch`, `liked`) or a book he read or listened to (`kind` book: its `title`, `author` if said, `format` print, ebook or audio, the `day` he finished it and/or the day he `started` it, `asin` for the exact audiobook edition when known, `rating`). Its `time` on its day (a book's finished day, else begun) follows start_here's \"Times on anything you log\". The film or book is looked up (TMDB or Wikidata; Open Library; Audible's catalog for an audiobook's narrator and length) and kept with its poster or cover; one no source knows is still logged by its title. His `note`, his words, is kept, never on the calendar; media_list answers it. Answers the entry's number (media_remove takes it out), what was found, and for an audiobook with no asin the editions it chose among.",
        access: "write",
        input: {
          kind: Schema.Literals(["film", "book"]),
          title: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The film's or book's title, as he said it." }),
          year: Schema.optionalKey(Schema.Number.annotate({ description: "A film's year, if said: it picks the right one of a title made more than once." })),
          author: Schema.optionalKey(Schema.String.annotate({ description: "A book's author, if said." })),
          day: Schema.optionalKey(Day.annotate({ description: "The day he watched the film, or finished the book, YYYY-MM-DD, the archive's day (06:00 to 06:00: one in the small hours is the evening before's); today or before. A film with none is today." })),
          started: Schema.optionalKey(Day.annotate({ description: "A book: the day he began it, YYYY-MM-DD (alone for one not finished yet)." })),
          time: Schema.optionalKey(statedTime(/^([01]\d|2[0-3]):[0-5]\d$/, "When he watched it, or finished (else began) reading it")),
          ...entryTimeFields,
          format: Schema.optionalKey(Schema.Literals(["print", "ebook", "audio"]).annotate({ description: "A book: print (the default), ebook or audio (an audiobook)." })),
          asin: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "An audiobook's ASIN on Audible, when known: the exact edition (narrator, length)." })),
          rating: Schema.optionalKey(Schema.Number.annotate({ description: "His rating, 0.5 to 5 in halves." })),
          rewatch: Schema.optionalKey(Schema.Boolean.annotate({ description: "A film he had seen before." })),
          liked: Schema.optionalKey(Schema.Boolean.annotate({ description: "A film he liked (Letterboxd's heart)." })),
          note: Schema.optionalKey(Schema.String.annotate({ description: "His note on it, his words, if he gave one." })),
          why: Schema.optionalKey(Schema.String.annotate({ description: "His own words asking for it, kept with the entry." })),
        },
        scope: (input, at) => {
          const { kind, started, format, rating } = input;
          return { op: "media_log", kind, ...placedLog(input, at), ...(started ? { started } : {}), ...(format ? { format } : {}), ...(rating !== undefined ? { rating } : {}) };
        },
        run: (input, call) =>
          Effect.gen(function* () {
            const today = calendarDayOf(yield* Clock.currentTimeMillis);
            const done = yield* refusing(() => logEntry(db, looking, input, call.agent, today));
            calendar.push([done.row]);
            return done.answer;
          }),
      }),
      defineTool({
        name: "media_remove",
        title: "Take a film or book entry out",
        description: "Takes one of the owner's own film or book entries out for good, by the number media_log answered: for one logged by mistake. A film entry that came from Jellyfin (media_list's `keptIn` is jellyfin alone) can be taken out too, and Jellyfin's next sync does not bring it back; nothing changes in Jellyfin. A copy Letterboxd, Audible or Audiobookshelf keeps is theirs, and stays. Answers what was taken out.",
        access: "write",
        input: { kind: Schema.Literals(["film", "book"]), entry: Schema.Number.annotate({ description: "The entry's number." }) },
        scope: ({ kind, entry }) => ({ op: "media_remove", kind, entry }),
        run: ({ kind, entry }) =>
          Effect.gen(function* () {
            const removed = removeEntry(db, kind, entry, yield* Clock.currentTimeMillis, (key) => calendar.forget([key]));
            if (removed === null) return yield* new ToolRefused({ message: `there is no ${kind} entry ${entry} of the owner's own${kind === "film" ? " or from Jellyfin" : ""}` });
            return { removed };
          }),
      }),
      defineTool({
        name: "media_lookup",
        title: "Look a film or book up",
        description:
          "Looks a film (`kind` film: `title`, `year`) or a book (`kind` book: `title`, `author`) up without logging anything: a film's year, directors, length and ids (TMDB, IMDb, Wikidata, Letterboxd, with its Letterboxd page); a book's authors, year, pages and ids, and its audiobook editions on Audible (narrators, length, abridged or not, ASIN).",
        access: "facts",
        input: {
          kind: Schema.Literals(["film", "book"]),
          title: Schema.String.check(Schema.isMinLength(1)),
          year: Schema.optionalKey(Schema.Number),
          author: Schema.optionalKey(Schema.String),
        },
        run: ({ kind, title, year, author }) =>
          refusing(() => lookupEntry(db, looking, { kind, title, ...(year === undefined ? {} : { year }), ...(author === undefined ? {} : { author }) }), "nothing found"),
      }),
      defineTool({
        name: "media_list",
        title: "Films and books over a range of days",
        description:
          "The owner's viewings and readings whose day falls in [from, to] (YYYY-MM-DD, the archive's days, 06:00 to 06:00, as media_log takes one: a film ended at 00:40 is the evening before's, and answered so; the last 30 days to today when left out), newest first: each of his own entries and each copy only a source keeps, with the sources that have a copy, and for a film whether Letterboxd has it yet and its time: the best its copies have (one he stated, else when Jellyfin played it, `timeFrom` jellyfin, else when he told it; a book finished at the time Audiobookshelf recorded likewise, `timeFrom` audiobookshelf), and his `note` on it (null for none): his own writing, to answer him with and keep out of anything public.",
        access: "facts",
        input: { from: Schema.optionalKey(Day), to: Schema.optionalKey(Day) },
        run: ({ from, to }) =>
          Effect.gen(function* () {
            // Days are the archive's (06:00 to 06:00), as media_log takes one: a film ended in the small hours is the evening before's.
            const last = to ?? calendarDayOf(yield* Clock.currentTimeMillis);
            const first = from ?? addDays(last, -29);
            if (first > last) return yield* new ToolRefused({ message: `from (${first}) is after to (${last})` });
            const within = (day: string) => day >= first && day <= last;
            // A viewing is picked by the day it answers with (its timed copy's, watchDay), which may be another day than its first copy's.
            const all = diary.watches();
            const near = all.filter((w) => w.day >= addDays(first, -EDGE_DAYS) && w.day <= addDays(last, EDGE_DAYS));
            const films = firstCopies(near, (a, b) => sameViewing(a, b, all)).flatMap((w) => {
              const copies = [w, ...diary.copiesOf(w)];
              // At the best time its copies have (diary.ts's timeRank).
              const timed = timedCopy(copies);
              if (!within(watchDay(w, timed))) return [];
              return [{ ...watchFacts(w, timed), note: w.note === "" ? null : w.note, keptIn: [...new Set(copies.map((c) => c.origin))], onLetterboxd: copies.some((c) => c.origin === "letterboxd") }];
            });
            const readings = diary.reads().filter((r) => within(readDay(r)) || within((r.finished ?? r.started)!));
            const books = firstCopies(readings, sameReading).flatMap((r) => {
              const copies = [r, ...diary.readCopiesOf(r)];
              const timed = timedCopy(copies) ?? r;
              if (!within(readDay(r, timed))) return [];
              return [{ ...readFacts(r, timed), note: r.note === "" ? null : r.note, keptIn: [...new Set(copies.map((c) => c.origin))] }];
            });
            const entries = [...films, ...books].sort((a, b) => ("day" in b ? b.day : (b.finished ?? b.started)!).localeCompare("day" in a ? a.day : (a.finished ?? a.started)!));
            return { from: first, to: last, count: entries.length, ...(entries.length > MOST ? { shown: MOST } : {}), entries: entries.slice(0, MOST) };
          }),
      }),
    ],
  };
}
