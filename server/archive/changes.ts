// The change log: every edit its owner makes to the tables it logs, from the app (its routes) or the CLI, is one
// changeset (the changeset table): when, where from (app or cli), what was done, the captain's words when an agent
// passed them, the backup the CLI took just before, and every row it changed as it was before and after (change_row),
// so it can be shown and undone exactly. A log is over one database, whose owner gives it the tables it logs and says
// what it changed (a ChangeDescriber): friend map's people, tags, accounts, group chats, hangouts and calls
// (modules/friend-map/server/changeLog.ts), the inspirations' items and tags (modules/inspirations/server/changeLog.ts),
// the exercise module's corrections to its workouts (no words of its own). Nothing here knows any of them.
//
// The rows are written by triggers on the tables that hold what the captain decides (changeTables.ts), and only while
// a changeset is being recorded: the owner's rules, imports and live sync change those tables too, but outside a
// changeset, so they are never logged. The triggers are TEMP, made on each connection that opens the database, and
// fire only while temp.change_context names the changeset being recorded. Several writes to one row in a changeset are
// kept as one (its first before and last after), and a row that ends as it began is dropped; an edit that changes
// nothing leaves no changeset.
//
// What the owner's rules work out from those tables is not logged: after an undo its owner is told (its describer's
// putBack), inside the undo's changeset, and works it out again (friend map: a person's archive rule, the counts, the
// pending proposals, People.settle).
//
// Undo reverts exactly what a changeset changed, as a changeset of its own (so it can be undone too). It refuses,
// naming who or what in its owner's words, when anything the changeset set has been changed again since, or when
// putting it back would change anything else (a tag it added that someone has been given since, say), or leave a
// reference broken, or when its owner refuses it. Of a row it changed, only the columns it changed are checked and put
// back, so a location set since a name was changed stays when the name change is undone. A loose column (when a row
// was last edited, say) is put back only when nothing has changed it since, and never refuses an undo.
//
// Changesets are kept for KEEP_DAYS days, and older ones are deleted when the database opens (at a later open, when
// another write holds it then).

import type { ChangeSurface, ChangesetInfo, PersonChange } from "../../src/changeLog.ts";
import { InvalidInputError, NotFoundError, UnavailableError } from "../errors.ts";
import { installTriggers, type Row, specsIn, type TableSpec } from "./changeTables.ts";
import { heldPastWait, transaction, type Db } from "./db.ts";

/** How long a changeset is kept. */
export const KEEP_DAYS = 90;

/** How many people a listing shows of each changeset (show gives them all). */
const LISTED_PEOPLE = 12;

/** The longest description kept. */
const DESCRIPTION_MAX = 2000;

/** One row a changeset changed: null before when it added the row, null after when it deleted it. */
interface Change {
  tbl: string;
  key: string;
  before: Row | null;
  after: Row | null;
}

/** One row a changeset changed, as a describer is shown it. */
export type LoggedChange = Readonly<Change>;

/** A row an undo left pointing at nothing once its rows were back, as SQLite's foreign_key_check finds it. */
export interface BrokenReference {
  /** The table of the row that points. */
  table: string;
  rowid: number;
  /** The table it points at. */
  parent: string;
}

/** An undo refused: what it is refused for, and why, said after "can't undo #n: " ("changed again since" unless said). */
export interface UndoRefusal {
  conflicts: UndoConflict[];
  why?: string;
}

/** What a change log lends its describer's hooks, to say a row as the log says it everywhere else. */
export interface ChangeReader {
  /** A changed row as it is now, with the columns the log keeps of it; null when there is no such row. */
  now(change: LoggedChange): Row | null;
  /** Who or what a changed row is about, for an undo that is refused: the describer's conflictOf, or the table's name. */
  conflictOf(change: LoggedChange, row: Row): UndoConflict;
}

/**
 * How a change log's owner says what a changeset changed of its tables, and what an undo of one means beyond putting
 * rows back: one describer a log, every hook optional. Without one (the exercise module's), a changeset touches nobody
 * and has no lines, and a row of its is named by its table alone.
 */
