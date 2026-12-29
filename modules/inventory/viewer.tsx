// The inventory's page half (sdk/viewer.ts): the Inventory aspect and its two views, the setups first, then the tiles
// (viewer/InventorySection.tsx), each item with its picture, which read the module's routes (wire.ts). The core's page finds this file by
// its place (viewer/modules.ts) and shows the aspect in the rail while the module is on; its manifest gives it no
// order, so it follows the pages that have one. The Inventory table is the server half's, on Events' Tables.

import { defineViewer } from "life-archive/sdk/viewer.ts";
import { INVENTORY_ICON } from "./icons.tsx";
import { TABLE_KIND } from "./wire.ts";
import { INVENTORY_ASPECT, inventoryViews } from "./viewer/InventorySection.tsx";

export default defineViewer({
  aspects: [
    {
      key: INVENTORY_ASPECT, label: "Inventory", icon: INVENTORY_ICON,
      blurb: "The things you own, want or once had, each with its picture, from your car to your rice cooker.",
    },
  ],
  views: inventoryViews(),
  tableIcons: { [TABLE_KIND]: INVENTORY_ICON },
});
