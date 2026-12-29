// How the inventory's tools (agents.ts, setupTools.ts) read what an agent gives and answer what is kept: his words as
// kept, a short field, an owner, a domain and a setup's name as written, a place's fields, and an item and a saying as answered.

import { Effect, InvalidInputError, isoAt, Schema, settings, ToolRefused, UnavailableError } from "life-archive/sdk/server.ts";
import { HIS_OWN, itemName, type Place } from "../wire.ts";
import { InventoryRefused, MOST, NO_SETUP, sourceWords, type Inventory, type Item, type ItemFacts, type Saying } from "./store.ts";

/** His words, as kept: line ends plain and the space around them taken off, nothing else changed; empty is none. */
export function wordsOf(words: string | undefined, what: string): string | null {
  if (words === undefined) return null;
  const clean = words.replace(/\r\n?/g, "\n").trim();
  if (clean === "") return null;
  if ([...clean].length > MOST.words) throw new InventoryRefused(`${what} is at most ${MOST.words} characters`);
  return clean;
}

/** A short field (what it is, a brand, a model, an owner, a cable), its spaces made one; empty is none. */
export function shortOf(text: string | undefined, what: "what" | "brand" | "model" | "owner" | "via"): string | null {
  if (text === undefined) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean === "") return null;
  if ([...clean].length > MOST[what]) throw new InventoryRefused(`${what} is at most ${MOST[what]} characters: ${JSON.stringify(clean.slice(0, 40))}…`);
  return clean;
}

/** An item's owner as kept: HIS_OWN for him, however he is named ("Me", his own name), else the person's name; empty is none. */
export function ownerOf(text: string | undefined): string | null {
  const owner = shortOf(text, "owner");
  return owner !== null && [HIS_OWN, settings().owner.name.toLowerCase()].includes(owner.toLowerCase()) ? HIS_OWN : owner;
}

/** A short free word as kept (a domain, a setup's name): lower-case, its spaces made one, of letters and digits. */
function wordOf(text: string, what: "domain" | "setup", like: string): string {
  const clean = text.replace(/\s+/g, " ").trim().toLowerCase();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} &'-]*$/u.test(clean) || [...clean].length > MOST[what]) {
    throw new InventoryRefused(`${what} ${JSON.stringify(text)} is not a short word (letters, digits, spaces and dashes, up to ${MOST[what]}): ${like}`);
  }
  return clean;
}

/** A domain as kept: kitchen, car, tech, outdoors. */
export const domainOf = (text: string): string => wordOf(text, "domain", "kitchen, car, tech, outdoors");

/** A setup's name as kept: desk, studio, living room; empty is none. */
export const setupOf = (text: string): string | null => (text.trim() === "" ? null : wordOf(text, "setup", "desk, studio, living room"));

/**
 * Item `before`'s setup facts with what an update gives: a field given wins (an empty setup or cable, or a null link or
 * places, clears it); one left out is kept while it stays in its setup, and goes when it moves to another or none, as a
 * cable goes when it plugs into nothing.
 */
export function setupFactsOf(before: Pick<ItemFacts, "setup" | "into" | "via" | "at">, given: { setup?: string; into?: number | null; via?: string; at?: readonly Place[] | null }): Pick<ItemFacts, "setup" | "into" | "via" | "at"> {
  const setup = given.setup === undefined ? before.setup : setupOf(given.setup);
  const kept = setup === before.setup ? before : NO_SETUP;
  const into = given.into === undefined ? kept.into : given.into;
  return {
    setup,
    into,
    via: given.via !== undefined ? shortOf(given.via, "via") : into === null ? null : kept.via,
    at: given.at === undefined ? kept.at : given.at === null ? null : [...given.at],
  };
}

/** A saying as the tools answer it. */
export const saidAnswer = (saying: Saying) => ({ said: saying.id, words: saying.words, told: isoAt(saying.toldAt) });

/** An item's owner as the tools answer it, none for one that names none. */
const ownerAnswer = (item: ItemFacts) => (item.owner === null ? {} : { owner: item.owner });

/** An item's setup facts as the tools answer them, none for an item in no setup. */
export const setupFactsAnswer = (item: ItemFacts) => (item.setup === null ? {} : { setup: item.setup, into: item.into, via: item.via, at: item.at });

/**
 * An item as the tools answer it: its facts (its owner when it names one), when he told it (and its status, when later), its setup's facts when it is
 * in one, what he said of it, and where its picture came from (null for none).
 */
