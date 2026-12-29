// The photos module's server half (sdk/server.ts's defineModule): the captain's Photos library as the Photos page's
// Cloud shows it (viewer.tsx), linked to and never copied. It keeps no file of a picture: it reads the library's facts
// as the server starts and every 15 minutes after, and its small pictures too from when something first asks for them
// (server/autoload.ts), through the module's own Mac app, which alone macOS lets into Photos (server/helper.ts,
// server/loader.ts), and holds what a load brings (each photo's facts, its
// tile and its small picture) in this process's memory (server/memory.ts) until the server stops; a photo at full size
// is fetched live by the same app. Its routes (server/http.ts) answer the page alone.
//
// The day reconcile (modules/reconcile/) joins his photos to the events they show; it reads them through this
// module's service (services.ts's PhotoPictures, server/pictures.ts): his photos of a day, their small pictures, which of
// a set the library no longer holds, and the days each later load gains photos on. Agents see each photo's facts
// (server/agents.ts's photos_facts: when, where, which camera), and the small pictures of exactly the photos he approved
// (photos_pictures_content, a content read, never one of his Hidden album).
//
// Its other two services, facts alone from its last load: the library's items by their original files'
// names (services.ts's PhotoLibraryNames, server/names.ts: when each was taken, its clock, its original's size), so the
// attached photos module can time a photo the owner sent without its EXIF by the library's record of it; and when and
// where each of his own photographs was taken (PhotoPlaces, server/places.ts), which the plans module reads.
//
// What it does not declare is part of what it is: no table, no calendar row of its own and no connector, so a picture of
// his camera roll, sensitive by his word of 7 December 2026 (server/privacy.ts), reaches an agent through one door alone,
// photos_pictures_content, which shows only the photos he approved to a key granted their content, each call kept in
// the trail, and never answers a picture of his Hidden album (and PhotoPictures, which hands the day reconcile's models
// on this Mac a day's pictures but none of his Hidden album, each read kept in the trail as its); module.test.ts
// holds it to that. Over a testing folder it paints made-up photographs into its memory as the server starts
// (fixtures/madeUp.ts), with a made-up day the day reconcile runs over (fixtures/madeUpDay.ts), which is all a test or
// the public demo ever shows: its part of the demo
// (server/demoRecord.ts) keeps the painted stand-ins alone, and refuses any folder without the made-up library's
// marker. The core finds this file by its place (server/modules/loader.ts) and loads it while the module is on;
// README.md says what the module is.

import { Effect, Layer } from "effect";
import { defineModule } from "life-archive/sdk/server.ts";
import { madeUpCount, writeMadeUpPhotos } from "./fixtures/madeUp.ts";
import { showMadeUpWithDay } from "./fixtures/madeUpDay.ts";
import { photosAgents } from "./server/agents.ts";
import { autoload } from "./server/autoload.ts";
import { recordPhotos } from "./server/demoRecord.ts";
import { helperUnready, launchHelper, runHelper } from "./server/helper.ts";
import { photosRoute } from "./server/http.ts";
import { PhotoMemory } from "./server/memory.ts";
import { photoLibraryNamesLayer } from "./server/names.ts";
import { photoPicturesLayer } from "./server/pictures.ts";
import { photoPlacesLayer } from "./server/places.ts";
import { PHOTOS_PRIVACY } from "./server/privacy.ts";
import { photosSettings } from "./server/rules.ts";
import { Tickets } from "./server/tickets.ts";
import { PHOTOS } from "./wire.ts";

/** This server's photos, and the tickets its Mac app works on: one of each for its routes and its work. */
const memory = new PhotoMemory();
const tickets = new Tickets();

const log = (line: string) => console.log(`[photos] ${line}`);

export default defineModule({
  id: PHOTOS,
  // Pictures to the archive's own pages, as friend map's messages are, each look kept in the trail (server/http.ts).
  routes: ({ contentLog }) => photosRoute(memory, tickets, contentLog, runHelper),
  // The library's items by their names, his own photographs' times and places, facts alone, from the last load (none
  // over the made-up library); and his photos of a day with their small pictures, for the day reconcile.
  services: ({ contentLog }) => Layer.mergeAll(photoLibraryNamesLayer(memory), photoPlacesLayer(memory), photoPicturesLayer(memory, contentLog)),
  // The photos' facts, and the small pictures of those he approved, never a hidden one (server/agents.ts).
  agents: () => photosAgents(memory),
  // Over a testing folder (its marker says so), the made-up photographs and the made-up day, painted as the server
  // starts, and nothing else is loaded. A real archive has no marker: it loads the Mac's library now and every 15
  // minutes while it runs.
  work: ({ folder }) =>
    Effect.gen(function* () {
      const count = yield* Effect.promise(() => madeUpCount(folder));
      if (count !== null) {
        showMadeUpWithDay(memory, count, photosSettings().colour);
        memory.setStatus({ state: "off" });
        return;
      }
      yield* autoload({ memory, tickets, settings: photosSettings, unready: () => helperUnready(), launch: (ticket) => launchHelper([ticket]), log, lazy: true });
    }),
  fixtures: {
    what: "a made-up photo library (painted stand-ins, nobody's photographs), for the Photos page's Cloud, with a made-up day for the day reconcile",
    write: (dataDir, _store, options) => writeMadeUpPhotos(dataDir, options?.crowd ? 6000 : 1800),
  },
  // The static demo keeps the made-up library's painted stand-ins alone (docs/demo.md).
  demo: { record: recordPhotos },
  privacy: PHOTOS_PRIVACY,
  // Nothing of the module's folder goes to the NAS: it keeps nothing of his there but the testing data's marker.
  backup: { databases: [], exclude: ["*"] },
});
