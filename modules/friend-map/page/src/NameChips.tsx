// The person panel's names: a view first, with small edits. Their round identicon (which opens its picker,
// IconPicker.tsx) spans two rows beside the "Names +" label, one button that turns into a borderless "add new name"
// box in its place (Enter adds the name last), and below the label a chip for each name they go by, in order
// (nameChips.ts). The first chip is their name, which labels them everywhere, drawn bolder.
//
// The chips are the seam's Sortable (sdk/page.ts; viewer/ui/sortable.tsx): one Tab stop, the arrows from chip to chip.
// A chip drags to another place, by mouse or by touch, the others making way (dropping one first makes it their name);
// with the keyboard, Alt with an arrow key moves the chip in focus, or Space picks it up and the arrows carry it. Every
// move is read out. Pointing at a chip, or focusing it, shows its × to remove it, except on the last name left: nobody
// is without a name. The × is the pointer's (a chip is one button, which may hold nothing that takes the focus): the
// keyboard's way is Delete, and the way of someone who has neither (a touch screen with a screen reader) is the Remove
// button beside the name while it is written again. A click or tap (one that does not drag), Enter or F2 writes it
// again in place (Enter or leaving saves, Esc or leaving it empty puts it back, Remove removes it). Each change is saved
// as one changeset, whose chip offers Undo (changeChip.ts's saveNames).
//
// While names are hidden (No name except…) the chips show neutral shapes but for those picked, and nothing can be
// changed (choose another Name format to); on a read-only page they are the names alone, as the page labels them (First L.
// in the demo). The map's own choices (First name, First L.) leave them in full, as they are kept.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hintOf, Sortable, SortableItem, useSortable } from "life-archive/sdk/page.ts";
import type { PersonSummary } from "./archive.ts";
import { saveNames } from "./changeChip.ts";
import { IconPicker } from "./IconPicker.tsx";
import { addName, cleanName, draftResult, namesOf, removeName, renameName, type DraftEnd } from "./nameChips.ts";
import { useNames } from "./names.ts";
import { change, Name } from "./PersonParts.tsx";
import { useReadOnly } from "./readOnly.ts";

export function NamesField({ person }: { person: PersonSummary }) {
  const names = useNames();
  const readOnly = useReadOnly();
  const editable = !readOnly && !names.hidden;
  const stored = namesOf(person);
  // The names as last changed here, shown while they are saved so a dropped chip stays where it was dropped.
  const [pending, setPending] = useState<readonly string[] | null>(null);
  const storedKey = JSON.stringify(stored);
  useEffect(() => setPending(null), [person.id, storedKey]);
  const list = pending ?? stored;

  const save = async (next: readonly string[]) => {
    if (next === list) return;
    setPending(next);
    const saved = await change(() => saveNames(person.id, list, next));
    if (saved === undefined) setPending(null);
  };

  return (
    <div className="field names-field person-name">
      <IconPicker person={person} />
      <span className="person-name__names">
        <span className="field__head field__head--name">
          {editable ? <AddName onAdd={(text) => void save(addName(list, text))} /> : <span>Names</span>}
        </span>
        {editable ? (
          <NameChips key={person.id} names={list} onChange={(next) => void save(next)} />
        ) : (
          <span className="name-chips" role="list" aria-label="Names" title={names.hidden ? "Names are hidden; choose another Name format in the menu to change them" : undefined}>
            {list.map((name, i) => (
              <span key={name} role="listitem" className={i === 0 ? "name-chip name-chip--first" : "name-chip"}>
                <Name text={i === 0 ? names.label(person).primary : names.shown(name)} />
              </span>
            ))}
          </span>
        )}
      </span>
    </div>
  );
}

/** The "Names +" label, one button (only its + green), which turns into a borderless "add new name" box in its place.
 *  Enter, or leaving it with something typed, adds the name and puts the label back; Esc, or leaving it empty, puts it
 *  back with nothing added. */
function AddName({ onAdd }: { onAdd: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  // Back to the label once the box closes, keeping the keyboard where it was (not when it closed by leaving it).
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (!open && refocus.current) opener.current?.focus();
    refocus.current = false;
  }, [open]);
  // Ended once: a blur as the box goes after Enter or Esc does nothing more.
  const ended = useRef(false);
  const end = (how: DraftEnd) => {
    if (ended.current) return;
    ended.current = true;
    const text = draftResult(draft, how);
    if (text !== null) onAdd(text);
    refocus.current = how !== "leave";
    setDraft("");
    setOpen(false);
  };
  if (!open)
    return (
      <button
        ref={opener}
        type="button"
        className="add-name-open"
        // The words shown first (Names), so a spoken "Names" finds it too.
        aria-label="Names: add a name"
        title="Add a name"
        onClick={() => {
          ended.current = false;
          setOpen(true);
        }}
      >
        Names<span className="add-name-open__plus" aria-hidden="true">+</span>
      </button>
    );
  return (
    <input
      className="add-name"
      aria-label="Add a name"
      placeholder="add new name"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => end("leave")}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          end("enter");
        }
        if (e.key === "Escape") {
          // The box's, not the panel's: Esc closes it.
          e.stopPropagation();
          end("escape");
        }
      }}
    />
  );
}

