// The rankings' rules (store.ts), on a database of the test's own: the made-up Fish board as the page gets it (each
// ranking's places best tier first, each tier as told, what each was torn with and its note); a place moved to another
// tier going to its end, and one changed in its own tier keeping its place; what is refused (a tier the board has not,
// a torn-with tier not beside it, an item twice whatever its case, a board's key or tiers that cannot be one); names kept
// once whatever their case, accented letters folded as any other, however their accents were typed; a ranking taken out,
// and an item, from every ranking with it; and what check-data finds.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openModuleDatabase } from "life-archive/sdk/testing.ts";
import { MADE_UP_FISH, MADE_UP_RANKER, writeMadeUpRankings } from "../fixtures/rankings.ts";
import { tierMark, type BoardShown, type RankingShown } from "../wire.ts";
import { Rankings, RANKINGS_DATABASE } from "./store.ts";

let db: DatabaseSync;
let rankings: Rankings;

beforeEach(() => {
  db = openModuleDatabase(":memory:", RANKINGS_DATABASE).db;
  rankings = new Rankings(db);
});

afterEach(() => db.close());

/** A ranking as tiers of words, "Name [A/B]: note", each tier as told; the items not ranked yet last. */
function tiersOf(board: BoardShown, ranking: RankingShown): Record<string, string[]> {
  const names = new Map(board.items.map((item) => [item.id, item.name]));
  const tiers: Record<string, string[]> = {};
  for (const place of ranking.places) {
    (tiers[place.tier] ??= []).push(`${names.get(place.item)}${place.between === null ? "" : ` [${tierMark(board.tiers, place)}]`}${place.note === null ? "" : `: ${place.note}`}`);
  }
  tiers["not ranked yet"] = board.items.filter((item) => !ranking.places.some((place) => place.item === item.id)).map((item) => item.name);
  return tiers;
}

describe("the made-up Fish board", () => {
  it("is answered as the page draws it: yours first, each ranking best tier first, each tier as told", () => {
    writeMadeUpRankings(db, Date.parse("2026-12-09T09:00:00+11:00"));
    const [board] = rankings.answer().boards;
    expect(board!.key).toBe("fish");
    expect(board!.tiers).toEqual(["S", "A", "B", "C", "D", "E"]);
    expect(board!.items.map((item) => item.name)).toEqual([...MADE_UP_FISH]);
    expect(board!.rankings.map((ranking) => [ranking.ranker.name, ranking.day])).toEqual([[null, "2026-12-04"], [MADE_UP_RANKER, "2026-12-07"]]);
    expect(tiersOf(board!, board!.rankings[0]!)).toEqual({
      S: ["Tuna sashimi", "Kingfish"],
      A: ["Salmon", "Flathead [A/B]"],
      B: ["Snapper", "Barramundi", "Whiting [B/C]: only crumbed"],
      C: ["Trout", "Cod"],
      D: ["Mackerel: too oily"],
      E: ["Eel"],
      "not ranked yet": ["Sardines"],
    });
    expect(tiersOf(board!, board!.rankings[1]!)).toEqual({
      S: ["Salmon", "Sardines"],
      A: ["Tuna sashimi", "Mackerel [A/B]"],
      B: ["Kingfish", "Trout", "Cod"],
      C: ["Snapper [B/C]", "Flathead"],
      D: ["Whiting", "Barramundi: tastes of mud"],
      "not ranked yet": ["Eel"],
    });
    expect(rankings.problems()).toEqual([]);
  });
});

