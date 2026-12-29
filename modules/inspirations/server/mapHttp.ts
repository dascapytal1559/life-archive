// The Map tab's routes, under the inspirations' (http.ts hands them every path under /map; mapWire.ts's MAP_API):
//
//   GET    /map?set=real|made-up                  -> MapAnswer: where the work stands, the clusters and every point
//   GET    /map/items/:n?set=                     -> MapItem: one item's words, description, picture and cluster
//   GET    /map/search?set=&q=&limit=             -> MapSearchAnswer: the items nearest the words, best first, and the
//                                                    clusters nearest them (the words embedded on this Mac, as a search)
//   GET    /map/thumbs/:n?set=&size=tile|close&v= -> an item's kept picture as a small square WebP (thumbs.ts), made
//                                                    the first time it is asked for and kept on disk
//   GET    /map/atlas/:page?set=&key=             -> a page of the map's tiles in one WebP (MapAnswer.atlas), or 404
//                                                    when the map's pictures have changed since the key was given
//   POST   /map/again {set}                       -> MapStatus: the set's map asked to be made again (the server's
//                                                    next look makes it); a write from the page itself, as every one
//
// The status, the map and an item are plain reads of the map's tables (mapStore.ts) and the made-up set's fixture;
// the search asks the Embedder (embedder.ts) for its words' vector. The made-up set has no pictures.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { Effect } from "effect";
import { InvalidInputError, NotFoundError, readJson, sendJson } from "life-archive/sdk/server.ts";
import { MADE_UP_MAP } from "../fixtures/madeUpMap.ts";
import { isMapSet, type MapAnswer, type MapCluster, type MapItem, type MapPicture, type MapSearchAnswer, type MapSet, type MapStatus } from "../mapWire.ts";
import { dot } from "./cluster.ts";
import { Embedder, type EmbedderApi } from "./embedder.ts";
import { InspirationMap, type RealItem } from "./mapStore.ts";
import { basisOf, type ItemWords } from "./mapText.ts";
import { currentMapBasis, madeUpWords, mappableItems, pointName } from "./mapWork.ts";
import { ATLAS_COLUMNS, ATLAS_PER_PAGE, atlasOf, atlasPages, isThumbSize, THUMB_SIZES, THUMBS_VERSION, thumbOf, type ThumbSource } from "./thumbs.ts";

/** The most hits a search answers. */
const MAX_HITS = 60;

/** The set a query names; his own unless it says made-up. */
function setOf(url: URL): MapSet {
  const set = url.searchParams.get("set") ?? "real";
  if (!isMapSet(set)) throw new InvalidInputError(`a set is real or made-up, not "${set}"`);
  return set;
}

/** Where the work on `set` stands now. */
export function mapStatus(map: InspirationMap, embedder: Pick<EmbedderApi, "model" | "unavailable">, set: MapSet, now: number): MapStatus {
  const items = mappableItems(map, set);
  const stored = map.vectors(set);
  const embedded = items.filter((one) => stored.get(one.item)?.basis === basisOf(embedder.model, one.parts)).length;
  let described: MapStatus["described"] = null;
  if (set === "real") {
    described = { done: 0, waiting: 0, failed: 0, none: 0 };
    for (const item of map.realItems()) {
      const state = InspirationMap.describeState(item, now);
      if (state === "due" || state === "waiting") described.waiting++;
      else described[state]++;
    }
  }
  const made = map.map(set);
  return {
    set,
    items: items.length,
    described,
    embedded,
    embedder: { model: embedder.model, unavailable: embedder.unavailable() },
    map: made && {
      madeAt: made.madeAt,
      k: made.k,
      items: made.items,
      method: made.method,
      namedBy: made.namedBy,
      stale: made.askedAt !== null || made.basis !== currentMapBasis(map, set, embedder.model),
    },
  };
}

const clustersOf = (map: InspirationMap, set: MapSet): MapCluster[] => {
  const made = map.map(set);
  if (!made) return [];
  return made.clusters.map((c) => ({ n: c.n, name: c.name, blurb: c.blurb, size: made.points.filter((p) => p.cluster === c.n).length }));
};

/** What the map shows of each item of `set` but its place: its words, what it is, and its kept picture (his items alone have one). */
function shownItems(map: InspirationMap, set: MapSet): Map<number, { words: ItemWords; form: string; picture: ThumbSource | null }> {
  if (set === "made-up") return new Map(MADE_UP_MAP.map((one) => [one.n, { words: madeUpWords(one), form: one.form, picture: null }]));
  return new Map(map.realItems().map((one) => [one.id, { words: one.words, form: one.form, picture: one.picture && { path: one.picture.path, sha256: one.picture.sha256 } }]));
}

/** The items shown on `set`'s map now, and its pictured ones in atlas pages (atlasPages). */
function mapPictures(map: InspirationMap, set: MapSet) {
  const shown = shownItems(map, set);
  const pictured = (map.map(set)?.points ?? []).flatMap((p) => {
    const picture = shown.get(p.item)?.picture;
    return picture ? [{ item: p.item, sha256: picture.sha256 }] : [];
  });
  return { shown, ...atlasPages(pictured) };
}

