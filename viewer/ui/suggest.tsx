// The seam's text field with suggestions (docs/skins.md): any text is taken, and what the page offers for what is typed
// is listed under it, to arrow through and fill in, on UI SDK's Autocomplete. Its props are this project's own, so
// another library can stand behind it and no page changes. The page finds the suggestions (from its server); the field
// filters nothing. The keys a page acts on (Enter to save, Escape to put back) reach it only when the field has not
// used them: Enter that filled in no suggestion, Escape that closed no list. It says when the focus leaves it, for an
// editor that saves on leaving.

import { Autocomplete, AutocompleteContent, AutocompleteInput, AutocompleteItem, AutocompleteList } from "@ui-sdk/react/autocomplete";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "./suggest.css";

interface Props {
  /** What the text is ("Location"): names the field, and its list. */
  label: string;
  /** The text. The field holds what is typed, and follows this when the page changes it. */
  value: string;
  /** What is offered for what is typed, as the page found them. */
  options: readonly string[];
  /** What is typed, or a suggestion filled in, as it changes (the page finds the options from it too). */
  onInput: (text: string) => void;
  /** Enter that filled in no suggestion (none was highlighted, or the list was closed): the editor saves. */
  onEnter?: () => void;
  /** Escape while the list was closed (one while it was open only closes it): the editor puts its value back. The key goes no further. */
  onEscape?: () => void;
  /**
   * The focus left the field (by Tab, a press elsewhere, the window put away): the editor saves on leaving. A press on a
   * suggestion is not leaving: the focus stays in the field.
   */
  onLeave?: () => void;
  /** Takes the focus as it is drawn. */
  focus?: boolean;
}

/** A text field that offers values as it is typed in; any text is taken, offered or not. */
export function SuggestField({ label, value, options, onInput, onEnter, onEscape, onLeave, focus = false }: Props): ReactNode {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  /** The list is asked to be open (by typing, an arrow); it is drawn only while there is something to offer. */
  const [wanted, setWanted] = useState(false);
  // A closed list's suggestions leave the page with it (UI SDK's Autocomplete unmounts its closed content; suggest.test.tsx holds it).
  const open = wanted && options.length > 0;
  /** The highlighted suggestion: what Enter fills in. */
  const highlighted = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // `open` is the list as it was when the key came down: by the time the key has gone round, the library has closed it.
    if (event.key === "Enter" && !(open && highlighted.current !== null) && onEnter) {
      event.preventDefault();
      event.stopPropagation();
      onEnter();
    } else if (event.key === "Escape" && !open && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };

  return (
    <Autocomplete
      value={text}
      onValueChange={(next) => {
        setText(next);
        onInput(next);
      }}
      filter={false}
      open={open}
      onOpenChange={(next) => setWanted(next)}
      onHighlight={(next) => (highlighted.current = next)}
      modal={false}
    >
      <AutocompleteInput ref={input} data-part="suggest-input" aria-label={label} onKeyDown={onKeyDown} onBlur={() => onLeave?.()} />
      <AutocompleteContent data-part="suggest-list" side="bottom" align="start" sideOffset={4} collisionPadding={16}>
        <AutocompleteList data-part="suggest-options">
          {options.map((option) => (
            <AutocompleteItem key={option} value={option} data-part="suggest-option">
              {option}
            </AutocompleteItem>
          ))}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}
