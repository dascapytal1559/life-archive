// `npm run archive -- rankings` (commands.ts), on a database of the test's own: a board made and filled from nothing, as
// a tier list is entered by its words (yours by default, someone else's with --by, torn with a tier and a note, on the
// day given); a place moved keeping its note, and what it was torn with while its tier stays, unless told to clear one;
// the boards read out tier by tier; an item taken out of a ranking and out of the board, and a ranking begun under a
// name typed wrong, each said first and taken only with --apply; and what it refuses, with what to type instead,
// keeping nothing of it.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { calendarDayStart } from "life-archive/sdk/server.ts";
import { openModuleDatabase } from "life-archive/sdk/testing.ts";
import { rankingsCommand } from "./commands.ts";
import { Rankings, RANKINGS_DATABASE } from "./store.ts";

let db: DatabaseSync;
let printed: string[];

/** Noon on 9 December 2026 by the archive's clock (its day begins at 06:00: calendarDayStart). */
const NOON = calendarDayStart("2026-12-09") + 6 * 3_600_000;
const run = (args: string[], values: Record<string, unknown> = {}, now = NOON) => rankingsCommand(db, args, values, (line) => printed.push(line), now);

beforeEach(() => {
  db = openModuleDatabase(":memory:", RANKINGS_DATABASE).db;
  printed = [];
});

afterEach(() => db.close());

