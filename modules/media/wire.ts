// What the Events pages and the media module's server half say to each other (server/http.ts), under the module's own
// address:
//
//   GET MEDIA_API/art/:name                    a kept poster or cover (the Films and Books tables' pictures)
//   GET MEDIA_API/letterboxd/pending.csv       the Letterboxd import file of the viewings Letterboxd has no copy of yet
//   GET MEDIA_API/notes/:kind/:id              his note on an entry (film or book), as viewer/wire.ts's ContentText
//                                              (logged: media-note)

import { moduleApi } from "life-archive/sdk/wire.ts";

/** The media module's routes. */
export const MEDIA_API = moduleApi("media");

/** Where a kept picture is served. */
export const artUrl = (name: string): string => `${MEDIA_API}/art/${name}`;

/** Where the Letterboxd import file of what is pending is downloaded. */
export const PENDING_URL = `${MEDIA_API}/letterboxd/pending.csv`;

/** The two kinds of entry, as the routes and tools name them. */
export type EntryKind = "film" | "book";

/** Where an entry's note is read. */
export const noteUrl = (kind: EntryKind, id: number): string => `${MEDIA_API}/notes/${kind}/${id}`;
