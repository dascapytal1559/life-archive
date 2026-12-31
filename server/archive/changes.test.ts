// The change log's engine (changes.ts) on a made-up garden of its own, with no module: its beds, the plants in them
// and who planted each, the labels on a bed, a sensor's reading the log only sees updated, and suggestions it lets go
// by. A made-up describer says its changes, and each of the door's hooks is tried; every log a module keeps (friend
// map's people, the inspirations', the exercise module's corrections) is tested with its owner.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { madeUpName } from "../fixtures/madeUpNames.ts";
import { type ChangeDescriber, Changes, KEEP_DAYS, type LoggedChange, UndoConflictError } from "./changes.ts";
import { CHANGE_LOG_TABLES, type TableSpec } from "./changeTables.ts";
import { transaction, type Db } from "./db.ts";

/** The garden's logged tables: what the captain decides of it. */
const GARDEN_TABLES: Record<string, TableSpec> = {
  bed: { key: ["id"], columns: ["name", "soil", "edited_at"], loose: ["edited_at"] },
  plant: { key: ["id"], columns: ["bed_id", "gardener_id", "name", "heirloom"], loose: [] },
  bed_label: { key: ["bed_id", "label"], columns: ["added_at"], loose: ["added_at"] },
  // Made by the sensor, never by an edit: only a correction to its reading is logged.
  sensor: { key: ["id"], columns: ["reading"], loose: [], updateOnly: true },
  // Worked out again by the garden's rules, never the reason for a changeset.
  suggestion: { key: ["id"], columns: ["text"], loose: [], lenient: true },
};

