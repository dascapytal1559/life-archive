import { describe, expect, it } from "vitest";
import { isDefaultOrder, orderAspects, orderToStore, storedKeys } from "./order.ts";
import { ASPECTS, railGroups, railOrder, type Aspect } from "./registry.ts";

const aspect = (key: string): Aspect => ({ key, label: key, blurb: "", icon: "events" });
const FOUR = ["orchard", "events", "pond", "shed"].map(aspect);
const keysOf = (aspects: readonly Aspect[]) => aspects.map((a) => a.key);

describe("the rail's order", () => {
  it("is the registry's when nothing is kept, or what is kept cannot be read", () => {
    for (const kept of [null, "", "not json", "{}", '"orchard"', "[1, 2]"]) {
      expect(keysOf(orderAspects(storedKeys(kept), FOUR)), String(kept)).toEqual(keysOf(FOUR));
    }
  });

  it("is the kept order, each aspect once", () => {
    const kept = JSON.stringify(["shed", "pond", "orchard", "events", "orchard"]);
    expect(keysOf(orderAspects(storedKeys(kept), FOUR))).toEqual(["shed", "pond", "orchard", "events"]);
  });

  it("forgets an aspect the console has since dropped or renamed", () => {
    expect(keysOf(orderAspects(["people", "events", "orchard", "pond", "shed"], FOUR))).toEqual(["events", "orchard", "pond", "shed"]);
  });

  it("puts an aspect added since after the one it follows in the registry, or first if it is first", () => {
    const kept = ["shed", "pond", "events"];
    // orchard (the registry's first) was never kept: it goes first.
    expect(keysOf(orderAspects(kept, FOUR))).toEqual(["orchard", "shed", "pond", "events"]);
    const withGarden = [...FOUR.slice(0, 3), aspect("garden"), FOUR[3]];
    expect(keysOf(orderAspects(["shed", "pond", "events", "orchard"], withGarden))).toEqual(["shed", "pond", "garden", "events", "orchard"]);
    // Two new ones in a row keep their order.
    const withTwo = [...FOUR, aspect("a"), aspect("b")];
    expect(keysOf(orderAspects(["events", "orchard", "pond", "shed"], withTwo))).toEqual(["events", "orchard", "pond", "shed", "a", "b"]);
  });

  it("places a page he did not name after the one it follows in the rail's default order, which each module's manifest gives", () => {
    const pages = { orchard: [{ key: "orchard", order: 2 }], pond: [{ key: "pond", order: 3 }], shed: [{ key: "shed", order: 4 }], garden: [{ key: "garden", order: 3 }] };
    const rail = railOrder([...FOUR, aspect("garden")], pages);
    expect(keysOf(rail)).toEqual(["events", "orchard", "pond", "garden", "shed"]);
    // His order names all but the garden, which follows the pond, as it does by default.
    expect(keysOf(orderAspects(["shed", "pond", "events", "orchard"], rail))).toEqual(["shed", "pond", "garden", "events", "orchard"]);
  });

  it("keeps nothing for the registry's own order, so a new default reaches the rail", () => {
    expect(orderToStore(FOUR, FOUR)).toBeNull();
    expect(isDefaultOrder(FOUR, FOUR)).toBe(true);
    // The last moved first.
    const mine = [FOUR[3], ...FOUR.slice(0, 3)];
    expect(isDefaultOrder(mine, FOUR)).toBe(false);
    const kept = orderToStore(mine, FOUR);
    expect(kept).toBe(JSON.stringify(["shed", "orchard", "events", "pond"]));
    expect(orderAspects(storedKeys(kept), FOUR)).toEqual(mine);
  });

  it("never holds the archive's own Modules: his order is of his life's pages alone, and an old one naming it is read without it", () => {
    expect(keysOf(railGroups(ASPECTS).life)).not.toContain("modules");
    expect(keysOf(railGroups(ASPECTS).archive)).toEqual(["modules"]);
    // A rail of made-up pages and the core's Modules: his order is of the first group.
    const { life } = railGroups([...FOUR, ...railGroups(ASPECTS).archive]);
    expect(keysOf(life)).toEqual(keysOf(FOUR));
    const read = orderAspects(storedKeys(JSON.stringify(["modules", "shed", "pond", "events", "orchard"])), life);
    expect(keysOf(read)).toEqual(["shed", "pond", "events", "orchard"]);
    expect(orderToStore(read, life)).toBe(JSON.stringify(["shed", "pond", "events", "orchard"]));
  });

  it("reads back every order of the console's own aspects as kept", () => {
    const reversed = [...ASPECTS].reverse();
    expect(orderAspects(storedKeys(orderToStore(reversed, ASPECTS)), ASPECTS)).toEqual(reversed);
  });
});
