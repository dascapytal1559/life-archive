// The seam's chips picker (docs/skins.md): several things chosen, each a chip whose ✕ takes it off, a box to type another
// in, and a list of what matches what is typed, to arrow through, on UI SDK's Combobox (several at once). Its props are
// this project's own (plain options and callbacks), so another library can stand behind it and no page changes. The page
// finds the options (it asks its server as the box is typed in); the picker filters nothing. The keys a page acts on
// (Enter to save, Escape to put back) reach it only when the picker has not used them: Enter that took no option,
// Escape that closed no list.
//
// Parts: the box (`chips`) holding the chips (`chip`, or the page's `chipPart`, each carrying its value as the library's
// `data-value`, so a page can style one chip by what it is: `[data-part="tag-chip"][data-value="archive"]`), each chip's ✕
// (`chip-off`) and the input (`chips-input`), and the list it opens (`chips-list`, `chips-options`, `chips-option`).

import { Combobox, ComboboxChip, ComboboxChipRemove, ComboboxChips, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList } from "@ui-sdk/react/combobox";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "./chips.css";
import { touchOf, type Touch } from "./touch.ts";

export interface ChipOption {
  readonly value: string;
  readonly label: string;
}

interface Props {
  /** What is being picked ("With"): names the box, with `placeholder` ("With: add someone"). */
  label: string;
  /** The box's words when empty ("Add someone"). */
  placeholder: string;
  /** What is chosen, in order. */
  chosen: readonly ChipOption[];
  /** What matches what is typed, as the page found them: the page asks its server, so the picker filters nothing. */
  options: readonly ChipOption[];
  /** What is typed, as it changes, for the page to find the options. */
  onQuery: (text: string) => void;
  /** What is chosen now: an option put on (at the end), or a chip taken off. */
  onChange: (chosen: ChipOption[]) => void;
  /**
   * What is typed may go on as a new one; the list offers it last, in these words (`New: “${text}”`), unless it is
   * one of the options or already chosen. And what is typed goes on when the focus leaves the picker, as the option
   * it names, or as a new one, unless `leaving` is "drop".
   */
  create?: (text: string) => string;
  /**
   * What becomes of words typed and not chosen as the focus leaves the picker: "add" (unless said) puts them on, with
   * `create`, as the option they name or a new one; "drop" lets them go, the box emptied, for a page whose every chip
   * is a write (a tag saved to the archive), so a press elsewhere never writes one by accident. Without `create`,
   * nothing goes on either way.
   */
  leaving?: "add" | "drop";
  /** Enter that took no option (none was highlighted, or the list was closed): the editor saves. */
  onEnter?: () => void;
  /**
   * Escape while the list was closed: the editor puts its value back, and the key goes no further. An Escape while it
   * was open only closes it, and empties the box.
   */
  onEscape?: () => void;
  /** Takes the focus as it is drawn. */
  focus?: boolean;
  /** The chips' part name, in place of "chip" (a person's chip looks its own way). */
  chipPart?: string;
  /** `"rare"` where taking a chip off is upkeep, whose ✕'s touch area is the small one (touch.ts's Touch); a common one says nothing. */
  touch?: Touch;
}

/** The value of the option standing for what is typed, as a new one (the library makes ids of values, so no NUL). */
const NEW = "␀new:";

/** The keys that move the highlight through an open list. */
const MOVES = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp"]);

