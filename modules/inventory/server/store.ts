// The inventory's store: the things the owner owns, wants or once had, and his taste in his own words, as his agents
// file them (agents.ts), in the module's database (modules/inventory/inventory.sqlite of the archive's folder).
//
// An item is what it is in a few words ("rice cooker"), its brand and model when he says them, the domain it belongs to
// (a short free word: kitchen, car, tech, outdoors; the agents reuse the ones already kept), whether he still has it
// (owned, wanted, gone), when he first told it and when he told its status as it is now. What he said of it is kept
// beside it verbatim, each saying with when he told it (`said`, its item's); a saying with no item is a taste note: how
// he buys ("splurge on things I touch every day"), the small list beside the items. Nothing he said is ever rewritten:
// more words are another saying.
//
// An item may name the one person who owns it (`owner`): himself ("me", ../wire.ts's HIS_OWN) or someone else by name
// (his partner's car). One that names none is his, or one they own together: nothing requires an owner. Someone else's
// is kept for what it says of the household, and is never counted or answered among his own.
//
// An item is corrected in place, keeping its number, each change kept in `item_edit` with the item as it was and as it
// became, so it can be put back; marking it gone is such a change. An item or a saying is taken out only on his word
// (`remove`), erased for good: its rows overwritten (secure_delete) and the WAL emptied, an item's sayings and edits
// with it. The calendar holds none of this: the inventory is no event.
//
// An item may have a picture (`picture`), which its tile on the Inventory page shows: its file, kept in the module's
// pictures/ folder by its SHA-256 (pictures.ts), and where it came from: the web address it was downloaded from, or the
// message of his email and the image in it. It is given and taken away by an agent (pictureTools.ts), and erased with its
// item. Items once had 3D models (`model3d`, until 7 December 2026); that table is dropped.
//
// Things he owns may make a setup together (his desk: a laptop docked, a screen and speakers on the dock, a keyboard, a
// mouse), four more facts of each item, kept and corrected like the others: the setup it is in (a short free word,
// lower-case: "desk"), the item it plugs into there (`into`), the cable or link it plugs in by (`via`: "Thunderbolt 5",
// "Bluetooth") and where it stands on the desk (`at`, a place for each of it: a pair has two; ../wire.ts's Place). A
// setup is the items that name it; his words of a setup as a whole are sayings beside it (`said.setup`), and how big
// its surface is drawn, its view (a desk or a list) and its place in the Setups tab's order, a row of `setup_look`. setupRules.ts holds what its links may be, on every write. An agent files a setup from his words
// (setupTools.ts), and the Inventory page sets a thing's places when he drags it there (Arrange: ./http.ts), each a
// correction kept in `item_edit` with who made it.

import type { DatabaseSync } from "node:sqlite";
import { openModuleDatabase, overwriting, transaction, type ModuleDatabase } from "life-archive/sdk/server.ts";
import { inSetupOrder, isSomeoneElses, PLAIN_LOOK, SETUP_SIZE, SETUP_VIEWS, type PictureType, type Place, type SetupLook } from "../wire.ts";
import { moveGearOnce } from "./gearMove.ts";
import { linkProblem, placesOf, samePlaces } from "./setupRules.ts";

/** Its id: its folder's name under modules/, the first word of its tools and the grant its writes need (write:inventory). */
export const INVENTORY = "inventory";

