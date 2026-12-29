// The field editors of one value (FieldEditor.tsx's Editor opens them): a time on a date, a number, a choice, a text and
// a note, each saving by Enter or by the focus leaving it and putting the value back by Escape. A number, a choice and a
// text with suggestions are the seam's controls (viewer/ui/); a plain or long text, a note and a date and time are the
// platform's own inputs. TextInput is Add's too (AddRow.tsx), held by its form.
//
// A note's words are content: they are read only when its editor opens, and the read is kept in the trail.

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type Ref } from "react";
import { fetchNote } from "./api.ts";
import { keys, onLeave, useOffered } from "./editorParts.ts";
import type { EditField, EditValue } from "./editWire.ts";
import { Choice } from "./ui/choice.tsx";
import { NumberField } from "./ui/number.tsx";
import { SuggestField } from "./ui/suggest.tsx";

/** What an editor of one value is given: the value now, how to save one (once), and how to put it back. */
interface EditorProps {
  field: EditField;
  value: EditValue;
  onSave: (value: EditValue) => void;
  onCancel: () => void;
}

/** Minutes, hours or a number in its unit: Enter or leaving saves what is typed (an empty field as none). */
export function NumberEditor({ field, value, onSave, onCancel }: EditorProps) {
  const box = useRef<HTMLDivElement>(null);
  const typed = useRef(typeof value === "number" ? value : value === null || value === "" ? null : Number(value));
  const save = () => onSave(typed.current);
  return (
    <div className="edit__box" ref={box} onKeyDown={keys(save, onCancel)} onBlur={onLeave(box, save)}>
      <NumberField
        label={field.label}
        value={typed.current}
        step={field.input === "minutes" ? 1 : field.input === "hours" ? 0.25 : 0.01}
        min={field.min}
        max={field.max}
        unit={field.input === "minutes" ? "min" : field.input === "hours" ? "h" : field.unit}
        onInput={(next) => (typed.current = next)}
        focus
      />
    </div>
  );
}

/** One of the field's choices, from a list that opens at once: a pick saves it, closing the list without one puts it back. */
export function ChoiceEditor({ field, value, onSave, onCancel }: EditorProps) {
  const now = value === null ? "" : String(value);
  const choices = [...(field.choices ?? [])];
  // A value no choice names (one written before the choices were) is offered as it is, so the list can say it.
  if (now !== "" && !choices.some((choice) => choice.value === now)) choices.unshift({ value: now, label: now });
  const options = now === "" ? [{ value: "", label: "Not yet" }, ...choices] : choices;
  // Picking the value it has ("Not yet" for none among them) changes nothing.
  return <Choice label={field.label} value={now} options={options} onChoose={(next) => (next === now ? onCancel() : onSave(next))} onCancel={onCancel} />;
}

/** A short text, or a long one: Enter saves (Shift+Enter is a new line in a long one), leaving saves, Escape puts it back. */
export function TextEditor({ kind, field, value, onSave, onCancel }: EditorProps & { kind: string }) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef(value === null ? "" : String(value));
  const save = () => onSave(text.current);
  return (
    <div className="edit__box" ref={box} onBlur={onLeave(box, save)}>
      <TextInput kind={kind} field={field} value={undefined} defaultValue={text.current} onChange={(next) => (text.current = next)} onEnter={save} onEscape={onCancel} focus />
      {field.long && <span className="edit__hint">Enter saves, Shift+Enter a new line.</span>}
    </div>
  );
}

/**
 * A short text, the field editor's and Add's alike: one line, or a few for a `long` one; a field that `suggests`
 * offers the table's own values as it is typed (the seam's SuggestField, so any new one is taken too).
 */
