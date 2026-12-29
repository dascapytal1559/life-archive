// The server's work on the map (module.ts's `work`, beside the previews and AI tags of worker.ts): one fiber looks
// every few seconds and does, in turn, what is due:
//
//   describe   one of his items whose description is due (never written, or written from what it no longer is), its
//              preview settled so it is described once, with its picture: asked of the archive's AI service at most
//              once every DESCRIBE_EVERY_MS, one at a time, so a backlog of hundreds goes through in the background over
//              hours without crowding the AI's other questions or his plan's limits. When the service itself cannot
//              answer (its plan's limit reached, no model named, Codex signed out), the pass rests REST_MS and tries
//              again, the item untouched; any other failure counts against the item (mapStore.ts's describeFailed)
//   embed      the items of either set whose vector is not made from their words as they are now (mapText.ts), up to
//              EMBED_BATCH a look, by the model on this Mac (embedder.ts); vectors of items gone (hidden) let go
//   cluster    a set whose vectors have changed since its map was made, once they have settled (none new for
//              SETTLE_MS, or the map is REMAKE_MS old, so a long backlog still gets a fresh map each hour), or when
//              asked (the page's Make again, or the command's): its clusters and picture made in a thread
//              (mapThread.ts), each cluster named by the AI from its neighbourhood (its nearest members), or by its
//              tags when the AI cannot answer
//
// Written in Effect as worker.ts is: the loop a Schedule, time from Effect's Clock, interrupted as the server stops.

import { createHash } from "node:crypto";
import { join } from "node:path";
import { Clock, Effect, Schedule } from "effect";
import { type Ai, ServiceDownError } from "life-archive/sdk/server.ts";
import { MADE_UP_MAP, type MadeUpInspiration } from "../fixtures/madeUpMap.ts";
import type { MapSet } from "../mapWire.ts";
import { dot, blend } from "./cluster.ts";
import type { EmbedderApi } from "./embedder.ts";
import { askDescription, askNames, describable, tagNames, type Neighbourhood } from "./mapAi.ts";
import type { InspirationMap } from "./mapStore.ts";
import { basisOf, itemName, itemParts, type ItemWords } from "./mapText.ts";
import { makeMap } from "./mapThread.ts";

export const DESCRIBE_EVERY_MS = 15_000;
export const REST_MS = 30 * 60_000;
export const SETTLE_MS = 2 * 60_000;
export const REMAKE_MS = 60 * 60_000;
export const EMBED_BATCH = 24;
/** How many of a cluster's nearest members the AI is shown to name it. */
const NEIGHBOURHOOD = 8;
/** How the clusters are made, as a map records it. */
export const MAP_METHOD = "k-means on an 8-d UMAP, k about √(n/2); UMAP picture";

export interface MapWorkOptions {
  describeEveryMs?: number;
  restMs?: number;
  settleMs?: number;
  remakeMs?: number;
  everyMs?: number;
  log?: (line: string) => void;
}

/** What the map's work is done on: its tables, and the module's folder (the kept pictures are in it). */
export interface MapKept {
  readonly map: InspirationMap;
  readonly folder: string;
}

/** What one fiber remembers between looks: when it may next describe, and how long it rests. */
export interface MapWorkState {
  describeAfter: number;
  restUntil: number;
}

export const newMapWorkState = (): MapWorkState => ({ describeAfter: 0, restUntil: 0 });

/** A made-up item's words. */
export const madeUpWords = (item: MadeUpInspiration): ItemWords => ({
  caption: item.caption,
  title: item.title,
  postText: item.postText,
  description: item.description,
  tags: item.tags,
  aiTags: item.aiTags,
});

/** Every item of `set` on the map now, with its words. */
export function setItems(map: InspirationMap, set: MapSet): Array<{ item: number; words: ItemWords }> {
  return set === "made-up"
    ? MADE_UP_MAP.map((one) => ({ item: one.n, words: madeUpWords(one) }))
    : map.realItems().map((one) => ({ item: one.id, words: one.words }));
}

