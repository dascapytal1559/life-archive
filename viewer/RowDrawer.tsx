// The drawer: one row, opened from the table, with everything the viewer may say of it (/life-archive/api/:kind/row,
// RowDetail): each column's value under its name, what the table has no column for, and the other tabs narrowed to
// it ("Messages that day", "Calls with them"), and, opened from the Calendar, the row in its own table. In the seam's
// sheet (ui/sheet.tsx): at the right on a wide screen, from the bottom on a phone; the focus moves into it as it opens
// and back to the row (or card) as it closes; ✕ or Escape closes it. Metadata only, as everything the viewer shows,
// until the captain asks for what is behind the row (a module's conversation or chat, a logbook entry's note): only
// then is any of its content read, through the archive's logged path, in a dialog over it which Escape closes first. What a table's rows have behind them is its owner's to draw (rowContent.ts), and the drawer names no table.
// Under a calendar row's fields, what the loaded modules draw beside it by its key (alongside.tsx: photos attached to it).
//
// A row of a table its owner lets be edited is edited here (FieldEditor.tsx, server/edits/), the same whether the
// drawer was opened from the Calendar or from the table, and the same as in the table's cells (CellEdit.tsx), as the captain asked ("the same table has the same
// permissions everywhere"): a click on a value edits it, Enter or leaving it saves, Escape puts it back (and the drawer
// stays: editing.ts); under the fields, what was saved or why it was not, with an Undo, and the row's record of edits,
// each of which can be undone. A field only the editor knows (a workout's note, whether a habit was done) is a field of
// its own at the foot. A row of the captain's own (KindSpec's `own`: a hangout, a call he logged) has Delete at the very
// foot, asked once more; it leaves the table, and the Undo said in its place brings it back. An imported row says it is
// never deleted, and why. On a phone (narrower than CellEdit.tsx's EDIT_IN_PLACE) the drawer only reads, as the captain
// has it ("phone read only"): every value drawn as the table draws it, and no Undo and no Delete.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import "./add.css";
import { fetchEdits, fetchEditState, fetchRow, postDelete, postEdit, postUndo } from "./api.ts";
import { useEditInPlace } from "./CellEdit.tsx";
import { TextContent } from "./contentFrame.tsx";
import { EditorsContext, useEditors } from "./editing.ts";
import { EditableField } from "./FieldEditor.tsx";
import { dateText, timeText } from "./format.ts";
import { rowContentOf } from "./rowContent.ts";
import { EntryAlongside } from "./alongside.tsx";
import { Sheet, useSheetSide } from "./ui/sheet.tsx";
import { CellView, type PersonLink } from "./VirtualTable.tsx";
import { editChangeText, editValueText, type EditDone, type EditField, type EditRecord, type EditState, type EditValue } from "./editWire.ts";
import type { KindSpec, PlaceLink, Row, RowDetail, ViewLink } from "./wire.ts";
import { Button } from "./ui/button.tsx";

interface Props {
  spec: KindSpec;
  id: string;
  onClose: () => void;
  /** Narrow the tab to the rows whose `filter` is `value` (a person's name, a chat), as the table's cells do. */
  onNarrow: (filter: string, value: string) => void;
  /**
   * Where a person's chip goes instead of narrowing (the Calendar's: where the card's module says, friend map's their
   * panel in Friend Map), or null for their names as plain words (the Calendar's card of a module that says nothing).
   */
  person?: PersonLink | null;
  /** Open another tab, narrowed (a ViewLink). */
  onView: (link: ViewLink) => void;
  /** Whether a link has somewhere to go; one that has not is left out. */
  canView: (link: ViewLink) => boolean;
  /** Opens the row in its own table, for a drawer opened elsewhere (a Calendar card). */
  onTable?: (row: Row) => void;
  /** Opens a page of the console beyond the tables (a person's panel in Friend Map); none where there is no console. */
  onPlace?: (place: PlaceLink) => void;
  /** Hears that an edit (or its undo) changed row `row` (its id before it), so what drew it (the table, the Calendar) reads it again, and with `done`, where it is now. */
  onEdited?: (row: string, done: EditDone) => void;
  /** Hears that what a module draws beside the row changed what it says (alongside.tsx's `reread`), so what drew it reads it again too. */
  onReread?: () => void;
  /** Bumped when the row was edited elsewhere (in its cell), so the drawer reads it again. */
  refresh?: number;
}