let db: Db;

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE gardener (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE bed (id INTEGER PRIMARY KEY, name TEXT NOT NULL, soil TEXT NOT NULL DEFAULT 'loam', edited_at INTEGER);
    CREATE TABLE plant (id INTEGER PRIMARY KEY, bed_id INTEGER NOT NULL REFERENCES bed(id), gardener_id INTEGER NOT NULL REFERENCES gardener(id),
      name TEXT NOT NULL, heirloom INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE bed_label (bed_id INTEGER NOT NULL REFERENCES bed(id) ON DELETE CASCADE, label TEXT NOT NULL, added_at INTEGER, PRIMARY KEY (bed_id, label));
    CREATE TABLE sensor (id INTEGER PRIMARY KEY, reading TEXT NOT NULL);
    CREATE TABLE suggestion (id INTEGER PRIMARY KEY, text TEXT NOT NULL);
    ${CHANGE_LOG_TABLES}
  `);
});

afterEach(() => db.close());

/** A change log over the garden, its tables GARDEN_TABLES unless said. */
const gardenLog = (options: { describe?: ChangeDescriber; tables?: Record<string, TableSpec>; afterChange?: (tables: string[]) => void } = {}) =>
  new Changes(db, { tables: GARDEN_TABLES, ...options });

/** A row made outside any changeset, as an import or the rules make one; its id. */
const insert = (sql: string, ...values: (string | number | null)[]) => Number(db.prepare(sql).run(...values).lastInsertRowid);
const bed = (name: string) => insert("INSERT INTO bed (name) VALUES (?)", name);
const gardener = (name: string) => insert("INSERT INTO gardener (name) VALUES (?)", name);
const plant = (bedId: number, gardenerId: number, name: string, heirloom = 0) =>
  insert("INSERT INTO plant (bed_id, gardener_id, name, heirloom) VALUES (?, ?, ?, ?)", bedId, gardenerId, name, heirloom);
const run = (sql: string, ...values: (string | number | null)[]) => () => void db.prepare(sql).run(...values);
const bedName = (id: number) => (db.prepare("SELECT name FROM bed WHERE id = ?").get(id) as { name: string } | undefined)?.name;
const keyOf = (change: LoggedChange) => (JSON.parse(change.key) as number[])[0]!;
const CLI = { surface: "cli" } as const;

/** The garden's words: who planted what, the beds made and renamed, and who or what a refused undo is about. */
const words: ChangeDescriber = {
  people: (changes) => {
    const touched = new Map<number, { what: string; before: string; after: string }[]>();
    for (const c of changes.filter((c) => c.tbl === "plant")) {
      const gardenerId = Number((c.after ?? c.before)!.gardener_id);
      touched.set(gardenerId, [...(touched.get(gardenerId) ?? []), { what: "plant", before: String(c.before?.name ?? ""), after: String(c.after?.name ?? "") }]);
    }
    return [...touched].map(([id, lines]) => ({ id, name: (db.prepare("SELECT name FROM gardener WHERE id = ?").get(id) as { name: string }).name, changes: lines }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  lines: (changes) =>
    changes.filter((c) => c.tbl === "bed").map((c) =>
      c.before === null ? `made the bed "${c.after!.name}"` : c.after === null ? `took away the bed "${c.before.name}"`
        : c.before.name !== c.after.name ? `renamed the bed "${c.before.name}" to "${c.after.name}"` : `changed the bed "${c.after.name}"`),
  conflictOf: (change, row, { now, changedSince }) => {
    switch (change.tbl) {
      case "bed":
        return { personId: null, name: `the bed "${row.name}"`, what: now ? changedSince.join(", ") || "changed" : "taken away" };
      case "plant": {
        const id = Number(row.gardener_id);
        return { personId: id, name: (db.prepare("SELECT name FROM gardener WHERE id = ?").get(id) as { name: string }).name, what: "plants" };
      }
      default:
        return null;
    }
  },
};

describe("recording", () => {
  it("keeps an edit as a changeset of the rows it changed, in its describer's words, and none for an edit that changed nothing", () => {
    const changes = gardenLog({ describe: words });
    const herbs = bed("herbs");
    const ada = gardener("Ada Sample");
    const done = changes.record({ surface: "app", action: "plant", description: "  as  the captain\n said " }, () => {
      db.prepare("UPDATE bed SET name = 'herbs and greens' WHERE id = ?").run(herbs);
      plant(herbs, ada, "basil");
    });
    expect(done.changeset).toBe(1);
    expect(changes.show(1)).toEqual({
      id: 1, at: expect.any(Number), surface: "app", action: "plant", description: "as the captain said", backup: null, undoes: null, undoneBy: null,
      people: [{ id: ada, name: "Ada Sample", changes: [{ what: "plant", before: "", after: "basil" }] }], peopleCount: 1,
      other: [`renamed the bed "herbs" to "herbs and greens"`],
    });

    expect(changes.record({ ...CLI, action: "nothing" }, run("UPDATE bed SET name = name"))).toEqual({ value: undefined, changeset: null });
    expect(changes.list().map((c) => c.id)).toEqual([1]);
    expect(() => changes.record({ ...CLI, action: "  " }, () => 0)).toThrow("a change needs an action");
    expect(() => changes.record({ ...CLI, action: "x", description: 7 }, () => 0)).toThrow("a description is text");
  });

  it("touches nobody and says nothing of its own without a describer", () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    changes.record({ ...CLI, action: "rename" }, run("UPDATE bed SET name = 'mint' WHERE id = ?", herbs));
    expect(changes.show(1)).toMatchObject({ people: [], peopleCount: 0, other: [] });
  });

  it("keeps several writes to a row as one, its first before and last after, and drops a row that ends as it began", () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    const ada = gardener("Ada Sample");
    changes.record({ ...CLI, action: "busy" }, () => {
      db.prepare("UPDATE bed SET name = 'mint' WHERE id = ?").run(herbs);
      db.prepare("UPDATE bed SET name = 'thyme', soil = 'sand' WHERE id = ?").run(herbs);
      const gone = plant(herbs, ada, "weed");
      db.prepare("DELETE FROM plant WHERE id = ?").run(gone);
    });
    expect(db.prepare("SELECT tbl, row_key, before_json, after_json FROM change_row").all().map((row) => ({ ...row }))).toEqual([{
      tbl: "bed", row_key: `[${herbs}]`,
      before_json: JSON.stringify({ id: herbs, name: "herbs", soil: "loam", edited_at: null }),
      after_json: JSON.stringify({ id: herbs, name: "thyme", soil: "sand", edited_at: null }),
    }]);
    // A name changed and changed back is no changeset at all.
    expect(changes.record({ ...CLI, action: "and back" }, () => {
      db.prepare("UPDATE bed SET name = 'basil' WHERE id = ?").run(herbs);
      db.prepare("UPDATE bed SET name = 'thyme' WHERE id = ?").run(herbs);
    }).changeset).toBeNull();
  });

  it("joins the changeset being recorded, and adds to the newest with `into` from the same surface, never an undo or one undone", () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    const inner = changes.record({ ...CLI, action: "outer" }, () => {
      db.prepare("UPDATE bed SET name = 'mint' WHERE id = ?").run(herbs);
      return changes.record({ ...CLI, action: "inner" }, run("UPDATE bed SET soil = 'clay' WHERE id = ?", herbs));
    });
    expect(inner).toEqual({ value: { value: undefined, changeset: 1 }, changeset: 1 });

    const second = changes.record({ ...CLI, action: "second", description: "first words" }, run("UPDATE bed SET name = 'sage' WHERE id = ?", herbs));
    expect(changes.record({ ...CLI, action: "more", into: second.changeset! }, run("UPDATE bed SET soil = 'sand' WHERE id = ?", herbs)).changeset).toBe(2);
    expect(changes.show(2)).toMatchObject({ action: "second; more", description: "first words" });
    expect(() => changes.record({ ...CLI, action: "late", into: 1 }, () => 0)).toThrow("only the newest changeset can take more, and that is #2, not #1");
    expect(() => changes.record({ surface: "app", action: "elsewhere", into: 2 }, () => 0)).toThrow("#2 can't take more: it was made in the cli");
    changes.undo(2, CLI);
    expect(() => changes.record({ ...CLI, action: "onto an undo", into: 3 }, () => 0)).toThrow("#3 can't take more: it is an undo");
    expect(() => changes.record({ ...CLI, action: "unknown", into: 9 }, () => 0)).toThrow(`no changeset #9 (they are kept for ${KEEP_DAYS} days)`);
  });

  it("logs only updates of an update-only table, and lets a lenient one's rows ride along without making a changeset", () => {
    const changes = gardenLog();
    expect(changes.record({ ...CLI, action: "new sensor" }, () => insert("INSERT INTO sensor (reading) VALUES ('dry')")).changeset).toBeNull();
    expect(changes.record({ ...CLI, action: "suggest" }, () => insert("INSERT INTO suggestion (text) VALUES ('water the mint')")).changeset).toBeNull();
    const corrected = changes.record({ ...CLI, action: "correct" }, run("UPDATE sensor SET reading = 'wet' WHERE id = 1"));
    expect(changes.tablesOf(corrected.changeset!)).toEqual(["sensor"]);
  });

  it("makes no changeset of a loose column alone", () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    expect(changes.record({ ...CLI, action: "touch" }, run("UPDATE bed SET edited_at = 5 WHERE id = ?", herbs)).changeset).toBeNull();
  });

  it("tells afterChange the tables a changeset meaningfully changed, once it has committed, an undo's too", () => {
    const heard: string[][] = [];
    const changes = gardenLog({ afterChange: (tables) => heard.push(tables) });
    const herbs = bed("herbs");
    changes.record({ ...CLI, action: "rename" }, () => {
      db.prepare("UPDATE bed SET name = 'mint' WHERE id = ?").run(herbs);
      insert("INSERT INTO suggestion (text) VALUES ('water the mint')");
      expect(heard).toEqual([]);
    });
    changes.record({ ...CLI, action: "nothing" }, run("UPDATE bed SET name = name"));
    changes.undo(1, CLI);
    expect(heard).toEqual([["bed"], ["bed"]]);
  });
});

