// What the Inspirations page's Map tab and its server say to each other (/life-archive/api/inspirations/map/...,
// server/mapHttp.ts): the map of a set of inspirations (each item a point, placed by what its words mean, coloured by
// the cluster it sits in, each cluster named), and a feeling search over it. Two sets: his own items (`real`), and a
// made-up set (`made-up`, fixtures/madeUpMap.ts) that shows what full captions would do, never mixed with his.

import { INSPIRATIONS_API } from "./wire.ts";

/** Where the map's routes answer, under the inspirations' own. */
export const MAP_API = `${INSPIRATIONS_API}/map`;

/** The sets a map is made of: his items, or the made-up ones. */
export const MAP_SETS = ["real", "made-up"] as const;
export type MapSet = (typeof MAP_SETS)[number];

export const isMapSet = (value: unknown): value is MapSet => MAP_SETS.includes(value as MapSet);

/** A picture to show for a point: one of his kept files, or a made-up item's two colours (it has no picture). */
export type MapPicture = { fileId: number } | { url: string } | { colours: readonly [string, string] } | null;

/** One item on the map: where it sits (0 to 1 both ways), its cluster, and enough to label it. */
export interface MapPoint {
  item: number;
  x: number;
  y: number;
  cluster: number;
  name: string;
  /** Whether it has his own words: the points with a caption are drawn larger. */
  captioned: boolean;
  /** What it is (post, reel, tweet, video, article, image...): its placeholder's glyph when it has no picture. */
  form: string;
  /** Its picture's version (the start of its content hash), for its thumbnail's address; null when it has none. */
  thumb: string | null;
  /** Its place in the map's atlas (page × MapAtlas.perPage + cell); null when it has no picture. */
  tile: number | null;
}

/** The map's small pictures in pages, a few hundred tiles to each (MapPoint.tile says which): each page's key, for its address. */
export interface MapAtlas {
  /** A tile's side, in pixels, and how many there are to a row and to a page. */
  cell: number;
  columns: number;
  perPage: number;
  pages: string[];
}

/** A cluster: its number, the name and the few lines the AI gave it from its nearest members, and how many it holds. */
export interface MapCluster {
  n: number;
  name: string;
  blurb: string;
  size: number;
}

/** Where the work on a set stands: its texts, its vectors and its clusters. */
export interface MapStatus {
  set: MapSet;
  /** Items on the map's set (his hidden ones aside). */
  items: number;
  /** His items alone: how many the AI has described, how many wait, how many it gave up on, how many have nothing to describe. */
  described: { done: number; waiting: number; failed: number; none: number } | null;
  /** Items whose vector is made from their words as they are now. */
  embedded: number;
  /** The embeddings model, and whether it can run: null when it can, else why not. */
  embedder: { model: string; unavailable: string | null };
  /** The clusters as last made: when, how many, from how many items, by what method, and who named them. */
  map: { madeAt: number; k: number; items: number; method: string; namedBy: string; stale: boolean } | null;
}

/** What GET /map answers: the set's status, its clusters and its points. */
export interface MapAnswer {
  status: MapStatus;
  clusters: MapCluster[];
  points: MapPoint[];
  /** The points' pictures as atlas pages; null when none has one (the made-up set). */
  atlas: MapAtlas | null;
}

/** An item's thumbnail (server/mapHttp.ts's /map/thumbs): `close` (320 px) unless said, at its picture's version when known. */
export const thumbUrl = (set: MapSet, item: number, version: string | null, size: "tile" | "close" = "close"): string =>
  `${MAP_API}/thumbs/${item}?${new URLSearchParams({ set, size, ...(version ? { v: version } : {}) })}`;

/** An atlas page at its key (server/mapHttp.ts's /map/atlas). */
export const atlasUrl = (set: MapSet, page: number, key: string): string => `${MAP_API}/atlas/${page}?${new URLSearchParams({ set, key })}`;

/** One item opened from the map: everything its words are made of, and its picture. */
export interface MapItem {
  set: MapSet;
  item: number;
  name: string;
  platform: string;
  form: string;
  link: string | null;
  author: string | null;
  /** His words. */
  caption: string;
  /** The post's own words (a page's description, a post's text). */
  postText: string | null;
  /** The AI's description of it: what it shows, its mood, colour, motion and feel; null until written. */
  description: { text: string; model: string; at: number } | null;
  tags: string[];
  aiTags: string[];
  picture: MapPicture;
  cluster: MapCluster | null;
}

/** One item a feeling search found: how near it is (cosine, -1 to 1), and its cluster. */
export interface MapHit {
  item: number;
  name: string;
  score: number;
  cluster: number | null;
  caption: string;
  description: string | null;
  picture: MapPicture;
}

/** What GET /map/search answers: the nearest items, best first, and the clusters nearest the words, with how many of the hits each holds. */
export interface MapSearchAnswer {
  set: MapSet;
  q: string;
  hits: MapHit[];
  clusters: Array<{ n: number; name: string; closeness: number; hits: number }>;
}