/** Its schema: each migration one step, run once, in order; add one at the end, never change one. */
export const INVENTORY_SCHEMA: ModuleDatabase = {
  file: `${INVENTORY}.sqlite`,
  migrations: [
    `CREATE TABLE item (
      id INTEGER PRIMARY KEY,
      what TEXT NOT NULL CHECK (length(what) BETWEEN 1 AND 200),      -- what it is, in a few words: "rice cooker"
      brand TEXT CHECK (brand IS NULL OR length(brand) BETWEEN 1 AND 100),
      model TEXT CHECK (model IS NULL OR length(model) BETWEEN 1 AND 100),
      domain TEXT NOT NULL CHECK (length(domain) BETWEEN 1 AND 40 AND domain = lower(domain)),   -- a short free word: kitchen, car
      status TEXT NOT NULL CHECK (status IN ('owned', 'wanted', 'gone')),
      told_at INTEGER NOT NULL,                  -- when he first told it (his message's arrival), ms
      status_told_at INTEGER NOT NULL,           -- when he told its status as it is now, ms
      added_at INTEGER NOT NULL,                 -- when it was filed, ms, and by whom (the agent whose key filed it)
      added_by TEXT NOT NULL
    )`,
    // His words, verbatim: of an item (item_id), or with none a taste note.
    `CREATE TABLE said (
      id INTEGER PRIMARY KEY,
      item_id INTEGER REFERENCES item (id),
      words TEXT NOT NULL CHECK (length(words) BETWEEN 1 AND 4000),
      told_at INTEGER NOT NULL,
      added_at INTEGER NOT NULL,
      added_by TEXT NOT NULL
    )`,
    `CREATE INDEX said_item ON said (item_id)`,
    // Each correction of an item: it as it was and as it became (its facts alone, never his words), so it can be put back.
    `CREATE TABLE item_edit (
      id INTEGER PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES item (id),
      before_json TEXT NOT NULL,
      after_json TEXT NOT NULL,
      told_at INTEGER NOT NULL,
      edited_at INTEGER NOT NULL,
      edited_by TEXT NOT NULL,
      why TEXT
    )`,
    `CREATE INDEX item_edit_item ON item_edit (item_id)`,
    // An item's 3D model, the Inventory page's tile of it: a glTF binary kept in the module's models/ folder by its
    // SHA-256 (models.ts), where it came from (who made it, how, from what) and under what licence, set by whom and when.
    `CREATE TABLE model3d (
      item_id INTEGER PRIMARY KEY REFERENCES item (id),
      file TEXT NOT NULL CHECK (file GLOB '[0-9a-f]*.glb' AND length(file) = 68),
      bytes INTEGER NOT NULL CHECK (bytes > 0),
      source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 1000),
      licence TEXT NOT NULL CHECK (length(licence) BETWEEN 1 AND 200),
      set_at INTEGER NOT NULL,
      set_by TEXT NOT NULL
    )`,
    // The 3D models went on 7 December 2026 (the owner's word: pictures in their place).
    `DROP TABLE model3d`,
    // An item's picture, its tile's: the image as it came, kept in the module's pictures/ folder by its SHA-256 and its
    // type's extension (pictures.ts), and where it came from, a web address or an image of a message of his email (its
    // number in the mail service, the image's number in it and its name), set by whom and when.
    `CREATE TABLE picture (
      item_id INTEGER PRIMARY KEY REFERENCES item (id),
      file TEXT NOT NULL CHECK (file GLOB '[0-9a-f]*.*' AND length(file) BETWEEN 68 AND 69),
      type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif')),
      bytes INTEGER NOT NULL CHECK (bytes > 0),
      url TEXT CHECK (url IS NULL OR length(url) BETWEEN 1 AND 2000),
      mail_message INTEGER CHECK (mail_message IS NULL OR mail_message > 0),
      mail_image INTEGER CHECK (mail_image IS NULL OR mail_image > 0),
      mail_name TEXT CHECK (mail_name IS NULL OR length(mail_name) BETWEEN 1 AND 300),
      set_at INTEGER NOT NULL,
      set_by TEXT NOT NULL,
      CHECK ((url IS NULL) = (mail_message IS NOT NULL) AND (mail_message IS NULL) = (mail_image IS NULL) AND (mail_message IS NULL) = (mail_name IS NULL))
    )`,
    // A picture may also be a photo he sent an agent (7 December 2026), by its number in the attached photos module and
    // its file's name. One source each, as before: the table is made again with the wider check, its rows kept.
    `CREATE TABLE picture_next (
      item_id INTEGER PRIMARY KEY REFERENCES item (id),
      file TEXT NOT NULL CHECK (file GLOB '[0-9a-f]*.*' AND length(file) BETWEEN 68 AND 69),
      type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif')),
      bytes INTEGER NOT NULL CHECK (bytes > 0),
      url TEXT CHECK (url IS NULL OR length(url) BETWEEN 1 AND 2000),
      mail_message INTEGER CHECK (mail_message IS NULL OR mail_message > 0),
      mail_image INTEGER CHECK (mail_image IS NULL OR mail_image > 0),
      mail_name TEXT CHECK (mail_name IS NULL OR length(mail_name) BETWEEN 1 AND 300),
      attached_photo INTEGER CHECK (attached_photo IS NULL OR attached_photo > 0),
      attached_name TEXT CHECK (attached_name IS NULL OR length(attached_name) BETWEEN 1 AND 300),
      set_at INTEGER NOT NULL,
      set_by TEXT NOT NULL,
      CHECK ((url IS NOT NULL) + (mail_message IS NOT NULL) + (attached_photo IS NOT NULL) = 1),
      CHECK ((mail_message IS NULL) = (mail_image IS NULL) AND (mail_message IS NULL) = (mail_name IS NULL)),
      CHECK ((attached_photo IS NULL) = (attached_name IS NULL))
    );
    INSERT INTO picture_next (item_id, file, type, bytes, url, mail_message, mail_image, mail_name, set_at, set_by)
      SELECT item_id, file, type, bytes, url, mail_message, mail_image, mail_name, set_at, set_by FROM picture;
    DROP TABLE picture;
    ALTER TABLE picture_next RENAME TO picture`,
    // Setups (10 December 2026): the setup an item is in, the item it plugs into there, by what cable, and its places on
    // the desk (a JSON list, setupRules.ts's placesOf); his words of a setup as a whole; and every correction kept
    // before, given the four facts as none, so each one's facts have one shape.
    `ALTER TABLE item ADD COLUMN setup TEXT CHECK (setup IS NULL OR (length(setup) BETWEEN 1 AND 40 AND setup = lower(setup)));
    ALTER TABLE item ADD COLUMN plugs_into INTEGER REFERENCES item (id);
    ALTER TABLE item ADD COLUMN via TEXT CHECK (via IS NULL OR length(via) BETWEEN 1 AND 60);
    ALTER TABLE item ADD COLUMN at_json TEXT CHECK (at_json IS NULL OR (json_valid(at_json) AND json_type(at_json) = 'array'));
    CREATE INDEX item_setup ON item (setup);
    ALTER TABLE said ADD COLUMN setup TEXT CHECK (setup IS NULL OR (item_id IS NULL AND length(setup) BETWEEN 1 AND 40 AND setup = lower(setup)));
    UPDATE item_edit SET
      before_json = json_set(before_json, '$.setup', NULL, '$.into', NULL, '$.via', NULL, '$.at', NULL),
      after_json = json_set(after_json, '$.setup', NULL, '$.into', NULL, '$.via', NULL, '$.at', NULL)`,
    // The one person who owns an item (12 December 2026), none unless named; every correction kept before is given it as
    // none, so each one's facts have one shape.
    `ALTER TABLE item ADD COLUMN owner TEXT CHECK (owner IS NULL OR length(owner) BETWEEN 1 AND 100);
    UPDATE item_edit SET before_json = json_set(before_json, '$.owner', NULL), after_json = json_set(after_json, '$.owner', NULL)`,
    // How big a setup's surface is drawn (23 December 2026), as a share of the widest: a row for a setup drawn smaller
    // than the desk (his coffee counter), none for one drawn whole. Who set it and when, as for a picture.
    `CREATE TABLE setup_size (
      setup TEXT PRIMARY KEY CHECK (length(setup) BETWEEN 1 AND 40 AND setup = lower(setup)),
      size REAL NOT NULL CHECK (size >= 0.25 AND size < 1),
      set_at INTEGER NOT NULL,
      set_by TEXT NOT NULL
    )`,
    // How a setup is drawn (24 December 2026): its size, as before, its view (arranged as a desk, or a list of tiles,
    // the default) and its place in the Setups tab's order. A row for a setup drawn otherwise than plain (../wire.ts's
    // PLAIN_LOOK), none for one drawn plain. The sizes kept move over; every setup starts a list, as he asked.
    `CREATE TABLE setup_look (
      setup TEXT PRIMARY KEY CHECK (length(setup) BETWEEN 1 AND 40 AND setup = lower(setup)),
      size REAL NOT NULL DEFAULT 1 CHECK (size >= 0.25 AND size <= 1),
      view TEXT NOT NULL DEFAULT 'list' CHECK (view IN ('arranged', 'list')),
      position INTEGER CHECK (position IS NULL OR position >= 1),
      set_at INTEGER NOT NULL,
      set_by TEXT NOT NULL
    );
    INSERT INTO setup_look (setup, size, set_at, set_by) SELECT setup, size, set_at, set_by FROM setup_size;
    DROP TABLE setup_size`,
    // A thing's place among its setup's things (24 December 2026), from 1, as inventory_setup was given them: the order
    // a list draws them in (his coffee: the NitroPress, the grinder, then the machine). None for a thing filed into a
    // setup another way, which comes after, by number. How a setup is drawn, not a fact of the thing, so it is kept
    // beside its facts and outside its corrections, as setup_look is.
    `ALTER TABLE item ADD COLUMN setup_rank INTEGER CHECK (setup_rank IS NULL OR (setup IS NOT NULL AND setup_rank >= 1))`,
  ],
};

