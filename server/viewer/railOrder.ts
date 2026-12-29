// The archive's copy of the rail's order (viewer/railWire.ts), RAIL_ORDER_API: GET answers it, PUT replaces it with
// what the console sent, from the console's own page alone. Kept in the archive's folder as rail-order.json,
//
//   { "order": ["events", "friend-map", "journal"] }
//
// written whole each time (one write at a time, in the order sent). No file, or one that does not read, is no order
// (null): the registry's own. Read by a demo built on this Mac with its owner's workspace (tools/demo/override.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { ForbiddenError, InvalidInputError } from "../errors.ts";
import { atomicWrite, isMissingFile } from "../files.ts";
import { answering, fromOwnPage, readJson, sendJson, type Route } from "../jsonApi.ts";
import { railOrderIn, type RailOrder } from "../../viewer/railWire.ts";

/** The file, in the archive's folder `folder`. */
export const railOrderFile = (folder: string): string => join(folder, "rail-order.json");

/** The order kept in the archive's folder `folder`: null when none is, or it does not read. */
export function readRailOrder(folder: string): RailOrder {
  let text: string;
  try {
    text = readFileSync(railOrderFile(folder), "utf8");
  } catch (error) {
    if (isMissingFile(error)) return { order: null };
    throw error;
  }
  try {
    return railOrderIn(JSON.parse(text)) ?? { order: null };
  } catch {
    return { order: null };
  }
}

/** The route over the archive's folder `folder`. */
export function railOrderRoute(folder: string): Route<ForbiddenError | InvalidInputError, never> {
  let writing: Promise<unknown> = Promise.resolve();
  return (req, res) =>
    Effect.gen(function* () {
      if (req.method === "GET" || req.method === "HEAD") return sendJson(res, 200, readRailOrder(folder));
      if (req.method !== "PUT") return sendJson(res, 405, { error: "the rail's order is read or replaced" });
      yield* fromOwnPage(req);
      const order = railOrderIn(yield* readJson(req));
      if (order === null) return yield* Effect.fail(new InvalidInputError('expected {"order": null} or {"order": [the aspects\' keys]}'));
      const write = writing.then(() => atomicWrite(railOrderFile(folder), `${JSON.stringify(order)}\n`));
      writing = write.catch(() => {});
      yield* Effect.promise(() => write);
      sendJson(res, 200, order);
    }).pipe(answering(ForbiddenError, InvalidInputError));
}
