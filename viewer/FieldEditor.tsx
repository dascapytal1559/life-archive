// The one field editor (viewer/editWire.ts; server/edits/): a value of a row the table's owner lets be edited, drawn as
// it always is, with a pen button that turns it into its editor (a press anywhere on the value does too); Enter or
// leaving the editor saves, Escape puts it back, and either way the focus comes back to the pen. The drawer uses it for
// every field it edits, opened from the Calendar or from the table alike, so a table edits the same wherever it is
// drawn. A value the captain has corrected carries a small "edited" mark, what its source said on hovering it. A field
// this row cannot have changed (an imported call's time) is drawn as it always is, with why in its title; a field no
// table edits is never wrapped at all, so it looks as it did.
//
// The editors themselves: FieldInputs.tsx (a time, a number, a choice, a text, a note) and FieldPickers.tsx (people,
// tags). An open editor tells the place it is in (editing.ts), so the drawer around it holds its Escape for it.
//
// Times are the archive's wall clock, in its time zone (src/time.ts, set from the page's settings), whatever the
// browser's. A note's words are content: they are read only when its editor opens, and the read is kept in the trail.

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ChoiceEditor, DateTimeEditor, NoteEditor, NumberEditor, TextEditor } from "./FieldInputs.tsx";
import { PeopleEditor, TagsEditor } from "./FieldPickers.tsx";
import { useEditorOpen } from "./editing.ts";
import { editValueText, type EditField, type EditValue, type FieldState } from "./editWire.ts";
import "./edit.css";
import { Button } from "./ui/button.tsx";

export { TextInput } from "./FieldInputs.tsx";
export { PeoplePicker, TagsPicker } from "./FieldPickers.tsx";

interface Props {
  kind: string;
  rowId: string;
  field: EditField;
  state: FieldState | undefined;
  people: Record<number, string>;
  /** The value as the table draws it. */
  children: ReactNode;
  /** Saves `value`: resolves once saved, rejects with why it was not. */
  onSave: (value: EditValue) => Promise<void>;
}

/** Whether the focus is nowhere: where it falls when what held it (an editor just closed) has gone from the page. */
const focusLost = (): boolean => document.activeElement === null || document.activeElement === document.body;

/** A field's value, to be edited with its pen, or a press on it (see the top). */
export function EditableField({ kind, rowId, field, state, people, children, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  /** A field this row keeps as it is, tapped: why, under it. */
  const [why, setWhy] = useState(false);
  const pen = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  // The editor closed, saved or put back, with the focus in it: the focus comes back to the pen, as a popup's does to
  // its button. One that closed as the focus left it for somewhere else leaves it there.
  useEffect(() => {
    if (wasEditing.current && !editing && focusLost()) pen.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (!state) return <>{children}</>;
  if (state.locked) {
    // Hovering it says why on a wide screen; a tap says so under it, as a phone has no hover; and a screen reader
    // hears it after the value, whichever.
    return (
      <span className="edit__locked" title={`Not editable: ${state.locked}`} data-why={`Not editable: ${state.locked}`} onClick={() => setWhy(!why)}>
        {children}
        {why ? <span className="edit__status edit__why">Not editable: {state.locked}</span> : <span className="console__sr"> Not editable: {state.locked}</span>}
      </span>
    );
  }

  if (editing) return <OpenEditor kind={kind} rowId={rowId} field={field} state={state} people={people} onSave={onSave} onDone={() => setEditing(false)} />;
  const edited = state.original !== undefined;
  const title = `Edit ${field.label.toLowerCase()}${edited ? ` (edited: it was ${editValueText(field, state.original!, people)})` : ""}`;
  const open = (event: MouseEvent) => {
    event.stopPropagation();
    setEditing(true);
  };
  /** A press on the value, but not on a control inside it (the pen opens by its own press; a chip does what it does). */
  const pressed = (event: MouseEvent<HTMLElement>) => {
    const control = (event.target as Element).closest("button, a");
    if (!(control && event.currentTarget.contains(control))) open(event);
  };
  return (
    // Not a control itself: the value may hold controls of its own (a person's chip narrows the table to them), which
    // a button around them would hide. The pen is the way in by keyboard; a press anywhere else on the value is a
    // pointer's way in, as it always was.
    <span className="edit" data-part="edit" onClick={pressed}>
      <span className="edit__value">{field.input === "note" ? (state.has ? "Has a note" : <span className="table__dim">No note</span>) : children}</span>
      {edited && (
        <span className="edit__mark" data-was={`Was ${editValueText(field, state.original!, people)}`}>
          edited
        </span>
      )}
      <Button ref={pen} className="edit__pen" part="edit-open" label={title} title={title} onPress={open}>
        ✎
      </Button>
    </span>
  );
}

/**
 * A field's editor, open: the drawer's once its value is clicked, and a grid cell's (VirtualTable.tsx) as it is
 * clicked. Saving says so, and why it was not saved; `onDone` once it is saved or put back.
 */
export function OpenEditor({ kind, rowId, field, state, people, onSave, onDone }: Omit<Props, "children" | "state"> & { state: FieldState; onDone: () => void }) {
  useEditorOpen();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const save = (value: EditValue) => {
    setSaving(true);
    setFailed(null);
    onSave(value).then(
      () => (setSaving(false), onDone()),
      (error: Error) => (setSaving(false), setFailed(error.message)),
    );
  };
  return (
    <div className="edit edit--open">
      <Editor kind={kind} rowId={rowId} field={field} state={state} people={people} saving={saving} onSave={save} onCancel={onDone} />
      {saving && <span className="edit__status">Saving…</span>}
      {failed && (
        <span className="edit__status edit__status--failed" role="alert">
          Not saved: {failed}
        </span>
      )}
    </div>
  );
}

interface EditorProps {
  kind: string;
  rowId: string;
  field: EditField;
  state: FieldState;
  people: Record<number, string>;
  saving: boolean;
  onSave: (value: EditValue) => void;
  onCancel: () => void;
}

/** The field's own editor; it saves once (a blur after Enter does nothing more), and again once a save has failed. */
function Editor({ kind, rowId, field, state, people, saving, onSave, onCancel }: EditorProps) {
  const done = useRef(false);
  const once = (value: EditValue) => {
    if (done.current || saving) return;
    done.current = true;
    onSave(value);
  };
  useEffect(() => {
    if (!saving) done.current = false;
  }, [saving]);

  const given = { field, value: state.value, onSave: once, onCancel };
  switch (field.input) {
    case "datetime":
      return <DateTimeEditor {...given} />;
    case "minutes":
    case "hours":
    case "number":
      return <NumberEditor {...given} />;
    case "choice":
      return <ChoiceEditor {...given} />;
    case "people":
      return <PeopleEditor kind={kind} {...given} people={people} />;
    case "note":
      return <NoteEditor kind={kind} rowId={rowId} field={field} has={state.has ?? false} onSave={once} onCancel={onCancel} />;
    case "text":
      return <TextEditor kind={kind} {...given} />;
    case "tags":
      return <TagsEditor kind={kind} {...given} />;
  }
}