/**
 * Its database, inventory.sqlite in modules/inventory/ of the archive's folder, opened by the core's own runner over
 * INVENTORY_SCHEMA. It opens itself (`open`) only to move the database it had while it was called Gear first (gearMove.ts).
 * SUNSET(sunset-la-inventory-page): when the data has moved, `open` and `version` go and this is INVENTORY_SCHEMA again.
 */
export const INVENTORY_DATABASE: ModuleDatabase = {
  file: INVENTORY_SCHEMA.file,
  migrations: [],
  version: INVENTORY_SCHEMA.migrations.length,
  open: (file, folder) => {
    moveGearOnce(file, folder);
    return openModuleDatabase(file, INVENTORY_SCHEMA, { folder }).db;
  },
};

export const STATUSES = ["owned", "wanted", "gone"] as const;
export type Status = (typeof STATUSES)[number];

/** The most characters of what an item is, a brand or model, an owner's name, a domain, one saying, a setup's name and a cable's words (the bounds its migrations write). */
export const MOST = { what: 200, brand: 100, model: 100, owner: 100, domain: 40, words: 4000, setup: 40, via: 60 } as const;

/** What he said, verbatim, with when he told it. */
export interface Saying {
  id: number;
  words: string;
  toldAt: number;
  addedBy: string;
}

/** An item's facts, the part a correction changes: what it is, whose it is (`owner`, null for none named), and where it is in a setup (each null for none). */
export interface ItemFacts {
  what: string;
  brand: string | null;
  model: string | null;
  domain: string;
  status: Status;
  owner: string | null;
  setup: string | null;
  into: number | null;
  via: string | null;
  at: Place[] | null;
}

/** The facts an item has in no setup. */
export const NO_SETUP = { setup: null, into: null, via: null, at: null } as const satisfies Partial<ItemFacts>;

/** A row of setup_look, as read. */
interface LookRow {
  size: number;
  view: SetupLook["view"];
  position: number | null;
}

const lookOf = (row: LookRow): SetupLook => ({ size: row.size, view: row.view, order: row.position });

/** A thing of a setup, as the setup is set: the item, what it plugs into there and by what, and its places (each null for none). */
export interface SetupThing {
  item: number;
  into: number | null;
  via: string | null;
  at: Place[] | null;
}

/** A setup as kept: its name, the items in it, his words of it as a whole, and how it is drawn (../wire.ts's SetupLook). */
export interface Setup extends SetupLook {
  setup: string;
  items: Item[];
  said: Saying[];
}

/** What a setting changes of how a setup is drawn: each field given is set, a field left out kept; `order` null clears its place. */
export type LookChange = Partial<SetupLook>;

/** An item as it is kept, with what he said of it, in the order told. */
export interface Item extends ItemFacts {
  id: number;
  /** Its place among its setup's things, from 1, as inventory_setup set them; null for none (in no setup, or filed into one another way). */
  rank: number | null;
  toldAt: number;
  statusToldAt: number;
  addedAt: number;
  addedBy: string;
  said: Saying[];
}