/** Every item of `set` with words to place it by (mapText.ts's itemParts), each with its parts: the items its map is of. */
export const mappableItems = (map: InspirationMap, set: MapSet) =>
  setItems(map, set)
    .map((one) => ({ ...one, parts: itemParts(one.words) }))
    .filter((one) => one.parts.length > 0);

/** One description, when one is due and the pace allows. Returns 1 for an item worked on, else 0. */
export const describeOnce = (kept: MapKept, ai: Ai, state: MapWorkState, options: MapWorkOptions = {}) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    if (now < state.describeAfter || now < state.restUntil) return 0;
    const work = kept.map.nextDescription(now);
    if (!work) return 0;
    if (!describable(work)) {
      kept.map.describeNothing(work.id, work.basis, now);
      return 1;
    }
    state.describeAfter = now + (options.describeEveryMs ?? DESCRIBE_EVERY_MS);
    const asked = yield* Effect.result(askDescription(ai, work, work.picture ? join(kept.folder, work.picture.path) : null));
    const at = yield* Clock.currentTimeMillis;
    if (asked._tag === "Success") kept.map.setDescription(work.id, work.basis, asked.success, ai.model ?? "unknown", at);
    else if (asked.failure instanceof ServiceDownError) {
      state.restUntil = at + (options.restMs ?? REST_MS);
      options.log?.(`descriptions rest for ${Math.round((options.restMs ?? REST_MS) / 60_000)} min: ${asked.failure.message}`);
    } else {
      options.log?.(`inspiration #${work.id}: no description yet (${asked.failure.message})`);
      kept.map.describeFailed(work.id, work.basis, work.tries, asked.failure.message, at);
    }
    return 1;
  });

/** The vectors of `set` that are due, up to EMBED_BATCH items. Returns how many items it embedded. */
export const embedOnce = (kept: MapKept, embedder: EmbedderApi, set: MapSet) =>
  Effect.gen(function* () {
    if (embedder.unavailable()) return 0;
    const items = mappableItems(kept.map, set);
    const stored = kept.map.vectors(set);
    const present = new Set(items.map((one) => one.item));
    if ([...stored.keys()].some((item) => !present.has(item))) kept.map.dropVectorsBut(set, [...present]);
    const due = items
      .map((one) => ({ ...one, basis: basisOf(embedder.model, one.parts) }))
      .filter((one) => stored.get(one.item)?.basis !== one.basis)
      .slice(0, EMBED_BATCH);
    if (due.length === 0) return 0;
    const vectors = yield* embedder.embed(due.flatMap((one) => one.parts.map((part) => part.text)), "document");
    const now = yield* Clock.currentTimeMillis;
    let at = 0;
    for (const one of due) {
      const vector = blend(one.parts.map((part) => ({ vector: vectors[at++]!, weight: part.weight })));
      kept.map.putVector(set, one.item, embedder.model, one.basis, vector, now);
    }
    return due.length;
  }).pipe(Effect.catchTag("UnavailableError", () => Effect.succeed(0)));

/** The hash of the vectors a map of `set` would be made from now. */
const mapBasis = (vectors: Iterable<[number, { basis: string }]>): string =>
  createHash("sha256").update([...vectors].map(([item, v]) => `${item}:${v.basis}`).sort().join("\n")).digest("hex").slice(0, 32);