describe("a place", () => {
  let ranker: number;
  let ids: Map<string, number>;
  const place = (item: string, tier: string | null, between: string | null = null, note: string | null = null) =>
    rankings.place({ board: "films", ranker, item: ids.get(item)!, tier, between, note }, "2026-12-09");
  const order = () => {
    const board = rankings.board("films");
    return tiersOf(board, board.rankings.find((ranking) => ranking.ranker.id === ranker)!);
  };

  beforeEach(() => {
    rankings.addBoard("films", "Films", ["1", "2", "3"]);
    ids = new Map(["Ada's film", "Bruno's film", "Cleo's film"].map((name) => [name, rankings.addItem("films", name).id]));
    ranker = rankings.ranker("Wren");
  });

  it("begins its ranking on the day it is first given, and goes to the end of its tier", () => {
    place("Ada's film", "1");
    place("Bruno's film", "1");
    expect(rankings.board("films").rankings.map((ranking) => ranking.day)).toEqual(["2026-12-09"]);
    expect(order()).toEqual({ "1": ["Ada's film", "Bruno's film"], "not ranked yet": ["Cleo's film"] });
  });

  it("keeps its place in its tier when only what it was torn with or its note changes, and goes to the end of a tier it moves to", () => {
    place("Ada's film", "1");
    place("Bruno's film", "1");
    place("Ada's film", "1", "2", "  a  close one ");
    expect(order()).toEqual({ "1": ["Ada's film [1/2]: a close one", "Bruno's film"], "not ranked yet": ["Cleo's film"] });
    place("Cleo's film", "2");
    place("Ada's film", "2", "1");
    expect(order()).toEqual({ "1": ["Bruno's film"], "2": ["Cleo's film", "Ada's film [1/2]"], "not ranked yet": [] });
  });

  it("is taken out of its ranking by a tier of null, and is not ranked yet there", () => {
    place("Ada's film", "3", null, "slow");
    place("Ada's film", null);
    expect(order()).toEqual({ "not ranked yet": ["Ada's film", "Bruno's film", "Cleo's film"] });
  });

  it("refuses a tier its board has not, and a torn-with tier that is not beside its own", () => {
    expect(() => place("Ada's film", "S")).toThrow(/Films's tiers are 1, 2, 3: not "S"/);
    expect(() => place("Ada's film", "1", "3")).toThrow(/the one above or below 1: not "3"/);
    expect(() => place("Ada's film", "1", "1")).toThrow(/not "1"/);
    expect(() => rankings.place({ board: "films", ranker, item: 999, tier: "1", between: null, note: null }, "2026-12-09")).toThrow(/Films has no item 999/);
    expect(() => rankings.place({ board: "films", ranker: 999, item: ids.get("Ada's film")!, tier: "1", between: null, note: null }, "2026-12-09")).toThrow(/no ranker 999/);
    expect(rankings.board("films").rankings).toEqual([]);
  });
});

describe("boards, items and rankers", () => {
  it("refuse a board's key that is no slug, a key twice, tiers fewer than two, named twice whatever their case, or with a /", () => {
    expect(() => rankings.addBoard("Fish", "Fish")).toThrow(/lower-case letters/);
    rankings.addBoard("fish", "Fish");
    expect(() => rankings.addBoard("fish", "Fish again")).toThrow(/there is a board fish already/);
    expect(() => rankings.addBoard("one", "One", ["S"])).toThrow(/two tiers at least/);
    expect(() => rankings.addBoard("twice", "Twice", ["A", "A"])).toThrow(/each named once/);
    expect(() => rankings.addBoard("cased", "Cased", ["A", "B", "a"])).toThrow(/each named once, whatever the case/);
    expect(() => rankings.addBoard("slashed", "Slashed", ["A/B", "C"])).toThrow(/no "\/"/);
    expect(rankings.answer().boards.map((board) => board.key)).toEqual(["fish"]);
  });

  it("keep an item once on a board, whatever its case, its spaces made one", () => {
    rankings.addBoard("fish", "Fish");
    expect(rankings.addItem("fish", "  King   salmon ").name).toBe("King salmon");
    expect(() => rankings.addItem("fish", "king SALMON")).toThrow(/Fish has King salmon already/);
    expect(rankings.item("fish", "KING salmon").name).toBe("King salmon");
    expect(() => rankings.addItem("fish", "   ")).toThrow(/give the item's name/);
    expect(() => rankings.addItem("nowhere", "Cod")).toThrow(/there is no board nowhere/);
  });

  it("keep an item once on a board whatever the case of its accented letters, or how their accents were typed", () => {
    rankings.addBoard("fish", "Fish");
    const eve = rankings.addItem("fish", "Ève");
    expect(() => rankings.addItem("fish", "ève")).toThrow(/Fish has Ève already/);
    expect(() => rankings.addItem("fish", "E\u0300VE")).toThrow(/Fish has Ève already/);
    expect(rankings.item("fish", "ÈVE")).toEqual(eve);
    expect(rankings.board("fish").items).toEqual([eve]);
  });

  it("know a ranker once whatever the case of their name's accented letters, a second start finding the first", () => {
    rankings.addBoard("fish", "Fish");
    const emile = rankings.beginBy("fish", "Émile", "2026-12-08");
    expect(rankings.beginBy("fish", "émile", "2026-12-09")).toBe(emile);
    expect([rankings.findRanker("ÉMILE"), rankings.findRanker("e\u0301mile")]).toEqual([emile, emile]);
    expect(rankings.board("fish").rankings.map((ranking) => [ranking.ranker, ranking.day])).toEqual([[{ id: emile, name: "Émile" }, "2026-12-08"]]);
  });

  it("refuse a board's tiers named twice whatever the case of an accented letter", () => {
    expect(() => rankings.addBoard("accents", "Accents", ["É", "é"])).toThrow(/each named once, whatever the case/);
  });

  it("know a ranker once whatever the case, the owner as the one without a name", () => {
    const wren = rankings.ranker("Wren");
    expect(rankings.ranker("wren")).toBe(wren);
    expect(rankings.findRanker("WREN")).toBe(wren);
    const you = rankings.ranker(null);
    expect(rankings.ranker(null)).toBe(you);
    expect(you).not.toBe(wren);
    expect(rankings.findRanker("Nobody")).toBeNull();
  });

  it("refuse \"you\", in any case, as a person's name: it is the owner's own ranking", () => {
    for (const name of ["You", "you", " YOU "]) expect(() => rankings.ranker(name)).toThrow(/is the owner's own ranking/);
    rankings.addBoard("fish", "Fish");
    expect(() => rankings.beginBy("fish", "yOu", "2026-12-09")).toThrow(/is the owner's own ranking/);
    expect(rankings.board("fish").rankings).toEqual([]);
  });

  it("take a ranking out with every place in it, forgetting a ranker left ranking nothing", () => {
    writeMadeUpRankings(db);
    rankings.addBoard("films", "Films");
    const you = rankings.findRanker(null)!;
    const mira = rankings.findRanker(MADE_UP_RANKER)!;
    rankings.begin("films", mira, "2026-12-09");
    rankings.removeRanking("fish", you);
    rankings.removeRanking("fish", mira);
    expect(rankings.board("fish").rankings).toEqual([]);
    expect((db.prepare("SELECT count(*) AS n FROM place").get() as { n: number }).n).toBe(0);
    expect([rankings.findRanker(null), rankings.findRanker(MADE_UP_RANKER)]).toEqual([null, mira]);
    expect(() => rankings.removeRanking("fish", mira)).toThrow(/has no ranking of Fish/);
  });

  it("take an item out of every ranking with it", () => {
    writeMadeUpRankings(db);
    const salmon = rankings.item("fish", "Salmon");
    rankings.removeItem("fish", salmon.id);
    const board = rankings.board("fish");
    expect(board.items.map((item) => item.name)).not.toContain("Salmon");
    expect(board.rankings.flatMap((ranking) => ranking.places.map((place) => place.item))).not.toContain(salmon.id);
  });
});

describe("check-data", () => {
  it("names a place whose tier its board has not, one torn with a tier not beside it, and one in a ranking never begun", () => {
    writeMadeUpRankings(db);
    db.exec("UPDATE place SET tier = 'Z' WHERE item_id = (SELECT id FROM item WHERE name = 'Eel')");
    db.exec("UPDATE place SET torn_with = 'E' WHERE item_id = (SELECT id FROM item WHERE name = 'Salmon') AND ranker_id = (SELECT id FROM ranker WHERE self = 1)");
    db.exec(`DELETE FROM ranking WHERE ranker_id = (SELECT id FROM ranker WHERE name = '${MADE_UP_RANKER}')`);
    expect(rankings.problems()).toEqual([
      "Salmon in your ranking of Fish is torn between A and E, which are not side by side",
      "Eel in your ranking of Fish is in tier Z, which Fish has not (S, A, B, C, D, E)",
      "11 places are in a ranking that was never begun",
    ]);
  });
});
