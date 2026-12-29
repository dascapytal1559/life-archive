// The rankings module's database, rankings.sqlite in modules/rankings/ of the archive's folder, which the core opens for
// it (sdk/server.ts's ModuleDatabase), and its rules: the one place a board, an item, a ranker, a ranking or a place is
// written, by the page's routes (http.ts) and the command (commands.ts) alike.
//
//   board     a tier list: its key (a slug, its address's `board`), its name ("Fish") and its tiers, best first, as JSON
//   item      what a board ranks, a name each, once a board whatever its case ("King salmon"), and its fold (wire.ts's
//             foldName), its unique key
//   ranker    who ranks: the owner (self, no name: "You" on the page) or someone he named, once whatever the case, by
//             their name's fold as an item is
//   ranking   a ranker's ranking of a board, begun on a day (the day it was ranked), its places below
//   place     an item in a ranking: its tier, the tier next to it they were torn with (torn_with: "A or B"), their few
//             words on it, and its place among the tier's items as told (position)
//
// Every rule a row must keep is checked here before it is written: a tier is one of its board's, a torn-with tier is
// the one above or below it, a place's ranking is begun. The tables' own checks hold only a row's shape (a key, a day, a
// name not empty, a torn-with tier not its own), and check-data (problems) names a row that breaks one of the rest.
// Nothing cascades: what goes takes its rows with it here, in one transaction.

import type { DatabaseSync } from "node:sqlite";
import { InvalidInputError, isDay, NotFoundError, transaction, type ModuleDatabase } from "life-archive/sdk/server.ts";
import { besideIn, DEFAULT_TIERS, foldName, RANKINGS, type BoardShown, type ItemShown, type PlaceShown, type RankingShown, type RankingsAnswer } from "../wire.ts";

/** Its database: each migration one step, run once, in order; add one at the end, never change one. */
export const RANKINGS_DATABASE: ModuleDatabase = {
  file: `${RANKINGS}.sqlite`,
  migrations: [
    `CREATE TABLE board (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE CHECK (key GLOB '[a-z]*' AND key NOT GLOB '*[^a-z0-9-]*'),
      name TEXT NOT NULL CHECK (name <> ''),
      tiers TEXT NOT NULL CHECK (json_valid(tiers) AND json_type(tiers) = 'array' AND json_array_length(tiers) >= 2)
    );
    CREATE TABLE item (
      id INTEGER PRIMARY KEY,
      board_id INTEGER NOT NULL REFERENCES board(id),
      name TEXT NOT NULL CHECK (name <> ''),
      fold TEXT NOT NULL CHECK (fold <> ''),
      UNIQUE (board_id, fold)
    );
    CREATE TABLE ranker (
      id INTEGER PRIMARY KEY,
      name TEXT CHECK (name IS NULL OR name <> ''),
      fold TEXT UNIQUE CHECK ((fold IS NULL) = (name IS NULL) AND (fold IS NULL OR fold <> '')),
      self INTEGER NOT NULL CHECK (self IN (0, 1) AND (self = 1) = (name IS NULL))
    );
    CREATE UNIQUE INDEX ranker_self ON ranker(self) WHERE self = 1;
    CREATE TABLE ranking (
      board_id INTEGER NOT NULL REFERENCES board(id),
      ranker_id INTEGER NOT NULL REFERENCES ranker(id),
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      PRIMARY KEY (board_id, ranker_id)
    );
    CREATE TABLE place (
      item_id INTEGER NOT NULL REFERENCES item(id),
      ranker_id INTEGER NOT NULL REFERENCES ranker(id),
      tier TEXT NOT NULL CHECK (tier <> ''),
      torn_with TEXT CHECK (torn_with IS NULL OR torn_with <> tier),
      note TEXT CHECK (note IS NULL OR note <> ''),
      position INTEGER NOT NULL,
      PRIMARY KEY (item_id, ranker_id)
    );`,
  ],
};

/** The most characters a board's, an item's or a ranker's name may have, and a note. */
export const NAME_MOST = 80;
export const NOTE_MOST = 200;

/** A name as kept: its spaces trimmed and runs of them made one; refused empty or longer than NAME_MOST. */
export function nameOf(text: string, what: string): string {
  const name = text.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name === "") throw new InvalidInputError(`give ${what}`);
  if (name.length > NAME_MOST) throw new InvalidInputError(`${what} is over ${NAME_MOST} characters`);
  return name;
}

/** A ranker's name as kept (nameOf); refused when it is "you" in any case, the page's and the command's word for the owner. */
export function rankerNameOf(text: string): string {
  const name = nameOf(text, "their name");
  if (foldName(name) === "you") throw new InvalidInputError(`"${name}" is the owner's own ranking: give the person's name`);
  return name;
}