/** Makes `set`'s map again when it is due (see the top). Returns 1 when it made one, else 0. */
export const clusterOnce = (kept: MapKept, ai: Ai, embedder: EmbedderApi, set: MapSet, options: MapWorkOptions = {}, seed = 1) =>
  Effect.gen(function* () {
    const items = mappableItems(kept.map, set);
    const stored = kept.map.vectors(set);
    // Only items whose vector is made from their words as they are now, by this model; the rest wait for embedOnce.
    const ready = items.filter((one) => stored.get(one.item)?.model === embedder.model);
    const current = items.filter((one) => stored.get(one.item)?.basis === basisOf(embedder.model, one.parts));
    if (ready.length < 3) return 0;
    const vectors = new Map(ready.map((one) => [one.item, stored.get(one.item)!] as const));
    const basis = mapBasis(vectors);
    const now = yield* Clock.currentTimeMillis;
    const old = kept.map.map(set);
    const allCurrent = current.length === items.length;
    const settled = allCurrent && now - (kept.map.newestVector(set) ?? 0) >= (options.settleMs ?? SETTLE_MS);
    // The first, and the first by a new model, as soon as every item is embedded: a backlog of descriptions changes a vector every few seconds for hours.
    const due = !old || old.model !== embedder.model ? allCurrent : old.askedAt !== null || (old.basis !== basis && (settled || now - old.madeAt >= (options.remakeMs ?? REMAKE_MS)));
    if (!due) return 0;
    const units = ready.map((one) => vectors.get(one.item)!.vector);
    const made = yield* makeMap(units, seed);
    const members = (n: number) =>
      ready
        .map((one, i) => ({ words: one.words, cluster: made.assignment[i]!, near: dot(units[i]!, made.centroids[n]!) }))
        .filter((m) => m.cluster === n)
        .sort((a, b) => b.near - a.near);
    const hoods: Neighbourhood[] = made.centroids.map((_, n) => ({ n, size: members(n).length, members: members(n).slice(0, NEIGHBOURHOOD).map((m) => m.words) }));
    const fallback = tagNames(made.centroids.map((_, n) => ({ n, members: members(n).map((m) => m.words) })));
    const asked = yield* Effect.result(askNames(ai, hoods));
    if (asked._tag === "Failure") options.log?.(`the ${set} map's clusters are named by their tags: ${asked.failure.message}`);
    const names = asked._tag === "Success" ? asked.success : new Map<number, { name: string; blurb: string }>();
    kept.map.saveMap(set, {
      basis,
      model: embedder.model,
      method: MAP_METHOD,
      k: made.k,
      items: ready.length,
      namedBy: asked._tag === "Success" ? (ai.model ?? "the AI") : "their tags",
      madeAt: yield* Clock.currentTimeMillis,
      clusters: made.centroids.map((centroid, n) => ({ n, ...(names.get(n) ?? fallback.get(n)!), centroid })),
      points: ready.map((one, i) => ({ item: one.item, cluster: made.assignment[i]!, x: made.places[i]![0], y: made.places[i]![1] })),
    });
    options.log?.(`the ${set} map: ${made.k} clusters of ${ready.length} items (silhouette ${made.silhouette.toFixed(3)})`);
    return 1;
  });

/** One look: a description, then each set's vectors and map. Returns how many things it did. */
export const mapOnce = (kept: MapKept, ai: Ai, embedder: EmbedderApi, state: MapWorkState, options: MapWorkOptions = {}) =>
  Effect.gen(function* () {
    let done = yield* describeOnce(kept, ai, state, options);
    for (const set of ["real", "made-up"] as const) {
      done += yield* embedOnce(kept, embedder, set);
      done += yield* clusterOnce(kept, ai, embedder, set, options);
    }
    return done;
  });

/** Works on the map every few seconds until interrupted; a look that fails (a bug) is logged and the next goes on. */
export const keepMap = (kept: MapKept, ai: Ai, embedder: EmbedderApi, options: MapWorkOptions = {}): Effect.Effect<never> => {
  const state = newMapWorkState();
  return mapOnce(kept, ai, embedder, state, options).pipe(
    Effect.catchDefect((defect) => Effect.sync(() => options.log?.(`a map pass failed: ${defect instanceof Error ? defect.message : String(defect)}`))),
    Effect.repeat(Schedule.spaced(options.everyMs ?? 5000)),
    Effect.andThen(Effect.never),
  );
};

/** A short name for an item of either set, as the map labels it. */
export const pointName = (words: ItemWords, item: number): string => itemName(words, `#${item}`);

/** The hash of the vectors `set`'s map would be made from now (mapHttp.ts says a map is stale by it). */
export const currentMapBasis = (map: InspirationMap, set: MapSet, model: string): string => {
  const stored = map.vectors(set);
  const items = new Set(mappableItems(map, set).map((one) => one.item));
  return mapBasis([...stored].filter(([item, v]) => items.has(item) && v.model === model));
};