export interface ChangeDescriber {
  /**
   * The people a changeset touched, each with what changed about them, in the order a changeset shows them, as the
   * tables are just after it (friend map's: a person's names, tags, accounts, hangouts and calls). Stored with the
   * changeset, so it is said once, as it was then.
   */
  people?(changes: readonly LoggedChange[]): PersonChange[];
  /** The summary's other lines for what the changeset changed of its tables (a tag renamed; an inspiration hidden). */
  lines?(changes: readonly LoggedChange[]): string[];
  /**
   * Who or what a changed row is about, for an undo that is refused (given the row as it is now, null when it is gone,
   * and the columns the changeset set that are not as it left them); null for a row of a table not its.
   */
  conflictOf?(change: LoggedChange, row: Row, at: { now: Row | null; changedSince: readonly string[] }): UndoConflict | null;
  /**
   * A row of a table the database no longer has (friend map's location values from before its migration 32), which an
   * undo cannot put back: who or what it was about. Without it, the row is named by its table.
   */
  gone?(change: LoggedChange): UndoConflict;
  /**
   * Refuses an undo before anything is looked at, for what its rows are and not what changed since (friend map: a
   * hangout by call, which cannot come back since a hangout is in person); null to go on.
   */
  refusal?(changes: readonly LoggedChange[]): UndoRefusal | null;
  /**
   * What an undo would take away that something points at now (friend map: an account added by hand that a message
   * or a call has been put on since), refused with what has changed since and in the same words, after it.
   */
  inUse?(changes: readonly LoggedChange[], log: ChangeReader): UndoConflict[];
  /** What an undo is refused for when a row put back in one of these tables points at something gone since, by table. */
  references?: Readonly<Record<string, UndoConflict>>;
  /**
   * The tables whose references an undo checks once its rows are back (those that point at what a changeset adds or
   * deletes: checking the rest could only find what was broken before), and what the broken ones mean (friend map: a
   * hangout put back with someone gone since; someone it added who has been linked to since). A null refusal is said
   * by the table that points.
   */
  brokenReferences?: {
    tables: readonly string[];
    refusal(broken: readonly BrokenReference[], changes: readonly LoggedChange[], log: ChangeReader): UndoRefusal | null;
  };
  /**
   * Told once an undo has put its rows back, inside the undo's changeset (what it writes is the undo's too), so it
   * works out again what its rules keep of them (friend map: People.settle, for the people the rows are about).
   */
  putBack?(changes: readonly LoggedChange[]): void;
}

/** Where an edit came from and what it was, for its changeset. */
export interface ChangeMeta {
  surface: ChangeSurface;
  /** What was done, in a few words. */
  action: string;
  /** The captain's words, when an agent passes them. */
  description?: unknown;
  /** The backup taken just before, by file name. */
  backup?: string | null;
  /**
   * Adds to this changeset rather than making one, so one instruction that
   * takes several edits is undone as one: only the newest changeset, from the
   * same surface, neither an undo nor undone.
   */
  into?: number;
}

/** What an edit returned, and the changeset it made (null when it changed nothing). */
export interface Recorded<T> {
  value: T;
  changeset: number | null;
}

/** Something a changeset changed that has been changed again since, so it can't be undone. */
export interface UndoConflict {
  /** The person, when it is about one. */
  personId: number | null;
  /** Who or what: a person's name, or "the tag x". */
  name: string;
  /** What was changed since: "tags", "location", "name"... */
  what: string;
}

/** An undo refused: what was changed since, by whom. */
export class UndoConflictError extends UnavailableError {
  readonly conflicts: UndoConflict[];
  constructor(changeset: number, conflicts: UndoConflict[], why = "changed again since") {
    super(`can't undo #${changeset}: ${why}: ${describeConflicts(conflicts)}`);
    this.conflicts = conflicts;
  }
}

interface ChangesetRow {
  id: number;
  at: number;
  surface: ChangeSurface;
  action: string;
  description: string | null;
  backup: string | null;
  summary_json: string;
  undoes: number | null;
  undone_by: number | null;
}