/** An item to file: its facts and his words for it, if he gave any. */
export interface NewItem extends ItemFacts {
  words: string | null;
}

/** Who filed something, when, and when he told it. */
export interface Filing {
  by: string;
  now: number;
  toldAt: number;
}

/**
 * Where a picture came from: the web address it was downloaded from, an image of a message of his email, or a photo he
 * sent an agent (its number in the attached photos module and its file's name).
 */
export type PictureSource = { url: string } | { mail: number; image: number; name: string } | { attached: number; name: string };

/** An item's picture as kept: its file in the module's pictures/ folder (by its SHA-256), its type, size and source. */
export interface Picture {
  file: string;
  type: PictureType;
  bytes: number;
  source: PictureSource;
  setAt: number;
  setBy: string;
}

/** Where a picture came from, in words: its address, which message and image of his email, or which photo he sent. */
export const sourceWords = (source: PictureSource): string =>
  "url" in source
    ? source.url
    : "mail" in source
      ? `his email: message ${source.mail}, image ${source.image} (${source.name})`
      : `a photo he sent: attached photo ${source.attached} (${source.name})`;

/** A refusal of what was asked (a word too long, an item that is not there), said to the agent as it is. */
export class InventoryRefused extends Error {}

interface ItemRow {
  id: number;
  what: string;
  brand: string | null;
  model: string | null;
  domain: string;
  status: Status;
  told_at: number;
  status_told_at: number;
  added_at: number;
  added_by: string;
  owner: string | null;
  setup: string | null;
  plugs_into: number | null;
  via: string | null;
  at_json: string | null;
  setup_rank: number | null;
}

interface SaidRow {
  id: number;
  item_id: number | null;
  setup: string | null;
  words: string;
  told_at: number;
  added_by: string;
}

interface PictureRow {
  file: string;
  type: PictureType;
  bytes: number;
  url: string | null;
  mail_message: number | null;
  mail_image: number | null;
  mail_name: string | null;
  attached_photo: number | null;
  attached_name: string | null;
  set_at: number;
  set_by: string;
}

const PICTURE_COLUMNS = "file, type, bytes, url, mail_message, mail_image, mail_name, attached_photo, attached_name, set_at, set_by";

/** A picture row's source: the one of its three columns' groups that is set (the table's check holds there is one). */
const sourceOf = (row: PictureRow): PictureSource =>
  row.url !== null
    ? { url: row.url }
    : row.mail_message !== null
      ? { mail: row.mail_message, image: row.mail_image!, name: row.mail_name! }
      : { attached: row.attached_photo!, name: row.attached_name! };

const pictureOf = (row: PictureRow): Picture => ({
  file: row.file,
  type: row.type,
  bytes: row.bytes,
  source: sourceOf(row),
  setAt: row.set_at,
  setBy: row.set_by,
});

const ITEM_COLUMNS = "id, what, brand, model, domain, status, told_at, status_told_at, added_at, added_by, owner, setup, plugs_into, via, at_json, setup_rank";

const SAID_COLUMNS = "id, item_id, setup, words, told_at, added_by";

const placesJson = (at: Place[] | null): string | null => (at === null ? null : JSON.stringify(at));

/** Places as the store keeps them (setupRules.ts's placesOf: each in its bounds, to a thousandth, in one order), refusing any other; null is none. */
const placesHeld = (at: readonly Place[] | null): Place[] | null => (at === null ? null : placesOf(at, (why) => new InventoryRefused(why)));

const sayingOf = (row: SaidRow): Saying => ({ id: row.id, words: row.words, toldAt: row.told_at, addedBy: row.added_by });

export const factsOf = (item: ItemFacts): ItemFacts => ({
  what: item.what,
  brand: item.brand,
  model: item.model,
  domain: item.domain,
  status: item.status,
  owner: item.owner,
  setup: item.setup,
  into: item.into,
  via: item.via,
  at: item.at,
});

/** The facts a correction changes, in the order kept. */
export const FACTS = ["what", "brand", "model", "domain", "status", "owner", "setup", "into", "via", "at"] as const satisfies ReadonlyArray<keyof ItemFacts>;

/** The fields of `after` that differ from `before` (places by what they say, not by which list). */
export const changedFields = (before: ItemFacts, after: ItemFacts): Array<keyof ItemFacts> =>
  FACTS.filter((key) => (key === "at" ? !samePlaces(before.at, after.at) : before[key] !== after[key]));

/** The same thing by what it is, its brand and model, whatever their case and spaces. */
const sameKey = (facts: Pick<ItemFacts, "what" | "brand" | "model">): string =>
  [facts.what, facts.brand ?? "", facts.model ?? ""].map((part) => part.toLowerCase().replace(/\s+/g, " ").trim()).join("\u0000");

/** Whether `a` and `b` are the same thing by that rule: what it is, its brand and model, whatever their case and spaces. */
export const sameThing = (a: Pick<ItemFacts, "what" | "brand" | "model">, b: Pick<ItemFacts, "what" | "brand" | "model">): boolean => sameKey(a) === sameKey(b);

