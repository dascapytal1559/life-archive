// What the Inventory page and the module's server half say to each other (server/http.ts), under the module's own
// address: the items as the page shows them, a tile each and a thing on its setup's desk, each picture's file, named
// by its SHA-256, so its address never answers two files and the browser keeps it as long as it likes, and the page's
// one write, a thing's places on its desk (Arrange).
//
//   GET INVENTORY_API/items                      -> ItemsAnswer: every item's facts and its picture's, never his words
//   GET INVENTORY_API/pictures/<sha256>.<ext>    -> the picture's file, as it came
//   PUT INVENTORY_API/items/<id>/at   PlacesBody -> ItemsAnswer: the thing's places set (or none), kept as a correction by the page

import { moduleApi } from "life-archive/sdk/wire.ts";

/** The kind of the Inventory table on the Events page's Tables (server/tab.ts), and its icon's key there (viewer.tsx). */
export const TABLE_KIND = "inventory";

/** The inventory module's routes. */
export const INVENTORY_API = moduleApi("inventory");

/** Where the page reads the items. */
export const ITEMS_URL = `${INVENTORY_API}/items`;

/** Where a picture's file is answered, under INVENTORY_API. */
export const PICTURES_PATH = "/pictures/";

/** The types of picture kept: those every browser draws. */
export type PictureType = "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "image/avif";

/** A picture's file name: its SHA-256, in lower-case hex, and its type's extension. */
export const PICTURE_FILE = /^[0-9a-f]{64}\.(jpg|png|webp|gif|avif)$/;

/** Where the picture in `file` is read. */
export const pictureUrl = (file: string): string => `${INVENTORY_API}${PICTURES_PATH}${file}`;

/** An item's picture as the page has it: where to read it, and where it came from in words (a web address, or his email). */
export interface ItemPicture {
  url: string;
  source: string;
}

/**
 * Where a thing stands on its setup's desk, as shares of the desk seen from his chair: `across` from its left edge to
 * the middle of the thing's foot, `back` from its back edge to that foot, and `wide`, the thing's width. A raised thing
 * (a screen on its stand) says how high it stands, `up`, in shares of the desk's depth; a thing with no picture yet may
 * say its shape, `tall`, its height as a share of its width, until its picture gives its own.
 */
export interface Place {
  across: number;
  back: number;
  wide: number;
  up?: number;
  tall?: number;
}

/** The bounds of a thing's places: how many it may have (a pair has two), and each measure's least and most. */
export const PLACE_BOUNDS = {
  places: 4,
  across: [0, 1],
  back: [0, 1],
  wide: [0.02, 1],
  up: [0, 1],
  tall: [0.05, 4],
} as const;

/**
 * How big a setup's surface is drawn, as a share of the widest the page draws one: whole for a desk, less for a smaller
 * surface (a coffee counter at half a desk's width is 0.5), and never less than `least`, so its cards still hold their names.
 */
export const SETUP_SIZE = { least: 0.25, whole: 1 } as const;

/**
 * How the Setups tab draws a setup: `arranged`, as its desk seen from his chair, each thing where it stands; or `list`,
 * its things as the Things tab's tiles side by side. A setup is a list unless he says otherwise.
 */
export const SETUP_VIEWS = ["arranged", "list"] as const;
export type SetupView = (typeof SETUP_VIEWS)[number];
export const DEFAULT_SETUP_VIEW: SetupView = "list";

/**
 * How a setup is drawn on the Setups tab: its surface's size (SETUP_SIZE), its view, and its place in the tab's order
 * (1 first; null for none given: those come after the ordered ones, by name).
 */
export interface SetupLook {
  size: number;
  view: SetupView;
  order: number | null;
}

/** A setup's look when nothing was set of it: a list as wide as a desk, in no place of the order. */
export const PLAIN_LOOK: SetupLook = { size: SETUP_SIZE.whole, view: DEFAULT_SETUP_VIEW, order: null };

/** The owner of an item that is his alone, where any other owner is a person's name. */
export const HIS_OWN = "me";

/** Whether an item is someone else's: it names an owner, and not him. One that names no owner is his, or his with someone. */
export const isSomeoneElses = (item: { owner: string | null }): boolean => item.owner !== null && item.owner !== HIS_OWN;

/** An item as the page shows it: its facts, its setup's (null for none), and its picture or null for one with none yet. */
export interface InventoryItem {
  id: number;
  what: string;
  brand: string | null;
  model: string | null;
  domain: string;
  status: "owned" | "wanted" | "gone";
  /** The one person who owns it: HIS_OWN for him alone, else someone's name; null for none named (his, or owned together). */
  owner: string | null;
  /** When he first told it, ms. */
  toldAt: number;
  /** The setup it is in, a short lower-case word ("desk"), or null for none. */
  setup: string | null;
  /** The item it plugs into, in the same setup, or null for none. */
  into: number | null;
  /** The cable or link it plugs in by, in a few words ("Thunderbolt 5", "Bluetooth"), or null when not said. */
  via: string | null;
  /** Where it stands on its setup's desk, a place for each of it (a pair has two), or null for not placed yet. */
  at: Place[] | null;
  /** Its place among its setup's things, from 1, in the order he gave them; null for none (they come after, by number). */
  rank: number | null;
  picture: ItemPicture | null;
}

/**
 * GET ITEMS_URL: every item, those he has first, then those he wants, then those gone, each in the order told; and
 * every setup kept, by name, with how it is drawn (SetupLook).
 */
export interface ItemsAnswer {
  items: InventoryItem[];
  setups: Array<{ setup: string } & SetupLook>;
}

/** Where the page sets item `id`'s places on its desk. */
export const placesUrl = (id: number): string => `${ITEMS_URL}/${id}/at`;

/** The page's places for a thing, all of them at once (a pair's two), as Arrange left them; null for none (an undo of its first). */
export interface PlacesBody {
  at: Place[] | null;
}

/**
 * An item's name on its tile: its brand and model when he gave a model ("Examplecraft R5 induction"), else its brand
 * and what it is ("Velosample road bike"), else what it is ("chef's knife").
 */
export const itemName = (item: Pick<InventoryItem, "what" | "brand" | "model">): string =>
  [item.brand, item.model ?? item.what].filter((part) => part !== null).join(" ");

/** Things of one setup in its order: by their places in it, from 1, then those with none, by number. */
export const inSetupOrder = (a: { id: number; rank: number | null }, b: { id: number; rank: number | null }): number =>
  a.rank === b.rank ? a.id - b.id : a.rank === null ? 1 : b.rank === null ? -1 : a.rank - b.rank;
