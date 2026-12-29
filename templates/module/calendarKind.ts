// Sample's kind on the Events calendar (sdk/calendar.ts): its chip, and each row of its table (server/entries.ts's
// SAMPLE_TAB, whose kind is this kind's key) as a card, at its time or, with none, on its day alone. Both halves
// declare it, module.ts and viewer.tsx: the page draws only what viewer.tsx declares, and the agents' door reads what
// module.ts does.

import { cardOf, textCell, type CalendarKind } from "life-archive/sdk/calendar.ts";
import { SAMPLE, SAMPLE_NAME } from "./wire.ts";

export const SAMPLE_KIND: CalendarKind = {
  kind: SAMPLE,
  label: SAMPLE_NAME,
  one: "entry",
  many: "entries",
  icon: "file",
  cards: {
    of: (rows) =>
      rows.map((row) => {
        const timed = typeof row.cells.when === "number";
        const amount = textCell(row.cells.amount);
        const card = cardOf(SAMPLE, row, timed ? Number(row.cells.when) : (row.at ?? 0), 0, null, textCell(row.cells.what) ?? "Entry", amount);
        return timed ? card : { ...card, allDay: true };
      }),
    dated: true,
    year: { measure: "entries" },
  },
};