/** What is said of the last edit: saved (with its Undo), undone, or nothing changed; the drawer's, and the table's for an edit in a cell. */
export interface Said {
  text: string;
  undo: number | null;
  failed?: boolean;
}

/** "Saved. When: 7 Mar 2026 8:00 pm", of `field` given `value` (a note's words never said), people by `names`. */
export function savedText(field: EditField, value: EditValue, names: Readonly<Record<number, string>>): string {
  return `Saved. ${field.label}${field.input === "note" ? " changed" : `: ${editValueText(field, value, names)}`}`;
}

export function RowDrawer({ spec, id: openedId, onClose, onNarrow, person, onView, canView, onTable, onPlace, onEdited, onReread, refresh = 0 }: Props) {
  /** The row's id now: an edit can give it another (a call given other people), or take it from the table. */
  const [id, setId] = useState(openedId);
  const [detail, setDetail] = useState<RowDetail | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [edits, setEdits] = useState<EditState | null>(null);
  const [record, setRecord] = useState<EditRecord[]>([]);
  const [said, setSaid] = useState<Said | null>(null);
  /** The row left its table with an edit (a habit no longer done); its Undo may bring it back. */
  const [gone, setGone] = useState(false);
  /** Bumped to read the row again after an edit. */
  const [reads, setReads] = useState(0);
  /** What is behind the row is open over the page: asked for, on this row. */
  const [reading, setReading] = useState(false);
  const editable = (spec.edits?.length ?? 0) > 0;

  /** The table and row the drawer last showed, as it opened them or as an edit moved it. */
  const showing = useRef(`${spec.kind}\n${openedId}`);
  useEffect(() => {
    const opened = `${spec.kind}\n${openedId}`;
    if (opened === showing.current) return;
    showing.current = opened;
    setId(openedId);
    setSaid(null);
    setGone(false);
  }, [spec.kind, openedId]);

  useEffect(() => {
    if (gone) return;
    const abort = new AbortController();
    if (reads === 0) setDetail(null);
    setError(null);
    setReading(false);
    fetchRow(spec.kind, id, abort.signal)
      .then(setDetail)
      .catch((e: Error) => abort.signal.aborted || setError(e));
    if (editable) {
      // A table its owner edits, but a server that cannot (the static demo), answers no fields: the row is only read.
      fetchEditState(spec.kind, id, abort.signal).then(setEdits, () => abort.signal.aborted || setEdits(null));
      fetchEdits(spec.kind, id, abort.signal).then((answer) => setRecord(answer.edits), () => abort.signal.aborted || setRecord([]));
    }
    return () => abort.abort();
  }, [spec.kind, id, reads, gone, editable, refresh]);

  /** A desk's screen: the drawer edits. A phone's only reads. */
  const desk = useEditInPlace();
  const side = useSheetSide();
  /** The field editors open in it, which Escape is for before it is the drawer's. */
  const editors = useEditors();

  /** After an edit or an undo: the row read again by its id now, what drew it told, and what was done said. */
  const after = useCallback((done: EditDone, text: string, undo: number | null) => {
    setSaid({ text, undo });
    setGone(done.gone);
    if (!done.gone) {
      showing.current = `${spec.kind}\n${done.id}`;
      setId(done.id);
      setReads((n) => n + 1);
    }
    onEdited?.(id, done);
  }, [onEdited, spec.kind, id]);

  const reread = () => {
    setReads((n) => n + 1);
    onReread?.();
  };

  const save = (field: EditField) => async (value: EditValue) => {
    const done = await postEdit(spec.kind, id, field.key, value);
    if (done.edit === null) return setSaid({ text: `${field.label} is that already: nothing changed`, undo: null });
    after(done, savedText(field, value, { ...edits?.people, ...detail?.people, ...done.state?.people }), done.edit);
  };

  const undo = (edit: number) => {
    postUndo(edit).then(
      (done) => after(done, "Undone", null),
      (failed: Error) => setSaid({ text: `Not undone: ${failed.message}`, undo: null, failed: true }),
    );
  };

  /** Deletes the row (one of the captain's own): it leaves the table, and its Undo brings it back, unless the delete erases it. */
  const remove = () =>
    postDelete(spec.kind, id).then(
      (done) => after(done, `${title} ${spec.own?.erases ? "erased" : "deleted"}`, spec.own?.erases ? null : done.edit),
      (failed: Error) => setSaid({ text: `Not deleted: ${failed.message}`, undo: null, failed: true }),
    );

  const fieldOf = (key: string | undefined) => (key === undefined ? undefined : spec.edits?.find((field) => field.key === key));
  /** A value drawn as the table draws it, made editable when its table lets it be, at a desk. */
  const value = (key: string | undefined, drawn: ReactNode) => {
    const field = fieldOf(key);
    if (!desk || !field || !edits) return drawn;
    return (
      <EditableField kind={spec.kind} rowId={id} field={field} state={edits.fields[field.key]} people={{ ...detail?.people, ...edits.people }} onSave={save(field)}>
        {drawn}
      </EditableField>
    );
  };
  const shown = new Set([...spec.columns.map((c) => c.key), ...(detail?.more.flatMap((f) => (f.key ? [f.key] : [])) ?? [])]);
  const own = (spec.edits ?? []).filter((field) => !shown.has(field.key) && edits?.fields[field.key]);

  const title = spec.noun[0].charAt(0).toUpperCase() + spec.noun[0].slice(1);
  // What is behind the row: its plain text where its owner's detail says where it is read (a logbook entry's note), else
  // what its table's owner draws (friend map's chat, the AI usage module's conversation), else nothing.
  const content = detail?.read ? undefined : rowContentOf(spec.kind);
  const read = detail?.read?.label ?? content?.label;
  /** Undo, at a desk; none on a phone. */
  const undoing = desk ? undo : undefined;
  const body = (
    <>
      {gone && (
        <div className="drawer__body">
          <p className="drawer__note drawer__note--edit">
            This {spec.noun[0]} is no longer in the {spec.label} table.
          </p>
          <Saved said={said} onUndo={undoing} />
        </div>
      )}
      {!gone && error && <p className="viewer__error">{error.message}</p>}
      {!gone && !detail && !error && <p className="drawer__note">Loading…</p>}
      {!gone && detail && (
        <div className="drawer__body">
          <dl className="drawer__fields">
            {spec.columns.map((column) => (
              <Field key={column.key} label={column.label}>
                {value(column.key, <CellView column={column} cell={detail.row.cells[column.key] ?? null} people={detail.people} onNarrow={onNarrow} person={person} />)}
              </Field>
            ))}
            {detail.more.map((field, i) => (
              <Field key={`more-${i}`} label={field.label}>
                {value(field.key, <CellView column={field} cell={field.value} people={detail.people} onNarrow={onNarrow} person={person} />)}
              </Field>
            ))}
            {own.map((field) => (
              <Field key={`edit-${field.key}`} label={field.label}>
                {value(
                  field.key,
                  // A note is said to be there or not, its words never (they are content, read only in its editor).
                  field.input === "note" ? (
                    edits!.fields[field.key]!.has ? <span>Has a note</span> : <span className="table__dim">No note</span>
                  ) : (
                    <span>{editValueText(field, edits!.fields[field.key]!.value, edits!.people)}</span>
                  ),
                )}
              </Field>
            ))}
          </dl>
          <Saved said={said} onUndo={undoing} />
          {detail.calendarKey && <EntryAlongside entry={detail.calendarKey} table={spec.kind} reread={reread} />}
          {read && (
            <div className="drawer__read">
              <Button className="drawer__read-button" onPress={() => setReading(true)}>
                {read}
              </Button>
              <span className="drawer__read-note">Reads its words; each page read is kept in the trail of content reads.</span>
            </div>
          )}
          {(onTable || detail.views.some(canView) || Boolean(onPlace && detail.places?.length)) && (
            <nav className="drawer__views" aria-label="Open in another tab">
              {onTable && (
                <Button className="drawer__view drawer__view--table" onPress={() => onTable(detail.row)}>
                  Open in the {spec.label} table →
                </Button>
              )}
              {detail.views.filter(canView).map((link) => (
                <Button key={`${link.kind} ${link.label}`} className="drawer__view" onPress={() => onView(link)}>
                  {link.label} →
                </Button>
              ))}
              {onPlace && detail.places?.map((place) => (
                <Button key={`${place.place} ${place.label}`} className="drawer__view drawer__view--place" onPress={() => onPlace(place)}>
                  {place.label} →
                </Button>
              ))}
            </nav>
          )}
          {record.length > 0 && <Record record={record} onUndo={undoing} />}
          {desk && spec.own && edits?.delete && <Delete noun={spec.noun[0]} erases={spec.own.erases === true} locked={edits.delete.locked} onDelete={remove} />}
        </div>
      )}
      {reading &&
        (detail?.read ? (
          <TextContent url={detail.read.url} onClose={() => setReading(false)} />
        ) : (
          content?.open({ id: detail?.content ?? Number(id), onClose: () => setReading(false) })
        ))}
    </>
  );
  // An Escape that came down while a field's editor was open was the editor's (it put the value back): the drawer stays.
  return (
    <Sheet open title={title} part="drawer" side={side} onClose={onClose} holdEscape={editors.held}>
      <EditorsContext value={editors.report}>{body}</EditorsContext>
    </Sheet>
  );
}

