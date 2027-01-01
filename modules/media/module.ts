// The media module's server half (sdk/server.ts's defineModule): the films the owner watched and the books he read or
// listened to. Its database (server/db.ts: the catalogue, the diary and the lookups), which the core opens and keeps;
// its connectors (connectors/letterboxd-rss, the profile's feed every 3 hours once his username is set;
// connectors/jellyfin, his Jellyfin server's plays every 15 minutes once it is named and the archive has its API key;
// connectors/audiobookshelf, his Audiobookshelf server's listens as it says them, once it is named and has its own;
// connectors/letterboxd-export and connectors/audible-export, the platforms' account exports), which the core's host runs,
// with their kinds of event and their checks (events.ts), their copies applied to its database
// (server/apply.ts) and their rows pushed into the core's calendar; its answers for its calendar rows and every row for
// the rebuild (server/calendar.ts); its route (server/http.ts: the posters and covers, the Letterboxd import file, a
// note, and the lookups and writes its command asks: server/writeRoutes.ts); the Films, Books and Listening tables
// (server/tabs.ts), which the Events page's Tables lists; its tools at the archive's MCP door
// (server/agents.ts: media_log, media_remove, media_lookup, media_list); the Films, Books and Listening kinds on the Events
// calendar (calendarKinds.ts, `calendar`: what the agents' door's calendar_day lists a day's films, books and sittings by);
// its work while the server runs, looking up the editions of what he listened to (server/editions.ts); its made-up films and books (fixtures/media.ts); and its lines of the privacy policy
// (server/privacy.ts). Its command is cli.ts (`npm run module -- media`). It has no page of its own: the Events pages show it, its page half (viewer.tsx)
// bringing only the three kinds' chips and look.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { artUrl } from "./wire.ts";
import { defineModule, type ModuleConnectors } from "life-archive/sdk/server.ts";
import { BOOKS, FILMS, LISTENING } from "./calendarKinds.ts";
import { manifest as audibleExport } from "./connectors/audible-export/manifest.ts";
import { manifest as audiobookshelf } from "./connectors/audiobookshelf/manifest.ts";
import { manifest as jellyfin } from "./connectors/jellyfin/manifest.ts";
import { manifest as letterboxdExport } from "./connectors/letterboxd-export/manifest.ts";
import { manifest as letterboxdRss } from "./connectors/letterboxd-rss/manifest.ts";
import { MEDIA_KINDS, type MediaEvent } from "./events.ts";
import { writeMadeUpMedia } from "./fixtures/media.ts";
import { mediaAgents } from "./server/agents.ts";
import { applyMedia, broughtMedia } from "./server/apply.ts";
import { mediaEvents } from "./server/calendar.ts";
import { MEDIA, MEDIA_DATABASE } from "./server/db.ts";
import { editionsWatch } from "./server/editions.ts";
import { mediaRoute } from "./server/http.ts";
import { jellyfinLines } from "./server/jellyfin.ts";
import { lookingFor } from "./server/log.ts";
import { MEDIA_PRIVACY } from "./server/privacy.ts";
import { BOOKS_TAB, FILMS_TAB, LISTENING_TAB } from "./server/tabs.ts";

/** A connector's main.ts, which the host runs in a process of its own. */
const main = (connector: string) => fileURLToPath(new URL(`./connectors/${connector}/main.ts`, import.meta.url));

/** Its connectors, with its own kinds of event and their checks, and how their imports land. */
const connectors: ModuleConnectors<MediaEvent> = {
  connectors: [
    { manifest: letterboxdRss, main: main("letterboxd-rss") },
    { manifest: letterboxdExport, main: main("letterboxd-export") },
    { manifest: audibleExport, main: main("audible-export") },
    { manifest: jellyfin, main: main("jellyfin") },
    { manifest: audiobookshelf, main: main("audiobookshelf") },
  ],
  kinds: MEDIA_KINDS,
  apply: applyMedia,
  brought: broughtMedia,
  // What an import of Jellyfin's plays did, or a dry run's would do: viewings joined or new, and whose time each takes.
  afterImport: async ({ connector, sourceId }, _settings, db) => jellyfinLines(db, connector, sourceId),
  dryRunSaid: (db, sourceId) => jellyfinLines(db, sourceOf(db, sourceId), sourceId),
};

/** The connector that made the import `sourceId`. */
const sourceOf = (db: DatabaseSync, sourceId: number) => (db.prepare("SELECT connector FROM source WHERE id = ?").get(sourceId) as { connector: string } | undefined)?.connector ?? "";

export default defineModule({
  id: MEDIA,
  database: MEDIA_DATABASE,
  connectors,
  routes: ({ db, folder, contentLog, calendar }) => mediaRoute(db, folder, contentLog, calendar),
  events: ({ db }) => mediaEvents(db),
  agents: (context) => mediaAgents(context),
  calendar: [FILMS, BOOKS, LISTENING],
  tabs: [FILMS_TAB, BOOKS_TAB, LISTENING_TAB],
  work: ({ db, folder, calendar }) => editionsWatch(db, lookingFor(folder), calendar),
  fixtures: {
    what: "made-up films and books over the last weeks, with made-up posters and covers",
    write: (dataDir, { db }) => writeMadeUpMedia(db, dataDir),
  },
  privacy: MEDIA_PRIVACY,
  demo: {
    // The made-up posters and covers the demo's tables draw, each kept at its own address (metadata alone: which there are).
    record: async (recorder) => {
      const db = new DatabaseSync(join(recorder.folder, "modules", MEDIA, MEDIA_DATABASE.file), { readOnly: true });
      try {
        const files = db.prepare("SELECT poster_file AS f FROM film UNION SELECT cover_file FROM book UNION SELECT cover_file FROM audiobook").all() as Array<{ f: string | null }>;
        await Promise.all(files.map(async ({ f }) => {
          if (f && !(await recorder.file(artUrl(f)))) throw new Error(`the media module's server had no answer for the made-up picture ${f}`);
        }));
      } finally {
        db.close();
      }
    },
  },
});
