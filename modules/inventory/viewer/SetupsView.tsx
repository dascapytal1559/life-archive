// The Inventory page's Setups tab, its first (InventorySection.tsx): each setup of the owner's things in the order he
// gave them, from the items it reads once (wire.ts's ITEMS_URL). A setup drawn arranged is its desk seen from his chair
// (Desk.tsx); any other is a list, its things as the Things tab's tiles side by side in the order he gave them
// (SetupTiles.tsx). After them comes Miscellaneous, everything he has that is in no setup, and last, set apart from what
// he owns, the Wish list, everything he wants. Only what he owns is drawn in a setup: a thing gone or wanted keeps its
// setup as history, and what is gone is on the Things tab alone. An agent files a setup from his words; he places each
// thing on an arranged one by dragging it there (Arrange).

import { useEffect, useState } from "react";
import { countText, getUrl } from "life-archive/sdk/viewer.ts";
import { inSetupOrder, ITEMS_URL, PLAIN_LOOK, type InventoryItem, type ItemsAnswer, type SetupLook } from "../wire.ts";
import { SetupDesk } from "./Desk.tsx";
import { SetupTiles } from "./SetupTiles.tsx";

/** The heading of what he wants, drawn last. */
export const WISH_LIST = "Wish list";

/** The heading of what he has in no setup, drawn after every setup. */
export const MISCELLANEOUS = "Miscellaneous";

/**
 * The setups of `answer`, each with the things he owns in it in the order he gave them and how it is drawn: those given a
 * place in the order first, by it, then the rest, each by name.
 */
export function setupsOf(answer: ItemsAnswer): Array<{ setup: string; things: InventoryItem[]; look: SetupLook }> {
  const setups = new Map<string, InventoryItem[]>();
  for (const item of answer.items) {
    if (item.setup === null || item.status !== "owned") continue;
    setups.set(item.setup, [...(setups.get(item.setup) ?? []), item]);
  }
  const looks = new Map(answer.setups.map(({ setup, ...look }) => [setup, look]));
  const rank = (look: SetupLook) => look.order ?? Number.POSITIVE_INFINITY;
  return [...setups]
    .map(([setup, things]) => ({ setup, things: things.sort(inSetupOrder), look: looks.get(setup) ?? PLAIN_LOOK }))
    .sort((a, b) => rank(a.look) - rank(b.look) || a.setup.localeCompare(b.setup));
}

/** The Wish list: every thing he wants, in a setup or not, in the order the items came. */
export const wishListOf = (items: readonly InventoryItem[]): InventoryItem[] => items.filter((item) => item.status === "wanted");

/** What falls to Miscellaneous: every thing he has that is in no setup, in the order the items came. */
export const miscellaneousOf = (items: readonly InventoryItem[]): InventoryItem[] => items.filter((item) => item.setup === null && item.status === "owned");

/**
 * `links`: whether each desk shows what plugs into what (its cables and their words, and the link in its cards' and
 * list's words). Off for now at the owner's word: the links are still filed and kept, so turning it on shows them again.
 */
export function SetupsView({ links = false }: { links?: boolean }) {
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
  const setups = setupsOf(answer);
  const wanted = wishListOf(answer.items);
  const rest = miscellaneousOf(answer.items);
  if (setups.length === 0 && wanted.length === 0 && rest.length === 0) {
    return <p className="viewer__message">Nothing in the inventory yet: an agent files what you tell it you own, want or once had.</p>;
  }
  const things = setups.reduce((sum, one) => sum + one.things.length, 0);
  const waiting = setups.reduce((sum, one) => sum + (one.look.view === "arranged" ? one.things.filter((thing) => thing.at === null).length : 0), 0);
  return (
    <div className="inv">
      {setups.length === 0 ? (
        <p className="inv__lede">No setup yet: tell an agent how your things work together (the laptop on its dock, the screen and speakers on the dock) and it files them as one.</p>
      ) : (
        <p className="inv__lede">
          {countText(setups.length)} {setups.length === 1 ? "setup" : "setups"}, {countText(things)} {things === 1 ? "thing" : "things"}
          {waiting > 0 ? `, ${countText(waiting)} not placed yet` : ""}
          {rest.length > 0 ? `, ${countText(rest.length)} more in ${MISCELLANEOUS}` : ""}
          {wanted.length > 0 ? `, ${countText(wanted.length)} on the ${WISH_LIST}` : ""}.
        </p>
      )}
      {setups.map(({ setup, things: ofIt, look }) =>
        look.view === "arranged" ? (
          <SetupDesk key={setup} name={setup} things={ofIt} size={look.size} links={links} onItems={setAnswer} />
        ) : (
          <SetupTiles key={setup} name={setup} things={ofIt} />
        ),
      )}
      {rest.length > 0 && <SetupTiles name={MISCELLANEOUS} things={rest} />}
      {wanted.length > 0 && (
        <div className="inv__wanted">
          <SetupTiles name={WISH_LIST} things={wanted} />
        </div>
      )}
    </div>
  );
}