/** What a changeset changed, as it is stored with it (summary_json). */
interface Summary {
  people: PersonChange[];
  other: string[];
}

export class Changes {
  private readonly db: Db;
  /** Hears the tables a changeset meaningfully changed after it is made (an undo's too), once its transaction has committed: the calendar's push (archive/index.ts). */
  private readonly afterChange: ((tables: string[]) => void) | undefined;
  /** The logged tables its database has. */
  private readonly tables: ReadonlySet<string>;
  /** The logged tables' specs, as its database has them (specsIn). */
  private readonly specs: Readonly<Record<string, TableSpec>>;
  /** How its owner says what a changeset changed, and what an undo means beyond putting rows back. */
  private readonly describer: ChangeDescriber | undefined;
  /** What the describer's hooks are lent of this log. */
  private readonly reader: ChangeReader;

  /** `tables`: the tables it logs, its owner's, each with its key and the columns kept; `describe`, how their changes are said. */
  constructor(db: Db, { tables, describe, afterChange }: {
    tables: Readonly<Record<string, TableSpec>>; describe?: ChangeDescriber; afterChange?: (tables: string[]) => void;
  }) {
    this.db = db;
    this.afterChange = afterChange;
    this.describer = describe;
    this.specs = specsIn(db, tables);
    this.tables = installTriggers(db, this.specs);
    this.reader = { now: (change) => this.now(change.tbl, change.key), conflictOf: (change, row) => this.conflictOf(change, row) };
  }

  /**
   * Runs `work` (one or more edits) as one changeset, in one
   * transaction: every row it changes is logged. An edit that changes nothing
   * leaves no changeset. Inside another changeset, `work` joins that one; with
   * `into`, it is added to that changeset (see ChangeMeta).
   */
  record<T>(meta: ChangeMeta & { undoes?: number }, work: () => T): Recorded<T> {
    const description = cleanDescription(meta.description);
    const action = meta.action.trim();
    if (!action) throw new InvalidInputError("a change needs an action");
    let tables: string[] = [];
    const recorded = transaction(this.db, () => {
      const current = this.current();
      if (current !== null) return { value: work(), changeset: current };
      let id: number;
      if (meta.into !== undefined) {
        const joined = this.row(meta.into);
        const newest = (this.db.prepare("SELECT max(id) AS id FROM changeset").get() as { id: number }).id;
        if (joined.id !== newest) throw new InvalidInputError(`only the newest changeset can take more, and that is #${newest}, not #${joined.id}`);
        if (joined.undone_by !== null || joined.undoes !== null || joined.surface !== meta.surface) {
          throw new InvalidInputError(`#${joined.id} can't take more: it ${joined.undone_by !== null ? "was undone" : joined.undoes !== null ? "is an undo" : `was made in the ${joined.surface}`}`);
        }
        id = joined.id;
        this.db.prepare("UPDATE changeset SET action = action || '; ' || ?, description = coalesce(?, description) WHERE id = ?").run(action, description, id);
      } else {
        id = Number(this.db
          .prepare("INSERT INTO changeset (at, surface, action, description, backup, summary_json, undoes) VALUES (?, ?, ?, ?, ?, '{}', ?)")
          .run(Date.now(), meta.surface, action, description, meta.backup ?? null, meta.undoes ?? null).lastInsertRowid);
      }
      this.db.prepare("INSERT INTO temp.change_context (changeset_id) VALUES (?)").run(id);
      let value: T;
      try {
        value = work();
      } finally {
        this.db.exec("DELETE FROM temp.change_context");
      }
      const changes = this.collapse(id);
      tables = [...new Set(changes.filter((change) => meaningful(change, this.specs)).map((change) => change.tbl))];
      if (tables.length === 0) {
        this.db.prepare("DELETE FROM changeset WHERE id = ?").run(id);
        return { value, changeset: null };
      }
      this.db.prepare("UPDATE changeset SET summary_json = ? WHERE id = ?").run(JSON.stringify(this.summarize(changes)), id);
      if (meta.undoes !== undefined) this.db.prepare("UPDATE changeset SET undone_by = ? WHERE id = ?").run(id, meta.undoes);
      return { value, changeset: id };
    });
    // Once the outermost transaction has committed, and only when something changed.
    if (recorded.changeset !== null && !this.db.isTransaction) this.afterChange?.(tables);
    return recorded;
  }

