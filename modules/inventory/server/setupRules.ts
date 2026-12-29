// The rules a setup keeps (store.ts holds them on every write): what a thing's places may be, and how its things may
// plug into each other. A setup is no table of its own: it is the items that name it (`item.setup`), each with the item
// it plugs into in the same setup (`into`), the cable or link it plugs in by (`via`) and where it stands on the desk
// (`at`, a place for each of it: a pair has two).

import { PLACE_BOUNDS, type Place } from "../wire.ts";

/** An item's links, the part of it these rules read. */
export interface Links {
  id: number;
  setup: string | null;
  into: number | null;
  via: string | null;
  at: Place[] | null;
}

const MEASURES = ["across", "back", "wide", "up", "tall"] as const;

/** `value` to a thousandth, so a dragged place keeps no noise below what a desk could show. */
const thousandth = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * `value` read as a thing's places: a list of one to PLACE_BOUNDS.places, each with its across, back and wide, and its
 * up and tall when it has them, each measure within its bounds, rounded to a thousandth and kept in one order (so one
 * place is written one way, and a correction that moves nothing changes nothing). Throws `refused(why)` for any other.
 */
export function placesOf(value: unknown, refused: (why: string) => Error): Place[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > PLACE_BOUNDS.places) {
    throw refused(`a thing's places are a list of 1 to ${PLACE_BOUNDS.places} (a pair has two)`);
  }
  return value.map((one: unknown, i) => {
    if (typeof one !== "object" || one === null || Array.isArray(one)) throw refused(`place ${i + 1} is not a place: give across, back and wide`);
    const given = one as Record<string, unknown>;
    const unknownKey = Object.keys(given).find((key) => !(MEASURES as readonly string[]).includes(key));
    if (unknownKey !== undefined) throw refused(`place ${i + 1} has ${JSON.stringify(unknownKey)}, which a place has not: it has across, back, wide, and up and tall`);
    const place: Record<string, number> = {};
    for (const key of MEASURES) {
      const measure = given[key];
      if (measure === undefined && (key === "up" || key === "tall")) continue;
      const [least, most] = PLACE_BOUNDS[key];
      if (typeof measure !== "number" || !Number.isFinite(measure) || measure < least || measure > most) {
        throw refused(`place ${i + 1}'s ${key} is ${measure === undefined ? "missing" : JSON.stringify(measure)}: it is a number from ${least} to ${most}`);
      }
      place[key] = thousandth(measure);
    }
    return place as unknown as Place;
  });
}

/** Whether two lists of places (or none) are the same, as placesOf writes them. */
export const samePlaces = (a: Place[] | null, b: Place[] | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * What is wrong with `items`' links, the first found, or null when they hold: a thing plugs into another item that is
 * kept, not itself, in the same setup, and never round into itself; it has a cable only when it plugs into something,
 * and a place only in a setup.
 */
export function linkProblem(items: readonly Links[]): string | null {
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const item of items) {
    if (item.via !== null && item.into === null) return `item ${item.id} has a cable (via ${JSON.stringify(item.via)}) but plugs into nothing`;
    if (item.at !== null && item.setup === null) return `item ${item.id} has a place on a desk but is in no setup`;
    if (item.into === null) continue;
    if (item.into === item.id) return `item ${item.id} cannot plug into itself`;
    if (item.setup === null) return `item ${item.id} plugs into item ${item.into} but is in no setup`;
    const host = byId.get(item.into);
    if (host === undefined) return `item ${item.id} plugs into item ${item.into}, which is not kept`;
    if (host.setup !== item.setup) {
      return `item ${item.id} is in setup ${JSON.stringify(item.setup)} but item ${host.id}, which it plugs into, is ${host.setup === null ? "in none" : `in ${JSON.stringify(host.setup)}`}`;
    }
  }
  for (const start of items) {
    const seen = new Set<number>([start.id]);
    for (let at = start.into === null ? undefined : byId.get(start.into); at !== undefined; at = at.into === null ? undefined : byId.get(at.into)) {
      if (seen.has(at.id)) return `item ${start.id} plugs round into itself (through item ${at.id})`;
      seen.add(at.id);
    }
  }
  return null;
}
