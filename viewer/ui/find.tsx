// The seam's finder (docs/skins.md): a box to type in, and a list of what the page found for what is typed, to arrow
// through and pick one from, the pick acting at once (a person opened, a person joined into, a person added to a call),
// on UI SDK's Combobox (a single one). Its props are this project's own (plain options and callbacks), so another
// library can stand behind it and no page changes.
//
// It holds no value: nothing stays chosen. The page holds the text (`query`, `onQuery`), finds the options for it and
// says what else the list should tell (`notes`: "Nobody matches", "12 more: type more of the name"); the finder
// filters nothing. A pick leaves the text as the page has it: the page empties it to clear the box, or keeps it.
//
// Keys, the focus staying in the box throughout: typing, or ↓ or ↑, opens the list, the first option highlighted so
// Enter picks it; the arrows move through it, wrapping; Enter picks the highlighted one and closes the list; a press on
// one picks it; Escape with the list open closes it, the text kept, and with it closed is the page's (`onEscape`: the
// box cleared, the finder closed), going no further. Enter never submits a form around the box: it is the finder's.
//
// Parts: the box (`find-input`), the list it opens in the browser's top layer (`find-list`) holding the options
// (`find-options`, each a `find-option`, the highlighted one `data-highlighted`, the list `data-modality` by what moves
// it) and the notes after them (`find-notes`, each a `find-note`), which a live region beside the box, there before
// any note is, reads out as they change (`find-said`, unseen), after the option typing highlighted: VoiceOver says an
// option the arrows move to, but not the first one, highlighted as the text changes, which Enter picks (one match
// found was never said at all: an arrow has nowhere to move to), unless an arrow has moved the highlight off it by
// then. It says them once the typing rests (SAY_AFTER): VoiceOver drops what a live region says while it is saying
// what was typed and the list's count. A finder under a part name of the page's (`part="find-box"`) names its parts by
// it (`find-box-input`, `find-box-list`, …) and takes none of this sheet's look, so the page draws it its own way.

import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList } from "@ui-sdk/react/combobox";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "./find.css";

export interface FinderOption {
  /** Which one it is (a person's id), as `onPick` reports it. */
  readonly value: string;
  /** Its plain name, which a screen reader says for it ("Hana Okafor, closest 3rd"): every word its face shows. */
  readonly label: string;
  /** What the list shows for it, if not the label alone (an identicon, a second name, a rank). */
  readonly face?: ReactNode;
}

interface Props {
  /** What is found ("Find a person"): names the box, and its list. */
  label: string;
  /** The box's words when empty ("Find a person", "Join into… (type a name)"). */
  placeholder?: string;
  /** The text in the box. The page holds it: it changes only by `onQuery`, as the page sets it. */
  query: string;
  /** What is typed, as it changes. The page sets `query` to it and finds the options from it. */
  onQuery: (text: string) => void;
  /** What the page found for the text, in its order: the finder filters nothing. */
  options: readonly FinderOption[];
  /**
   * Lines the list shows after the options, read out as they change but never picked ("Nobody on the map matches",
   * "12 more: type more of the name", "Loading everyone…"). The list opens for notes alone, with no options.
   */
  notes?: readonly string[];
  /** One picked, by Enter or a press: its value. The list closes; the focus stays in the box. */
  onPick: (value: string) => void;
  /** Escape while the list was closed (one while it was open only closes it): the page clears the box, or closes the finder. The key goes no further. */
  onEscape?: () => void;
  /** Takes the focus as it is drawn. */
  focus?: boolean;
  /** The parts' name, in place of "find": the page then draws them its own way (see the file's top). */
  part?: string;
  /** A class of the page's on the box, for a look it shares with the page's other boxes. */
  className?: string;
  /** The gap between the box and its list, in pixels: 6 unless said. */
  gap?: number;
  /** Which edges of the box and its list line up: "start" unless said (their left edges); "end", their right edges. */
  align?: "start" | "end";
}

