// The Inventory page in the console: its two views, its tabs, his setups first (Setups: SetupsView.tsx), at the page's
// own address, then the tiles (Things: InventoryView.tsx); each also answers at its section's address, so an old link to
// /inventory/setups still opens Setups. With the module's own stylesheets (inventory.tokens.css, the tiles' and the
// desk's colours; inventory.css, the tiles' look; setups.css, the desk's).

import type { View } from "life-archive/sdk/viewer.ts";
import { InventoryView } from "./InventoryView.tsx";
import { SetupsView } from "./SetupsView.tsx";
import "./inventory.tokens.css";
import "./inventory.css";
import "./setups.css";

/** The Inventory aspect's key in the registry, and its page's address. */
export const INVENTORY_ASPECT = "inventory";

/** The Inventory page's views, its tabs: the setups, then the tiles. */
export function inventoryViews(): View[] {
  return [
    {
      key: "inventory-setups",
      label: "Setups",
      aspects: [INVENTORY_ASPECT],
      section: "setups",
      blurb: "Your setups in your order: your desk as you see it from your chair, the rest as lists, then everything else.",
      component: () => <SetupsView />,
    },
    {
      key: "inventory-things",
      label: "Things",
      aspects: [INVENTORY_ASPECT],
      section: "things",
      blurb: "Every thing you own, want or once had, each with its picture.",
      component: () => <InventoryView />,
    },
  ];
}
