// The record of the tables' edits (archive/coreDb.ts's table_edit): one row for each edit made through a table's owner
// (edits.ts), from the page or the CLI: when, where from and who, which row and field, what it was and became (values,
// never a note's words, and people by the owner's ids, named as the record is read), the owner's receipt (what its undo
// is given back), and the edit that undid it or that it undid. It is the captain's "every edit is recorded and
// undoable": an Undo right after the edit, and `npm run archive -- edits` (cli.ts) to read it and undo any of it.
// A row of his own added or deleted (`action`) is kept the same way, its field empty and the row's fields by key as
// what it was (a delete's) or became (an add's). A row taken out for good (a logbook entry erased, a workout deleted
// from the Fitness page) keeps only that each edit of it was: every value the record held of it is blanked, its bytes
// overwritten, and each of its edits marked erased, so none is offered an Undo and one asked is refused (erase). It is
// called as its module forgets the rows in the calendar (server/archive/index.ts's moduleCalendar: a forget is for
// good), and by the tables' edits for a delete its owner says is final (edits.ts), so no module has it to remember.

import { getMeta, overwriting, setMeta, transaction, type Db } from "../archive/db.ts";
import { NotFoundError } from "../errors.ts";
import type { EditRow } from "./editor.ts";
import type { EditAction, EditValue, RowValues } from "../../viewer/editWire.ts";

/** What an edit was and became: a field's value, or for an added or deleted row, its fields (null where there was no row). */
export type LoggedValue = EditValue | RowValues;

/** An edit as the record keeps it. */
export interface LoggedEdit {
  id: number;
  action: EditAction;
  at: number;
  surface: "app" | "cli";
  who: string | null;
  kind: string;
  row: EditRow;
  field: string;
  before: LoggedValue;
  after: LoggedValue;
  receipt: Record<string, unknown>;
  undoes: number | null;
  undoneBy: number | null;
  /** Its row was taken out for good (erase): its values are blanked, and it can never be undone. */
  erased: boolean;
}

interface StoredEdit {
  id: number;
  action: EditAction;
  at: number;
  surface: "app" | "cli";
  who: string | null;
  kind: string;
  module: string;
  origin: string;
  native_id: string;
  row_kind: string;
  field: string;
  before_json: string;
  after_json: string;
  receipt: string;
  undoes: number | null;
  undone_by: number | null;
  erased: number;
}

const editOf = (row: StoredEdit): LoggedEdit => ({
  id: row.id,
  action: row.action,
  at: row.at,
  surface: row.surface,
  who: row.who,
  kind: row.kind,
  row: { module: row.module, origin: row.origin, nativeId: row.native_id, kind: row.row_kind },
  field: row.field,
  before: JSON.parse(row.before_json) as LoggedValue,
  after: JSON.parse(row.after_json) as LoggedValue,
  receipt: JSON.parse(row.receipt) as Record<string, unknown>,
  undoes: row.undoes,
  undoneBy: row.undone_by,
  erased: row.erased === 1,
});

/** Rows' keys as erase's look and blank read them: a JSON list of [origin, native id]. */
const keysJson = (keys: readonly Pick<EditRow, "origin" | "nativeId">[]): string => JSON.stringify(keys.map((key) => [key.origin, key.nativeId]));

/** The edits of module ?2's rows whose keys are ?1 (keysJson) not yet marked erased: by the index of a row's key, a key at a time. */
const UNERASED = `SELECT e.id FROM json_each(?1) AS k JOIN table_edit AS e
  ON e.module = ?2 AND e.origin = k.value ->> 0 AND e.native_id = k.value ->> 1 WHERE e.erased = 0`;

/** The core's meta key holding the last edit number given (reserve). */
const LAST_EDIT = "last_table_edit";

export class EditLog {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  /**
   * A number for an edit about to be made, its own for good: taken before the owner is asked (its request ids and
   * audit name it), so two edits made at once never share one, and one that fails or changes nothing leaves its
   * number unused rather than handing it to the next (the core's meta keeps the last given).
   */
  reserve(): number {
    return transaction(this.db, () => {
      const given = Number(getMeta(this.db, LAST_EDIT) ?? 0);
      const kept = (this.db.prepare("SELECT coalesce(max(id), 0) AS id FROM table_edit").get() as { id: number }).id;
      const id = Math.max(given, kept) + 1;
      setMeta(this.db, LAST_EDIT, String(id));
      return id;
    });
  }

