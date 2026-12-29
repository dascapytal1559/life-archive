// The logbook's route (module.ts's `routes`; wire.ts): an entry's note, the owner's own words and so content, read only
// as he asks for it in the entry's drawer on the Events pages ("Show the note"), each read kept in the trail of content
// reads (sdk/server.ts's ModuleLive.contentLog) as a viewer read before it is answered. Who may ask is who may ask the
// viewer's other routes that answer content: a Host the door admits, the console's own page (fromOwnPage), and on the
// tailnet only the devices its ACL admits. Nothing here hands a word to a model.

import type { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { ForbiddenError, fromOwnPage, NotFoundError, sendJson, type ContentText, type ModuleLive, type Route } from "life-archive/sdk/server.ts";
import { LOGBOOK_API } from "../wire.ts";
import { Logbook, onCalendar, type Entry } from "./logbook.ts";

/** "Dentist", "Tue 10 Nov 2026 · 15:30 – 16:15", the note: an entry's note as the drawer shows it. */
export function noteText(entry: Entry): ContentText {
  const when = [entry.day, entry.time === null ? null : entry.endTime === null || entry.endDay === null ? entry.time : `${entry.time} – ${entry.endDay === entry.day ? "" : `${entry.endDay} `}${entry.endTime}`];
  const until = entry.endTime === null && entry.endDay !== null ? `${entry.day} – ${entry.endDay}` : null;
  return { title: entry.what, subtitle: until ?? when.filter(Boolean).join(" · "), text: entry.note };
}

/** The entry a note's path names (`/entries/:id/note` under LOGBOOK_API), or null for a path that is not one. */
export const notePath = (pathname: string): number | null => {
  const match = /^\/entries\/(\d+)\/note$/.exec(pathname.startsWith(LOGBOOK_API) ? pathname.slice(LOGBOOK_API.length) : "");
  return match ? Number(match[1]) : null;
};

/** Entry `id`'s note as the drawer shows it; null for an entry with none (or no such entry), and for a medical report, which has no drawer. */
export function noteOf(logbook: Logbook, id: number): ContentText | null {
  const entry = logbook.get(id);
  return entry === null || !onCalendar(entry) || entry.note === "" ? null : noteText(entry);
}

/** What a note's path answers when there is no note to read. */
export const noNote = (id: number) => new NotFoundError(`logbook entry ${id} has no note`);

/** The logbook's route over its database, keeping each read of a note in `trail`. */
export function logbookRoute(db: DatabaseSync, trail: ModuleLive["contentLog"]): Route<NotFoundError | ForbiddenError, never> {
  const logbook = new Logbook(db);
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!url.pathname.startsWith(`${LOGBOOK_API}/`)) return yield* new NotFoundError(`the logbook module answers only under ${LOGBOOK_API}`);
      const id = notePath(url.pathname);
      if (id === null || req.method !== "GET") return yield* new NotFoundError(`no route ${req.method} ${url.pathname}`);
      yield* fromOwnPage(req);
      const note = noteOf(logbook, id);
      if (note === null) return yield* noNote(id);
      trail.record({ surface: "viewer", reader: null, what: "logbook-note", scope: { entry: id } });
      return sendJson(res, 200, note);
    });
}