/** What was done last, saved or not, with its Undo where there is one to give (and, under the table, a ✕ to put it away). */
export function Saved({ said, onUndo, onClose }: { said: Said | null; onUndo?: (edit: number) => void; onClose?: () => void }) {
  if (!said) return null;
  return (
    <p className={`drawer__saved${said.failed ? " drawer__saved--failed" : ""}`} role="status">
      {said.failed ? said.text : <>✓ {said.text}</>}
      {said.undo !== null && onUndo && (
        <Button className="drawer__undo" onPress={() => onUndo(said.undo!)}>
          Undo
        </Button>
      )}
      {onClose && (
        <Button className="drawer__said-close" label="Put it away" onPress={onClose}>
          ✕
        </Button>
      )}
    </p>
  );
}

/** The row's record of edits, newest first: each what it changed, from what to what, and its Undo while it stands (where there is one to give). */
function Record({ record, onUndo }: { record: EditRecord[]; onUndo?: (edit: number) => void }) {
  return (
    <details className="drawer__record">
      <summary>Edits ({record.length})</summary>
      <ol>
        {record.map((edit) => (
          <li key={edit.id}>
            <span>{editChangeText(edit)}</span>
            <span className="drawer__record-when">
              #{edit.id}, {dateText(edit.at)} {timeText(edit.at)}
            </span>
            {edit.final !== null ? <span className="drawer__record-undone table__dim" title={`No undo: ${edit.final}`}>{edit.final}</span> : edit.undone !== null ? <span className="drawer__record-undone table__dim" title={`Undone ${edit.undone}`}>Undone</span> : onUndo && (
              <Button className="drawer__undo" onPress={() => onUndo(edit.id)}>
                Undo
              </Button>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

/**
 * A row of the captain's own deleted, at the foot of its drawer: asked once more ("Delete this hangout?"), as it goes
 * from every page, and, for a table whose delete erases (OwnRows's `erases`), that nothing brings it back; a row that
 * is never deleted (an imported call) says why instead.
 */
function Delete({ noun, erases, locked, onDelete }: { noun: string; erases: boolean; locked: string | undefined; onDelete: () => Promise<void> }) {
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [noun]);
  if (locked !== undefined) return <p className="drawer__delete drawer__delete-why">Not deletable: {locked}.</p>;
  return (
    <div className="drawer__delete">
      {!sure ? (
        <Button className="drawer__delete-button" onPress={() => setSure(true)}>
          Delete this {noun}
        </Button>
      ) : (
        <>
          <span>{erases ? `Delete this ${noun} for good? Its words and edits are erased, and nothing brings them back.` : `Delete this ${noun}? It goes from every page; Undo brings it back.`}</span>
          <Button className="drawer__delete-button drawer__delete-button--sure" onPress={() => void onDelete().finally(() => setSure(false))}>
            Delete
          </Button>
          <Button className="drawer__undo" onPress={() => setSure(false)}>
            Keep it
          </Button>
        </>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="drawer__field">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
