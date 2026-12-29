// The inventory's server half (sdk/server.ts's defineModule): the things the owner owns, wants or once had, and his
// taste in his own words, as his agents file them, for them to read before recommending him anything; his setups (the
// things that work together, his desk: what plugs into what by which cable, and where each stands); and each thing's
// picture, which its tile on the Inventory page (viewer.tsx) shows. Its database (inventory.sqlite, opened by the core's
// runner, after the one-time move of the database it had as Gear: server/store.ts, server/gearMove.ts); its tools at
// the archive's MCP door (server/agents.ts: inventory_add, inventory_update, inventory_remove, inventory_list,
// inventory_profile; server/setupTools.ts: inventory_setup; and server/pictureTools.ts: inventory_picture and
// inventory_picture_remove, a picture from a web address, from his email or, through another module's service
// (services.ts), a photo he sent the agent); the Inventory page's routes, the items and their pictures' files, and its one
// write, a thing's places on its desk (server/http.ts, server/pictures.ts); its Inventory table, read-only, which the
// Events page's Tables lists (server/tab.ts); its made-up inventory for the testing data, two made-up pictures and a
// made-up desk among it (fixtures/); its lines of the privacy policy (server/privacy.ts: open, but a photo he
// sent an agent, shown back to that agent alone); and what the static demo keeps of its routes (its Inventory table's
// live reads are demo.ts). It pushes nothing into the calendar. README.md says what it is.

import { DatabaseSync } from "node:sqlite";
import { defineModule, moduleDatabaseFile } from "life-archive/sdk/server.ts";
import { writeMadeUpInventory } from "./fixtures/inventory.ts";
import { inventoryAgents } from "./server/agents.ts";
import { inventoryRoute } from "./server/http.ts";
import { INVENTORY_PRIVACY } from "./server/privacy.ts";
import { INVENTORY, INVENTORY_DATABASE, Inventory } from "./server/store.ts";
import { INVENTORY_TAB } from "./server/tab.ts";
import { ITEMS_URL, pictureUrl } from "./wire.ts";

export default defineModule({
  id: INVENTORY,
  database: INVENTORY_DATABASE,
  routes: ({ db, folder }) => inventoryRoute(db, folder),
  agents: (context) => inventoryAgents(context),
  tabs: [INVENTORY_TAB],
  fixtures: {
    what: "made-up inventory (kitchen things, a car, a car that is someone else's, a bike gone, and a desk of seven things, what plugs into what and where each stands, drawn arranged), two of them with a made-up picture, and a taste note",
    write: async (dataDir, { db }) => writeMadeUpInventory(db, dataDir),
  },
  demo: {
    // The Inventory page's items, and each picture's file, kept as the server answers them over the made-up inventory.
    record: async (recorder) => {
      await recorder.json(ITEMS_URL);
      const db = new DatabaseSync(moduleDatabaseFile(recorder.folder, INVENTORY, INVENTORY_DATABASE), { readOnly: true });
      try {
        await Promise.all([...new Inventory(db).pictures().values()].map((picture) => recorder.file(pictureUrl(picture.file))));
      } finally {
        db.close();
      }
    },
  },
  privacy: INVENTORY_PRIVACY,
});