describe("listing and showing", () => {
  it("lists the newest first with a dozen people each, shows one whole, names its tables, and says whether it stands", () => {
    const changes = gardenLog({ describe: words });
    const herbs = bed("herbs");
    const gardeners = Array.from({ length: 13 }, (_, n) => gardener(madeUpName(n)));
    changes.record({ ...CLI, action: "everyone plants" }, () => gardeners.forEach((id) => plant(herbs, id, "basil")));
    changes.record({ ...CLI, action: "label" }, () => insert("INSERT INTO bed_label (bed_id, label) VALUES (?, 'sunny')", herbs));

    expect(changes.list().map((c) => [c.id, c.action])).toEqual([[2, "label"], [1, "everyone plants"]]);
    expect(changes.list({ limit: 1 }).map((c) => c.id)).toEqual([2]);
    expect(changes.list({ tables: ["plant"] }).map((c) => c.id)).toEqual([1]);
    const listed = changes.list({ tables: ["plant"] })[0]!;
    expect([listed.people.length, listed.peopleCount]).toEqual([12, 13]);
    expect(changes.show(1).people).toHaveLength(13);
    expect(changes.tablesOf(1)).toEqual(["plant"]);
    expect(() => changes.list({ limit: 0 })).toThrow("limit is a whole number from 1");
    expect(() => changes.show(Number.NaN)).toThrow("give a changeset number");
    expect(() => changes.tablesOf(7)).toThrow(`no changeset #7 (they are kept for ${KEEP_DAYS} days)`);

    expect(changes.standing(2)).toEqual({ undoneBy: null });
    expect(changes.standing(99)).toBeNull();
  });

  it("shows a changeset kept before its summary had people as touching nobody", () => {
    const changes = gardenLog();
    insert("INSERT INTO changeset (at, surface, action, summary_json) VALUES (?, 'cli', 'old', '{}')", Date.now());
    expect(changes.show(1)).toMatchObject({ people: [], peopleCount: 0, other: [] });
  });

  it(`deletes changesets older than ${KEEP_DAYS} days`, () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    const old = changes.record({ ...CLI, action: "old" }, run("UPDATE bed SET name = 'mint' WHERE id = ?", herbs)).changeset!;
    const recent = changes.record({ ...CLI, action: "recent" }, run("UPDATE bed SET name = 'sage' WHERE id = ?", herbs)).changeset!;
    db.prepare("UPDATE changeset SET at = ? WHERE id = ?").run(Date.now() - (KEEP_DAYS + 1) * 24 * 60 * 60 * 1000, old);
    expect(changes.prune()).toBe(1);
    expect(changes.list().map((c) => c.id)).toEqual([recent]);
    expect(() => changes.show(old)).toThrow(`no changeset #${old} (they are kept for ${KEEP_DAYS} days)`);
    expect(db.prepare("SELECT count(*) AS n FROM change_row WHERE changeset_id = ?").get(old)).toEqual({ n: 0 });
  });

  // A bug (31 December 2026): this runs as the database opens, and failing there took the module out of every command.
  it("leaves the old ones for the next open while another write holds the database", () => {
    const folder = mkdtempSync(join(tmpdir(), "life-archive-changes-"));
    const file = join(folder, "garden.sqlite");
    db.exec(`VACUUM INTO '${file}'`);
    const importing = new DatabaseSync(file);
    const opened = new DatabaseSync(file, { timeout: 0 });
    try {
      importing.exec("PRAGMA journal_mode = WAL");
      importing.prepare("INSERT INTO changeset (at, surface, action, summary_json) VALUES (?, 'cli', 'old', '{}')").run(Date.now() - (KEEP_DAYS + 1) * 24 * 60 * 60 * 1000);
      const changes = new Changes(opened, { tables: GARDEN_TABLES });
      importing.exec("BEGIN IMMEDIATE");
      expect(changes.prune()).toBe(0);
      importing.exec("ROLLBACK");
      expect(changes.prune()).toBe(1);
    } finally {
      opened.close();
      importing.close();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("undoing", () => {
  it("puts back exactly what it changed as a changeset of its own, which can be undone in turn", () => {
    const changes = gardenLog({ describe: words });
    const herbs = bed("herbs");
    const ada = gardener("Ada Sample");
    const weed = plant(herbs, ada, "weed");
    changes.record({ ...CLI, action: "tidy" }, () => {
      db.prepare("UPDATE bed SET name = 'mint' WHERE id = ?").run(herbs);
      plant(herbs, ada, "basil");
      db.prepare("DELETE FROM plant WHERE id = ?").run(weed);
    });
    const undone = changes.undo(1, { ...CLI, description: "put it back" });
    expect(undone.changeset).toBe(2);
    expect(undone.value).toMatchObject({ id: 2, action: "undo #1", description: "put it back", undoes: 1, other: [`renamed the bed "mint" to "herbs"`] });
    expect(undone.value.people).toEqual([{ id: ada, name: "Ada Sample", changes: [{ what: "plant", before: "basil", after: "" }, { what: "plant", before: "", after: "weed" }] }]);
    expect(bedName(herbs)).toBe("herbs");
    expect(db.prepare("SELECT name FROM plant ORDER BY id").all().map((row) => row.name)).toEqual(["weed"]);
    expect([changes.show(1).undoneBy, changes.standing(1)]).toEqual([2, { undoneBy: 2 }]);
    expect(() => changes.undo(1, CLI)).toThrow("#1 was undone by #2; undo #2 to do it again");

    // The undo undone: the edit stands again.
    changes.undo(2, CLI);
    expect(bedName(herbs)).toBe("mint");
    expect(db.prepare("SELECT name FROM plant ORDER BY id").all().map((row) => row.name)).toEqual(["basil"]);
    expect([changes.standing(1), changes.standing(2)]).toEqual([{ undoneBy: null }, { undoneBy: 3 }]);
  });

  it("refuses when what it set has been changed since, in its describer's words, or by table without one; and changes nothing", () => {
    const herbs = bed("herbs");
    const ada = gardener("Ada Sample");
    const changes = gardenLog({ describe: words });
    changes.record({ ...CLI, action: "tidy" }, () => {
      db.prepare("UPDATE bed SET name = 'mint', soil = 'sand' WHERE id = ?").run(herbs);
      plant(herbs, ada, "basil");
    });
    db.prepare("UPDATE bed SET soil = 'clay' WHERE id = ?").run(herbs);
    db.prepare("UPDATE plant SET name = 'thai basil'").run();

    const refusal = (() => {
      try {
        changes.undo(1, CLI);
      } catch (error) {
        return error as UndoConflictError;
      }
    })()!;
    expect(refusal).toBeInstanceOf(UndoConflictError);
    expect(refusal.message).toBe(`can't undo #1: changed again since: the bed "mint" (soil); Ada Sample [person ${ada}] (plants)`);
    expect(refusal.conflicts).toEqual([{ personId: null, name: `the bed "mint"`, what: "soil" }, { personId: ada, name: "Ada Sample", what: "plants" }]);
    expect(() => gardenLog().undo(1, CLI)).toThrow("can't undo #1: changed again since: bed (changed); plant (changed)");
    expect(bedName(herbs)).toBe("mint");
    expect(changes.list().map((c) => c.id)).toEqual([1]);
  });

  it("checks and puts back only the columns it changed, and a loose one only when nothing has changed it since", () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    const mint = bed("mint");
    changes.record({ ...CLI, action: "rename" }, () => {
      db.prepare("UPDATE bed SET name = 'basil', edited_at = 10 WHERE id = ?").run(herbs);
      db.prepare("UPDATE bed SET name = 'sage', edited_at = 10 WHERE id = ?").run(mint);
    });
    // Its soil and when it was edited changed since, on one bed: neither refuses the undo.
    db.prepare("UPDATE bed SET soil = 'clay', edited_at = 20 WHERE id = ?").run(herbs);
    changes.undo(1, CLI);
    expect(db.prepare("SELECT name, soil, edited_at FROM bed ORDER BY id").all().map((row) => ({ ...row }))).toEqual([
      { name: "herbs", soil: "clay", edited_at: 20 },
      { name: "mint", soil: "loam", edited_at: null },
    ]);
  });

  it("never refuses over a lenient row, and leaves one changed since as it is", () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    changes.record({ ...CLI, action: "rename and suggest" }, () => {
      db.prepare("UPDATE bed SET name = 'mint' WHERE id = ?").run(herbs);
      insert("INSERT INTO suggestion (text) VALUES ('water the mint')");
      insert("INSERT INTO suggestion (text) VALUES ('mulch the mint')");
    });
    db.prepare("UPDATE suggestion SET text = 'water the mint twice' WHERE id = 1").run();
    changes.undo(1, CLI);
    expect(bedName(herbs)).toBe("herbs");
    expect(db.prepare("SELECT text FROM suggestion").all().map((row) => row.text)).toEqual(["water the mint twice"]);
  });

  it("refuses when putting it back would change what was done since, and rolls back", () => {
    const changes = gardenLog({ describe: words });
    const made = changes.record({ ...CLI, action: "new bed" }, () => bed("beans"));
    // A label given since, which taking the bed away would take with it.
    insert("INSERT INTO bed_label (bed_id, label) VALUES (?, 'sunny')", made.value);
    expect(() => changes.undo(1, CLI)).toThrow("can't undo #1: putting it back would also change what was done since: bed_label (changed)");
    expect(bedName(made.value)).toBe("beans");
    expect(db.prepare("SELECT count(*) AS n FROM bed_label").get()).toEqual({ n: 1 });
    expect(changes.list().map((c) => c.id)).toEqual([1]);
  });

  /** A plant taken out of its bed by a changeset, and the bed taken away since: putting the plant back points at nothing. */
  const brokenSince = (changes: Changes) => {
    const herbs = bed("herbs");
    const ada = gardener("Ada Sample");
    const basil = plant(herbs, ada, "basil");
    changes.record({ ...CLI, action: "pull up" }, run("DELETE FROM plant WHERE id = ?", basil));
    db.prepare("DELETE FROM bed WHERE id = ?").run(herbs);
    return () => changes.undo(1, CLI);
  };

  it("refuses a reference left broken in the words given for its table", () => {
    const undo = brokenSince(gardenLog({ describe: { ...words, references: { plant: { personId: null, name: "a plant it puts back", what: "its bed has been taken away since" } } } }));
    expect(undo).toThrow("can't undo #1: changed again since: a plant it puts back (its bed has been taken away since)");
    expect(db.prepare("SELECT count(*) AS n FROM plant").get()).toEqual({ n: 0 });
  });

  it("refuses a reference left broken as its describer says, given the broken rows and the changes", () => {
    let seen: unknown;
    const undo = brokenSince(gardenLog({
      describe: {
        ...words,
        brokenReferences: {
          tables: ["plant", "bed_label", "trellis"],
          refusal: (broken, changes, log) => {
            seen = { broken: broken.map(({ table, parent }) => ({ table, parent })), changes: changes.map((c) => c.tbl), now: log.now(changes[0]!) };
            return { conflicts: [log.conflictOf(changes[0]!, changes[0]!.before!)], why: "its bed has been taken away since" };
          },
        },
      },
    }));
    expect(undo).toThrow(/^can't undo #1: its bed has been taken away since: Ada Sample \[person \d+\] \(plants\)$/);
    // The plant is back as the check runs, inside the undo.
    expect(seen).toEqual({ broken: [{ table: "plant", parent: "bed" }], changes: ["plant"], now: { id: 1, bed_id: 1, gardener_id: 1, name: "basil", heirloom: 0 } });
  });

  it("says a broken reference by its table when its describer has no words for it", () => {
    const undo = brokenSince(gardenLog({ describe: { ...words, brokenReferences: { tables: ["plant"], refusal: () => null } } }));
    expect(undo).toThrow("can't undo #1: putting it back would leave a reference broken: a plant row (it points at a bed that is not there)");
  });

  it("refuses before anything else when its describer refuses it, in its words", () => {
    const herbs = bed("herbs");
    const ada = gardener("Ada Sample");
    const tomato = plant(herbs, ada, "tomato", 1);
    const changes = gardenLog({
      describe: {
        ...words,
        refusal: (changes) => {
          const heirlooms = changes.filter((c) => c.tbl === "plant" && c.after === null && c.before!.heirloom === 1);
          return heirlooms.length === 0 ? null : {
            conflicts: heirlooms.map((c) => ({ personId: null, name: `the heirloom #${keyOf(c)}`, what: "its seed is lost" })),
            why: "it would bring back an heirloom",
          };
        },
      },
    });
    changes.record({ ...CLI, action: "pull up" }, () => {
      db.prepare("DELETE FROM plant WHERE id = ?").run(tomato);
      db.prepare("UPDATE bed SET name = 'mint' WHERE id = ?").run(herbs);
    });
    // Changed since too, but the describer's refusal is said first and alone.
    db.prepare("UPDATE bed SET name = 'sage' WHERE id = ?").run(herbs);
    expect(() => changes.undo(1, CLI)).toThrow(`can't undo #1: it would bring back an heirloom: the heirloom #${tomato} (its seed is lost)`);
  });

  it("refuses what something points at now, after what changed since and in the same words", () => {
    const herbs = bed("herbs");
    const ada = gardener("Ada Sample");
    const changes = gardenLog({
      describe: {
        ...words,
        inUse: (changes, log) => changes.filter((c) => c.tbl === "bed" && c.before === null)
          .filter((c) => db.prepare("SELECT 1 FROM plant WHERE bed_id = ?").get(keyOf(c)))
          .map((c) => ({ ...log.conflictOf(c, log.now(c)!), what: "planted since" })),
      },
    });
    const beans = changes.record({ ...CLI, action: "beds" }, () => {
      db.prepare("UPDATE bed SET name = 'mint' WHERE id = ?").run(herbs);
      return bed("beans");
    }).value;
    db.prepare("UPDATE bed SET name = 'sage' WHERE id = ?").run(herbs);
    db.prepare("UPDATE bed SET name = 'broad beans' WHERE id = ?").run(beans);
    plant(beans, ada, "bean");
    expect(() => changes.undo(1, CLI)).toThrow(`can't undo #1: changed again since: the bed "mint" (name); the bed "beans" (name); the bed "broad beans" (planted since)`);
  });

  it("refuses a row of a table it no longer logs, in its describer's words or by table", () => {
    db.exec("CREATE TABLE trellis (id INTEGER PRIMARY KEY, height INTEGER NOT NULL)");
    const trellis = insert("INSERT INTO trellis (height) VALUES (1)");
    gardenLog({ tables: { ...GARDEN_TABLES, trellis: { key: ["id"], columns: ["height"], loose: [] } } })
      .record({ ...CLI, action: "raise" }, run("UPDATE trellis SET height = 2 WHERE id = ?", trellis));
    db.exec("DROP TABLE trellis");
    expect(() => gardenLog().undo(1, CLI)).toThrow("can't undo #1: changed again since: a trellis row (kept as it no longer is)");
    const gone = gardenLog({ describe: { ...words, gone: (change) => ({ personId: null, name: `trellis #${keyOf(change)}`, what: "taken down" }) } });
    expect(() => gone.undo(1, CLI)).toThrow(`can't undo #1: changed again since: trellis #${trellis} (taken down)`);
  });

  it("tells its describer once the rows are back, inside the undo's changeset, so what it works out again is the undo's too", () => {
    let told: { tables: string[]; name: string | undefined } | null = null;
    const herbs = bed("herbs");
    const changes = gardenLog({
      describe: {
        ...words,
        putBack: (changes) => {
          told = { tables: changes.map((c) => c.tbl), name: bedName(herbs) };
          insert("INSERT INTO suggestion (text) VALUES ('water the herbs')");
        },
      },
    });
    changes.record({ ...CLI, action: "rename" }, run("UPDATE bed SET name = 'mint' WHERE id = ?", herbs));
    const undone = changes.undo(1, CLI);
    expect(told).toEqual({ tables: ["bed"], name: "herbs" });
    expect(changes.tablesOf(undone.changeset!)).toEqual(["bed", "suggestion"]);
  });

  it("is refused for a changeset it does not have", () => {
    expect(() => gardenLog().undo(4, CLI)).toThrow(`no changeset #4 (they are kept for ${KEEP_DAYS} days)`);
  });

  it("joins a transaction it is run in, and is rolled back with it", () => {
    const changes = gardenLog();
    const herbs = bed("herbs");
    expect(() => transaction(db, () => {
      changes.record({ ...CLI, action: "rename" }, run("UPDATE bed SET name = 'mint' WHERE id = ?", herbs));
      throw new Error("changed my mind");
    })).toThrow("changed my mind");
    expect([bedName(herbs), changes.list()]).toEqual(["herbs", []]);
  });
});