/** A picture's version in its thumbnail's address: the start of its hash. */
const thumbVersion = (sha256: string) => sha256.slice(0, 16);

/** The whole map of `set`. */
export function mapAnswer(map: InspirationMap, embedder: Pick<EmbedderApi, "model" | "unavailable">, set: MapSet, now: number): MapAnswer {
  const made = map.map(set);
  const { shown, pages, tile } = mapPictures(map, set);
  return {
    status: mapStatus(map, embedder, set, now),
    clusters: clustersOf(map, set),
    points: (made?.points ?? [])
      .filter((p) => shown.has(p.item))
      .map((p) => {
        const { words: w, form, picture } = shown.get(p.item)!;
        return {
          item: p.item, x: p.x, y: p.y, cluster: p.cluster, name: pointName(w, p.item), captioned: w.caption.trim() !== "", form,
          thumb: picture ? thumbVersion(picture.sha256) : null, tile: tile.get(p.item) ?? null,
        };
      }),
    atlas: pages.length > 0 ? { cell: THUMB_SIZES.tile, columns: ATLAS_COLUMNS, perPage: ATLAS_PER_PAGE, pages: pages.map((page) => page.key) } : null,
  };
}

/**
 * A thumbnail or atlas page, as a picture that stays as it is: `version` is in its address (a picture's hash, a page's
 * key), so when the page asks with the version it is now, the browser may keep it for good; asked without, it asks
 * each time, and the ETag answers 304 while it is the same.
 */