  /**
   * Keeps edit `id` (reserve's); with `undoes`, marks that edit undone by it. `erased`: an edit that takes its row out
   * for good (a final delete, or the undo of an add), kept already marked erased and with none of its values.
   */
  add(id: number, edit: Omit<LoggedEdit, "id" | "undoneBy" | "action" | "erased"> & { action?: EditAction; erased?: boolean }): number {
    const erased = edit.erased === true;
    this.db
      .prepare(`INSERT INTO table_edit (id, action, at, surface, who, kind, module, origin, native_id, row_kind, field, before_json, after_json, receipt, undoes, erased)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, edit.action ?? "edit", edit.at, edit.surface, edit.who, edit.kind, edit.row.module, edit.row.origin, edit.row.nativeId, edit.row.kind, edit.field,
        erased ? "null" : JSON.stringify(edit.before), erased ? "null" : JSON.stringify(edit.after), JSON.stringify(edit.receipt), edit.undoes, erased ? 1 : 0);
    if (edit.undoes !== null) this.db.prepare("UPDATE table_edit SET undone_by = ? WHERE id = ?").run(id, edit.undoes);
    return id;
  }

  /** Edit `id`; NotFoundError for none. */
  get(id: number): LoggedEdit {
    const row = this.db.prepare("SELECT * FROM table_edit WHERE id = ?").get(id) as StoredEdit | undefined;
    if (!row) throw new NotFoundError(`there is no edit #${id}`);
    return editOf(row);
  }

  /** The edits that undo edit `id`, the newest first (an undo, its undo undone, and an undo again). */
  undoesOf(id: number): LoggedEdit[] {
    return (this.db.prepare("SELECT * FROM table_edit WHERE undoes = ? ORDER BY id DESC").all(id) as unknown as StoredEdit[]).map(editOf);
  }

  /** The newest edits first: every table's, or one table's (`kind`), or one row's of it (`row`); older than `before` when given. */
  list({ kind, row, limit = 50, before }: { kind?: string; row?: Pick<EditRow, "module" | "origin" | "nativeId">; limit?: number; before?: number } = {}): LoggedEdit[] {
    const where: string[] = [];
    const params: Array<string | number> = [];
    if (kind !== undefined) where.push("kind = ?") && params.push(kind);
    if (row !== undefined) where.push("module = ? AND origin = ? AND native_id = ?") && params.push(row.module, row.origin, row.nativeId);
    if (before !== undefined) where.push("id < ?") && params.push(before);
    return (this.db.prepare(`SELECT * FROM table_edit ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`).all(...params, limit) as unknown as StoredEdit[]).map(editOf);
  }

  /**
   * Module `module`'s rows `keys` taken out for good: every edit of them kept holds none of their values, their bytes
   * overwritten (overwriting), and is marked erased; how many edits were. One transaction. When the record holds no
   * unmarked edit of them (a row never edited, or erased already: the tables' edits erase again what the calendar's
   * forget did) it is one look by the index of a row's key, and nothing is written or checkpointed.
   */
  erase(module: string, keys: readonly Pick<EditRow, "origin" | "nativeId">[]): number {
    if (keys.length === 0) return 0;
    const json = keysJson(keys);
    if (this.db.prepare(`${UNERASED} LIMIT 1`).get(json, module) === undefined) return 0;
    return overwriting(this.db, () =>
      transaction(this.db, () =>
        Number(this.db.prepare(`UPDATE table_edit SET before_json = 'null', after_json = 'null', erased = 1 WHERE id IN (${UNERASED})`).run(json, module).changes),
      ),
    );
  }

  /** A row's key changed by an edit (a logged call given other people): its earlier edits follow it, so its record and undo still find it. */
  moveRow(from: Pick<EditRow, "module" | "origin" | "nativeId">, to: Pick<EditRow, "origin" | "nativeId">): void {
    this.db.prepare("UPDATE table_edit SET origin = ?, native_id = ? WHERE module = ? AND origin = ? AND native_id = ?").run(to.origin, to.nativeId, from.module, from.origin, from.nativeId);
  }
}
