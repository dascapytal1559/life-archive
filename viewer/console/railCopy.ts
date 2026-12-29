// Sends the rail's order to the archive's copy of it (viewer/railWire.ts) as the console changes it, and once as the
// console opens with an order of its own, so the copy has it before the next drag. Never from the demo, which keeps
// nothing but in its visitor's browser; never an order back, as each device keeps its own (order.ts). A copy not sent
// (the server away) is sent again with the next change or the next opening.

import { RAIL_ORDER_API, type RailOrder } from "../railWire.ts";
import { IN_DEMO } from "../workspace.ts";

/** Sends `order` (the aspects' keys, or null for the registry's own) with `send` (fetch). */
export function sendRailOrder(order: readonly string[] | null, send: typeof fetch = globalThis.fetch, inDemo = IN_DEMO): void {
  if (inDemo) return;
  const body: RailOrder = { order: order === null ? null : [...order] };
  void send(RAIL_ORDER_API, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
}