  /** The newest changesets first (each with its first few people); with `tables`, only those that changed a row of one. */
  list({ limit = 50, tables }: { limit?: number; tables?: readonly string[] } = {}): ChangesetInfo[] {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new InvalidInputError("limit is a whole number from 1");
    const only = tables ? "WHERE id IN (SELECT changeset_id FROM change_row WHERE tbl IN (SELECT value FROM json_each(?)))" : "";
    return (this.db.prepare(`SELECT * FROM changeset ${only} ORDER BY id DESC LIMIT ?`).all(...(tables ? [JSON.stringify(tables)] : []), limit) as unknown as ChangesetRow[])
      .map((row) => info(row, LISTED_PEOPLE));
  }

  /** The tables changeset `id` changed rows of. */
  tablesOf(id: number): string[] {
    this.row(id);
    return (this.db.prepare("SELECT DISTINCT tbl FROM change_row WHERE changeset_id = ? ORDER BY tbl").all(id) as { tbl: string }[]).map((row) => row.tbl);
  }

  /** One changeset, with everyone it touched. */
  show(id: number): ChangesetInfo {
    return info(this.row(id), Infinity);
  }

  /**
   * Whether changeset `id` stands undone now, by the changeset that undid it (which stands itself: one whose undo was
   * undone stands again), as undo's refusal reads it; null when the log no longer has it (it keeps them KEEP_DAYS).
   * The tables' record reads its edits' standing from here (server/edits/edits.ts), so the two never disagree.
   */
  standing(id: number): { undoneBy: number | null } | null {
    const undoneBy = this.undoneByOf(id);
    return undoneBy === undefined ? null : { undoneBy };
  }

  /**
   * The changeset that undid changeset `id` and stands itself (so stands undone at any depth of undoes of undoes), null
   * while `id` stands, or undefined when the log no longer has it.
   */
  private undoneByOf(id: number): number | null | undefined {
    const row = this.db.prepare("SELECT undone_by FROM changeset WHERE id = ?").get(id) as { undone_by: number | null } | undefined;
    if (!row) return undefined;
    if (row.undone_by === null) return null;
    return this.undoneByOf(row.undone_by) === null ? row.undone_by : null;
  }

  /**
   * Undoes changeset `id`: every row it changed goes back to how it was, as a
   * changeset of its own. Refuses (UndoConflictError, naming who or what) when
   * its owner refuses it, when anything it set has changed since, or putting it
   * back would change anything else; and when it has been undone already (undo
   * that undo to do it again).
   */
  undo(id: number, meta: Omit<ChangeMeta, "action">): Recorded<ChangesetInfo> {
    this.row(id);
    const by = this.undoneByOf(id);
    if (by) throw new UnavailableError(`#${id} was undone by #${by}; undo #${by} to do it again`);
    const changes = this.changesOf(id);
    const refused = this.describer?.refusal?.(changes);
    if (refused) throw new UndoConflictError(id, refused.conflicts, refused.why);
    const conflicts = [...this.conflicts(changes), ...(this.describer?.inUse?.(changes, this.reader) ?? [])];
    if (conflicts.length > 0) throw new UndoConflictError(id, conflicts);
    const done = this.record({ ...meta, action: `undo #${id}`, undoes: id }, () => {
      // Rows go back in any order; their references are checked once all are back.
      this.db.exec("PRAGMA defer_foreign_keys = ON");
      this.putBack(changes);
      this.checkPutBack(id, changes);
      this.describer?.putBack?.(changes);
    });
    if (done.changeset === null) throw new UnavailableError(`#${id} changed nothing that can be put back`);
    return { value: this.show(done.changeset), changeset: done.changeset };
  }

