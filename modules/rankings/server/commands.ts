// The rankings module's command of `npm run archive` (sdk/server.ts's `commands`), which the archive's CLI hands on: the
// boards read out tier by tier, and every write the page makes, and the few it does not (a board made, an item taken
// out), through the same rules (store.ts). Whose ranking is `--by`: the owner's when it is left out (or `--by you`),
// else the person named, who is a ranker from the first place given them. A place moved keeps its note, and the tier it
// was torn with while its tier stays, as on the page, unless --note or --between says otherwise ("" clears one); what
// takes rows out (remove-item, remove-ranking) says what it would take and takes it only with --apply.
//
//   rankings [show [<board>]]                                 each board, or one: each ranking tier by tier
//   rankings add-board <key> --name <name> [--tiers S,A,…]    a board, its tiers best first (S to E unless said)
//   rankings add-item <board> <name> [<name> …]               items added to a board
//   rankings remove-item <board> <name> [--apply]             an item taken out of a board and every ranking of it
//   rankings place <board> <item> <tier> [--by <name>] [--between <tier>] [--note <words>] [--day YYYY-MM-DD]
//                                                             an item placed (or moved) in a ranking; --day the day
//                                                             the ranking was ranked (today for a ranking begun now)
//   rankings unplace <board> <item> [--by <name>]             an item taken out of a ranking, not ranked yet there
//   rankings remove-ranking <board> [--by <name>] [--apply]   a ranking taken out, its places with it (one begun under
//                                                             a name typed wrong); a ranker left with none forgotten

import type { DatabaseSync } from "node:sqlite";
import { calendarDayOf, transaction } from "life-archive/sdk/server.ts";
import { DEFAULT_TIERS, foldName, rankerName, rankerWhose, tierMark, type BoardShown } from "../wire.ts";
import { Rankings } from "./store.ts";

/** Its one command's name. */
export const RANKINGS_COMMAND = "rankings";

/** The options its command reads, beside the core's (`--note` and `--apply` are the core's). */
export const RANKINGS_OPTIONS = {
  by: { type: "string" },
  between: { type: "string" },
  day: { type: "string" },
  name: { type: "string" },
  tiers: { type: "string" },
} as const;

/** What `npm run archive` lists of it, among the structure commands. */
export const RANKINGS_HELP = `  rankings [show [<board>]]             the tier lists (the Rankings page's boards): each ranking tier by tier
  rankings add-board <key> --name <name> [--tiers S,A,B,C,D,E]
                                        a board, its tiers best first (S to E unless given)
  rankings add-item <board> <name> [<name> ...]
                                        items added to a board ("King salmon")
  rankings remove-item <board> <name> [--apply]
                                        an item taken out of a board, and out of every ranking of it: what it
                                        would take is shown, and taken only with --apply
  rankings place <board> <item> <tier> [--by <name>] [--between <tier>] [--note <words>] [--day <YYYY-MM-DD>]
                                        an item placed in a ranking, yours unless --by names another (begun the
                                        first time); --between the tier beside it they were torn with (A or B);
                                        --day the day the ranking was ranked. A place moved keeps its note, and
                                        what it was torn with while its tier stays; --note "" or --between ""
                                        clears one
  rankings unplace <board> <item> [--by <name>]
                                        an item taken out of a ranking: not ranked yet there
  rankings remove-ranking <board> [--by <name>] [--apply]
                                        a ranking taken out, every place in it with it (one begun under a name
                                        typed wrong): what it would take is shown, and taken only with --apply`;

/** A board's rankings in lines: its name and items, then each ranking, a line a tier, and what it has not ranked yet. */
export function boardLines(board: BoardShown): string[] {
  const items = new Map(board.items.map((item) => [item.id, item.name]));
  const lines = [`${board.name} (${board.key}): ${board.items.length} ${board.items.length === 1 ? "item" : "items"}, tiers ${board.tiers.join(" ")}`];
  if (board.rankings.length === 0) lines.push("  nobody has ranked it yet");
  for (const ranking of board.rankings) {
    lines.push(`  ${rankerName(ranking.ranker)}, ranked ${ranking.day}`);
    const width = Math.max(...board.tiers.map((tier) => tier.length));
    for (const tier of board.tiers) {
      const placed = ranking.places.filter((place) => place.tier === tier);
      const words = placed.map((place) => `${items.get(place.item)}${place.between === null ? "" : ` [${tierMark(board.tiers, place)}]`}${place.note === null ? "" : `: ${place.note}`}`);
      lines.push(`    ${tier.padEnd(width)}  ${words.join(" · ")}`.trimEnd());
    }
    const unranked = board.items.filter((item) => !ranking.places.some((place) => place.item === item.id));
    if (unranked.length > 0) lines.push(`    not ranked yet: ${unranked.map((item) => item.name).join(" · ")}`);
  }
  return lines;
}

/** Whose ranking `--by` names: null for the owner's (left out, or "you"). */
const whose = (by: unknown): string | null => (typeof by !== "string" || foldName(by) === "you" ? null : by);

/**
 * `rankings …`, over the module's database `db`; printed through `print`, a ranking begun now dated the archive's day
 * (calendarDayOf) at `now`. Throws, with what was wrong, for a command it cannot do.
 */
