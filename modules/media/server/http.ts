// The media module's route (module.ts's `routes`; wire.ts): the posters and covers the archive keeps (art.ts), drawn by
// the Films and Books tables; the Letterboxd import file of the viewings Letterboxd has no copy of yet, which he opens
// and uploads at letterboxd.com/import himself (`?notes=1` puts his notes in as reviews, which Letterboxd shows to
// anyone); and an entry's note, his words, read only as he asks in its drawer ("Show the note"), each read kept in the
// trail of content reads before it is answered. Who may ask is who may ask the viewer's other routes: a Host the door
// admits, and for a note or the import file (which can hold notes) the console's own page.

import type { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { ForbiddenError, fromOwnPage, InvalidInputError, isMissingFile, NotFoundError, sendJson, type ContentText, type ModuleLive, type Route } from "life-archive/sdk/server.ts";
import { MEDIA_API, type EntryKind } from "../wire.ts";
import { ART_NAME, artFolder, artType } from "./art.ts";
import { readingCatalogue } from "./calendar.ts";
import type { Looking } from "./catalogue.ts";
import { Diary } from "./diary.ts";
import { importCsv } from "./letterboxd.ts";
import { lookingFor } from "./log.ts";
import { writeRoute } from "./writeRoutes.ts";

/** An entry's note as its drawer shows it; null for an entry with none, or a copy (which keeps no words). */
export function noteOf(diary: Diary, kind: EntryKind, id: number): ContentText | null {
  if (kind === "film") {
    const watch = diary.watch(id);
    return watch && watch.note !== "" ? { title: watch.title, subtitle: `Watched ${watch.day}${watch.rewatch ? ", again" : ""}`, text: watch.note } : null;
  }
  const read = diary.read(id);
  if (!read || read.note === "") return null;
  return { title: read.title, subtitle: read.finished ? `Finished ${read.finished}` : `Begun ${read.started}`, text: read.note };
}

/** The entry a note's path names (`/notes/:kind/:id` under MEDIA_API), or null. */
export const notePath = (pathname: string): { kind: EntryKind; id: number } | null => {
  const match = /^\/notes\/(film|book)\/(\d+)$/.exec(pathname.startsWith(MEDIA_API) ? pathname.slice(MEDIA_API.length) : "");
  return match ? { kind: match[1] as EntryKind, id: Number(match[2]) } : null;
};

/**
 * The media module's route over its database, for the archive kept at `folder`, keeping each read of a note in `trail`;
 * its command's routes (writeRoute) look up through `looking`, keep the calendar through `calendar` and keep the
 * command's read of his notes in `trail`.
 */
export function mediaRoute(
  db: DatabaseSync,
  folder: string,
  trail: ModuleLive["contentLog"],
  calendar: ModuleLive["calendar"],
  looking: Looking = lookingFor(folder),
): Route<NotFoundError | ForbiddenError | InvalidInputError, never> {
  const diary = new Diary(db);
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname.startsWith(`${MEDIA_API}/`) ? url.pathname.slice(MEDIA_API.length) : null;
      const writing = path === null ? null : writeRoute(path, url, req, res, { db, folder, trail, calendar, looking });
      if (writing) return yield* writing;
      if (path === null || req.method !== "GET") return yield* new NotFoundError(`no route ${req.method} ${url.pathname}`);

      const art = /^\/art\/([^/]+)$/.exec(path)?.[1];
      if (art !== undefined) {
        if (!ART_NAME.test(art)) return yield* new NotFoundError("no such picture");
        const bytes = yield* Effect.tryPromise({ try: () => readFile(join(artFolder(folder), art)), catch: (error) => error }).pipe(
          Effect.catch((error) => (isMissingFile(error) ? Effect.fail(new NotFoundError("no such picture")) : Effect.die(error))),
        );
        // Named by the hash of its bytes, so a picture never changes under its name.
        res.writeHead(200, { "content-type": artType(art), "content-length": bytes.length, "cache-control": "private, max-age=31536000, immutable" });
        res.end(bytes);
        return;
      }

      if (path === "/letterboxd/pending.csv") {
        yield* fromOwnPage(req);
        const notes = url.searchParams.get("notes") === "1";
        if (notes) trail.record({ surface: "viewer", reader: null, what: "media-notes-export", scope: { pending: true } });
        const csv = importCsv(diary.pending(), readingCatalogue(db), { notes });
        res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="letterboxd-import.csv"', "cache-control": "no-store" });
        res.end(csv);
        return;
      }

      const note = notePath(url.pathname);
      if (note !== null) {
        yield* fromOwnPage(req);
        const text = noteOf(diary, note.kind, note.id);
        if (text === null) return yield* new NotFoundError(`${note.kind} entry ${note.id} has no note`);
        trail.record({ surface: "viewer", reader: null, what: "media-note", scope: { kind: note.kind, entry: note.id } });
        return sendJson(res, 200, text);
      }
      return yield* new NotFoundError(`no route GET ${url.pathname}`);
    });
}
