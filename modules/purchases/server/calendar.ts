// The purchases on the core's calendar (sdk/server.ts's ModuleEvents; docs/events.md's "The calendar"): each placed
// purchase a moment, at when its order was filed, keyed purchase/<number>, with what it was, the shop, its total and its
// order's number in its facts: what the Purchases table on the Events page's Tables reads (PURCHASES_TAB), and its kind
// on the Events calendar (../calendarKind.ts) draws as cards. One asked of Link and never placed (denied, expired,
// cancelled, or waiting) is no moment of his life: the module keeps it, and `purchases_list` answers it, but the
// calendar does not. Nobody is in a purchase, and its drawer adds nothing to its facts.

import type { DatabaseSync } from "node:sqlite";
import { dayKey, sourceTab, type CalendarRow, type ModuleEvents, type SourceRow } from "life-archive/sdk/server.ts";
import { PURCHASES, PURCHASES_NAME } from "../wire.ts";
import { purchases, type Purchase } from "./store.ts";

/** The kind of a purchase's row in the calendar, which its table reads its rows by. */
export const PURCHASE_KIND = "purchases_purchase";

/** An amount in the currency's minor unit as people read it: "A$24.95" for AUD, else "24.95 USD". */
export const amountText = (minor: number, currency: string) => (currency === "AUD" ? `A$${(minor / 100).toFixed(2)}` : `${(minor / 100).toFixed(2)} ${currency}`);

/** A purchase whose order was filed. */
export type Placed = Purchase & { readonly placedAt: number };
export const placed = (purchase: Purchase): purchase is Placed => purchase.placedAt !== null;

/** A placed purchase as a moment of the calendar, at when its order was filed. */
export function purchaseRow(purchase: Placed): CalendarRow {
  return {
    module: PURCHASES, origin: PURCHASES, nativeId: `purchase/${purchase.id}`, shape: "moment", kind: PURCHASE_KIND, subkind: null,
    at: purchase.placedAt, atEnd: null, day: dayKey(purchase.placedAt),
    self: true, direction: null, size: purchase.amount, hasContent: false, people: [],
    facts: { what: purchase.what, shop: purchase.shop, total: amountText(purchase.amount, purchase.currency), order: purchase.orderNumber },
    summary: null,
  };
}

/** Every placed purchase's row. */
export const purchaseRows = (db: DatabaseSync): CalendarRow[] => purchases(db, Number.MAX_SAFE_INTEGER).filter(placed).map(purchaseRow);

/** Its answers for its calendar rows: nobody is in a purchase, its drawer adds nothing, and every row for the calendar's rebuild. */
export function purchasesEvents(db: DatabaseSync): ModuleEvents {
  return { labelPeople: () => ({}), detail: () => null, rows: () => purchaseRows(db) };
}

/** The Purchases table: each placed purchase, when, what, at which shop, for how much, and its order's number. */
export const PURCHASES_TAB = sourceTab({
  kind: PURCHASES,
  label: PURCHASES_NAME,
  noun: ["purchase", "purchases"],
  module: PURCHASES,
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "what", label: "What", kind: "text", width: 240 },
    { key: "shop", label: "Shop", kind: "text", width: 160, sortable: true },
    { key: "total", label: "Total", kind: "text", width: 100, numeric: true, sortable: true },
    { key: "order", label: "Order", kind: "text", width: 130 },
  ],
  sort: "when",
  splits: [],
  sorts: { when: "at", shop: "shop", total: "size" },
  source: `
    SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.day, e.size, e.facts ->> '$.what' AS what, e.facts ->> '$.shop' AS shop, e.facts ->> '$.total' AS total, e.facts ->> '$.order' AS order_number
    FROM event e
    WHERE e.kind = '${PURCHASE_KIND}'`,
  filters: [],
  measures: [{ key: "purchases", label: "Purchases", unit: "count", expr: "count(r.id)" }],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    cells: { when: raw.at, what: String(raw.what), shop: String(raw.shop), total: String(raw.total), order: raw.order_number === null ? null : String(raw.order_number) },
  }),
});
