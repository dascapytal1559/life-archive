// The Purchases kind on the Events calendar (sdk/calendar.ts): its chip, and each row of its table (server/calendar.ts's
// PURCHASES_TAB, whose kind is this kind's key) as a card at when its order was placed: what it was, with the shop and
// the total under it. Both halves declare it, module.ts and viewer.tsx: the page draws only what viewer.tsx declares,
// and the agents' door reads what module.ts does.

import { cardOf, textCell, type CalendarKind } from "life-archive/sdk/calendar.ts";
import { PURCHASES_ICON } from "./icons.ts";
import { PURCHASES, PURCHASES_NAME } from "./wire.ts";

export const PURCHASES_KIND: CalendarKind = {
  kind: PURCHASES,
  label: PURCHASES_NAME,
  one: "purchase",
  many: "purchases",
  icon: PURCHASES_ICON,
  cards: {
    of: (rows) => rows.map((row) => cardOf(PURCHASES, row, Number(row.cells.when ?? row.at ?? 0), 0, null, textCell(row.cells.what) ?? "Purchase", [textCell(row.cells.shop), textCell(row.cells.total)])),
    dated: true,
    year: { measure: "purchases" },
  },
  listedAs: "purchase (what his agent bought with his approval on Link)",
};
