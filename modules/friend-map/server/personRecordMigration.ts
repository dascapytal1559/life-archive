// The friend map archive's schema migration 5 (db.ts runs it): the person table becomes the captain's record of people.
// It once also moved in the person files people were kept in before (data/friends/<id>.md, data/people/<id>.md); this
// code reads no such file, so an archive at migration 4 whose people came from them is refused, and needs the code from
// before 25 November 2026, which git keeps.

import { type Db, setMeta } from "life-archive/sdk/server.ts";

/**
 * Migration 5. `account` becomes `import_person`, with how each is linked to
 * its person (link_source: "import", "rule:<name>" or "captain", and when), how
 * the connector named it, and when an import first and last reported it. The
 * person table is rebuilt as the captain's record of people: name, aliases and
 * tags live in it, and nothing is worked out again when the archive loads.
 *
 * Every account goes back to the person made for it; the joins by name, like
 * the automatic archive rules and proposals, are then made again by the rules,
 * which run on the next open because rules_version starts at 0 (see people.ts).
 * Rejected proposals are kept, but those that named a person file.
 */
export function migratePersonRecord(db: Db): void {
  const filed = (db.prepare("SELECT count(*) AS n FROM person WHERE file_id IS NOT NULL").get() as { n: number }).n;
  if (filed > 0) {
    throw new Error(`the archive is at schema version 4 with ${filed} people kept in person files, which this code no longer moves in: bring it up to date with the code from before 25 November 2026 first`);
  }
  const now = Date.now();

  db.exec(`
    ALTER TABLE account RENAME TO import_person;
    DROP INDEX account_person;
    DROP INDEX account_handle;
    CREATE INDEX import_person_person ON import_person(person_id);
    CREATE INDEX import_person_handle ON import_person(handle) WHERE handle IS NOT NULL;
    ALTER TABLE import_person ADD COLUMN name_source TEXT;     -- where the connector found the name, when it says
    ALTER TABLE import_person ADD COLUMN first_seen_at INTEGER; -- when an import first reported it
    ALTER TABLE import_person ADD COLUMN last_seen_at INTEGER;  -- ...and last
    ALTER TABLE import_person ADD COLUMN link_source TEXT NOT NULL DEFAULT 'import'
      CHECK (link_source IN ('import', 'captain') OR link_source LIKE 'rule:%');
    ALTER TABLE import_person ADD COLUMN linked_at INTEGER;

    CREATE TABLE person_next (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      name_source TEXT NOT NULL CHECK (name_source IN ('import', 'captain')), -- 'import': follows its one import person's name
      aliases_json TEXT NOT NULL DEFAULT '[]',   -- other names, in order; the first is their label
      tags_json TEXT NOT NULL DEFAULT '[]',
      is_self INTEGER NOT NULL DEFAULT 0,
      edited_at INTEGER,                         -- when the captain last named, tagged or merged them; NULL if never
      archive_rule TEXT,                         -- the automatic archive rule that fits them, stored by the rules
      created_at INTEGER NOT NULL
    );

    -- Small values the archive keeps: rules_version (the rules last run), and
    -- counters that change whenever people or links do (see people.ts).
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

    -- What each import person did, counted from the messages when imports or
    -- rules run, so people and the archive rules are read without a scan.
    CREATE TABLE import_person_stats (
      import_person_id INTEGER PRIMARY KEY REFERENCES import_person(id),
      direct_count INTEGER NOT NULL,         -- messages in one-to-one chats with them, both ways
      group_count INTEGER NOT NULL,          -- what they sent in group chats
      marketplace_count INTEGER NOT NULL,    -- messages in Marketplace chats with them
      last_message_at INTEGER,               -- outside Marketplace
      they_direct INTEGER NOT NULL,          -- what they sent in one-to-one chats
      you_direct INTEGER NOT NULL,           -- what the captain sent in one-to-one chats with them
      in_direct INTEGER NOT NULL,
      in_group INTEGER NOT NULL,
      in_marketplace INTEGER NOT NULL
    );

    -- Reports worked out from the messages, kept until what they were made from changes.
    CREATE TABLE derived (key TEXT PRIMARY KEY, stamp TEXT NOT NULL, json TEXT NOT NULL) WITHOUT ROWID;
  `);

  const old = db.prepare("SELECT id, display_name, seed_account_id, is_self, created_at FROM person").all() as
    { id: number; display_name: string; seed_account_id: number | null; is_self: number; created_at: number }[];
  const insert = db.prepare(
    `INSERT INTO person_next (id, name, name_source, aliases_json, tags_json, is_self, edited_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  // New people are numbered after every old one, so no old id is taken before its person is copied.
  let nextId = Math.max(0, ...old.map((p) => p.id)) + 1;
  const add = (id: number | null, name: string, source: "import" | "captain", fields: { isSelf?: boolean; createdAt?: number } = {}) =>
    Number(insert.run(
      id ?? nextId++, name, source, "[]", "[]", fields.isSelf ? 1 : 0, null, fields.createdAt ?? now,
    ).lastInsertRowid);

  const baseSelf = old.find((p) => p.is_self);
  const self = add(baseSelf?.id ?? null, baseSelf?.display_name ?? "Me", "import", { isSelf: true, createdAt: baseSelf?.created_at });

  // Every account goes back to the person made for it, as it was before any join.
  const seeds = new Map(old.filter((p) => p.seed_account_id !== null).map((p) => [p.seed_account_id!, p]));
  const link = db.prepare("UPDATE import_person SET person_id = ?, link_source = ?, linked_at = ? WHERE id = ?");
  for (const account of db.prepare("SELECT id, display_name, is_self FROM import_person").all() as { id: number; display_name: string; is_self: number }[]) {
    if (account.is_self) {
      link.run(self, "import", now, account.id);
    } else {
      const seed = seeds.get(account.id);
      link.run(add(seed?.id ?? null, account.display_name, "import", { createdAt: seed?.created_at }), "import", now, account.id);
    }
  }

  db.exec("DROP TABLE person; ALTER TABLE person_next RENAME TO person;");

  // Decisions that named a person file go with the files. Pending proposals are made again by the rules.
  db.exec("DELETE FROM merge_proposal WHERE status = 'pending'");
  const rekey = (key: string): string | null => (key.startsWith("file:") ? null : key);
  const rows = db.prepare("SELECT id, left_key, right_key FROM merge_proposal").all() as { id: number; left_key: string; right_key: string }[];
  const drop = db.prepare("DELETE FROM merge_proposal WHERE id = ?");
  const update = db.prepare("UPDATE merge_proposal SET left_key = ?, right_key = ? WHERE id = ?");
  const kept = new Set<string>();
  for (const row of rows) {
    const keys = [rekey(row.left_key), rekey(row.right_key)];
    if (keys[0] === null || keys[1] === null || keys[0] === keys[1]) {
      drop.run(row.id);
      continue;
    }
    const [left, right] = (keys as string[]).sort();
    if (kept.has(`${left}\n${right}`)) {
      drop.run(row.id);
      continue;
    }
    kept.add(`${left}\n${right}`);
    if (left !== row.left_key || right !== row.right_key) update.run(left, right, row.id);
  }

  // When imports first and last reported each account, as far as the messages they sent tell.
  db.exec(`
    UPDATE import_person SET
      first_seen_at = (SELECT min(s.started_at) FROM message m JOIN source s ON s.id = m.first_source_id WHERE m.sender_account_id = import_person.id),
      last_seen_at = (SELECT max(s.started_at) FROM message m JOIN source s ON s.id = m.last_source_id WHERE m.sender_account_id = import_person.id);
    UPDATE import_person SET
      first_seen_at = (SELECT min(started_at) FROM source WHERE source.platform = import_person.platform),
      last_seen_at = (SELECT max(started_at) FROM source WHERE source.platform = import_person.platform)
    WHERE first_seen_at IS NULL;
  `);
  setMeta(db, "rules_version", "0");
}