/** The inventory over the module's database `db`. */
export class Inventory {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** The items `where` (SQL over item's columns, bound to `params`) leaves, each with what he said of it, by domain then number. */
  private itemsWhere(where: string, params: Array<string | number>): Item[] {
    const rows = this.db.prepare(`SELECT ${ITEM_COLUMNS} FROM item ${where} ORDER BY domain, id`).all(...params) as unknown as ItemRow[];
    if (rows.length === 0) return [];
    const said = this.db
      .prepare(`SELECT ${SAID_COLUMNS} FROM said WHERE item_id IN (SELECT value FROM json_each(?)) ORDER BY told_at, id`)
      .all(JSON.stringify(rows.map((row) => row.id))) as unknown as SaidRow[];
    return rows.map((row) => ({
      id: row.id,
      what: row.what,
      brand: row.brand,
      model: row.model,
      domain: row.domain,
      status: row.status,
      owner: row.owner,
      setup: row.setup,
      into: row.plugs_into,
      via: row.via,
      at: row.at_json === null ? null : (JSON.parse(row.at_json) as Place[]),
      rank: row.setup_rank,
      toldAt: row.told_at,
      statusToldAt: row.status_told_at,
      addedAt: row.added_at,
      addedBy: row.added_by,
      said: said.filter((one) => one.item_id === row.id).map(sayingOf),
    }));
  }

  /** Item `id`, or null when there is none. */
  item(id: number): Item | null {
    return this.itemsWhere("WHERE id = ?", [id])[0] ?? null;
  }

  /** The items, by domain then in the order filed: of `domain` alone and in `status` alone when given. */
  items(filter: { domain?: string; status?: Status } = {}): Item[] {
    const parts: string[] = [];
    const params: string[] = [];
    if (filter.domain !== undefined) {
      parts.push("domain = ?");
      params.push(filter.domain);
    }
    if (filter.status !== undefined) {
      parts.push("status = ?");
      params.push(filter.status);
    }
    return this.itemsWhere(parts.length === 0 ? "" : `WHERE ${parts.join(" AND ")}`, params);
  }

  /** His taste notes (his sayings of no item and no setup), in the order told. */
  taste(): Saying[] {
    return (this.db.prepare(`SELECT ${SAID_COLUMNS} FROM said WHERE item_id IS NULL AND setup IS NULL ORDER BY told_at, id`).all() as unknown as SaidRow[]).map(sayingOf);
  }

  /** Each setup kept, by name: the items in it, by number, and his words of it, in the order told (a setup he spoke of whose items have all left it keeps his words). */
  setups(): Setup[] {
    const names = this.db.prepare("SELECT setup FROM item WHERE setup IS NOT NULL UNION SELECT setup FROM said WHERE setup IS NOT NULL ORDER BY setup").all() as Array<{ setup: string }>;
    return names.map(({ setup }) => ({ setup, items: this.setupItems(setup), said: this.setupSaid(setup), ...this.setupLook(setup) }));
  }

  /** How setup `setup` is drawn: PLAIN_LOOK but for what was set. */
  setupLook(setup: string): SetupLook {
    const row = this.db.prepare("SELECT size, view, position FROM setup_look WHERE setup = ?").get(setup) as LookRow | undefined;
    return row === undefined ? { ...PLAIN_LOOK } : lookOf(row);
  }

  /**
   * Every setup kept, by name, with how it is drawn; a setup with no item and no saying left is not kept, so its row is
   * not listed (it would come back if the name were reused).
   */
  setupLooks(): Array<{ setup: string } & SetupLook> {
    const rows = this.db
      .prepare("SELECT names.setup, look.size, look.view, look.position FROM (SELECT setup FROM item WHERE setup IS NOT NULL UNION SELECT setup FROM said WHERE setup IS NOT NULL) AS names LEFT JOIN setup_look AS look ON look.setup = names.setup ORDER BY names.setup")
      .all() as Array<{ setup: string } & { [K in keyof LookRow]: LookRow[K] | null }>;
    return rows.map((row) => ({ setup: row.setup, ...(row.view === null ? PLAIN_LOOK : lookOf(row as unknown as LookRow)) }));
  }

  /** Keeps what `change` sets of setup `setup`'s look, a look as plain as PLAIN_LOOK taking its row away. Refuses a size, view or order out of bounds. */
  private keepLook(setup: string, change: LookChange, filing: Filing): void {
    const look = { ...this.setupLook(setup), ...change };
    if (!Number.isFinite(look.size) || look.size < SETUP_SIZE.least || look.size > SETUP_SIZE.whole) {
      throw new InventoryRefused(`a setup's size is a share of the widest, from ${SETUP_SIZE.least} to ${SETUP_SIZE.whole} (whole, as a desk is drawn)`);
    }
    if (!SETUP_VIEWS.includes(look.view)) throw new InventoryRefused(`a setup's view is one of ${SETUP_VIEWS.join(" or ")}`);
    if (look.order !== null && !(Number.isInteger(look.order) && look.order >= 1)) throw new InventoryRefused("a setup's order is a whole number from 1, the first drawn, or null for none");
    if (look.size === PLAIN_LOOK.size && look.view === PLAIN_LOOK.view && look.order === PLAIN_LOOK.order) {
      this.db.prepare("DELETE FROM setup_look WHERE setup = ?").run(setup);
      return;
    }
    this.db
      .prepare("INSERT INTO setup_look (setup, size, view, position, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (setup) DO UPDATE SET size = excluded.size, view = excluded.view, position = excluded.position, set_at = excluded.set_at, set_by = excluded.set_by")
      .run(setup, look.size, look.view, look.order, filing.now, filing.by);
  }

  /** The items in setup `setup`, in its order: those given a place by it, then the rest, by number. */
  private setupItems(setup: string): Item[] {
    return this.itemsWhere("WHERE setup = ?", [setup]).sort(inSetupOrder);
  }

  /** His words of setup `setup` as a whole, in the order told. */
  private setupSaid(setup: string): Saying[] {
    return (this.db.prepare(`SELECT ${SAID_COLUMNS} FROM said WHERE setup = ? ORDER BY told_at, id`).all(setup) as unknown as SaidRow[]).map(sayingOf);
  }

  /** Each domain kept, with how many items it holds, the fullest first. */
  domains(): Array<{ domain: string; items: number }> {
    return this.db.prepare("SELECT domain, count(*) AS items FROM item GROUP BY domain ORDER BY items DESC, domain").all() as Array<{ domain: string; items: number }>;
  }

  /** An item not gone that is the same thing as `facts` (what it is, its brand and model, whatever their case), or null. */
  same(facts: Pick<ItemFacts, "what" | "brand" | "model">): Item | null {
    const key = sameKey(facts);
    const rows = this.db.prepare("SELECT id, what, brand, model FROM item WHERE status != 'gone'").all() as Array<{ id: number; what: string; brand: string | null; model: string | null }>;
    const found = rows.find((row) => sameKey(row) === key);
    return found ? this.item(found.id) : null;
  }

  /**
   * Files `items` and taste notes `taste`, all in one transaction: an item in a setup plugs into one kept before it, in
   * the same setup (setupRules.ts's linkProblem, refused with nothing filed). Answers the items and the notes as kept.
   */
  add(items: readonly NewItem[], taste: readonly string[], filing: Filing): { items: Item[]; taste: Saying[] } {
    const { itemIds, noteIds } = transaction(this.db, () => {
      const itemIds = items.map((one) => {
        this.holdHost(null, one.into);
        const { lastInsertRowid } = this.db
          .prepare("INSERT INTO item (what, brand, model, domain, status, told_at, status_told_at, added_at, added_by, owner, setup, plugs_into, via, at_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(one.what, one.brand, one.model, one.domain, one.status, filing.toldAt, filing.toldAt, filing.now, filing.by, one.owner, one.setup, one.into, one.via, placesJson(placesHeld(one.at)));
        const id = Number(lastInsertRowid);
        if (one.words !== null) this.say({ item: id }, one.words, filing);
        return id;
      });
      const noteIds = taste.map((words) => this.say(null, words, filing));
      this.holdLinks();
      return { itemIds, noteIds };
    });
    return { items: itemIds.map((id) => this.item(id)!), taste: noteIds.map((id) => this.saying(id)!) };
  }

  /** Keeps his `words`, of an item, of a setup as a whole, or (`null`) a taste note. Answers the saying's number. */
  private say(of: { item: number } | { setup: string } | null, words: string, filing: Filing): number {
    const item = of !== null && "item" in of ? of.item : null;
    const setup = of !== null && "setup" in of ? of.setup : null;
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO said (item_id, setup, words, told_at, added_at, added_by) VALUES (?, ?, ?, ?, ?, ?)")
      .run(item, setup, words, filing.toldAt, filing.now, filing.by);
    return Number(lastInsertRowid);
  }

  /** Saying `id` (an item's, a setup's or a taste note), with its item's number and its setup's name (both null for a taste note); null when there is none. */
  saying(id: number): (Saying & { item: number | null; setup: string | null }) | null {
    const row = this.db.prepare(`SELECT ${SAID_COLUMNS} FROM said WHERE id = ?`).get(id) as SaidRow | undefined;
    return row ? { ...sayingOf(row), item: row.item_id, setup: row.setup } : null;
  }

  /**
   * Writes item `before` as `facts`, keeping the change in item_edit with it as it was (inside the caller's
   * transaction), its status's time told moved when its status changes. Answers the edit's number.
   */
  private correct(before: Item, facts: ItemFacts, filing: Filing & { why: string | null }): number {
    this.holdHost(before.id, facts.into);
    // A thing that changes setup loses its place in the order (SQLite reads `setup` in SET as the row was).
    this.db
      .prepare(
        "UPDATE item SET what = ?, brand = ?, model = ?, domain = ?, status = ?, status_told_at = CASE WHEN status = ? THEN status_told_at ELSE ? END, owner = ?, setup_rank = CASE WHEN setup IS ? THEN setup_rank ELSE NULL END, setup = ?, plugs_into = ?, via = ?, at_json = ? WHERE id = ?",
      )
      .run(facts.what, facts.brand, facts.model, facts.domain, facts.status, facts.status, filing.toldAt, facts.owner, facts.setup, facts.setup, facts.into, facts.via, placesJson(facts.at), before.id);
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO item_edit (item_id, before_json, after_json, told_at, edited_at, edited_by, why) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(before.id, JSON.stringify(factsOf(before)), JSON.stringify(factsOf(facts)), filing.toldAt, filing.now, filing.by, filing.why);
    return Number(lastInsertRowid);
  }

  /** Refuses item `id` plugging into `into` when no item is kept under that number (before the database's own key would). */
  private holdHost(id: number | null, into: number | null): void {
    if (into !== null && this.db.prepare("SELECT 1 FROM item WHERE id = ?").get(into) === undefined) {
      throw new InventoryRefused(`${id === null ? "a new item" : `item ${id}`} plugs into item ${into}, which is not kept`);
    }
  }

  /** Refuses, inside a write's transaction (so nothing of it is kept), a write that left a setup's links broken. */
  private holdLinks(): void {
    const rows = this.db.prepare("SELECT id, setup, plugs_into, via, at_json FROM item").all() as Array<Pick<ItemRow, "id" | "setup" | "plugs_into" | "via" | "at_json">>;
    const problem = linkProblem(rows.map((row) => ({ id: row.id, setup: row.setup, into: row.plugs_into, via: row.via, at: row.at_json === null ? null : (JSON.parse(row.at_json) as Place[]) })));
    if (problem !== null) throw new InventoryRefused(problem);
  }

  /**
   * Corrects item `id` to `facts` and adds his further `words` of it, in one transaction: a change of its facts kept in
   * item_edit with it as it was, its status's time told moved when its status changes. Answers it as it was and is, the
   * fields changed and the edit's number (null when its facts are as they were); null when there is no such item.
   */
  update(id: number, given: ItemFacts, words: string | null, filing: Filing & { why: string | null }): { before: Item; after: Item; changed: Array<keyof ItemFacts>; edit: number | null } | null {
    const before = this.item(id);
    if (before === null) return null;
    const facts = { ...given, at: placesHeld(given.at) };
    const changed = changedFields(before, facts);
    const edit = transaction(this.db, () => {
      if (words !== null) this.say({ item: id }, words, filing);
      if (changed.length === 0) return null;
      const edit = this.correct(before, facts, filing);
      this.holdLinks();
      return edit;
    });
    return { before, after: this.item(id)!, changed, edit };
  }

  /**
   * Sets setup `setup` to be `things`, all at once, in one transaction: each listed item in it, plugged into what it
   * names by the cable it names and standing where its places say; every item it held that is not listed leaves it, its
   * cable and places with it, and the listed ones take the setup's order as listed. His `words` of the setup as a whole
   * are kept beside it. Each item whose facts change is kept as a correction. Refuses, keeping nothing, an item that is
   * not kept or is listed twice, and links that would not hold (setupRules.ts). Answers each item changed as it was and
   * is, with its edit's number, his saying's, whether its look changed and whether its order did.
   */
  setSetup(
    setup: string,
    things: readonly SetupThing[],
    words: string | null,
    filing: Filing & { why: string | null },
    look: LookChange = {},
  ): { changes: Array<{ before: Item; after: Item; changed: Array<keyof ItemFacts>; edit: number }>; said: number | null; look: { before: SetupLook; after: SetupLook } | null; reordered: boolean } {
    const listed = new Set<number>();
    for (const thing of things) {
      if (listed.has(thing.item)) throw new InventoryRefused(`item ${thing.item} is listed twice: give each thing once, with all its places`);
      listed.add(thing.item);
    }
    const wanted = new Map<number, { before: Item; facts: ItemFacts }>();
    for (const thing of things) {
      const before = this.item(thing.item);
      if (before === null) throw new InventoryRefused(`there is no inventory item ${thing.item}: file it with inventory_add first`);
      wanted.set(before.id, { before, facts: { ...factsOf(before), setup, into: thing.into, via: thing.via, at: placesHeld(thing.at) } });
    }
    for (const before of this.setupItems(setup)) {
      if (!listed.has(before.id)) wanted.set(before.id, { before, facts: { ...factsOf(before), ...NO_SETUP } });
    }
    const lookBefore = this.setupLook(setup);
    const orderBefore = this.setupItems(setup).map((item) => item.id);
    const { edits, said } = transaction(this.db, () => {
      const edits = [...wanted.values()].flatMap(({ before, facts }) => {
        const changed = changedFields(before, facts);
        return changed.length === 0 ? [] : [{ before, changed, edit: this.correct(before, facts, filing) }];
      });
      const rank = this.db.prepare("UPDATE item SET setup_rank = ? WHERE id = ?");
      things.forEach((thing, i) => rank.run(i + 1, thing.item));
      const said = words === null ? null : this.say({ setup }, words, filing);
      if (Object.keys(look).length > 0) this.keepLook(setup, look, filing);
      this.holdLinks();
      return { edits, said };
    });
    const lookAfter = this.setupLook(setup);
    const same = lookAfter.size === lookBefore.size && lookAfter.view === lookBefore.view && lookAfter.order === lookBefore.order;
    const reordered = this.setupItems(setup).map((item) => item.id).join() !== orderBefore.join();
    return { changes: edits.map((one) => ({ ...one, after: this.item(one.before.id)! })), said, look: same ? null : { before: lookBefore, after: lookAfter }, reordered };
  }

  /**
   * Sets item `id`'s places on its setup's desk to `at` (null for none: Arrange's undo of a thing's first place), a
   * correction kept like any other (the Inventory page's Arrange). Refuses an item in no setup. Answers it as it was and is, and the edit's number (null when its places are as they
   * were); null when there is no such item.
   */
  place(id: number, at: readonly Place[] | null, filing: Filing): { before: Item; after: Item; edit: number | null } | null {
    const before = this.item(id);
    if (before === null) return null;
    if (before.setup === null) throw new InventoryRefused(`item ${id} is in no setup, so it has no desk to stand on`);
    const facts = { ...factsOf(before), at: placesHeld(at) };
    const edit = changedFields(before, facts).length === 0 ? null : transaction(this.db, () => this.correct(before, facts, { ...filing, why: null }));
    return { before, after: this.item(id)!, edit };
  }

  /** Item `id`'s corrections, in order: each as it was and became, when, by whom. */
  edits(id: number): Array<{ edit: number; before: ItemFacts; after: ItemFacts; toldAt: number; by: string }> {
    const rows = this.db.prepare("SELECT id, before_json, after_json, told_at, edited_by FROM item_edit WHERE item_id = ? ORDER BY id").all(id) as Array<{ id: number; before_json: string; after_json: string; told_at: number; edited_by: string }>;
    return rows.map((row) => ({ edit: row.id, before: JSON.parse(row.before_json) as ItemFacts, after: JSON.parse(row.after_json) as ItemFacts, toldAt: row.told_at, by: row.edited_by }));
  }

  /**
   * Erases for good, on his word: item `item`, its sayings and corrections with it, or saying `said` alone (an item's,
   * a setup's or a taste note), their bytes overwritten and the WAL emptied. What plugged into an erased item plugs into
   * nothing now, by no cable: a correction of each, kept as `filing`'s. Answers what was erased, by number, and the
   * items that plugged into it; null when there is nothing under the number.
   */
  remove(target: { item: number } | { said: number }, filing: Filing): { item: number; unplugged: number[] } | { said: number; of: number | null } | null {
    if ("item" in target) {
      if (this.item(target.item) === null) return null;
      const plugged = this.itemsWhere("WHERE plugs_into = ?", [target.item]);
      overwriting(this.db, () =>
        transaction(this.db, () => {
          for (const before of plugged) this.correct(before, { ...factsOf(before), into: null, via: null }, { ...filing, why: `item ${target.item}, which it plugged into, was erased` });
          this.db.prepare("DELETE FROM said WHERE item_id = ?").run(target.item);
          this.db.prepare("DELETE FROM item_edit WHERE item_id = ?").run(target.item);
          this.db.prepare("DELETE FROM picture WHERE item_id = ?").run(target.item);
          this.db.prepare("DELETE FROM item WHERE id = ?").run(target.item);
        }),
      );
      return { item: target.item, unplugged: plugged.map((one) => one.id) };
    }
    const found = this.saying(target.said);
    if (found === null) return null;
    overwriting(this.db, () => transaction(this.db, () => this.db.prepare("DELETE FROM said WHERE id = ?").run(target.said)));
    return { said: target.said, of: found.item };
  }

  /** Item `id`'s picture, or null when it has none. */
  picture(id: number): Picture | null {
    const row = this.db.prepare(`SELECT ${PICTURE_COLUMNS} FROM picture WHERE item_id = ?`).get(id) as PictureRow | undefined;
    return row === undefined ? null : pictureOf(row);
  }

  /** Every item's picture, by item number. */
  pictures(): Map<number, Picture> {
    const rows = this.db.prepare(`SELECT item_id, ${PICTURE_COLUMNS} FROM picture ORDER BY item_id`).all() as unknown as Array<PictureRow & { item_id: number }>;
    return new Map(rows.map((row) => [row.item_id, pictureOf(row)]));
  }

  /** Gives item `id` the picture `picture`, in place of any it had. Answers the one it had, or null. */
  setPicture(id: number, picture: Picture): Picture | null {
    if (this.item(id) === null) throw new InventoryRefused(`there is no inventory item ${id}`);
    const before = this.picture(id);
    const { source } = picture;
    const mail = "mail" in source ? source : null, attached = "attached" in source ? source : null;
    this.db
      .prepare(`INSERT INTO picture (item_id, ${PICTURE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (item_id) DO UPDATE SET file = excluded.file, type = excluded.type, bytes = excluded.bytes, url = excluded.url, mail_message = excluded.mail_message,
          mail_image = excluded.mail_image, mail_name = excluded.mail_name, attached_photo = excluded.attached_photo, attached_name = excluded.attached_name, set_at = excluded.set_at, set_by = excluded.set_by`)
      .run(
        id, picture.file, picture.type, picture.bytes, "url" in source ? source.url : null, mail?.mail ?? null, mail?.image ?? null, mail?.name ?? null,
        attached?.attached ?? null, attached?.name ?? null, picture.setAt, picture.setBy,
      );
    return before;
  }

  /** Takes item `id`'s picture away. Answers the one it had, or null. */
  clearPicture(id: number): Picture | null {
    const before = this.picture(id);
    this.db.prepare("DELETE FROM picture WHERE item_id = ?").run(id);
    return before;
  }

  /** Whether any item's picture is the file `file`. */
  pictureInUse(file: string): boolean {
    return this.db.prepare("SELECT 1 FROM picture WHERE file = ? LIMIT 1").get(file) !== undefined;
  }

  /** How many items of his there are of each status, how many are someone else's, how many taste notes, and how many setups. */
  count(): { owned: number; wanted: number; gone: number; others: number; taste: number; setups: number } {
    const items = this.db.prepare("SELECT status, owner FROM item").all() as Array<{ status: Status; owner: string | null }>;
    const of = (status: Status) => items.filter((item) => item.status === status && !isSomeoneElses(item)).length;
    const { taste } = this.db.prepare("SELECT count(*) AS taste FROM said WHERE item_id IS NULL AND setup IS NULL").get() as { taste: number };
    const { setups } = this.db.prepare("SELECT count(*) AS setups FROM (SELECT setup FROM item WHERE setup IS NOT NULL UNION SELECT setup FROM said WHERE setup IS NOT NULL)").get() as { setups: number };
    return { owned: of("owned"), wanted: of("wanted"), gone: of("gone"), others: items.filter(isSomeoneElses).length, taste, setups };
  }
}
