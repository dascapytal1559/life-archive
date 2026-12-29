// Finding a person by a name as the captain says it ("Ada", "ada sample", "#12"), for the agents' door (agents.ts):
// matched as the CLI's `people --query` matches (nameKey: case, accents and spacing aside) against their name, their
// aliases and their accounts' display names and handles, never their note or location, so a lookup tells nothing a
// facts tool may not. A name that is someone's whole name, alias or account name is an exact match; a part of one is
// only a candidate. A platform, when given, first narrows the exact matches to those with an account there (when any
// has one). Then only one exact match among the people on the map, or, with none there, the one archived exact match
// when no one on the map matches the name at all, names a person; anything else is answered with the candidates, and
// nothing is written in their name.

import { nameKey } from "./names.ts";
import type { PersonSummary } from "../contract.ts";
import { callPlatform } from "./callLogging.ts";
import type { ArchiveStructure } from "./structure.ts";

/** A lookup's narrowing to someone with an account on `platform` as named (discord, FaceTime, which covers iMessage's); none for no platform or one that carries no calls. */
export const accountOn = (platform: string | undefined) => {
  const key = platform === undefined ? null : callPlatform(platform);
  return key === null ? undefined : (account: PersonSummary["accounts"][number]) => account.platform === key || (key === "facetime" && account.platform === "imessage");
};

/** A lookup that names no one person, as the agent is told it: why, and who it might be, by number. */
export function unresolved(name: string, lookup: Extract<Lookup, { found: null }>): string {
  const who = lookup.candidates.map((p) => `#${p.id} ${p.name}${p.aliases.length > 0 ? ` (${p.aliases.join(", ")})` : ""}${p.archived ? " [archived]" : ""} on ${[...new Set(p.accounts.map((a) => a.platform))].join(", ") || "no account"}`);
  const why = lookup.why === "ambiguous" ? `names ${lookup.candidates.length > 1 ? "several people" : "no one person"}` : lookup.why === "partial" ? "is no one's whole name, alias or account name" : "names no one in the archive";
  return `"${name}" ${why}${who.length > 0 ? `; it might be: ${who.join("; ")}` : ""}`;
}

/** What a name found: the person it names, or the candidates (exact matches first) when it names no one person. */
export type Lookup =
  | { readonly found: PersonSummary; readonly candidates: readonly PersonSummary[] }
  | { readonly found: null; readonly candidates: readonly PersonSummary[]; readonly why: "unknown" | "ambiguous" | "partial" };

/** The most candidates a lookup answers. */
export const MOST_CANDIDATES = 12;

/** Whether `person` has a name, alias, account name or handle `test` holds for, by nameKey. */
const named = (person: PersonSummary, test: (key: string) => boolean) =>
  [person.name, ...person.aliases, ...person.accounts.flatMap((a) => [a.displayName, a.handle ?? ""])].some((name) => name !== "" && test(nameKey(name)));

/**
 * Who `name` names among everyone but the captain: a person number (12 or #12) is that person; otherwise the one exact
 * match, narrowed first by `platform` (an account platform such as discord) when given and some exact match has an
 * account there, then preferring those on the map; an archived person only when no one on the map matches at all.
 */
export function lookupPerson(structure: ArchiveStructure, name: string, platform?: (account: PersonSummary["accounts"][number]) => boolean): Lookup {
  const number = /^\s*#?(\d+)\s*$/.exec(name);
  if (number) {
    const person = structure.getPerson(Number(number[1]));
    return person ? { found: person, candidates: [person] } : { found: null, candidates: [], why: "unknown" };
  }
  const wanted = nameKey(name);
  if (wanted === "") return { found: null, candidates: [], why: "unknown" };
  const everyone = structure.listPeople().people;
  const exact = everyone.filter((p) => named(p, (key) => key === wanted));
  const words = wanted.split(" ").filter(Boolean);
  const partial = everyone.filter((p) => !exact.includes(p) && words.every((word) => named(p, (key) => key.includes(word))));
  const candidates = [...exact, ...partial].slice(0, MOST_CANDIDATES);
  const onPlatform = platform ? exact.filter((p) => p.accounts.some(platform)) : [];
  const pool = onPlatform.length > 0 ? onPlatform : exact;
  const live = pool.filter((p) => p.archived === null);
  const anyoneLive = [...exact, ...partial].some((p) => p.archived === null);
  const found = live.length === 1 ? live[0]! : live.length === 0 && pool.length === 1 && !anyoneLive ? pool[0]! : null;
  if (found) return { found, candidates };
  return { found: null, candidates, why: exact.length > 0 ? "ambiguous" : partial.length > 0 ? "partial" : "unknown" };
}