export function rankingsCommand(db: DatabaseSync, args: readonly string[], values: Record<string, unknown>, print: (line: string) => void = console.log, now = Date.now()): void {
  const today = calendarDayOf(now);
  const rankings = new Rankings(db);
  const [verb = "show", ...rest] = args;
  const by = whose(values.by);
  const text = (name: string): string | null => (typeof values[name] === "string" ? (values[name] as string) : null);
  switch (verb) {
    case "show": {
      const boards = rest[0] === undefined ? rankings.answer().boards : [rankings.board(rest[0])];
      if (boards.length === 0) return print("rankings: no boards yet (npm run archive -- rankings add-board <key> --name <name>)");
      boards.forEach((board, at) => {
        if (at > 0) print("");
        boardLines(board).forEach((line) => print(line));
      });
      return;
    }
    case "add-board": {
      const [key] = rest;
      const name = text("name");
      if (key === undefined || name === null) throw new Error("say the board's key and its --name: rankings add-board fish --name Fish");
      const tiers = text("tiers")?.split(",").map((tier) => tier.trim()) ?? DEFAULT_TIERS;
      const board = rankings.addBoard(key, name, tiers);
      return print(`made the board ${board.name} (${board.key}), its tiers ${board.tiers.join(" ")}`);
    }
    case "add-item": {
      const [key, ...names] = rest;
      if (key === undefined || names.length === 0) throw new Error("say the board and each item's name: rankings add-item fish \"King salmon\" Trout");
      for (const name of names) print(`added ${rankings.addItem(key, name).name} to ${rankings.board(key).name}`);
      return;
    }
    case "remove-item": {
      const [key, name] = rest;
      if (key === undefined || name === undefined) throw new Error("say the board and the item: rankings remove-item fish Trout");
      const item = rankings.item(key, name);
      const board = rankings.board(key);
      const rankers = board.rankings.filter((ranking) => ranking.places.some((place) => place.item === item.id)).map((ranking) => rankerWhose(ranking.ranker));
      const ranked = rankers.length === 0 ? "ranked by nobody" : `ranked in ${rankers.join(", ")} ranking${rankers.length === 1 ? "" : "s"}`;
      if (values.apply !== true) return print(`would take ${item.name} out of ${board.name} (${ranked}): nothing is changed without --apply`);
      rankings.removeItem(key, item.id);
      return print(`took ${item.name} out of ${board.name}, and out of every ranking of it`);
    }
    case "remove-ranking": {
      const [key] = rest;
      if (key === undefined) throw new Error("say the board, and whose ranking with --by: rankings remove-ranking fish --by Wren");
      const board = rankings.board(key);
      const found = rankings.findRanker(by);
      const ranking = board.rankings.find((one) => one.ranker.id === found);
      if (found === null || ranking === undefined) throw new Error(`${by === null ? "you have" : `${by} has`} not ranked ${board.name}`);
      const what = `${rankerWhose(ranking.ranker)} ranking of ${board.name}, ranked ${ranking.day}, and its ${ranking.places.length} ${ranking.places.length === 1 ? "place" : "places"}`;
      if (values.apply !== true) return print(`would take ${what} out: nothing is changed without --apply`);
      rankings.removeRanking(key, found);
      return print(`took ${what} out`);
    }
    case "place":
    case "unplace": {
      const [key, name, tier] = rest;
      if (key === undefined || name === undefined || (verb === "place" && tier === undefined)) {
        throw new Error(verb === "place" ? "say the board, the item and its tier: rankings place fish \"King salmon\" S" : "say the board and the item: rankings unplace fish Trout");
      }
      const item = rankings.item(key, name);
      const day = text("day") ?? today;
      const found = rankings.findRanker(by);
      const begun = found === null ? undefined : rankings.board(key).rankings.find((one) => one.ranker.id === found);
      if (verb === "unplace" && begun === undefined) throw new Error(`${by === null ? "you have" : `${by} has`} not ranked ${rankings.board(key).name}`);
      const was = begun?.places.find((one) => one.item === item.id);
      const between = text("between") ?? (was?.tier === tier ? was.between : null);
      const note = text("note") ?? was?.note ?? null;
      // One transaction: a place refused (a tier the board has not) leaves no ranker or ranking begun for it.
      const ranker = transaction(db, () => {
        const id = rankings.beginBy(key, by, day);
        rankings.place({ board: key, ranker: id, item: item.id, tier: verb === "place" ? tier! : null, between: between === "" ? null : between, note }, day);
        if (text("day") !== null) rankings.setDay(key, id, day);
        return id;
      });
      const board = rankings.board(key);
      const ranking = board.rankings.find((one) => one.ranker.id === ranker)!;
      const place = ranking.places.find((one) => one.item === item.id);
      const owner = rankerWhose(ranking.ranker);
      return print(
        place === undefined
          ? `${item.name} is not ranked yet in ${owner} ranking of ${board.name}`
          : `${item.name} is ${tierMark(board.tiers, place)} in ${owner} ranking of ${board.name}${place.note === null ? "" : ` (${place.note})`}, ranked ${ranking.day}`,
      );
    }
    default:
      throw new Error(`rankings has no ${verb}: show, add-board, add-item, remove-item, place, unplace or remove-ranking`);
  }
}
