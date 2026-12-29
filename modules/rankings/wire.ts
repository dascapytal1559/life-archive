// What both of the rankings module's halves share: its id, its page's key, its routes' addresses, the one answer the
// Rankings page draws and what the page writes back. Neither half imports the other's files.
//
// A board is a tier list: what it ranks (its items: fish), its tiers from best to worst (S to E, unless the board was
// made with others), and each person's ranking of its items, the owner's among them. A place is one item in one
// person's ranking: its tier, the tier beside it they were torn with when they were ("A or B": `between`, shown
// "A/B"), and a few words of theirs on it ("about $70/kg"). An item a ranking has not placed is not ranked yet there.
//
//   GET  RANKINGS_API          -> RankingsAnswer: every board, its items, and each person's ranking of them
//   POST PLACE_URL     <- PlaceBody     an item placed in a person's ranking, moved, or taken out of it  -> RankingsAnswer
//   POST ITEMS_URL     <- ItemBody      an item added to a board                                        -> RankingsAnswer
//   POST RANKINGS_URL  <- RankingBody   a person's ranking of a board begun, nothing placed yet         -> RankingsAnswer

import { moduleApi } from "life-archive/sdk/wire.ts";

/** Its id: its folder's name under modules/. */
export const RANKINGS = "rankings";

/** Its page's key in the rail and the console's address (/life-archive/rankings). */
export const RANKINGS_ASPECT = "rankings";

/** Its routes, under the modules' API: the boards (RankingsAnswer). */
export const RANKINGS_API = moduleApi(RANKINGS);

/** Where the page places an item in a ranking (PlaceBody). */
export const PLACE_URL = `${RANKINGS_API}/place`;

/** Where the page adds an item to a board (ItemBody). */
export const ITEMS_URL = `${RANKINGS_API}/items`;

/** Where the page begins a person's ranking of a board (RankingBody). */
export const RANKINGS_URL = `${RANKINGS_API}/rankings`;

/** A board's tiers when it is made without others: S, the best, to E. */
export const DEFAULT_TIERS: readonly string[] = ["S", "A", "B", "C", "D", "E"];

/** Who ranked: the owner (no name: "You" on the page) or someone else, by the name the owner gave them. */
export interface RankerShown {
  id: number;
  name: string | null;
}

/** One item in one ranking: its tier, the tier beside it they were torn with, and their few words on it. */
export interface PlaceShown {
  item: number;
  tier: string;
  between: string | null;
  note: string | null;
}

/** One person's ranking of a board: who, the day it was ranked, and its places, best tier first, each tier as told. */
export interface RankingShown {
  ranker: RankerShown;
  day: string;
  places: PlaceShown[];
}

/** An item of a board: a fish. */
export interface ItemShown {
  id: number;
  name: string;
}

/** A board: its key (its address's `board`), its name, its tiers best first, its items as added, and its rankings, the owner's first. */
export interface BoardShown {
  key: string;
  name: string;
  tiers: string[];
  items: ItemShown[];
  rankings: RankingShown[];
}

/** GET RANKINGS_API: every board, in the order made. */
export interface RankingsAnswer {
  boards: BoardShown[];
}

/** POST PLACE_URL: item `item` placed in ranker `ranker`'s ranking of board `board` at `tier` (null takes it out), torn with `between`, with `note`. */
export interface PlaceBody {
  board: string;
  ranker: number;
  item: number;
  tier: string | null;
  between: string | null;
  note: string | null;
}

/** POST ITEMS_URL: an item called `name` added to board `board`. */
export interface ItemBody {
  board: string;
  name: string;
}

/** POST RANKINGS_URL: the ranking of board `board` by the person called `name` begun (null: the owner's). */
export interface RankingBody {
  board: string;
  name: string | null;
}

/**
 * The key a ranker's, an item's or a tier's name is matched by, the one rule the store, its tables' unique keys and the
 * page share: NFC, spaces trimmed and runs of them made one, then lower-cased by Unicode's default mapping
 * (toLowerCase, never the locale's), so "Émile" and "émile" are one name.
 */
export const foldName = (name: string): string => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** A ranker as the page names them: "You" for the owner. */
export const rankerName = (ranker: RankerShown): string => ranker.name ?? "You";

/** Whose a ranking is, in a sentence's middle: "your", "Mira's". */
export const rankerWhose = (ranker: RankerShown): string => (ranker.name === null ? "your" : `${ranker.name}'s`);

/** Whether `between` is a tier next to `tier` among `tiers`, as a place torn between two must be. */
export const besideIn = (tiers: readonly string[], tier: string, between: string): boolean => {
  const at = tiers.indexOf(tier);
  const other = tiers.indexOf(between);
  return at >= 0 && other >= 0 && Math.abs(at - other) === 1;
};

/** A place's tier as the page writes it: "A", or "A/B" for one torn between A and B, the better first, wherever it was placed. */
export const tierMark = (tiers: readonly string[], place: Pick<PlaceShown, "tier" | "between">): string => {
  if (place.between === null) return place.tier;
  const [better, worse] = tiers.indexOf(place.tier) < tiers.indexOf(place.between) ? [place.tier, place.between] : [place.between, place.tier];
  return `${better}/${worse}`;
};