/** How a chip written again ends: as a name box does (with what was typed, or null for no change), or removed. */
type EditEnd = { how: DraftEnd; text: string | null } | { how: "remove" };

/**
 * The chips, editable, on the seam's Sortable: a drag (mouse or touch), Space and the arrows, or Alt with an arrow to
 * reorder; the × (the pointer's) or Delete to remove; a click, a tap, Enter or F2 to write one again, whose field has a
 * Remove button beside it. Exported for its test (NameChips.test.tsx), which draws it with its own props.
 */
export function NameChips({ names, onChange }: { names: readonly string[]; onChange: (next: readonly string[]) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const chips = useSortable();
  const last = names.length === 1;
  // A name being written again that a change from elsewhere took away (an Undo) is no longer written.
  const written = editing !== null && names.includes(editing) ? editing : null;
  const remove = (name: string) => onChange(removeName(names, names.indexOf(name)));

  const ended = (name: string, end: EditEnd) => {
    setEditing(null);
    // Removed, it leaves with the focus in it, and the Sortable hands that to its neighbour (after it first).
    if (end.how === "remove") return remove(name);
    const next = end.text === null ? names : renameName(names, names.indexOf(name), end.text);
    if (next !== names) onChange(next);
    // Back on the chip, under its new name; not when the focus left for somewhere else.
    if (end.how !== "leave") chips.focus(end.text === null || next === names ? name : cleanName(end.text));
  };

  return (
    <Sortable
      as="span"
      className="name-chips"
      aria-label="Names: the first is their name"
      orientation="rows"
      order={names}
      onOrder={(keys) => onChange(keys)}
      editing={written}
      onEdit={(name) => setEditing(name)}
      onRemove={last ? undefined : remove}
      // The seam's words, and a press's: for someone with no keys (a touch screen with a screen reader), a double-tap
      // writes a name again, and its field's Remove button removes it.
      hint={`${hintOf({ sortable: true, edits: true, removes: !last })} ${last ? "Press it to write it again." : "Press it to write it again or to remove it."}`}
      handle={chips}
    >
      {(order) =>
        order.map((name) => {
          // Their name as kept, not as a drag's draft would make it, so no chip changes its width under the pointer.
          const first = name === names[0];
          if (written === name)
            return (
              <SortableItem key={name} item={name} label={name} as="span" className="name-chips__editing">
                <ChipEditor name={name} removable={!last} onEnd={(end) => ended(name, end)} />
              </SortableItem>
            );
          return (
            <SortableItem
              key={name}
              item={name}
              label={name}
              as="span"
              className={first ? "name-chip name-chip--first" : "name-chip"}
              aria-label={first ? `${name}, their name` : name}
              title={`${first ? "Their name, which labels them. " : ""}Click to change; drag to reorder (or Alt with an arrow key)`}
              // A click or tap that did not drag (the library swallows a drag's click) writes it again.
              onClick={() => setEditing(name)}
              onContextMenu={(e) => e.preventDefault()}
            >
              {name}
              {!last && (
                <span
                  className="name-chip__remove"
                  // The pointer's alone: the keyboard's way is Delete, and the field's Remove a screen reader's.
                  aria-hidden="true"
                  title="Remove this name"
                  // A press here never drags the chip, nor focuses it.
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    remove(name);
                  }}
                >
                  ×
                </span>
              )}
            </SortableItem>
          );
        })
      }
    </Sortable>
  );
}

/**
 * A chip written again in place, and beside it (but on the last name left) a Remove button: Enter or leaving them both
 * gives the text, Esc or nothing typed gives null (no change), Remove removes the name. Going from the field to its
 * Remove button, or back, is not leaving.
 */
function ChipEditor({ name, removable, onEnd }: { name: string; removable: boolean; onEnd: (end: EditEnd) => void }) {
  const [draft, setDraft] = useState(name);
  const done = useRef(false);
  const finish = (end: EditEnd) => {
    if (done.current) return;
    done.current = true;
    onEnd(end);
  };
  const end = (how: DraftEnd) => finish({ how, text: draftResult(draft, how) });
  return (
    <span
      className="name-chip__editor"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) end("leave");
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          // The field's, not the panel's: Esc puts the name back.
          e.stopPropagation();
          end("escape");
        }
      }}
    >
      <input
        className="name-chip name-chip__edit"
        aria-label={`Change the name ${name}`}
        autoFocus
        size={Math.max(4, draft.length + 1)}
        value={draft}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            end("enter");
          }
        }}
      />
      {removable && (
        <button
          type="button"
          className="name-chip__edit-remove"
          aria-label={`Remove the name ${name}`}
          title="Remove this name"
          // A mouse's press keeps the focus in the field, so the name is not saved as it is left first.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => finish({ how: "remove" })}
        >
          ×
        </button>
      )}
    </span>
  );
}
