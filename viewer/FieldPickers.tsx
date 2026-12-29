// The people and tags of a row, picked on the seam's ChipsPicker (viewer/ui/chips.tsx): the field editor's (Enter with
// nothing to take saves, leaving saves, Escape puts them back) and Add's alike (AddRow.tsx holds them in its form).
// Typing finds people (the table's options, by name) or the field's tags; the arrows move through them, the best is
// highlighted, and Enter puts it on.

import { useEffect, useRef, useState } from "react";
import { fetchOptions } from "./api.ts";
import { onLeave, useOffered } from "./editorParts.ts";
import type { EditField, EditValue } from "./editWire.ts";
import { ChipsPicker, type ChipOption } from "./ui/chips.tsx";

/** How many tags are offered while nothing is typed. */
const IDLE_TAGS = 8;

/**
 * Several short words in order, the tags field's editor and Add's alike: a chip for each (✕ takes it off), a box to
 * type another, and what the table offers that matches it (its tags; the first eight while nothing is typed), then what
 * is typed as a new one; Enter puts on the highlighted one, and with nothing to put on, `onEnter`; Backspace in an empty
 * box takes off the last; what is typed goes on as it is when the focus leaves the box.
 */
export function TagsPicker({ kind, field, words, onChange, onEnter, onEscape, focus = true }: {
  kind: string;
  field: EditField;
  words: readonly string[];
  onChange: (words: string[]) => void;
  onEnter: () => void;
  onEscape: () => void;
  focus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const offered = useOffered(kind, field, query).flatMap((option): ChipOption[] => (words.includes(String(option.value)) ? [] : [{ value: String(option.value), label: option.label }]));
  return (
    <ChipsPicker
      label={field.label}
      placeholder={field.suggests ? "Add one" : "Add one, Enter"}
      chosen={words.map((word) => ({ value: word, label: word }))}
      options={query.trim() === "" ? offered.slice(0, IDLE_TAGS) : offered}
      onQuery={setQuery}
      onChange={(next) => onChange(next.map((one) => one.value))}
      create={(text) => `New: “${text}”`}
      onEnter={onEnter}
      onEscape={onEscape}
      focus={focus}
    />
  );
}

/**
 * People chosen by name, the people field's editor and Add's alike: a chip for each (✕ takes them off), a search box,
 * and whom it matches (the table's options, those already on left out); Enter takes the highlighted one, or with none,
 * `onEnter`.
 */
export function PeoplePicker({ kind, field, ids, names, onChange, onEnter, onEscape, focus = true }: {
  kind: string;
  field: EditField;
  ids: readonly number[];
  names: Readonly<Record<number, string>>;
  /** The people now, with the name of anyone just put on. */
  onChange: (ids: number[], named: Record<number, string>) => void;
  onEnter: () => void;
  onEscape: () => void;
  focus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ChipOption[]>([]);
  const on = ids.join(",");
  useEffect(() => {
    if (query.trim() === "") return setFound([]);
    const abort = new AbortController();
    fetchOptions(kind, field.key, query, abort.signal).then(
      (answer) => setFound(answer.options.flatMap((option) => (typeof option.value === "number" && !ids.includes(option.value) ? [{ value: String(option.value), label: option.label }] : []))),
      () => undefined,
    );
    return () => abort.abort();
  }, [kind, field.key, query, on]);
  return (
    <ChipsPicker
      label={field.label}
      placeholder="Add someone"
      chosen={ids.map((id) => ({ value: String(id), label: names[id] ?? `Person ${id}` }))}
      options={found}
      onQuery={setQuery}
      onChange={(next) =>
        onChange(
          next.map((one) => Number(one.value)),
          Object.fromEntries(next.filter((one) => !ids.includes(Number(one.value))).map((one) => [Number(one.value), one.label])),
        )
      }
      onEnter={onEnter}
      onEscape={onEscape}
      focus={focus}
      chipPart="chip-person"
    />
  );
}

/** The tags field's editor: the picker, saving the words when Enter has nothing to put on, or the focus leaves it. */
export function TagsEditor({ kind, field, value, onSave, onCancel }: { kind: string; field: EditField; value: EditValue; onSave: (value: EditValue) => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [words, setWords] = useState(() => (value as string[] | null) ?? []);
  // What is typed goes on as the focus leaves, just before the box hears it leave: the save reads it here, whether or
  // not the words have been drawn anew in between.
  const latest = useRef(words);
  const save = () => onSave(latest.current);
  return (
    <div className="edit__box edit__box--people" ref={box} onBlur={onLeave(box, save)}>
      <TagsPicker kind={kind} field={field} words={words} onChange={(next) => ((latest.current = next), setWords(next))} onEnter={save} onEscape={onCancel} />
    </div>
  );
}

/** The people field's editor: the picker, saving the people when Enter has no one to take, or the focus leaves it. */
export function PeopleEditor({ kind, field, value, people, onSave, onCancel }: { kind: string; field: EditField; value: EditValue; people: Record<number, string>; onSave: (value: EditValue) => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [ids, setIds] = useState(() => (value as number[] | null) ?? []);
  const [names, setNames] = useState(people);
  const latest = useRef(ids);
  const save = () => onSave(latest.current);
  return (
    <div className="edit__box edit__box--people" ref={box} onBlur={onLeave(box, save)}>
      <PeoplePicker kind={kind} field={field} ids={ids} names={names} onChange={(next, named) => ((latest.current = next), setIds(next), setNames({ ...names, ...named }))} onEnter={save} onEscape={onCancel} />
    </div>
  );
}
