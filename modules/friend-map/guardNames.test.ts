// Friend map's private names for the privacy guard (guardNames.ts), read from its archive as the module makes it: the
// same entries, in the same order, as the guard read them itself before it left them to the modules (the old reader
// is kept here as it was, server/guard/dictionary.ts's readDictionary), but for the iMessage senders that are a plain
// word, which the guard's scan passed over then and friend map now never hands on. Everyone made up.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Dictionary } from "life-archive/sdk/server.ts";
import { archiveFile, guardNames } from "./guardNames.ts";
import { openArchive } from "./server/db.ts";

let dataDir: string;
let file: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "life-archive-friend-map-names-"));
  file = join(dataDir, "modules", "friend-map", "archive.sqlite");
  await mkdir(join(dataDir, "modules", "friend-map"), { recursive: true });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

/** The guard's own reader before this file, word for word (git show <before>:server/guard/dictionary.ts): what friend map's part is held to. */
function oldReadDictionary(file: string): Dictionary {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 10_000 });
  try {
    const d: Dictionary = { person_names: [], self_names: [], account_names: [], account_ids: [], self_account_ids: [], group_titles: [], tags: [], locations: [], person_text: [] };
    const rows = (sql: string) => db.prepare(sql).all() as Record<string, string | number | null>[];
    for (const person of rows("SELECT name, aliases_json, is_self, note, address_book_note FROM person")) {
      const aliases = (JSON.parse(String(person.aliases_json ?? "[]")) as unknown[]).filter((alias): alias is string => typeof alias === "string");
      (person.is_self ? d.self_names : d.person_names).push(String(person.name), ...aliases);
      for (const note of [person.note, person.address_book_note]) if (typeof note === "string" && note.trim()) d.person_text.push(note);
    }
    for (const account of rows("SELECT platform, key, key_kind, display_name, handle, is_self FROM import_person")) {
      (account.is_self ? d.self_names : d.account_names).push(String(account.display_name));
      const ids = [account.handle, account.key_kind === "id" ? account.key : null].filter((id): id is string => typeof id === "string" && id !== "");
      (account.is_self ? d.self_account_ids : d.account_ids).push(...ids.map((id): [string, string] => [String(account.platform), id]));
    }
    for (const chat of rows("SELECT platform, platform_conversation_id, title FROM conversation")) {
      if (chat.title) d.group_titles.push(String(chat.title));
      d.account_ids.push([String(chat.platform), String(chat.platform_conversation_id)]);
    }
    d.tags = rows("SELECT name FROM tag").map((tag) => String(tag.name));
    d.locations = rows("SELECT DISTINCT location FROM person WHERE location IS NOT NULL AND location != ''").map((row) => String(row.location));
    for (const key of Object.keys(d) as (keyof Dictionary)[]) (d[key] as unknown[]) = once(d[key] as unknown[]);
    return d;
  } finally {
    db.close();
  }
}

function once<T>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const key = JSON.stringify(item);
    return !seen.has(key) && !!seen.add(key);
  });
}

/** A made-up archive, as the module makes it, with something in every table and column the guard reads: repeats, the captain's own, notes blank and not, and iMessage senders that are words. */
function writeArchive(): void {
  const db = openArchive(file);
  try {
    const person = db.prepare("INSERT INTO person (name, name_source, created_at, aliases_json, is_self, note, address_book_note, location) VALUES (?, 'captain', 0, ?, ?, ?, ?, ?)");
    person.run("Ada Sample", '["Addy", 3]', 0, "Met at the made-up climbing gym", "  ", "Gold Coast");
    person.run("Bruno Placeholder", "[]", 0, "", "From the made-up address book", "Gold Coast");
    person.run("Bea Example", '["Bee", "Addy"]', 0, "", null, "Tokyo City");
    // The captain: the self person the module makes, named.
    db.prepare("UPDATE person SET name = 'Quinn Testperson', aliases_json = '[\"Quinn Xavier Testperson\"]' WHERE is_self = 1").run();
    const account = db.prepare("INSERT INTO import_person (platform, key, key_kind, display_name, handle, is_self) VALUES (?, ?, ?, ?, ?, ?)");
    account.run("telegram", "user:9990001234", "id", "Ada Sample", "ada_fixture_77", 0);
    account.run("messenger", "Bruno Placeholder", "name", "Bruno Placeholder", null, 0);
    account.run("discord", "quinn.tester", "id", "Quinn Testperson", "", 1);
    account.run("imessage", "Bookshop", "id", "Bookshop", null, 0);
    account.run("imessage", "+61491570006", "id", "Bea Example", "+61491570006", 0);
    account.run("imessage", "Notifier", "id", "Quinn Testperson", null, 1);
    account.run("telegram", "Bookshop", "id", "Bookshop", null, 0);
    const chat = db.prepare("INSERT INTO conversation (platform, platform_conversation_id, type, title) VALUES (?, ?, ?, ?)");
    chat.run("telegram", "chat:4440001", "group", "Sample Walkers");
    chat.run("telegram", "chat:4440002", "group", "Sample Walkers");
    chat.run("imessage", "Bookshop", "direct", null);
    chat.run("whatsapp", "61491570110@s.whatsapp.net", "direct", "");
    db.exec("INSERT INTO tag (name, sort_order, created_at) VALUES ('climbing', 9, 0)");
  } finally {
    db.close();
  }
}