describe("rankings", () => {
  it("dates a ranking begun in the small hours the archive's day before, as the calendar's days begin at 06:00", () => {
    run(["add-board", "fish"], { name: "Fish" });
    run(["add-item", "fish", "Cod"]);
    run(["place", "fish", "cod", "A"], {}, calendarDayStart("2026-12-10") - (5 * 60 + 20) * 60_000);
    expect(new Rankings(db).board("fish").rankings.map((ranking) => ranking.day)).toEqual(["2026-12-09"]);
  });

  it("makes a board, adds its items and places each, yours and someone else's, then reads them out tier by tier", () => {
    run(["add-board", "fish"], { name: "Fish" });
    run(["add-item", "fish", "Cod", "Garfish", "Snapper"]);
    run(["place", "fish", "cod", "A"], { day: "2026-12-04" });
    run(["place", "fish", "Snapper", "A"], { between: "B", note: "with lemon" });
    run(["place", "fish", "Garfish", "C"], { by: "Wren" });
    expect(printed).toEqual([
      "made the board Fish (fish), its tiers S A B C D E",
      "added Cod to Fish",
      "added Garfish to Fish",
      "added Snapper to Fish",
      "Cod is A in your ranking of Fish, ranked 2026-12-04",
      "Snapper is A/B in your ranking of Fish (with lemon), ranked 2026-12-04",
      "Garfish is C in Wren's ranking of Fish, ranked 2026-12-09",
    ]);
    printed = [];
    run([]);
    expect(printed).toEqual([
      "Fish (fish): 3 items, tiers S A B C D E",
      "  You, ranked 2026-12-04",
      "    S",
      "    A  Cod · Snapper [A/B]: with lemon",
      "    B",
      "    C",
      "    D",
      "    E",
      "    not ranked yet: Garfish",
      "  Wren, ranked 2026-12-09",
      "    S",
      "    A",
      "    B",
      "    C  Garfish",
      "    D",
      "    E",
      "    not ranked yet: Cod · Snapper",
    ]);
  });

  it("takes an item out of a ranking, and out of the board and every ranking of it", () => {
    run(["add-board", "fish"], { name: "Fish", tiers: "1, 2,3" });
    run(["add-item", "fish", "Cod", "Eel"]);
    run(["place", "fish", "Cod", "1"], { by: "you" });
    run(["place", "fish", "Eel", "3"]);
    run(["place", "fish", "Eel", "2"], { by: "Wren" });
    run(["unplace", "fish", "Cod"]);
    run(["remove-item", "fish", "Eel"]);
    expect(printed.slice(-2)).toEqual(["Cod is not ranked yet in your ranking of Fish", "would take Eel out of Fish (ranked in your, Wren's rankings): nothing is changed without --apply"]);
    expect(new Rankings(db).board("fish").items.map((item) => item.name)).toEqual(["Cod", "Eel"]);
    run(["remove-item", "fish", "Eel"], { apply: true });
    expect(printed.at(-1)).toBe("took Eel out of Fish, and out of every ranking of it");
    const board = new Rankings(db).board("fish");
    expect(board.tiers).toEqual(["1", "2", "3"]);
    expect([board.items.map((item) => item.name), board.rankings.map((ranking) => ranking.places)]).toEqual([["Cod"], [[], []]]);
  });

  it("takes a ranking begun under a name typed wrong out, and refuses one never begun", () => {
    run(["add-board", "fish"], { name: "Fish" });
    run(["add-item", "fish", "Cod"]);
    run(["place", "fish", "Cod", "A"], { by: "Wrne" });
    run(["remove-ranking", "fish"], { by: "Wrne" });
    expect(printed.at(-1)).toBe("would take Wrne's ranking of Fish, ranked 2026-12-09, and its 1 place out: nothing is changed without --apply");
    expect(new Rankings(db).findRanker("Wrne")).not.toBeNull();
    run(["remove-ranking", "fish"], { by: "Wrne", apply: true });
    expect(printed.at(-1)).toBe("took Wrne's ranking of Fish, ranked 2026-12-09, and its 1 place out");
    expect(new Rankings(db).board("fish").rankings).toEqual([]);
    expect(new Rankings(db).findRanker("Wrne")).toBeNull();
    expect(() => run(["remove-ranking", "fish"])).toThrow(/you have not ranked Fish/);
  });

  it("keeps a place's note when it moves, and what it was torn with while its tier stays, clearing one only when told", () => {
    run(["add-board", "fish"], { name: "Fish" });
    run(["add-item", "fish", "Cod"]);
    run(["place", "fish", "Cod", "D"], { between: "C", note: "about $70/kg" });
    run(["place", "fish", "Cod", "D"]);
    run(["place", "fish", "Cod", "B"]);
    run(["place", "fish", "Cod", "B"], { between: "A" });
    run(["place", "fish", "Cod", "B"], { note: "" });
    run(["place", "fish", "Cod", "B"], { between: "" });
    expect(printed.slice(2)).toEqual([
      "Cod is C/D in your ranking of Fish (about $70/kg), ranked 2026-12-09",
      "Cod is C/D in your ranking of Fish (about $70/kg), ranked 2026-12-09",
      "Cod is B in your ranking of Fish (about $70/kg), ranked 2026-12-09",
      "Cod is A/B in your ranking of Fish (about $70/kg), ranked 2026-12-09",
      "Cod is A/B in your ranking of Fish, ranked 2026-12-09",
      "Cod is B in your ranking of Fish, ranked 2026-12-09",
    ]);
  });

  it("refuses what it cannot do, saying what to type, and keeps nothing of a place refused", () => {
    expect(() => run(["add-board", "fish"])).toThrow(/--name/);
    run(["add-board", "fish"], { name: "Fish" });
    run(["add-item", "fish", "Cod"]);
    expect(() => run(["place", "fish", "Cod"])).toThrow(/its tier/);
    expect(() => run(["place", "fish", "Cod", "Z"], { by: "Wren" })).toThrow(/not "Z"/);
    expect(() => run(["place", "fish", "Hake", "A"])).toThrow(/Fish has no Hake/);
    expect(() => run(["unplace", "fish", "Cod"], { by: "Wren" })).toThrow(/Wren has not ranked Fish/);
    expect(() => run(["rank"])).toThrow(/rankings has no rank/);
    expect(() => run(["place", "fish", "Cod", "A"], { by: "YOU " })).not.toThrow();
    expect(() => run(["remove-ranking", "fish"], { apply: true })).not.toThrow();
    expect(new Rankings(db).board("fish").rankings).toEqual([]);
    expect(new Rankings(db).findRanker("Wren")).toBeNull();
  });
});
