// How the Setups tab says a setup in words (Desk.tsx, SetupList.tsx): a thing's short name, a setup's heading, what a
// thing plugs into and by what, and its things in the order of what plugs into what, the top first.

import { countText, LOCALE } from "life-archive/sdk/viewer.ts";
import { itemName, type InventoryItem } from "../wire.ts";

/** A thing's short name on the desk: its name up to its first comma or bracket; its whole name is on its title. */
export const shortName = (item: Pick<InventoryItem, "what" | "brand" | "model">): string => {
  const name = itemName(item);
  return name.split(/\s*[,(]/)[0]!.trim() || name;
};

/** A setup's heading: its name, its first letter a capital ("Desk"). */
export const setupHeading = (setup: string): string => setup.charAt(0).toLocaleUpperCase(LOCALE) + setup.slice(1);

/** Whether every thing of `things` but `top` comes back to it, through what each plugs into. */
function allComeBackTo(top: InventoryItem, things: readonly InventoryItem[]): boolean {
  const byId = new Map(things.map((thing) => [thing.id, thing]));
  return things.every((thing) => {
    const seen = new Set<number>();
    for (let at: InventoryItem | undefined = thing; at !== undefined && !seen.has(at.id); at = at.into === null ? undefined : byId.get(at.into)) {
      if (at.id === top.id) return true;
      seen.add(at.id);
    }
    return false;
  });
}

/** What `thing` plugs into, as the phone's list says it under its name: "USB into Fictiport D9". */
export function linkWords(thing: InventoryItem, things: readonly InventoryItem[]): string {
  const host = thing.into === null ? undefined : things.find((one) => one.id === thing.into);
  if (host !== undefined) return `${thing.via ?? "Plugs"} into ${shortName(host)}`;
  if (thing.into !== null) return "Plugs into nothing on this desk";
  const plugged = things.filter((one) => one.into === thing.id).length;
  if (plugged === 0) return "Plugs into nothing";
  if (things.length > 2 && allComeBackTo(thing, things)) return "Everything comes back to it";
  return `${countText(plugged)} ${plugged === 1 ? "thing plugs" : "things plug"} into it`;
}

/** What `thing` plugs into, as its card on the desk tells a screen reader: "plugs into Fictiport D9 by USB". */
export function linkSaid(thing: InventoryItem, things: readonly InventoryItem[]): string {
  const host = thing.into === null ? undefined : things.find((one) => one.id === thing.into);
  if (host !== undefined) return `plugs into ${shortName(host)}${thing.via === null ? "" : ` by ${thing.via}`}`;
  if (thing.into !== null) return "plugs into nothing on this desk";
  const plugged = things.filter((one) => one.into === thing.id).length;
  return plugged === 0 ? "plugs into nothing" : `plugs into nothing; ${countText(plugged)} ${plugged === 1 ? "thing plugs" : "things plug"} into it`;
}

/** `things` in the order of what plugs into what: each top (plugging into nothing here) by number, then what plugs into it, and so on down. */
export function treeOrder(things: readonly InventoryItem[]): InventoryItem[] {
  const ids = new Set(things.map((thing) => thing.id));
  const out: InventoryItem[] = [];
  const seen = new Set<number>();
  const walk = (thing: InventoryItem) => {
    if (seen.has(thing.id)) return;
    seen.add(thing.id);
    out.push(thing);
    for (const child of things.filter((one) => one.into === thing.id).sort((a, b) => a.id - b.id)) walk(child);
  };
  for (const top of things.filter((thing) => thing.into === null || !ids.has(thing.into)).sort((a, b) => a.id - b.id)) walk(top);
  // A thing round a loop (none the archive keeps) is still listed, after the rest.
  for (const thing of things) walk(thing);
  return out;
}
