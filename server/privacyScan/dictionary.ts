// What the privacy scan reads beside the text (scan.ts): the private dictionary, every person's name and aliases (the
// captain's own apart), every account's display name, handle and id, every chat's title and id, the tags, the
// locations and the captain's notes for people, as the modules that keep them give them (moduleNames.ts: each from its
// own data in the archive's folder, server/dataHome.ts, read-only and never asked for message text). It is read afresh
// each time the check runs, in well under a second, so it is never stale and never copied out of the archive.
//
// Beside it, the archive's folder keeps guard/allow.json: the terms reviewed as not private ("multi": a phrase that is
// also someone's name, say), which the check lets through. And guard/private-terms.json: the captain's private terms
// ("terms": his machines' and servers' host names, profile names, tailnet names, home-directory paths, personal email
// addresses, and his family's and his own first names, which one word alone the names above never find), which the
// check stops however cased and never shows; it is kept by hand, beside the archive and never anywhere else. Without the archive, as on a machine with none or in a checkout
// that names none (server/dataHome.ts), there is no dictionary and only the checks that need none run (the private
// terms still are, where the file is).

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { guardParts, namesFolders, readNames } from "./moduleNames.ts";
import type { Dictionary } from "./scan.ts";

/** A dictionary with nothing in it (scan.ts's), here too for the scanner of several archives (names.ts). */
export { emptyDictionary } from "./scan.ts";

/** The privacy check's own folder in the archive's folder: allow.json. */
export const guardFolder = (archiveDir: string) => join(archiveDir, "guard");

export interface PrivateData {
  dictionary?: Dictionary;
  /** Where the dictionary's names came from, each in its module's own words (its part's source), in order; with the dictionary alone. */
  sources?: string[];
  /** The reviewed terms: words and phrases that are not private. */
  allowed: string[];
  /** The captain's private terms (private-terms.json): none without the file. */
  terms: string[];
  /** One line on anything worth knowing: here, that there is no archive to read. */
  note?: string;
}

/** What a check without the dictionary still checks for. */
const PATTERNS_ONLY = "only checked for phone numbers, emails, chat ids and host names";

/**
 * The dictionary, the reviewed terms and the private terms, from the archive's folder: the dictionary from the
 * guardNames.ts of the modules in `folders` (every installed module's, unless a test names its own), none when no
 * module keeps names there. A module's names (NamesUnreadable: a module's data there whose module is not in `folders`
 * among them) or a private-terms.json (TermsUnreadable) that cannot be read is thrown, never passed over. With no
 * archive's folder named (null), none of them, and a note that says so.
 */
export function loadPrivateData(archiveDir: string | null, folders: readonly string[] = namesFolders()): PrivateData {
  if (archiveDir === null) return { allowed: [], terms: [], note: `no private dictionary (no archive's folder is named for this checkout), so ${PATTERNS_ONLY}` };
  const allowed = readAllowed(archiveDir);
  const terms = readTerms(archiveDir);
  const parts = guardParts(archiveDir, folders);
  if (parts.length === 0) return { allowed, terms, note: `no private dictionary (no archive in ${archiveDir}), so ${PATTERNS_ONLY}` };
  return { dictionary: readNames(parts), sources: parts.map((part) => part.source), allowed, terms };
}

export const termsFile = (archiveDir: string) => join(guardFolder(archiveDir), "private-terms.json");

/** A private-terms.json that is there but cannot be read: a check without it would pass the terms. */
export class TermsUnreadable extends Error {}

/** private-terms.json's "terms": none without the file, and TermsUnreadable when it is there but holds no list of strings. */
export function readTerms(archiveDir: string): string[] {
  const file = termsFile(archiveDir);
  if (!existsSync(file)) return [];
  let terms: unknown;
  try {
    terms = (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown> | null)?.terms;
  } catch (error) {
    throw new TermsUnreadable((error as Error).message);
  }
  if (!Array.isArray(terms) || !terms.every((term) => typeof term === "string")) throw new TermsUnreadable(`it has no "terms" list of strings`);
  return terms;
}

export const allowFile = (archiveDir: string) => join(guardFolder(archiveDir), "allow.json");

/** allow.json's "multi", the reviewed terms: none without a file that reads. */
function readAllowed(archiveDir: string): string[] {
  let allow: Record<string, unknown> | undefined;
  try {
    allow = JSON.parse(readFileSync(allowFile(archiveDir), "utf8"));
  } catch {
    return [];
  }
  const list = allow?.multi;
  return Array.isArray(list) ? list.filter((term): term is string => typeof term === "string") : [];
}
