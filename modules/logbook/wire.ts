// What the Events pages and the logbook's server half say to each other (server/http.ts), under the module's own
// address: an entry's note, read only as the captain asks for it in the entry's drawer ("Show the note"), each read
// kept in the trail of content reads before it is answered.
//
//   GET LOGBOOK_API/entries/:id/note   -> viewer/wire.ts's ContentText   (logged: logbook-note)

import { moduleApi } from "life-archive/sdk/wire.ts";

/** The logbook module's routes. */
export const LOGBOOK_API = moduleApi("logbook");

/** Where entry `id`'s note is read. */
export const noteUrl = (id: number): string => `${LOGBOOK_API}/entries/${id}/note`;