  /**
   * Deletes changesets older than KEEP_DAYS. Returns how many went. Every open of the database asks this, a command's that
   * only reads too, and an import can hold the database for many minutes: so nothing is written unless one is old, and
   * with the database held past its wait they stay for the next open.
   */
  prune(now = Date.now()): number {
    const before = now - KEEP_DAYS * 24 * 60 * 60 * 1000;
    if (!this.db.prepare("SELECT 1 FROM changeset WHERE at < ? LIMIT 1").get(before)) return 0;
    try {
      return Number(this.db.prepare("DELETE FROM changeset WHERE at < ?").run(before).changes);
    } catch (error) {
      if (heldPastWait(error as Error)) return 0;
      throw error;
    }
  }

  // --- recording

  /** The changeset being recorded on this connection, if any. */
  private current(): number | null {
    return (this.db.prepare("SELECT changeset_id FROM temp.change_context").get() as { changeset_id: number } | undefined)?.changeset_id ?? null;
  }

  /** Keeps one row per changed row, its first before and last after, and drops those that end as they began. */
  private collapse(id: number): Change[] {
    const net = new Map<string, { tbl: string; key: string; before: string | null; after: string | null }>();
    for (const row of this.db
      .prepare("SELECT tbl, row_key, before_json, after_json FROM change_row WHERE changeset_id = ? ORDER BY id")
      .all(id) as { tbl: string; row_key: string; before_json: string | null; after_json: string | null }[]) {
      const at = `${row.tbl}\n${row.row_key}`;
      const seen = net.get(at);
      if (seen) seen.after = row.after_json;
      else net.set(at, { tbl: row.tbl, key: row.row_key, before: row.before_json, after: row.after_json });
    }
    this.db.prepare("DELETE FROM change_row WHERE changeset_id = ?").run(id);
    const insert = this.db.prepare("INSERT INTO change_row (changeset_id, tbl, row_key, before_json, after_json) VALUES (?, ?, ?, ?, ?)");
    const kept: Change[] = [];
    for (const row of net.values()) {
      if (row.before === row.after) continue;
      insert.run(id, row.tbl, row.key, row.before, row.after);
      kept.push({ tbl: row.tbl, key: row.key, before: parse(row.before), after: parse(row.after) });
    }
    return kept;
  }

  private changesOf(id: number): Change[] {
    return (this.db
      .prepare("SELECT tbl, row_key, before_json, after_json FROM change_row WHERE changeset_id = ? ORDER BY id")
      .all(id) as { tbl: string; row_key: string; before_json: string | null; after_json: string | null }[])
      .map((row) => ({ tbl: row.tbl, key: row.row_key, before: parse(row.before_json), after: parse(row.after_json) }));
  }

  private row(id: number): ChangesetRow {
    if (!Number.isSafeInteger(id)) throw new InvalidInputError("give a changeset number");
    const row = this.db.prepare("SELECT * FROM changeset WHERE id = ?").get(id) as ChangesetRow | undefined;
    if (!row) throw new NotFoundError(`no changeset #${id} (they are kept for ${KEEP_DAYS} days)`);
    return row;
  }

  // --- undoing

  /** A row as it is now, with the columns a changeset logs; null when there is no such row. */
  private now(tbl: string, key: string): Row | null {
    const spec = this.specs[tbl];
    const values = JSON.parse(key) as unknown[];
    return (this.db
      .prepare(`SELECT ${[...spec.key, ...spec.columns].join(", ")} FROM ${tbl} WHERE ${spec.key.map((k) => `${k} = ?`).join(" AND ")}`)
      .get(...(values as (string | number)[])) as Row | undefined) ?? null;
  }

  /** What in `changes` is not as the changeset left it. */
  private conflicts(changes: Change[]): UndoConflict[] {
    const found: UndoConflict[] = [];
    for (const change of changes) {
      const spec = this.specs[change.tbl];
      if (!spec) {
        found.push(this.describer?.gone?.(change) ?? { personId: null, name: `a ${change.tbl} row`, what: "kept as it no longer is" });
        continue;
      }
      if (spec.lenient) continue;
      if (!same(this.now(change.tbl, change.key), change.after, checked(change, spec))) found.push(this.conflictOf(change, change.after ?? change.before!));
    }
    return found;
  }

