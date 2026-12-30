// The places' server half (sdk/server.ts's defineModule): where each thing on the owner's calendar happened, its Where,
// from one place book of his (server/store.ts): each place's name, suburb, pin and a link that opens it in Google Maps,
// and which entry happened there, kept by the entry's key in the calendar as the attached photos and links are. Empty
// until he says: a place is set by his word (on the page, or to an agent) or an entry's own record, never guessed
// (server/where.ts). His words are looked up in his book and in Overture's open places list kept on his Mac
// (server/find.ts, server/overture.ts, downloaded by its command: cli.ts, server/download.ts), and nothing is asked of
// Google: only a place's own Google id is kept, from his Timeline or a Google Maps address he gave (server/google.ts).
// Each place set is copied into the calendar (ModuleCalendar's setWhere), and all of them again as the server starts
// (`work`), so every reader of the calendar says an entry's Where alike; an entry erased takes its place with it
// (`rowsErased`), so a later entry given its key starts with none. Its tools at the archive's MCP door
// (server/agents.ts), the services that tell the location history what the open list has about a stop on a walk and find
// the plans a place of it near a point by its name (services.ts, server/around.ts, server/byName.ts), its routes for the
// archive's own pages (server/http.ts), its made-up data (fixtures/places.ts),
// its part of the demo (server/demoRecord.ts, demo.ts) and its lines of the privacy policy (server/privacy.ts). Its page
// half (viewer.tsx) draws an entry's Where in its drawer, and lets him set it at a desk. README.md says what it is.

import { defineModule, Effect, Layer } from "life-archive/sdk/server.ts";
import { writeMadeUpPlaces } from "./fixtures/places.ts";
import { placesAgents } from "./server/agents.ts";
import { placesAroundLayer } from "./server/around.ts";
import { placesByNameLayer } from "./server/byName.ts";
import { recordPlaces } from "./server/demoRecord.ts";
import { placesRoute } from "./server/http.ts";
import { OVERTURE_FILE, OvertureCopy, overtureFile } from "./server/overture.ts";
import { PLACES_PRIVACY } from "./server/privacy.ts";
import { PLACES_DATABASE, PlaceBook } from "./server/store.ts";
import { Where } from "./server/where.ts";
import { PLACES } from "./wire.ts";

export default defineModule({
  id: PLACES,
  database: PLACES_DATABASE,
  routes: ({ db, folder, calendar }) => placesRoute(new Where(new PlaceBook(db), new OvertureCopy(overtureFile(folder)), calendar)),
  agents: (context) => placesAgents(context),
  // An erased entry's place goes with it (store.ts's forget); the calendar's copy of it is the core's to take out.
  rowsErased: ({ db }) => (keys) => new PlaceBook(db).forget(keys),
  services: ({ folder }) => {
    const list = new OvertureCopy(overtureFile(folder));
    return Layer.mergeAll(placesAroundLayer(list), placesByNameLayer(list));
  },
  // The calendar's copy of every place, made whole as the server starts: what the book says, whatever was copied before.
  work: ({ db, folder, calendar }) =>
    Effect.sync(() => {
      try {
        new Where(new PlaceBook(db), new OvertureCopy(overtureFile(folder)), calendar).copyAll();
      } catch (error) {
        console.error("The places could not be copied into the calendar, so its Where is as it was until the server next starts:", (error as Error).message);
      }
    }),
  fixtures: {
    what: "a made-up open places list for the made-up town, a place book of two places, and where two of the logbook's made-up entries happened",
    write: async (dataDir, { db }) => writeMadeUpPlaces(dataDir, db),
  },
  // The static demo keeps the made-up places (docs/demo.md).
  demo: { record: recordPlaces },
  privacy: PLACES_PRIVACY,
  // The core opens the place book and takes it by itself; the open list is the world's, downloaded again at any time.
  backup: { databases: [], exclude: [`${OVERTURE_FILE}*`] },
});