async function sendPicture(req: IncomingMessage, res: ServerResponse, path: string, version: string, asked: string | null): Promise<void> {
  const etag = `"${version}"`;
  const headers = {
    etag,
    "x-content-type-options": "nosniff",
    "cache-control": asked === version ? "private, max-age=31536000, immutable" : "private, no-cache",
  };
  const known = String(req.headers["if-none-match"] ?? "").split(",").map((tag) => tag.trim().replace(/^W\//, ""));
  if (known.includes(etag)) {
    res.writeHead(304, headers);
    return void res.end();
  }
  const { size } = await stat(path);
  res.writeHead(200, { ...headers, "content-type": "image/webp", "content-length": size });
  if (req.method === "HEAD") return void res.end();
  await pipeline(createReadStream(path), res).catch(() => res.destroy());
}

/** GET /map/thumbs/:item: an item's thumbnail (`size` tile or close, close unless said), made now when it is not kept yet. */
const sendThumb = Effect.fnUntraced(function* (map: InspirationMap, folder: string, set: MapSet, n: number, url: URL, req: IncomingMessage, res: ServerResponse) {
  const size = url.searchParams.get("size") ?? "close";
  if (!isThumbSize(size)) return yield* new InvalidInputError(`a thumbnail's size is ${Object.keys(THUMB_SIZES).join(" or ")}, not "${size}"`);
  const picture = set === "real" ? map.realItems(n)[0]?.picture : null;
  if (!picture) return yield* new NotFoundError(`the ${set} set's item ${n} has no picture`);
  const made = yield* Effect.promise(() => thumbOf(folder, picture, size));
  if (!made) return yield* new NotFoundError(`item ${n}'s picture cannot be read`);
  const version = `${thumbVersion(picture.sha256)}-${size}-${THUMBS_VERSION}`;
  return yield* Effect.promise(() => sendPicture(req, res, made, version, url.searchParams.has("v") ? `${url.searchParams.get("v")}-${size}-${THUMBS_VERSION}` : null));
});

/** GET /map/atlas/:page?key=: an atlas page of the map's tiles, when `key` is still its key (else 404: the map's pictures have changed since the page asked). */
const sendAtlas = Effect.fnUntraced(function* (map: InspirationMap, folder: string, set: MapSet, page: number, url: URL, req: IncomingMessage, res: ServerResponse) {
  const { shown, pages } = mapPictures(map, set);
  const now = pages[page];
  const key = url.searchParams.get("key");
  if (!now || (key !== null && key !== now.key)) return yield* new NotFoundError(`the ${set} map has no atlas page ${page}${key ? ` of key ${key}` : ""}: its pictures have changed`);
  const sources = now.items.map((item) => shown.get(item)!.picture!);
  const made = yield* Effect.promise(() => atlasOf(folder, set, page, sources));
  return yield* Effect.promise(() => sendPicture(req, res, made, now.key, key));
});

const realPicture = (item: RealItem): MapPicture => (item.picture ? { fileId: item.picture.fileId } : item.imageUrl ? { url: item.imageUrl } : null);

/** One item of `set`, or null when there is none of that number (or it is hidden). */
export function mapItem(map: InspirationMap, set: MapSet, n: number): MapItem | null {
  const made = map.map(set);
  const point = made?.points.find((p) => p.item === n);
  const cluster = point ? (clustersOf(map, set).find((c) => c.n === point.cluster) ?? null) : null;
  if (set === "made-up") {
    const one = MADE_UP_MAP.find((m) => m.n === n);
    if (!one) return null;
    return {
      set, item: n, name: pointName(madeUpWords(one), n), platform: one.platform, form: one.form, link: null, author: one.author, caption: one.caption,
      postText: one.postText, description: { text: one.description, model: "made up", at: 0 }, tags: one.tags, aiTags: one.aiTags, picture: { colours: one.colours }, cluster,
    };
  }
  const item = map.realItems(n)[0];
  if (!item) return null;
  const d = item.description;
  return {
    set, item: n, name: pointName(item.words, n), platform: item.platform, form: item.form, link: item.link, author: item.author, caption: item.words.caption,
    postText: item.words.postText,
    description: item.agentNote
      ? { text: item.agentNote.text, model: `${item.agentNote.agent}, from the post it fetched`, at: item.agentNote.at }
      : d?.text ? { text: d.text, model: d.model ?? "unknown", at: d.at } : null,
    tags: [...item.words.tags], aiTags: [...item.words.aiTags], picture: realPicture(item), cluster,
  };
}

/** The items of `set` nearest `q`, best first, and the clusters nearest it. */
export const mapSearch = (map: InspirationMap, embedder: EmbedderApi, set: MapSet, q: string, limit = 24) =>
  Effect.gen(function* () {
    const words = q.trim().slice(0, 300);
    if (!words) return yield* new InvalidInputError("a search needs some words: a feeling, a weather, a scene");
    const [query] = yield* embedder.embed([words], "query");
    const items = new Map<number, ItemWords>(mappableItems(map, set).map((one) => [one.item, one.words]));
    const real = set === "real" ? new Map(map.realItems().map((one) => [one.id, one])) : null;
    const kept = map.map(set);
    const made = kept?.model === embedder.model ? kept : null;
    const clusterOf = new Map((made?.points ?? []).map((p) => [p.item, p.cluster]));
    const ranked = [...map.vectors(set)]
      .filter(([item, v]) => items.has(item) && v.model === embedder.model)
      .map(([item, v]) => ({ item, score: dot(query!, v.vector) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(MAX_HITS, Math.max(1, limit)));
    const hits = ranked.map(({ item, score }) => {
      const w = items.get(item)!;
      const picture: MapPicture = real ? realPicture(real.get(item)!) : { colours: MADE_UP_MAP.find((m) => m.n === item)!.colours };
      return { item, name: pointName(w, item), score: Math.round(score * 1000) / 1000, cluster: clusterOf.get(item) ?? null, caption: w.caption, description: w.description, picture };
    });
    const clusters = (made?.clusters ?? [])
      .map((c) => ({ n: c.n, name: c.name, closeness: Math.round(dot(query!, c.centroid) * 1000) / 1000, hits: hits.filter((h) => h.cluster === c.n).length }))
      .sort((a, b) => b.hits - a.hits || b.closeness - a.closeness);
    const answer: MapSearchAnswer = { set, q: words, hits, clusters };
    return answer;
  });

/** Answers a request under /map (`path` from there on: "", "/items/3", "/search", "/again"). */
export const mapRoute = Effect.fnUntraced(function* (map: InspirationMap, folder: string, path: string, url: URL, req: IncomingMessage, res: ServerResponse, now: number) {
  const embedder = yield* Embedder;
  const method = req.method ?? "GET";
  const set = yield* Effect.try({ try: () => setOf(url), catch: (error) => error as InvalidInputError });
  let match: RegExpExecArray | null;
  if (method === "GET" || method === "HEAD") {
    if (path === "" || path === "/") return sendJson(res, 200, mapAnswer(map, embedder, set, now));
    if ((match = /^\/items\/(\d+)$/.exec(path))) {
      const item = mapItem(map, set, Number(match[1]));
      if (!item) return yield* new NotFoundError(`the ${set} set has no item ${match[1]} on its map`);
      return sendJson(res, 200, item);
    }
    if ((match = /^\/thumbs\/(\d+)$/.exec(path))) return yield* sendThumb(map, folder, set, Number(match[1]), url, req, res);
    if ((match = /^\/atlas\/(\d+)$/.exec(path))) return yield* sendAtlas(map, folder, set, Number(match[1]), url, req, res);
    if (path === "/search") {
      const limit = Number(url.searchParams.get("limit") ?? 24);
      return sendJson(res, 200, yield* mapSearch(map, embedder, set, url.searchParams.get("q") ?? "", Number.isFinite(limit) ? limit : 24));
    }
  }
  if (path === "/again" && method === "POST") {
    const body = ((yield* readJson(req)) ?? {}) as { set?: unknown };
    const asked = body.set ?? "real";
    if (!isMapSet(asked)) return yield* new InvalidInputError(`a set is real or made-up, not "${String(asked)}"`);
    map.askMap(asked, now);
    return sendJson(res, 200, mapStatus(map, embedder, asked, now));
  }
  return yield* new NotFoundError(`no route ${method} ${url.pathname}`);
});