/**
 * How long, in milliseconds, what the list shows rests before the live region says it: VoiceOver says nothing a live
 * region says as a key is typed (it is saying the key, and the list's "3 results"), and says it once the typing rests.
 */
export const SAY_AFTER = 800;

/** A box to type in and a list of what the page found, one picked acting at once. */
export function Finder({ label, placeholder, query, onQuery, options, notes = [], onPick, onEscape, focus = false, part = "find", className, gap = 6, align = "start" }: Props): ReactNode {
  /** The list is asked to be open (by typing, an arrow, the focus coming in); it is drawn only while it has something to show. */
  const [wanted, setWanted] = useState(false);
  // A closed list's options leave the page with it (UI SDK's Combobox unmounts its closed content; find.test.tsx holds it).
  const open = wanted && (options.length > 0 || notes.length > 0);
  /** The highlighted option's value: what Enter picks. */
  const highlighted = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, []);
  /**
   * What the live region is to say, and says once it has rested (SAY_AFTER): the first option while it is still the
   * highlighted one (an arrow that moved off it was said by the screen reader), then the notes; nothing, at once, once
   * the list closes.
   */
  const first = open && options.length > 0 ? { value: options[0].value, said: `${options[0].label} (1 of ${options.length})` } : null;
  const noted = open ? notes.join("\n") : "";
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (first === null && noted === "") return setSaid("");
    const timer = setTimeout(() => setSaid([...(first !== null && highlighted.current === first.value ? [first.said] : []), ...(noted === "" ? [] : [noted])].join("\n")), SAY_AFTER);
    return () => clearTimeout(timer);
  }, [first?.value, first?.said, noted]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // `open` is the list as it was when the key came down: by the time the key has gone round, the library has closed it.
    if (event.key === "Enter" && !(open && highlighted.current !== null)) {
      // Enter with nothing to pick: a form around the box is not submitted. (With one highlighted, the library picks it,
      // and marks the key used itself; marked here first, it would leave the key alone.)
      event.preventDefault();
    } else if (event.key === "Escape" && !open && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };

  return (
    <Combobox
      autoHighlight
      filter={false}
      // Nothing stays chosen: a pick acts, and the box is again a search.
      value={null}
      onValueChange={(next, details) => {
        if (next !== null) onPick(next);
        // The value stays null: refused, as the library asks of a value held (it warns of one that ignored it).
        details.cancel();
      }}
      query={query}
      onQueryChange={(text, details) => {
        // Only what is typed is the page's text: the library would put a pick's label in the box, and the chosen
        // label back (none) as the list closes, which would empty it.
        if (details.reason === "input-change") onQuery(text);
        else details.cancel();
      }}
      open={open}
      onOpenChange={(next, details) => {
        // Asked open with nothing to show, the list stays shut, and the library is told so; still wanted, it opens once
        // the page finds something.
        if (next && options.length === 0 && notes.length === 0) details.cancel();
        setWanted(next);
      }}
      onHighlight={(value) => (highlighted.current = value)}
      modal={false}
    >
      <ComboboxInput ref={input} data-part={`${part}-input`} className={className} aria-label={label} placeholder={placeholder} onFocus={() => setWanted(true)} onKeyDown={onKeyDown} />
      <ComboboxContent data-part={`${part}-list`} side="bottom" align={align} sideOffset={gap} collisionPadding={16}>
        <ComboboxList data-part={`${part}-options`}>
          {options.map((option) => (
            <ComboboxItem key={option.value} value={option.value} label={option.label} aria-label={option.face === undefined ? undefined : option.label} data-part={`${part}-option`}>
              {option.face ?? option.label}
            </ComboboxItem>
          ))}
        </ComboboxList>
        {notes.length > 0 && (
          <div data-part={`${part}-notes`}>
            {notes.map((note) => (
              <div key={note} data-part={`${part}-note`}>
                {note}
              </div>
            ))}
          </div>
        )}
      </ComboboxContent>
      <div data-part={`${part}-said`} role="status" aria-live="polite" aria-atomic="true">
        {said}
      </div>
    </Combobox>
  );
}