  /** Puts every row back as it was before the changeset: added rows are deleted, changed rows set back, deleted rows made again. */
  private putBack(changes: Change[]): void {
    for (const change of changes.filter((c) => c.before === null)) {
      const spec = this.specs[change.tbl];
      if (spec.lenient && !same(this.now(change.tbl, change.key), change.after, checked(change, spec))) continue;
      const values = JSON.parse(change.key) as (string | number)[];
      this.db.prepare(`DELETE FROM ${change.tbl} WHERE ${spec.key.map((k) => `${k} = ?`).join(" AND ")}`).run(...values);
    }
    for (const change of changes.filter((c) => c.before !== null && c.after !== null)) {
      const spec = this.specs[change.tbl];
      const now = this.now(change.tbl, change.key);
      if (!now) continue;
      const before = change.before!;
      // What it changed goes back, and a loose column only if nothing has changed it since; the rest is as it is now.
      const columns = [...checked(change, spec), ...spec.loose.filter((c) => Object.hasOwn(before, c) && before[c] !== change.after![c] && now[c] === change.after![c])];
      if (columns.length === 0) continue;
      const values = JSON.parse(change.key) as (string | number)[];
      this.db
        .prepare(`UPDATE ${change.tbl} SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE ${spec.key.map((k) => `${k} = ?`).join(" AND ")}`)
        .run(...columns.map((c) => before[c]), ...values);
    }
    for (const change of changes.filter((c) => c.after === null)) {
      const spec = this.specs[change.tbl];
      const columns = [...spec.key, ...spec.columns].filter((c) => Object.hasOwn(change.before!, c));
      this.db
        .prepare(`INSERT ${spec.lenient ? "OR IGNORE " : ""}INTO ${change.tbl} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
        .run(...columns.map((c) => change.before![c]));
    }
  }

  /**
   * Refuses the undo (it rolls back) when putting the rows back changed any row
   * the changeset did not (a tag it added, deleted with everyone given it since),
   * or left a reference broken (a person it added who has been given an account since).
   */
  private checkPutBack(id: number, changes: Change[]): void {
    const current = this.current()!;
    const expected = new Map(changes.map((c) => [`${c.tbl}\n${c.key}`, c]));
    const collateral: UndoConflict[] = [];
    for (const done of this.collapse(current)) {
      const spec = this.specs[done.tbl];
      if (spec.lenient) continue;
      const change = expected.get(`${done.tbl}\n${done.key}`);
      if (!change || !same(done.after, change.before, checked(change, spec))) collateral.push(this.conflictOf(done, done.before ?? done.after!));
    }
    if (collateral.length > 0) throw new UndoConflictError(id, collateral, "putting it back would also change what was done since");
    // Only the tables its owner names: the rest could not have been broken by putting rows back.
    const references = this.describer?.references ?? {};
    const brokenReferences = this.describer?.brokenReferences;
    const broken = [...(brokenReferences?.tables ?? []), ...Object.keys(references)]
      .filter((table) => this.tables.has(table))
      .flatMap((table) => this.db.prepare(`PRAGMA foreign_key_check(${table})`).all() as unknown as BrokenReference[]);
    if (broken.length === 0) return;
    // A row put back that points at something deleted since, in the words its owner gave for its table (an item's tag whose tag is gone).
    const referenced = broken.find((row) => Object.hasOwn(references, row.table));
    if (referenced) throw new UndoConflictError(id, [references[referenced.table]!]);
    const refused = brokenReferences?.refusal(broken, changes, this.reader) ?? {
      conflicts: [{ personId: null, name: `a ${broken[0].table} row`, what: `it points at a ${broken[0].parent} that is not there` }],
      why: "putting it back would leave a reference broken",
    };
    throw new UndoConflictError(id, refused.conflicts, refused.why);
  }

  /** Who or what a changed row is about, for an undo that is refused: in its describer's words, or by its table. */
  private conflictOf(change: Change, row: Row): UndoConflict {
    return this.describedConflict(change, row) ?? { personId: null, name: change.tbl, what: "changed" };
  }

  /** Who or what a changed row of a logged table is about, in its describer's words; null without one. */
  private describedConflict(change: Change, row: Row): UndoConflict | null {
    const spec = this.specs[change.tbl];
    if (!this.describer?.conflictOf || !spec) return null;
    const now = this.now(change.tbl, change.key);
    const changedSince = now && change.after ? checked(change, spec).filter((c) => now[c] !== change.after![c]) : [];
    return this.describer.conflictOf(change, row, { now, changedSince });
  }

  // --- showing

  /** Each person's before and after for what changed, and what else changed, in its describer's words, from the rows and the tables as they are now (just after the changeset). */
  private summarize(changes: Change[]): Summary {
    return { people: this.describer?.people?.(changes) ?? [], other: this.describer?.lines?.(changes) ?? [] };
  }
}

/** Some words of the captain's, quoted for a summary line, cut at 80 characters; (none) for none. */
export function quoted(value: unknown): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text) return "(none)";
  return `"${text.length > 80 ? `${text.slice(0, 79)}…` : text}"`;
}

/** Whether a change is worth a changeset: not a lenient row, nor only a loose column (when someone was last edited, say). */
function meaningful(change: Change, specs: Readonly<Record<string, TableSpec>>): boolean {
  const spec = specs[change.tbl];
  return spec !== undefined && !spec.lenient && (change.before === null || change.after === null || checked(change, spec).length > 0);
}

/**
 * The columns a change set, which an undo checks and puts back: for a row it changed, those it changed (but loose
 * ones); for a row it added or deleted, all it was logged with (but loose ones). A row logged before a column was
 * added, or made by a migration with only some columns, says nothing of the rest.
 */
function checked(change: Change, spec: TableSpec): string[] {
  const logged = (change.before ?? change.after)!;
  const columns = spec.columns.filter((c) => !spec.loose.includes(c) && Object.hasOwn(logged, c));
  return change.before && change.after ? columns.filter((c) => change.before![c] !== change.after![c]) : columns;
}

/** Whether a row now is as `then` (both there, or both not), on these columns. */
function same(now: Row | null, then: Row | null, columns: readonly string[]): boolean {
  if (now === null || then === null) return now === then;
  return columns.every((c) => now[c] === then[c]);
}

function parse(json: string | null): Row | null {
  return json === null ? null : (JSON.parse(json) as Row);
}

/** A changeset as the API gives it, with at most `people` of the people it touched. */
function info(row: ChangesetRow, people: number): ChangesetInfo {
  const summary = JSON.parse(row.summary_json) as Partial<Summary>;
  const touched = summary.people ?? [];
  return {
    id: row.id,
    at: row.at,
    surface: row.surface,
    action: row.action,
    description: row.description,
    backup: row.backup,
    undoes: row.undoes,
    undoneBy: row.undone_by,
    people: touched.slice(0, people),
    peopleCount: touched.length,
    other: summary.other ?? [],
  };
}

/** The captain's words for a changeset: trimmed, single-spaced, at most DESCRIPTION_MAX; null for none. */
function cleanDescription(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new InvalidInputError("a description is text");
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length > DESCRIPTION_MAX) throw new InvalidInputError(`a description is at most ${DESCRIPTION_MAX} characters`);
  return clean || null;
}

/** "Ada Sample (tags), Bruno Placeholder (location, name), the tag "x" (tags)", at most a dozen, then how many more. */
export function describeConflicts(conflicts: UndoConflict[]): string {
  const merged = new Map<string, { name: string; what: Set<string> }>();
  for (const c of conflicts) {
    const at = c.personId === null ? c.name : `person:${c.personId}`;
    const entry = merged.get(at) ?? { name: c.personId === null ? c.name : `${c.name} [person ${c.personId}]`, what: new Set<string>() };
    for (const what of c.what.split(", ")) entry.what.add(what);
    merged.set(at, entry);
  }
  const entries = [...merged.values()].map((e) => `${e.name} (${[...e.what].join(", ")})`);
  return entries.length > 12 ? `${entries.slice(0, 12).join("; ")}; and ${entries.length - 12} more` : entries.join("; ");
}
