// Making a map's clusters and picture off the server's main thread (cluster.ts's cluster and project take seconds for
// several hundred items, which would stall every request meanwhile): makeMap runs them in a worker thread and
// gives what they made, the thread let go however it ends (interrupted too, as the server stops). This file is both: the thread runs it as its
// entry (workerData set), the server imports makeMap.

import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { Effect } from "effect";
import { cluster, project, type Clusters } from "./cluster.ts";

export interface MadeMap extends Clusters {
  /** Each item's place, 0 to 1 each way, in the order given. */
  places: Array<[number, number]>;
}

/** The clusters and picture of `vectors` (unit vectors), from `seed`, made in a worker thread: terminated however it ends, interrupted too. */
export const makeMap = (vectors: readonly Float32Array[], seed = 1): Effect.Effect<MadeMap> =>
  Effect.acquireUseRelease(
    Effect.sync(() => new Worker(new URL(import.meta.url), { workerData: { vectors: vectors.map((v) => Array.from(v)), seed } })),
    (worker) =>
      Effect.callback<MadeMap>((resume) => {
        worker.once("message", (made: { assignment: number[]; centroids: number[][]; k: number; silhouette: number; places: Array<[number, number]> }) =>
          resume(Effect.succeed({ ...made, centroids: made.centroids.map((c) => Float32Array.from(c)) })));
        worker.once("error", (error) => resume(Effect.die(error)));
        worker.once("exit", (code) => resume(Effect.die(new Error(`the map's thread stopped (exit ${code}) before it answered`))));
      }),
    (worker) => Effect.promise(() => worker.terminate()),
  );

if (!isMainThread && workerData && parentPort) {
  const { vectors, seed } = workerData as { vectors: number[][]; seed: number };
  const units = vectors.map((v) => Float32Array.from(v));
  const made = cluster(units, { seed });
  const places = project(units, { seed });
  parentPort.postMessage({ ...made, centroids: made.centroids.map((c) => Array.from(c)), places });
}