/** Runs of space as one, and none at the ends: how what is typed is taken. */
const tidy = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A chips picker: several things chosen, each a chip, a box to type another in, and a list of what matches. */
export function ChipsPicker({ label, placeholder, chosen, options, onQuery, onChange, create, leaving = "add", onEnter, onEscape, focus = false, chipPart = "chip", touch }: Props): ReactNode {
  const [query, setQuery] = useState("");
  /** The list is asked to be open (by typing, an arrow, the focus coming in); it is drawn only while it has something to show. */
  const [wanted, setWanted] = useState(false);
  /** The highlighted option's value: what Enter takes. */
  const highlighted = useRef<string | null>(null);
  /** The arrows have moved the highlight since the words or the chosen ones last changed. */
  const moved = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, []);

  const typed = tidy(query);
  /** The option what is typed names, by its value or its label, case aside. */
  const named = options.find((option) => [option.value, option.label].some((name) => name.toLowerCase() === typed.toLowerCase()));
  const fresh = create !== undefined && typed !== "" && !named && !chosen.some((one) => one.value === typed);
  const shown: ChipOption[] = [...options, ...(fresh ? [{ value: `${NEW}${typed}`, label: create(typed) }] : [])];
  // A closed list's options leave the page with it (UI SDK's Combobox unmounts its closed content; chips.test.tsx holds it).
  const open = wanted && shown.length > 0;
  const labels = new Map([...chosen, ...options].map((one) => [one.value, one.label]));

  const type = (text: string) => {
    moved.current = false;
    setQuery(text);
    onQuery(text);
  };
  /** The chosen ones for the library's values: an option by its value, what is typed as a new one by its words. */
  const choose = (values: readonly string[]) => {
    moved.current = false;
    onChange(
      values.map((value): ChipOption => {
        if (value.startsWith(NEW)) return { value: value.slice(NEW.length), label: value.slice(NEW.length) };
        return chosen.find((one) => one.value === value) ?? options.find((one) => one.value === value) ?? { value, label: value };
      }),
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (MOVES.has(event.key)) moved.current = true;
    // `open` is the list as it was when the key came down: by the time the key has gone round, the library has closed it.
    // With nothing typed, the library's own highlight (the first, or one left from the last pick) is no choice: Enter
    // takes an option then only if the arrows went to it.
    const takes = open && highlighted.current !== null && (typed !== "" || moved.current);
    if (event.key === "Enter" && !takes && onEnter) {
      event.preventDefault();
      event.stopPropagation();
      onEnter();
    } else if (event.key === "Escape" && !open && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };
  /** The focus left with words typed: with `create`, they go on, as the option they name or a new one, unless dropped. */
  const leave = () => {
    if (!create || leaving === "drop" || typed === "") return;
    if (!chosen.some((one) => one.value === (named?.value ?? typed))) onChange([...chosen, named ?? { value: typed, label: typed }]);
  };

  return (
    <Combobox
      multiple
      autoHighlight
      filter={false}
      value={chosen.map((one) => one.value)}
      itemToLabel={(value) => labels.get(value) ?? value}
      onValueChange={(next) => choose(next)}
      query={query}
      onQueryChange={(text, details) => {
        // The library empties the box as the focus leaves it (by Tab, or a press elsewhere), before the input hears its blur.
        if (details.reason === "focus-out" || details.reason === "outside-press") leave();
        type(text);
      }}
      open={open}
      onOpenChange={(next, details) => {
        // Asked open with nothing to show (nothing found yet for what is typed), the list stays shut, and the library is
        // told so (it warns of an `open` that ignored it); still wanted, it opens once the page finds something.
        if (next && shown.length === 0) details.cancel();
        setWanted(next);
      }}
      onHighlight={(value) => (highlighted.current = value)}
      modal={false}
    >
      <ComboboxChips data-part="chips">
        {chosen.map((one) => (
          <ComboboxChip key={one.value} value={one.value} data-part={chipPart}>
            {one.label}
            <ComboboxChipRemove data-part="chip-off" {...touchOf(touch)} aria-label={`Take ${one.label} off`}>
              ✕
            </ComboboxChipRemove>
          </ComboboxChip>
        ))}
        <ComboboxInput
          ref={input}
          data-part="chips-input"
          aria-label={`${label}: ${placeholder.charAt(0).toLowerCase()}${placeholder.slice(1)}`}
          placeholder={placeholder}
          onFocus={() => setWanted(true)}
          onKeyDown={onKeyDown}
        />
      </ComboboxChips>
      <ComboboxContent data-part="chips-list" side="bottom" align="start" sideOffset={4} collisionPadding={16}>
        <ComboboxList data-part="chips-options">
          {shown.map((option) => (
            <ComboboxItem key={option.value} value={option.value} label={option.label} data-part="chips-option" data-new={option.value.startsWith(NEW) ? "" : undefined}>
              {option.label}
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
