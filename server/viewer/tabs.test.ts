// The order Events' Tables and Jump list the tables in (tabs.ts's tabsWith): each table where its own `order` puts it
// (tab.ts's Tab.order), whichever module declares it and in whatever order the modules load, then every table with none
// in the modules' order; and sourceTab carries a table's `order` onto its tab. Held on made-up tables and the made-up
// module's, so it stands whichever modules are installed: the core names no table.

import { describe, expect, it } from "vitest";
import { sourceTab } from "./sourceTab.ts";
import type { Tab } from "./tab.ts";
import { tabsWith } from "./tabs.ts";
import { GARDEN_TAB } from "../fixtures/garden/garden.ts";

/** A made-up table of the kind `kind`, placed at `order` (none when left out): tabsWith reads nothing else of a table. */
const table = (kind: string, order?: number): Tab => ({ spec: { kind }, ...(order === undefined ? {} : { order }) }) as Tab;

const kindsOf = (tabs: readonly Tab[]) => tabs.map((tab) => tab.spec.kind);

describe("the order of the tables", () => {
  it("puts each table where its order says, wherever its module comes among the loaded", () => {
    // As the modules load, by id: a module whose tables come later loads first, and one module's tables sit on both sides of another's.
    const loaded = [table("hives", 4), table("swarms", 5), table("orchard"), table("seedlings", 1), table("beds", 2), table("compost", 3), table("sheds", 6), table("weeds")];
    expect(kindsOf(tabsWith(loaded))).toEqual(["seedlings", "beds", "compost", "hives", "swarms", "sheds", "orchard", "weeds"]);
  });

  it("lists a table with no order after every table with one, in the modules' order, and ties as they were declared", () => {
    expect(kindsOf(tabsWith([table("orchard"), table("sheds", 2), table("beehives"), table("beds", 2), table("seedlings", 1)]))).toEqual([
      "seedlings", "sheds", "beds", "orchard", "beehives",
    ]);
  });

  it("keeps the modules' order when no table has an order", () => {
    expect(kindsOf(tabsWith([GARDEN_TAB, table("orchard"), table("beehives")]))).toEqual(["garden", "orchard", "beehives"]);
  });

  it("carries a table's order from its definition (sourceTab) onto its tab, and none when it declares none", () => {
    const placed = sourceTab({ ...gardenLike(), order: 3 });
    expect(placed.order).toBe(3);
    expect(GARDEN_TAB.order).toBeUndefined();
    expect(kindsOf(tabsWith([GARDEN_TAB, placed, table("beds", 4)]))).toEqual(["shed-garden", "beds", "garden"]);
    // The page is told nothing new: the order is the server's, not the table's spec.
    expect(placed.spec).not.toHaveProperty("order");
  });

  it("has no table of the core's own", () => {
    expect(tabsWith()).toEqual([]);
  });
});

/** A made-up table over the calendar, the smallest sourceTab takes. */
function gardenLike(): Parameters<typeof sourceTab>[0] {
  return {
    kind: "shed-garden",
    label: "Shed garden",
    noun: ["watering", "waterings"],
    module: "garden",
    columns: [{ key: "when", label: "When", kind: "time", width: 175, sortable: true }],
    sort: "when",
    splits: [],
    source: "SELECT e.id, e.origin, e.native_id, e.kind, e.at FROM event e",
    filters: [],
    measures: [{ key: "events", label: "Waterings", unit: "count", expr: "count(r.id)" }],
    sorts: { when: "at" },
    row: (raw) => ({ id: String(raw.id), at: Number(raw.at), cells: {} }),
  };
}
