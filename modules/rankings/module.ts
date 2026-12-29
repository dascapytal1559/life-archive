// The rankings module's server half (sdk/server.ts's defineModule): tier lists, a board each (Fish the first), and each
// person's ranking of a board, the owner's and those of the people he records them for, side by side on the Rankings
// page. Its database (server/store.ts: the boards, their items, who ranked and each place, with the rules every write
// keeps); the page's routes (server/http.ts: the boards, and the page's writes on a desk: an item placed, an item added, a
// ranking begun); its command, `npm run archive -- rankings` (server/commands.ts: the boards read out, and every write,
// a board made among them); its check of the data for `npm run check-data`; its made-up Fish board for the testing data
// and the demo (fixtures/rankings.ts); and its lines of the privacy policy (server/privacy.ts), its people's names
// handed to the privacy check by guardNames.ts. It pushes nothing into the calendar and has no table. The core finds
// this file by its place (server/modules/loader.ts) and loads it while the module is on; README.md says what it is.

import { defineModule } from "life-archive/sdk/server.ts";
import { writeMadeUpRankings } from "./fixtures/rankings.ts";
import { RANKINGS_COMMAND, RANKINGS_HELP, RANKINGS_OPTIONS, rankingsCommand } from "./server/commands.ts";
import { rankingsRoute } from "./server/http.ts";
import { RANKINGS_PRIVACY } from "./server/privacy.ts";
import { Rankings, RANKINGS_DATABASE } from "./server/store.ts";
import { RANKINGS, RANKINGS_API } from "./wire.ts";

export default defineModule({
  id: RANKINGS,
  database: RANKINGS_DATABASE,
  routes: ({ db }) => rankingsRoute(db),
  commands: {
    names: [RANKINGS_COMMAND],
    options: RANKINGS_OPTIONS,
    help: { structure: RANKINGS_HELP },
    run: async (_command, args, values, { db }) => rankingsCommand(db, args, values),
  },
  checkData: (db) => new Rankings(db).problems(),
  fixtures: {
    what: "a made-up Fish board, a dozen fish ranked S to E by you and by a made-up friend",
    write: async (_dataDir, { db }) => writeMadeUpRankings(db),
  },
  privacy: RANKINGS_PRIVACY,
  // The static demo keeps the page's one answer (docs/demo.md); it refuses every write.
  demo: { record: (recorder) => recorder.json(RANKINGS_API) },
});
