// The rail's order: the captain may put the aspects in an order of his own (Console.tsx's rail, the seam's links,
// ../ui/links.tsx, which draw it and change it).
// It is kept on this device alone (ORDER_KEY in localStorage, as the look is): an order is a matter of one screen's
// habits. The archive keeps a copy of the last one chosen on any screen (railCopy.ts), which the console never reads
// back, for a demo built on this Mac with its owner's workspace (viewer/workspace.ts). Only the aspects move;
// an aspect's views keep the registry's order under it. What is kept is the aspects' keys; an aspect the console has
// since dropped (or renamed) is forgotten, and one added since sits where the registry puts
// it, after the aspect it follows there.
// Only his life's pages are put in order (the rail's first group, registry.ts's railGroups): the archive's own pages at
// the rail's foot (Modules) are always there and never in an order kept or sent, and an order that names one (none
// should) is read without it, as a key the pages it orders do not have.
// The phone's list of pages shows the same order but do not change it (by the captain's word).

import type { Aspect } from "./registry.ts";

/** Where the order is kept on this device. */
export const ORDER_KEY = "life-archive.console.order";

/** The keys an order kept on this device names, in its order; none for nothing kept or anything unreadable. */
export function storedKeys(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const keys: unknown = JSON.parse(stored);
    return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The aspects in the order `keys` names: each it names that the console has, once, in that order, and each it does not
 * name placed after the aspect it follows in the registry (first, if it is the registry's first).
 */
export function orderAspects(keys: readonly string[], aspects: readonly Aspect[]): Aspect[] {
  const known = new Map(aspects.map((aspect) => [aspect.key, aspect] as const));
  const ordered: Aspect[] = [];
  for (const key of keys) {
    const aspect = known.get(key);
    if (aspect && !ordered.includes(aspect)) ordered.push(aspect);
  }
  aspects.forEach((aspect, at) => {
    if (ordered.includes(aspect)) return;
    const after = at === 0 ? -1 : ordered.indexOf(aspects[at - 1]);
    ordered.splice(after + 1, 0, aspect);
  });
  return ordered;
}

/** Whether `ordered` is the registry's own order. */
export const isDefaultOrder = (ordered: readonly Aspect[], aspects: readonly Aspect[]) =>
  ordered.length === aspects.length && ordered.every((aspect, at) => aspect.key === aspects[at].key);

/** What to keep for an order: its keys, or nothing (null) for the registry's own, so a new default reaches him. */
export const orderToStore = (ordered: readonly Aspect[], aspects: readonly Aspect[]): string | null =>
  isDefaultOrder(ordered, aspects) ? null : JSON.stringify(ordered.map((aspect) => aspect.key));
