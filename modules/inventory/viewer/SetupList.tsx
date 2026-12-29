// The phone's list under a setup's desk (Desk.tsx): each thing, its picture small (or the ring of dots of one with none)
// and its short name (a pair's "×2" beside it); with the setup's links shown, in the order of what plugs into what, the
// top first, each saying what it plugs into by what, and otherwise in the order filed. The thing lit on the desk is lit
// here too.

import { itemName, type InventoryItem } from "../wire.ts";
import { linkWords, shortName, treeOrder } from "./setupWords.ts";
import { Ring } from "./Tile.tsx";

export function SetupList({ things, lit, links }: { things: readonly InventoryItem[]; lit: number | null; links: boolean }) {
  return (
    <ol className="inv-desk__list">
      {(links ? treeOrder(things) : things).map((thing) => {
        const places = thing.at?.length ?? 1;
        return (
          <li key={thing.id} className={`inv-desk__row${lit === thing.id ? " inv-desk__row--lit" : ""}`}>
            <span className={`inv-desk__thumb${thing.picture === null ? "" : " inv-desk__thumb--picture"}`}>
              {thing.picture === null ? <Ring /> : <img src={thing.picture.url} alt="" draggable={false} decoding="async" />}
            </span>
            <span className="inv-desk__row-words">
              <span className="inv-desk__row-name" title={itemName(thing)}>
                {shortName(thing)}
                {places > 1 && <span className="inv-desk__pair"> ×{places}</span>}
              </span>
              {links && <span className="inv-desk__row-via">{linkWords(thing, things)}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
