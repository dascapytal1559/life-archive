// The shapes a change log answers (server/archive/changes.ts): a changeset, the people it touched and what changed
// about each, and where it was made. Every log's owner shares them, friend map's people and the inspirations alike, and
// friend-map's contract (modules/friend-map/contract.ts) passes them on to its page as they are. Nothing here runs anywhere in particular.

/** Where an edit was made: the app (its routes) or the CLI (npm run archive, which agents use). */
export type ChangeSurface = "cli" | "app";

/** One thing a changeset changed about a person, as it read before and after ("" for none). */
export interface FieldChange {
  /** What changed, in the log owner's words (friend map's: name, aliases, tags, location, note, reach out, draft opener, identicon, accounts, or person, added or deleted). */
  what: string;
  before: string;
  after: string;
}

/** A person a changeset touched, with what changed. */
export interface PersonChange {
  id: number;
  /** Their name now, or as it was when the changeset deleted them. */
  name: string;
  changes: FieldChange[];
}

/**
 * One changeset of a change log: one edit, from the app or the CLI, with each person's before and after, and what
 * else it changed (friend map's: tags or values, proposals; GET /api/archive/changes). Undoing it (friend map's: POST
 * /api/archive/changes/:id/undo) is a changeset too.
 */
export interface ChangesetInfo {
  id: number;
  at: number;
  surface: ChangeSurface;
  /** What was done, in a few words ("edit tag commercial", "tags", "merge"). */
  action: string;
  /** Your words, when an agent passed them. */
  description: string | null;
  /** The backup taken just before it (the CLI's), by file name. */
  backup: string | null;
  undoes: number | null;
  undoneBy: number | null;
  /** Everyone it touched (in a listing, only the first few; see peopleCount); none in a log of no people. */
  people: PersonChange[];
  peopleCount: number;
  /** What else it changed: friend map's tags or values added, renamed, deleted or reordered, people said to be different. */
  other: string[];
}
