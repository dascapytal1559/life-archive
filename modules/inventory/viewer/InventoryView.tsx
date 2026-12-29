// The Inventory page (InventorySection.tsx): every item of the owner's inventory as a tile, its picture and its name
// under it (Tile.tsx), those he has first, then what he wants, then what he once had, then what is someone else's, each under its own heading. It
// reads the items once (wire.ts's ITEMS_URL); each picture is loaded by the browser as its tile nears the screen.

import { useEffect, useState } from "react";
import { getUrl, LOCALE } from "life-archive/sdk/viewer.ts";
import { isSomeoneElses, ITEMS_URL, type InventoryItem, type ItemsAnswer } from "../wire.ts";
import { Tile } from "./Tile.tsx";

/** The groups, in the page's order, with their headings: his by their status, then everything that is someone else's. */
const GROUPS: ReadonlyArray<{ heading: string; holds: (item: InventoryItem) => boolean }> = [
  ...([["owned", "Owned"], ["wanted", "Wanted"], ["gone", "Once had"]] as const).map(([status, heading]) => ({
    heading,
    holds: (item: InventoryItem) => item.status === status && !isSomeoneElses(item),
  })),
  { heading: "Someone else's", holds: isSomeoneElses },
];

export function InventoryView() {
  const [answer, setAnswer] = useState<ItemsAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    getUrl<ItemsAnswer>(ITEMS_URL, stop.signal).then(setAnswer, (error: unknown) => {
      if (!stop.signal.aborted) setProblem(error instanceof Error ? error.message : String(error));
    });
    return () => stop.abort();
  }, []);

  if (answer === null) return <p className="viewer__message">{problem === null ? "Loading…" : `The inventory could not be read: ${problem}`}</p>;
  if (answer.items.length === 0) return <p className="viewer__message">Nothing in the inventory yet: an agent files what you tell it you own, want or once had.</p>;
  const pictured = answer.items.filter((item) => item.picture !== null).length;
  return (
    <div className="inv">
      <p className="inv__lede">
        {answer.items.length.toLocaleString(LOCALE)} {answer.items.length === 1 ? "thing" : "things"}, {pictured.toLocaleString(LOCALE)} with a picture.
      </p>
      {GROUPS.map(({ heading, holds }) => {
        const items = answer.items.filter(holds);
        if (items.length === 0) return null;
        return (
          <section key={heading} className="inv__group" aria-label={heading}>
            <h2 className="inv__heading">
              {heading} <span className="inv__count">{items.length.toLocaleString(LOCALE)}</span>
            </h2>
            <ul className="inv__tiles">
              {items.map((item) => (
                <Tile key={item.id} item={item} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