export const itemAnswerWith = (inventory: Inventory) => (item: Item) => ({
  item: item.id,
  what: item.what,
  brand: item.brand,
  model: item.model,
  domain: item.domain,
  status: item.status,
  ...ownerAnswer(item),
  told: isoAt(item.toldAt),
  ...(item.statusToldAt === item.toldAt ? {} : { status_told: isoAt(item.statusToldAt) }),
  ...setupFactsAnswer(item),
  said: item.said.map(saidAnswer),
  picture: ((picture) => (picture === null ? null : sourceWords(picture.source)))(inventory.picture(item.id)),
});

/** A thing of a setup as the tools answer it: its number and name, whether he has it, its owner when it names one, what it plugs into by what, and its places. */
export const thingAnswer = (item: Item) => ({ item: item.id, name: itemName(item), status: item.status, ...ownerAnswer(item), into: item.into, via: item.via, at: item.at });

/** The facts of an item as inventory_update takes them: the call that sets them back (a word cleared is "", a link or places null). */
export const updateCall = (id: number, facts: Partial<ItemFacts>): string =>
  `inventory_update with ${JSON.stringify({ item: id, ...Object.fromEntries(Object.entries(facts).map(([key, value]) => [key, value ?? (key === "into" || key === "at" ? null : "")])) })}`;

/** `work`, which throws InventoryRefused or InvalidInputError (a `told` that is no instant) for what was asked wrong, with that as a refusal told after `nothing`. */
export const refusing = <T>(work: () => T, nothing: string): Effect.Effect<T, ToolRefused | UnavailableError> =>
  Effect.suspend((): Effect.Effect<T, ToolRefused | UnavailableError> => {
    try {
      return Effect.succeed(work());
    } catch (error) {
      if (error instanceof InventoryRefused || error instanceof InvalidInputError) return Effect.fail(new ToolRefused({ message: `${nothing}: ${error.message}` }));
      return Effect.fail(new UnavailableError(`the inventory could not be written: ${(error as Error).message}`));
    }
  });

export const Told = Schema.String.annotate({ description: "When his message arrived, an instant with its offset (2026-11-11T21:52:00+11:00); left out, the moment of this call. Kept as when he told it." });

/** A thing's place on its setup's desk, as an agent gives it (setupRules.ts holds its bounds). */
export const PlaceField = Schema.Struct({
  across: Schema.Number.annotate({ description: "Where the middle of its foot stands from the desk's left edge (0) to its right edge (1), as he sits at it." }),
  back: Schema.Number.annotate({ description: "Where its foot stands from the desk's back edge (0, the wall) to its front edge (1, his chair)." }),
  wide: Schema.Number.annotate({ description: "How wide it is, as a share of the desk's width (a 27-inch screen on a 1.6 m desk is about 0.38; at least 0.02)." }),
  up: Schema.optionalKey(Schema.Number.annotate({ description: "For a raised thing (a screen on its stand, a speaker on a riser): how high its foot stands, in shares of the desk's depth (0 to 1)." })),
  tall: Schema.optionalKey(Schema.Number.annotate({ description: "For a thing with no picture yet: its height as a share of its width (a keyboard about 0.2, a speaker about 1.4; 0.05 to 4). Its picture's own shape wins once it has one." })),
});

export const OwnerField = Schema.String.annotate({ description: `The one person who owns it, only when he says it is someone's alone: their name as he calls them ("Ada", for a car that is hers), or "${HIS_OWN}" for his alone. Left out when he does not say, or they own it together: most things name no owner.` });

export const SetupField = Schema.String.annotate({ description: "The setup it is in, a short free word, lower-case: desk, studio, living room. Reuse one inventory_profile lists before making a new one." });

export const IntoField = Schema.NullOr(Schema.Number).annotate({ description: "The number of the item it plugs into, in the same setup (the dock a screen plugs into, the laptop a dock plugs into); null for nothing." });

export const ViaField = Schema.String.annotate({ description: 'The cable or link it plugs in by, in a few words, as he names it or as it is: "Thunderbolt 5", "DisplayPort", "3.5 mm audio", "USB", "Bluetooth". A wireless one says so (Bluetooth, Wi-Fi, wireless, 2.4 GHz, AirPlay) and is drawn as one.' });

export const AtField = Schema.NullOr(Schema.Array(PlaceField)).annotate({
  description: "Where it stands on the setup's desk, a place for each of it (a pair of speakers has two), from his words of where it stands; null for not placed yet (the page lines it up along the desk's front edge until he drags it there).",
});