export function TextInput({ kind, field, inputRef, value, defaultValue, onChange, onKeyDown, onBlur, onEnter, onEscape, focus = false }: {
  kind: string;
  field: EditField;
  /** The plain input or the textarea (a field that suggests has neither). */
  inputRef?: Ref<HTMLInputElement & HTMLTextAreaElement>;
  /** Held by the form (Add), or left to the input (undefined) with `defaultValue` (the field editor). */
  value: string | undefined;
  defaultValue?: string;
  onChange: (text: string) => void;
  /** The plain input's or the textarea's keys (a field that suggests takes `onEnter` and `onEscape`). */
  onKeyDown?: (event: KeyboardEvent) => void;
  onBlur?: (event: FocusEvent) => void;
  /** Enter not used by the field itself (filling in a suggestion), and in a long one without Shift. */
  onEnter?: () => void;
  /** Escape not used by the field itself (closing its suggestions). */
  onEscape?: () => void;
  /** Takes the focus as it is drawn. */
  focus?: boolean;
}) {
  const [query, setQuery] = useState(value ?? defaultValue ?? "");
  const offered = useOffered(kind, field, query);
  const own = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) own.current?.focus();
  }, []);
  const change = (text: string) => (setQuery(text), onChange(text));
  const ref = (element: (HTMLInputElement & HTMLTextAreaElement) | null) => {
    own.current = element;
    if (typeof inputRef === "function") inputRef(element);
    else if (inputRef) inputRef.current = element;
  };
  const pressed = (event: KeyboardEvent) => {
    onKeyDown?.(event);
    if (!event.isPropagationStopped()) keys(onEnter, onEscape, field.long)(event);
  };
  if (field.suggests && !field.long) {
    return (
      <span className="edit__suggest" onBlur={onBlur}>
        <SuggestField label={field.label} value={value ?? query} options={offered.map((option) => String(option.value))} onInput={change} onEnter={onEnter} onEscape={onEscape} focus={focus} />
      </span>
    );
  }
  if (field.long) {
    return (
      <textarea
        ref={ref}
        className="edit__input edit__note"
        rows={3}
        value={value}
        defaultValue={value === undefined ? defaultValue : undefined}
        aria-label={field.label}
        onChange={(event) => change(event.target.value)}
        onKeyDown={pressed}
        onBlur={onBlur}
      />
    );
  }
  return (
    <input
      ref={ref}
      className="edit__input edit__input--text"
      type="text"
      value={value}
      defaultValue={value === undefined ? defaultValue : undefined}
      aria-label={field.label}
      autoComplete="off"
      onChange={(event) => change(event.target.value)}
      onKeyDown={pressed}
      onBlur={onBlur}
    />
  );
}

/**
 * A date, and a time on it (or none, for a field that may have none): Enter saves a whole value, leaving saves it or puts
 * back one that is not whole; a field that can be emptied (`clearable`) is emptied by clearing its date and time.
 */
export function DateTimeEditor({ field, value, onSave, onCancel }: EditorProps) {
  const [day0 = "", time0 = ""] = value === null ? [] : String(value).split("T");
  const box = useRef<HTMLDivElement>(null);
  const day = useRef<HTMLInputElement>(null);
  const time = useRef<HTMLInputElement>(null);
  useEffect(() => day.current?.focus(), []);
  /**
   * The date and time as the inputs hold them; "empty" for both cleared in a field that can be emptied; null while the
   * date is missing, or the time where the field needs one.
   */
  const given = (): EditValue | "empty" => {
    const [d, t] = [day.current?.value ?? "", time.current?.value ?? ""];
    if (d === "" && t === "" && field.clearable) return "empty";
    if (d === "" || (t === "" && !field.dateOnly)) return null;
    return t === "" ? d : `${d}T${t}`;
  };
  const enter = () => {
    const whole = given();
    if (whole === "empty") onSave(null);
    else if (whole !== null) onSave(whole);
  };
  const leave = () => {
    const whole = given();
    if (whole === null) onCancel();
    else onSave(whole === "empty" ? null : whole);
  };
  return (
    <div className="edit__box" ref={box} onBlur={onLeave(box, leave)} onKeyDown={keys(enter, onCancel)}>
      <input ref={day} className="edit__input" type="date" defaultValue={day0} aria-label={`${field.label}: date`} />
      <input ref={time} className="edit__input" type="time" defaultValue={time0} aria-label={`${field.label}: time${field.dateOnly ? " (if known)" : ""}`} />
    </div>
  );
}

/** A note's words, read through the trail as the editor opens: Enter saves, Shift+Enter a new line, leaving saves, Escape puts it back. */
export function NoteEditor({ kind, rowId, field, has, onSave, onCancel }: { kind: string; rowId: string; field: EditField; has: boolean; onSave: (value: EditValue) => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState<string | null>(has ? null : "");
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!has) return;
    fetchNote(kind, rowId, field.key).then((answer) => setText(answer.note), (error: Error) => setFailed(error.message));
  }, [kind, rowId, field.key, has]);
  useEffect(() => {
    if (text !== null) area.current?.focus();
  }, [text === null]);
  if (failed) return <span className="edit__status edit__status--failed">Could not read it: {failed}</span>;
  if (text === null) return <span className="table__dim">Reading…</span>;
  const save = () => onSave(area.current?.value ?? text);
  return (
    <div className="edit__box edit__box--note" ref={box}>
      <textarea ref={area} className="edit__input edit__note" defaultValue={text} rows={3} aria-label={field.label} onKeyDown={keys(save, onCancel, true)} onBlur={onLeave(box, save)} />
      <span className="edit__hint">Enter saves, Shift+Enter a new line. Reading it is kept in the trail of content reads.</span>
    </div>
  );
}
