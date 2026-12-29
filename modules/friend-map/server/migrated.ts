// What `npm run archive -- migrate` says of friend map's archive once it is up to date (sdk/server.ts's ModuleDatabase
// `migrated`): what its migrations made of the rows (db.ts), each read from what the rows hold now, so it is said again
// at every migrate, the same.

import type { DatabaseSync } from "node:sqlite";
import { type Db, getMeta } from "life-archive/sdk/server.ts";

export function migratedLines(db: DatabaseSync): string[] {
  const lines: string[] = [];
  const fold = locationFold(db);
  if (fold) {
    lines.push(
      `Met and Lives became Location: ${fold.movedFromMet} took their Met place, ${fold.keptFromLives} kept their Lives place ` +
        `(${fold.bothSame + fold.bothDifferent.length} had both: ${fold.bothSame} the same place, ${fold.bothDifferent.length} different, ` +
        `where Lives was kept and Met went); ${fold.withLocation} had a Location after.`,
      ...fold.bothDifferent.map(({ id, name, met, lives }) => `  person ${id} ${name}: Location ${lives} (Met ${met} went)`),
    );
  }
  const drafts = draftsFromOpeners(db);
  if (drafts > 0) lines.push(`Draft openers became drafts: ${drafts} moved.`);
  const calls = loggedCallsToAccounts(db);
  if (calls) lines.push(`Logged calls went on accounts: ${calls.onAccounts} on one, ${calls.onNone} on none (no one account of theirs on its app).`);
  const named = namesFirstAliasLeads(db);
  if (named > 0) lines.push(`Names became one list, the name first: ${named} ${named === 1 ? "person's first alias is" : "people's first aliases are"} now their name, the label they had.`);
  const column = locationColumn(db);
  if (column) {
    lines.push(
      `Location became a column of person: before, ${column.before.people} people had a location, ${column.before.values} different ` +
        `(and ${column.before.unused} nobody had, which went); after, ${column.after.people} people have one, ${column.after.values} different.`,
    );
  }
  return lines;
}

/**
 * What migration 27 did when Met and Lives became Location, kept in meta as location_fold for an archive that had
 * any values: how many people took their met value, how many kept their lives value, those who had both (the same
 * place but for case, or different places, when lives was kept and met went), and how many had a location after.
 */
export interface LocationFold {
  movedFromMet: number;
  keptFromLives: number;
  bothSame: number;
  bothDifferent: Array<{ id: number; name: string; met: string; lives: string }>;
  withLocation: number;
}

/** What migration 27 did (see LocationFold), or null when the archive had no met or lives values then. */
export function locationFold(db: Db): LocationFold | null {
  const value = getMeta(db, "location_fold");
  return value === null ? null : (JSON.parse(value) as LocationFold);
}

/**
 * What migration 32 did when Location became a column of person, kept in meta as location_column for an archive that
 * had any location values: before, how many people had a location, how many values they had between them, and how
 * many values nobody had (gone with the table); after, how many people have one and how many different ones.
 */
export interface LocationColumn {
  before: { people: number; values: number; unused: number };
  after: { people: number; values: number };
}

/** How many draft openers migration 38 made drafts (0 for an archive that had none, a new one too). */
export function draftsFromOpeners(db: Db): number {
  return Number(getMeta(db, "drafts_from_openers") ?? 0);
}

/**
 * What migration 39 did when logged calls went on accounts: how many went on one, and how many stayed on none (no
 * one account of their person's on their app); null for an archive that had none then.
 */
export function loggedCallsToAccounts(db: Db): { onAccounts: number; onNone: number } | null {
  const value = getMeta(db, "logged_calls_to_accounts");
  const counts = value === null ? null : (JSON.parse(value) as { onAccounts: number; onNone: number });
  return counts && counts.onAccounts + counts.onNone > 0 ? counts : null;
}

/** How many people's first alias migration 42 made their name (0 for an archive where nobody had an alias, a new one too). */
export function namesFirstAliasLeads(db: Db): number {
  return Number(getMeta(db, "names_first_alias_leads") ?? 0);
}

/** What migration 32 did (see LocationColumn), or null when the archive had no location values then. */
export function locationColumn(db: Db): LocationColumn | null {
  const value = getMeta(db, "location_column");
  return value === null ? null : (JSON.parse(value) as LocationColumn);
}