const isWordSender = ([platform, id]: [string, string]) => platform === "imessage" && /^\p{L}+$/u.test(id);

describe("friend map's names for the guard", () => {
  it("are what the guard read itself before, entry for entry and in order, but the iMessage senders that are a word", () => {
    writeArchive();
    const old = oldReadDictionary(file);
    // What the old reader gave and the scan passed over: friend map leaves these out now, and nothing else.
    expect(old.account_ids.filter(isWordSender)).toEqual([["imessage", "Bookshop"]]);
    expect(old.self_account_ids.filter(isWordSender)).toEqual([["imessage", "Notifier"]]);
    const part = guardNames(dataDir)!;
    expect(part.source).toBe(file);
    const names = part.read();
    expect(names).toEqual({ ...old, account_ids: old.account_ids.filter((pair) => !isWordSender(pair)), self_account_ids: old.self_account_ids.filter((pair) => !isWordSender(pair)) });
    expect(Object.keys(names)).toEqual(Object.keys(old));
    expect(names).toMatchObject({
      person_names: ["Ada Sample", "Addy", "Bruno Placeholder", "Bea Example", "Bee"],
      self_names: ["Quinn Testperson", "Quinn Xavier Testperson"],
      account_ids: [["telegram", "ada_fixture_77"], ["telegram", "user:9990001234"], ["imessage", "+61491570006"], ["telegram", "Bookshop"], ["telegram", "chat:4440001"], ["telegram", "chat:4440002"], ["whatsapp", "61491570110@s.whatsapp.net"]],
      self_account_ids: [["discord", "quinn.tester"]],
      group_titles: ["Sample Walkers"],
      locations: ["Gold Coast", "Tokyo City"],
      person_text: ["Met at the made-up climbing gym", "From the made-up address book"],
    });
    expect(names.tags).toEqual(expect.arrayContaining(["archive", "keep", "climbing"]));
  });

  it("are read afresh each time", () => {
    writeArchive();
    const part = guardNames(dataDir)!;
    expect(part.read().person_names).not.toContain("Cleo Example");
    const db = new DatabaseSync(file);
    db.prepare("INSERT INTO person (name, name_source, created_at) VALUES ('Cleo Example', 'captain', 0)").run();
    db.close();
    expect(part.read().person_names).toContain("Cleo Example");
  });

  it("are read from archive.sqlite at the folder's root before the friend map step's move, and are none without an archive", async () => {
    expect(guardNames(dataDir)).toBeNull();
    writeArchive();
    for (const end of ["", "-wal", "-shm"]) if (existsSync(file + end)) await rename(file + end, join(dataDir, `archive.sqlite${end}`));
    expect(archiveFile(dataDir)).toBe(join(dataDir, "archive.sqlite"));
    const part = guardNames(dataDir)!;
    expect(part.source).toBe(join(dataDir, "archive.sqlite"));
    expect(part.read().person_names).toContain("Ada Sample");
  });

  it("throw when the archive is there but cannot be read, for the guard to stop on", async () => {
    await writeFile(file, "not a database");
    expect(() => guardNames(dataDir)!.read()).toThrow();
  });
});
