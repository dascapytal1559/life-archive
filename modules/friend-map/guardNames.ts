// Friend map's private names for the privacy check (found by its place, server/privacyScan/moduleNames.ts): every person's name and aliases (the captain's own apart), every account's
// display name, handle and id, every chat's title and id, the tags, the locations and the captain's notes for people,
// read from its archive in the archive's folder (modules/friend-map/archive.sqlite; archive.sqlite at the folder's root
// until the friend map step's move), opened read-only and never asked for message text, afresh each time the check
// runs. The tags are read and handed on though no rule of the scan looks for one yet.
//
// Self-contained: Node's own modules, and of the SDK its types alone, imported with `import type`, which Node erases
// (an `import { type ... }` would still load the SDK). A check loads this file outside the
// server, where the SDK's values would bring the whole core in.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Dictionary, GuardNames } from "life-archive/sdk/server.ts";

/** Friend map's archive in the archive's folder `archiveDir`: in its module's folder, or at the folder's root until the friend map step's move. */
export const archiveFile = (archiveDir: string) => {
  const moved = join(archiveDir, "modules", "friend-map", "archive.sqlite");
  return existsSync(moved) ? moved : join(archiveDir, "archive.sqlite");
};

/** Its names where there is an archive, said by the archive's path; none without one. */
export const guardNames: GuardNames = (archiveDir) => {
  const file = archiveFile(archiveDir);
  return existsSync(file) ? { source: file, read: () => readNames(file) } : null;
};

/**
 * An iMessage sender that is a plain word, as a business's text messages come from ("Bookshop"), is no id: it is never
 * handed on, or the guard would stop every commit with the word in it.
 */
const wordSender = ([platform, id]: [string, string]) => platform === "imessage" && /^\p{L}+$/u.test(id.normalize("NFC").trim());

/** The archive's names, ids and notes for people, each once, read-only. */
export function readNames(file: string): Dictionary {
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
    d.account_ids = d.account_ids.filter((pair) => !wordSender(pair));
    d.self_account_ids = d.self_account_ids.filter((pair) => !wordSender(pair));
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
