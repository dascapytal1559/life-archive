// The attached photos' server half (sdk/server.ts's defineModule): photos the owner's agents attach to his days and to
// the entries of his calendar, each kept whole, at its full quality. Its database (each photo's record: server/store.ts)
// and the originals beside it in its folder of the archive's folder (modules/entry-photos/photos/<day>/, which the NAS
// backup takes with the rest of the module's folder); its tools at the archive's MCP door (server/agents.ts:
// entry_photos_attach, entry_photos_caption, entry_photos_caption_remove, entry_photos_list, entry_photos_read, which
// answers the pictures, and entry_photos_remove); its routes for the
// archive's own pages (server/http.ts: a day's or an entry's photos as facts, and each picture, logged); its made-up
// photos for the testing data (fixtures/photos.ts), which are the public demo's too (server/demoRecord.ts, and demo.ts
// in the page); and its lines of the privacy policy (server/privacy.ts: the pictures
// personal, their facts open). It pushes nothing into the calendar: it keeps photos of the calendar's entries by their
// keys there, which stay a row's however the calendar is built again, and reads the calendar for where each entry is
// now (ModuleCalendar's rowsAt). Its page half (viewer.tsx) draws them beside an entry's fields in its drawer, and
// beside a day on the Events calendar and the Journal page. Its work (server/libraryTime.ts) times each photo whose
// file says nothing of when it was taken by Photos' record of the photo of its name, through the photos module's
// service (services.ts's PhotoLibraryNames, asked for optionally): as the server starts, once the library is read, and
// each time a read of it changes its names. It offers one service (services.ts's AttachedPhotoFiles,
// server/originals.ts): a photo's original by its number, which the inventory keeps as an item's picture. When an entry is
// erased for good (`rowsErased`) its photos go with it, so a later entry given that key shows none of them. README.md
// says what it is.

import { Effect, Option, Stream } from "effect";
import { defineModule } from "life-archive/sdk/server.ts";
import { writeMadeUpPhotos } from "./fixtures/photos.ts";
import { entryPhotosAgents } from "./server/agents.ts";
import { recordEntryPhotos } from "./server/demoRecord.ts";
import { entryPhotosRoute } from "./server/http.ts";
import { timeFromLibrary } from "./server/libraryTime.ts";
import { attachedPhotoFilesLayer } from "./server/originals.ts";
import { ENTRY_PHOTOS_PRIVACY } from "./server/privacy.ts";
import { ENTRY_PHOTOS_DATABASE, photoStore } from "./server/store.ts";
import { PhotoLibraryNames } from "./services.ts";
import { ENTRY_PHOTOS } from "./wire.ts";

const log = (line: string) => console.log(`[${ENTRY_PHOTOS}] ${line}`);

export default defineModule({
  id: ENTRY_PHOTOS,
  database: ENTRY_PHOTOS_DATABASE,
  routes: ({ db, folder, calendar, contentLog }) => entryPhotosRoute(photoStore(db, folder, calendar), contentLog),
  agents: (context) => entryPhotosAgents(context),
  // A photo he sent, its original by its number, for the inventory to keep as an item's picture (server/originals.ts).
  services: ({ db, folder, calendar, contentLog }) => attachedPhotoFilesLayer(photoStore(db, folder, calendar), contentLog),
  rowsErased: ({ db, folder, calendar }) => (keys) => void photoStore(db, folder, calendar).entriesErased(keys),
  // The photos with no time of their own timed by Photos' record, each time the library's names change (and once as it
  // is first read): those attached before the library held their photo, and those attached before this rule. With the
  // photos module off there is nothing to ask, and the work ends.
  work: ({ db, folder, calendar }) =>
    Effect.gen(function* () {
      const library = yield* Effect.serviceOption(PhotoLibraryNames);
      if (Option.isNone(library)) return;
      const store = photoStore(db, folder, calendar);
      yield* library.value.changes.pipe(
        Stream.runForEach(() =>
          timeFromLibrary(store).pipe(
            Effect.tap(({ looked, timed }) => (timed > 0 ? Effect.sync(() => log(`timed ${timed} of the ${looked} photos with no time of their own by Photos' record of them`)) : Effect.void)),
            Effect.catch((error) => Effect.sync(() => log(`the photos with no time could not be timed by Photos' record: ${error.message}`))),
          ),
        ),
      );
    }),
  fixtures: {
    what: "two made-up photos (drawn plates, nobody's photograph) attached to the made-up journal's day",
    write: (dataDir, { db }) => writeMadeUpPhotos(dataDir, db),
  },
  // The static demo keeps the made-up photos' facts and smaller versions (docs/demo.md).
  demo: { record: recordEntryPhotos },
  privacy: ENTRY_PHOTOS_PRIVACY,
});
