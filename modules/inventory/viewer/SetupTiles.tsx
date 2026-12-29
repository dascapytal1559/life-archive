// A setup drawn as a list on the Setups tab (SetupsView.tsx), and Miscellaneous and the Wish list after them: its
// heading with how many things it holds, then its things as the Things tab's tiles (Tile.tsx), side by side, as many
// across as fit at no less than 240 px and two across on a phone (inventory.css), in the order given.

import { countText } from "life-archive/sdk/viewer.ts";
import type { InventoryItem } from "../wire.ts";
import { setupHeading } from "./setupWords.ts";
import { Tile } from "./Tile.tsx";

export function SetupTiles({ name, things }: { name: string; things: readonly InventoryItem[] }) {
  const heading = setupHeading(name);
  return (
    <section className="inv__group" aria-label={heading}>
      <h2 className="inv__heading">
        {heading} <span className="inv__count">{countText(things.length)}</span>
      </h2>
      <ul className="inv__tiles inv__tiles--setup">
        {things.map((item) => (
          <Tile key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}
