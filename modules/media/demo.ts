// The media module's half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): its Films, Books and Listening
// tables, as the Events page's Tables opens them (the same list as module.ts's; they read the calendar, so they need no connection of
// their own), its answers for its calendar rows, and an entry's made-up note for its drawer's Show the note
// (server/http.ts's noteOf), over the made-up diary the build copied from the testing data. Its posters and covers are
// the recorded files module.ts's `demo.record` keeps.

import { defineDemo } from "life-archive/sdk/demo.ts";
import { NotFoundError } from "life-archive/sdk/server.ts";
import { mediaEvents } from "./server/calendar.ts";
import { MEDIA, MEDIA_DATABASE } from "./server/db.ts";
import { Diary } from "./server/diary.ts";
import { noteOf, notePath } from "./server/http.ts";
import { BOOKS_TAB, FILMS_TAB, LISTENING_TAB } from "./server/tabs.ts";

const DATABASE = `modules/${MEDIA}/${MEDIA_DATABASE.file}`;

export default defineDemo({
  tabs: [FILMS_TAB, BOOKS_TAB, LISTENING_TAB],
  owner: async (context) => mediaEvents((await context.database(DATABASE)).sync),
  routes: [
    {
      matches: (url) => notePath(url.pathname) !== null,
      answer: async (url, context) => {
        const { kind, id } = notePath(url.pathname)!;
        const note = noteOf(new Diary((await context.database(DATABASE)).sync), kind, id);
        if (note === null) throw new NotFoundError(`${kind} entry ${id} has no note`);
        return note;
      },
    },
  ],
});
