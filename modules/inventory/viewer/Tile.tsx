// One item's tile on the Inventory page (InventoryView.tsx): its picture on the tile's ground, its name (two lines of
// it at most, the whole of it on its title) and domain under it. The picture is the image as it came (a maker's
// product photo, a photo from his email), fitted whole inside the tile, never cropped or recoloured, loaded by the
// browser only as the tile nears the screen. An item with no picture yet, or one whose picture cannot be loaded, has a
// tile of the same shape with a ring of dots where it would stand.

import { useState } from "react";
import { isSomeoneElses, itemName, type InventoryItem } from "../wire.ts";

/** What the tile says beside its name: the domain it belongs to ("kitchen", "car"), and whose it is when someone else's ("Ada's, car"); its status is its heading. */
const placeOf = (item: InventoryItem): string => (isSomeoneElses(item) ? `${item.owner}'s, ${item.domain}` : item.domain);

export function Tile({ item }: { item: InventoryItem }) {
  return (
    <li className="card card--flush inv-tile" data-status={item.status}>
      {item.picture === null ? <Placeholder note="No picture yet" /> : <Picture item={item} url={item.picture.url} source={item.picture.source} />}
      <div className="inv-tile__words">
        <span className="inv-tile__name" title={itemName(item)}>
          {itemName(item)}
        </span>
        <span className="inv-tile__place">{placeOf(item)}</span>
      </div>
    </li>
  );
}

/** The item's picture, named for a screen reader by the item, its source on its title; the ring of dots if it cannot be loaded. */
function Picture({ item, url, source }: { item: InventoryItem; url: string; source: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Placeholder note="The picture could not be shown" />;
  return (
    <figure className="inv-tile__stage inv-tile__stage--picture" title={`Picture: ${source}`}>
      <img className="inv-tile__picture" src={url} alt={itemName(item)} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />
    </figure>
  );
}

/** Where an item with no picture would stand: a ring of dots on the ground. */
function Placeholder({ note }: { note: string }) {
  return (
    <div className="inv-tile__stage inv-tile__stage--empty">
      <Ring />
      <span className="inv-tile__none">{note}</span>
    </div>
  );
}

/** The ring of dots a thing with no picture shows where it would stand (its tile's, its card's on a desk, its row's). */
export function Ring() {
  const dots = Array.from({ length: 28 }, (_, i) => {
    const angle = (i / 28) * Math.PI * 2;
    return <circle key={i} cx={50 + Math.cos(angle) * 30} cy={42 + Math.sin(angle) * 9} r={i % 2 === 0 ? 1.1 : 0.7} />;
  });
  return (
    <svg className="inv-tile__ring" viewBox="0 0 100 75" aria-hidden="true">
      {dots}
    </svg>
  );
}