/** A note as kept: trimmed, null when nothing is left; refused longer than NOTE_MOST. */
export function noteOf(text: string | null): string | null {
  const note = (text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (note.length > NOTE_MOST) throw new InvalidInputError(`the note is over ${NOTE_MOST} characters`);
  return note === "" ? null : note;
}

/** A board's key: lower-case letters, digits and dashes, a letter first ("fish", "films"). */
export const isBoardKey = (key: string): boolean => /^[a-z][a-z0-9-]*$/.test(key) && key.length <= NAME_MOST;

/** What a place is given: its tier (null takes the item out of the ranking), the tier it was torn with, and a note. */
export interface PlaceAsk {
  board: string;
  ranker: number;
  item: number;
  tier: string | null;
  between: string | null;
  note: string | null;
}

interface BoardRow {
  id: number;
  key: string;
  name: string;
  tiers: string;
}

/** The rankings, over the module's database `db`. */
export class Rankings {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Every board, its items and its rankings, as the page draws them. */
  answer(): RankingsAnswer {
    const boards = this.#db.prepare("SELECT id, key, name, tiers FROM board ORDER BY id").all() as unknown as BoardRow[];
    return { boards: boards.map((board) => this.#shown(board)) };
  }

  /** The board whose key is `key`, as the page draws it. */
  board(key: string): BoardShown {
    return this.#shown(this.#board(key));
  }

  /** Makes a board called `name` at `key`, its tiers best first (S to E unless others are given). */
  addBoard(key: string, name: string, tiers: readonly string[] = DEFAULT_TIERS): BoardShown {
    if (!isBoardKey(key)) throw new InvalidInputError(`a board's key is lower-case letters, digits and dashes, a letter first: not "${key}"`);
    const kept = tiers.map((tier) => nameOf(tier, "a tier"));
    if (kept.length < 2) throw new InvalidInputError("a board has two tiers at least");
    if (kept.some((tier) => tier.includes("/"))) throw new InvalidInputError(`a tier's name has no "/", which marks a place torn between two: ${kept.join(", ")}`);
    if (new Set(kept.map(foldName)).size !== kept.length) throw new InvalidInputError(`a board's tiers are each named once, whatever the case: ${kept.join(", ")}`);
    if (this.#db.prepare("SELECT 1 FROM board WHERE key = ?").get(key)) throw new InvalidInputError(`there is a board ${key} already`);
    this.#db.prepare("INSERT INTO board (key, name, tiers) VALUES (?, ?, ?)").run(key, nameOf(name, "the board's name"), JSON.stringify(kept));
    return this.board(key);
  }

  /** Adds an item called `name` to board `key`; refused when the board has one of that name already, whatever its case. */
  addItem(key: string, name: string): ItemShown {
    const board = this.#board(key);
    const kept = nameOf(name, "the item's name");
    const fold = foldName(kept);
    const there = this.#db.prepare("SELECT name FROM item WHERE board_id = ? AND fold = ?").get(board.id, fold) as { name: string } | undefined;
    if (there) throw new InvalidInputError(`${board.name} has ${there.name} already`);
    const { lastInsertRowid } = this.#db.prepare("INSERT INTO item (board_id, name, fold) VALUES (?, ?, ?)").run(board.id, kept, fold);
    return { id: Number(lastInsertRowid), name: kept };
  }

  /** The item of board `key` called `name`, whatever its case. */
  item(key: string, name: string): ItemShown {
    const board = this.#board(key);
    const row = this.#db.prepare("SELECT id, name FROM item WHERE board_id = ? AND fold = ?").get(board.id, foldName(nameOf(name, "the item's name"))) as ItemShown | undefined;
    if (!row) throw new NotFoundError(`${board.name} has no ${name}`);
    return { id: row.id, name: row.name };
  }

  /** Takes item `item` out of board `key`, and out of every ranking of it. */
  removeItem(key: string, item: number): void {
    const board = this.#board(key);
    this.#itemOf(board, item);
    transaction(this.#db, () => {
      this.#db.prepare("DELETE FROM place WHERE item_id = ?").run(item);
      this.#db.prepare("DELETE FROM item WHERE id = ?").run(item);
    });
  }

  /** The ranker called `name` (null: the owner), whatever the case; null when there is none. */
  findRanker(name: string | null): number | null {
    const row = (name === null
      ? this.#db.prepare("SELECT id FROM ranker WHERE self = 1").get()
      : this.#db.prepare("SELECT id FROM ranker WHERE fold = ?").get(foldName(rankerNameOf(name)))) as { id: number } | undefined;
    return row?.id ?? null;
  }

  /** The ranker called `name` (null: the owner), made the first time; their id. */
  ranker(name: string | null): number {
    const there = this.findRanker(name);
    if (there !== null) return there;
    const kept = name === null ? null : rankerNameOf(name);
    const { lastInsertRowid } = kept === null
      ? this.#db.prepare("INSERT INTO ranker (name, fold, self) VALUES (NULL, NULL, 1)").run()
      : this.#db.prepare("INSERT INTO ranker (name, fold, self) VALUES (?, ?, 0)").run(kept, foldName(kept));
    return Number(lastInsertRowid);
  }

  /** Begins the ranking of board `key` by ranker `ranker`, ranked on `day`, when it is not begun; their ranker's id. */
  begin(key: string, ranker: number, day: string): number {
    const board = this.#board(key);
    this.#rankerExists(ranker);
    if (!isDay(day)) throw new InvalidInputError(`a day is YYYY-MM-DD: not "${day}"`);
    this.#db.prepare("INSERT INTO ranking (board_id, ranker_id, day) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(board.id, ranker, day);
    return ranker;
  }

  /** Begins the ranking of board `key` by the person called `name` (null: the owner), made a ranker the first time, on `day`; their ranker's id. */
  beginBy(key: string, name: string | null, day: string): number {
    this.#board(key);
    return transaction(this.#db, () => this.begin(key, this.ranker(name), day));
  }

  /** Sets the day ranker `ranker`'s ranking of board `key` was ranked. */
  setDay(key: string, ranker: number, day: string): void {
    const board = this.#board(key);
    if (!isDay(day)) throw new InvalidInputError(`a day is YYYY-MM-DD: not "${day}"`);
    const { changes } = this.#db.prepare("UPDATE ranking SET day = ? WHERE board_id = ? AND ranker_id = ?").run(day, board.id, ranker);
    if (Number(changes) === 0) throw new NotFoundError(`ranker ${ranker} has no ranking of ${board.name}`);
  }

  /**
   * Takes ranker `ranker`'s ranking of board `key` out, every place in it with it (a ranking begun under a name typed
   * wrong); a ranker left ranking nothing is forgotten, so their name is kept nowhere.
   */
  removeRanking(key: string, ranker: number): void {
    const board = this.#board(key);
    transaction(this.#db, () => {
      const { changes } = this.#db.prepare("DELETE FROM ranking WHERE board_id = ? AND ranker_id = ?").run(board.id, ranker);
      if (Number(changes) === 0) throw new NotFoundError(`ranker ${ranker} has no ranking of ${board.name}`);
      this.#db.prepare("DELETE FROM place WHERE ranker_id = ? AND item_id IN (SELECT id FROM item WHERE board_id = ?)").run(ranker, board.id);
      this.#db.prepare("DELETE FROM ranker WHERE id = ? AND NOT EXISTS (SELECT 1 FROM ranking WHERE ranker_id = ?)").run(ranker, ranker);
    });
  }

  /**
   * Places an item in a ranking (its ranking begun on `today` when it was not), at the end of its tier when it comes
   * to the tier, where it was when it stays in it; or takes it out of the ranking for a tier of null.
   */
  place(ask: PlaceAsk, today: string): void {
    const board = this.#board(ask.board);
    this.#itemOf(board, ask.item);
    this.#rankerExists(ask.ranker);
    const tiers = JSON.parse(board.tiers) as string[];
    transaction(this.#db, () => {
      if (ask.tier === null) {
        this.#db.prepare("DELETE FROM place WHERE item_id = ? AND ranker_id = ?").run(ask.item, ask.ranker);
        return;
      }
      if (!tiers.includes(ask.tier)) throw new InvalidInputError(`${board.name}'s tiers are ${tiers.join(", ")}: not "${ask.tier}"`);
      if (ask.between !== null && !besideIn(tiers, ask.tier, ask.between)) {
        throw new InvalidInputError(`a place torn between two tiers is torn with the one above or below ${ask.tier}: not "${ask.between}"`);
      }
      this.begin(ask.board, ask.ranker, today);
      const was = this.#db.prepare("SELECT tier, position FROM place WHERE item_id = ? AND ranker_id = ?").get(ask.item, ask.ranker) as { tier: string; position: number } | undefined;
      const position = was?.tier === ask.tier ? was.position : this.#lastIn(board.id, ask.ranker, ask.tier) + 1;
      this.#db
        .prepare(
          `INSERT INTO place (item_id, ranker_id, tier, torn_with, note, position) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (item_id, ranker_id) DO UPDATE SET tier = excluded.tier, torn_with = excluded.torn_with, note = excluded.note, position = excluded.position`,
        )
        .run(ask.item, ask.ranker, ask.tier, ask.between, noteOf(ask.note), position);
    });
  }

  /**
   * Problems in the rankings, each a line (`npm run check-data`): a place's tier its board has not, a torn-with tier not
   * beside it, and a place in a ranking never begun.
   */
  problems(): string[] {
    const rows = this.#db
      .prepare(
        `SELECT b.name AS board, b.tiers, i.name AS item, r.name AS ranker, p.tier, p.torn_with
         FROM place p JOIN item i ON i.id = p.item_id JOIN board b ON b.id = i.board_id JOIN ranker r ON r.id = p.ranker_id
         ORDER BY b.id, i.id, r.id`,
      )
      .all() as Array<{ board: string; tiers: string; item: string; ranker: string | null; tier: string; torn_with: string | null }>;
    const problems: string[] = [];
    for (const row of rows) {
      const tiers = JSON.parse(row.tiers) as string[];
      const whose = `${row.ranker ?? "your"}${row.ranker === null ? "" : "'s"} ranking of ${row.board}`;
      if (!tiers.includes(row.tier)) problems.push(`${row.item} in ${whose} is in tier ${row.tier}, which ${row.board} has not (${tiers.join(", ")})`);
      else if (row.torn_with !== null && !besideIn(tiers, row.tier, row.torn_with)) problems.push(`${row.item} in ${whose} is torn between ${row.tier} and ${row.torn_with}, which are not side by side`);
    }
    const orphans = this.#db
      .prepare("SELECT count(*) AS n FROM place p JOIN item i ON i.id = p.item_id WHERE NOT EXISTS (SELECT 1 FROM ranking g WHERE g.board_id = i.board_id AND g.ranker_id = p.ranker_id)")
      .get() as { n: number };
    if (orphans.n > 0) problems.push(`${orphans.n} place${orphans.n === 1 ? " is" : "s are"} in a ranking that was never begun`);
    return problems;
  }

  #board(key: string): BoardRow {
    const board = this.#db.prepare("SELECT id, key, name, tiers FROM board WHERE key = ?").get(key) as unknown as BoardRow | undefined;
    if (!board) throw new NotFoundError(`there is no board ${key}`);
    return board;
  }

  #itemOf(board: BoardRow, item: number): void {
    if (!this.#db.prepare("SELECT 1 FROM item WHERE id = ? AND board_id = ?").get(item, board.id)) throw new NotFoundError(`${board.name} has no item ${item}`);
  }

  #rankerExists(ranker: number): void {
    if (!this.#db.prepare("SELECT 1 FROM ranker WHERE id = ?").get(ranker)) throw new NotFoundError(`there is no ranker ${ranker}`);
  }

  /** The last position in tier `tier` of ranker `ranker`'s ranking of board `board`; 0 for an empty tier. */
  #lastIn(board: number, ranker: number, tier: string): number {
    const row = this.#db
      .prepare("SELECT max(p.position) AS last FROM place p JOIN item i ON i.id = p.item_id WHERE i.board_id = ? AND p.ranker_id = ? AND p.tier = ?")
      .get(board, ranker, tier) as { last: number | null };
    return row.last ?? 0;
  }

  #shown(board: BoardRow): BoardShown {
    const tiers = JSON.parse(board.tiers) as string[];
    const items = this.#db.prepare("SELECT id, name FROM item WHERE board_id = ? ORDER BY id").all(board.id) as unknown as ItemShown[];
    const rankings = this.#db
      .prepare(
        `SELECT g.ranker_id AS id, r.name, g.day FROM ranking g JOIN ranker r ON r.id = g.ranker_id
         WHERE g.board_id = ? ORDER BY r.self DESC, g.rowid`,
      )
      .all(board.id) as Array<{ id: number; name: string | null; day: string }>;
    const places = this.#db
      .prepare(
        `SELECT p.ranker_id, p.item_id, p.tier, p.torn_with, p.note, p.position FROM place p JOIN item i ON i.id = p.item_id
         WHERE i.board_id = ? ORDER BY p.position, p.item_id`,
      )
      .all(board.id) as Array<{ ranker_id: number; item_id: number; tier: string; torn_with: string | null; note: string | null; position: number }>;
    const rank = (tier: string) => tiers.indexOf(tier);
    return {
      key: board.key,
      name: board.name,
      tiers,
      items: items.map((item) => ({ id: item.id, name: item.name })),
      rankings: rankings.map(
        (ranking): RankingShown => ({
          ranker: { id: ranking.id, name: ranking.name },
          day: ranking.day,
          places: places
            .filter((place) => place.ranker_id === ranking.id)
            .sort((a, b) => rank(a.tier) - rank(b.tier) || a.position - b.position || a.item_id - b.item_id)
            .map((place): PlaceShown => ({ item: place.item_id, tier: place.tier, between: place.torn_with, note: place.note })),
        }),
      ),
    };
  }
}
