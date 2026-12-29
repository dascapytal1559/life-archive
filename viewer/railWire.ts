// The rail's order as the archive keeps a copy of it (server/viewer/railOrder.ts): the console keeps its order on each
// device (console/order.ts) and sends it here as it changes, so the archive's folder holds the order last chosen on any
// screen, for what reads it without a browser: a demo built on this Mac with its owner's workspace (docs/demo.md's
// "This Mac's override"). The console never reads it back; each device keeps its own.

import { API_BASE } from "./wire.ts";

/** Where the console sends its order (PUT) and anything may read it (GET). */
export const RAIL_ORDER_API = `${API_BASE}/rail-order`;

/** What is sent and answered: the aspects' keys in the rail's order, or null for the registry's own. */
export interface RailOrder {
  order: string[] | null;
}

/** The most keys an order names, and how a key is written (an aspect's key, registry.ts). */
const MOST = 64;
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The order `input` is (an object holding `order`, null or a list of keys), or null when it is not one. */
export function railOrderIn(input: unknown): RailOrder | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const order = (input as { order?: unknown }).order;
  if (order === null) return { order: null };
  if (!Array.isArray(order) || order.length > MOST || !order.every((key) => typeof key === "string" && key.length <= 64 && KEY.test(key))) return null;
  return { order: [...new Set(order as string[])] };
}
