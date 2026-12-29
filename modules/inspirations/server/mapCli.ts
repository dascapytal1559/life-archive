// The map's commands, `npm run archive -- inspiration map ...` and `inspiration feel ...` (cli.ts hands them here):
// where the map's work stands and its clusters, a map asked to be made again, the descriptions given up on asked again,
// and a feeling search, its words embedded on this Mac by the map's own model (embedder.ts), as the page's search is.
// Each reads his items or, with --made-up, the made-up set.

import { Effect } from "effect";
import { dateText, timeText } from "life-archive/sdk/server.ts";
import type { MapSet } from "../mapWire.ts";
import { localEmbedder, type EmbedderApi } from "./embedder.ts";
import { EMBEDDING_NAME } from "./embeddingModel.ts";
import { mapSearch, mapStatus } from "./mapHttp.ts";
import type { InspirationMap } from "./mapStore.ts";

export const MAP_HELP = `  inspiration map [--made-up] [--json]  the map of his items (or the made-up set): how many the AI has described, how
                                        many are embedded (on this Mac), and the clusters as last made, each named, with
                                        how many items it holds
  inspiration map again [--made-up]     ask the archive's server to make the map again at its next look
  inspiration map describe --failed     ask again for every description given up on
  inspiration feel <words ...> [--made-up] [--limit <n>] [--json]
                                        a feeling search: the items nearest the words (an emotion, a weather, a scene),
                                        best first, each with its cluster, and the clusters nearest them`;

export interface MapCliOptions {
  "made-up"?: boolean;
  json?: boolean;
  limit?: string;
  failed?: boolean;
}

/** The embedder a command runs with: the model on this Mac, let go as the command ends. Tests give their own. */
export type WithEmbedder = <T>(use: (embedder: EmbedderApi) => Effect.Effect<T, unknown>) => Promise<T>;

export const localWithEmbedder: WithEmbedder = (use) => Effect.runPromise(Effect.scoped(Effect.flatMap(localEmbedder(), use)));

const setOf = (values: MapCliOptions): MapSet => (values["made-up"] ? "made-up" : "real");

/** `inspiration map [again | describe --failed]`. */
export async function mapCommand(map: InspirationMap, sub: string | undefined, values: MapCliOptions): Promise<void> {
  const set = setOf(values);
  const now = Date.now();
  if (sub === "again") {
    console.log(map.askMap(set, now)
      ? `Asked for the ${set} map to be made again; the archive's server makes it at its next look (inspiration map${set === "made-up" ? " --made-up" : ""}).`
      : `The ${set} map has not been made yet; the archive's server makes it once every item is embedded.`);
    return;
  }
  if (sub === "describe") {
    if (!values.failed) throw new Error("inspiration map describe --failed: ask again for every description given up on");
    console.log(`Asked again for ${map.describeFailedAgain()} descriptions given up on; the archive's server writes them one every 15 s or so.`);
    return;
  }
  if (sub !== undefined) throw new Error("inspiration map [again | describe --failed] [--made-up]; see npm run archive");
  // The status names the model without starting it.
  const status = mapStatus(map, { model: EMBEDDING_NAME, unavailable: () => null }, set, now);
  const made = map.map(set);
  if (values.json) return void console.log(JSON.stringify({ status, clusters: made?.clusters.map(({ centroid: _, ...c }) => ({ ...c, size: made.points.filter((p) => p.cluster === c.n).length })) ?? [] }, null, 2));
  console.log(`${set === "made-up" ? "The made-up set's" : "His items'"} map: ${status.items} items, ${status.embedded} embedded (${status.embedder.model}).`);
  if (status.described) {
    const d = status.described;
    console.log(`Described by the AI: ${d.done} done, ${d.waiting} waiting, ${d.failed} given up on, ${d.none} with nothing to describe.`);
  }
  if (!made) return void console.log("No map yet: the archive's server makes one once every item is embedded.");
  console.log(`${made.k} clusters of ${made.items} items, made ${dateText(made.madeAt)} ${timeText(made.madeAt)} (${made.method}), named by ${made.namedBy}${status.map?.stale ? "; stale, made again soon" : ""}:`);
  for (const c of made.clusters) {
    console.log(`  ${String(c.n + 1).padStart(2)}. ${c.name} (${made.points.filter((p) => p.cluster === c.n).length})`);
    if (c.blurb) console.log(`      ${c.blurb}`);
  }
}

/** `inspiration feel <words ...>`. */
export async function feelCommand(map: InspirationMap, words: readonly string[], values: MapCliOptions, withEmbedder: WithEmbedder = localWithEmbedder): Promise<void> {
  const q = words.join(" ").trim();
  if (!q) throw new Error('inspiration feel <words ...>: a feeling, a weather or a scene ("rainy Sunday calm")');
  const limit = values.limit ? Number(values.limit) : 10;
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`inspiration feel --limit: a whole number of hits, not "${values.limit}"`);
  const answer = await withEmbedder((embedder) => mapSearch(map, embedder, setOf(values), q, limit));
  if (values.json) return void console.log(JSON.stringify(answer, null, 2));
  const names = new Map(answer.clusters.map((c) => [c.n, c.name]));
  console.log(`Nearest "${answer.q}" in ${answer.set === "made-up" ? "the made-up set" : "his items"}:`);
  answer.hits.forEach((hit, i) => {
    const cluster = hit.cluster === null ? "not on the map yet" : names.get(hit.cluster);
    console.log(`  ${String(i + 1).padStart(2)}. ${hit.score.toFixed(3)}  #${hit.item}  ${hit.name}  [${cluster}]`);
  });
  const near = answer.clusters.filter((c) => c.hits > 0);
  if (near.length > 0) console.log(`Clusters: ${near.map((c) => `${c.name} (${c.hits})`).join(", ")}`);
}
