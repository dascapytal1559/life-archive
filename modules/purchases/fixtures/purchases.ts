// The purchases' made-up data, for its test and `npm run testing-data`: three purchases over the last days, two placed
// (one with its order's number and delivery, one with only its number) and one he denied on Link, which is no moment of
// the calendar. Made up, as everything in a fixture must be: never a real person, shop, order or card.

import type { DatabaseSync } from "node:sqlite";
import { calendarDayOf } from "life-archive/sdk/server.ts";
import { addPurchase, changePurchase, type NewPurchase } from "../server/store.ts";

const DAY = 86_400_000;

/** Writes the made-up purchases into the module's database, on the days before `now`. */
export function writeMadeUpPurchases(db: DatabaseSync, now = Date.now()): void {
  const asked = (n: number, made: Omit<NewPurchase, "proposedAt" | "day" | "checkout" | "origin" | "approvalUrl" | "laterChargeUntil" | "currency" | "spendRequest">) => {
    const at = now - n * DAY;
    return addPurchase(db, {
      ...made,
      proposedAt: at,
      day: calendarDayOf(at),
      checkout: "https://shop.example/checkout/payment",
      origin: "https://shop.example",
      approvalUrl: null,
      laterChargeUntil: null,
      currency: "AUD",
      spendRequest: `lsrq_madeup_${n}`,
    });
  };
  const filters = asked(4, { shop: "Made-up Coffee Supplies", what: "2 × Paper filters", items: [{ name: "Paper filters", quantity: 2, unitAmount: 695 }], amount: 2390, status: "succeeded", why: "We're out of filters, grab two packs." });
  changePurchase(db, filters, { cardLast4: "0006", approvedAt: now - 4 * DAY + 60_000, filledAt: now - 4 * DAY + 120_000, typedAt: now - 4 * DAY + 120_000, placedAt: now - 4 * DAY + 180_000, orderNumber: "MC-1042", delivery: "Standard post, two to four days" });
  const cable = asked(2, { shop: "Made-up Electronics", what: "USB-C cable", items: [{ name: "USB-C cable, 2 m", quantity: 1, unitAmount: 1900 }], amount: 1900, status: "succeeded", why: "Order a longer cable for the desk." });
  changePurchase(db, cable, { cardLast4: "0110", approvedAt: now - 2 * DAY + 60_000, filledAt: now - 2 * DAY + 120_000, typedAt: now - 2 * DAY + 120_000, placedAt: now - 2 * DAY + 150_000, orderNumber: "ME-7730" });
  asked(1, { shop: "Made-up Books", what: "A made-up novel", items: [{ name: "A made-up novel", quantity: 1, unitAmount: 3299 }], amount: 3299, status: "denied", why: "Maybe get that novel." });
}
