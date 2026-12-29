// The seam's command list (docs/skins.md): a box to type in over a list of things to go to or do, narrowed by what is
// typed, in the seam's Dialog over the page, on UI SDK's Command. Its props are this project's own (plain entries and
// callbacks), so another library can stand behind it and no page changes. The focus stays in the box: ↑ and ↓ move the
// highlight along what is shown (and wrap), Enter or a press picks the highlighted entry, typing highlights the first
// shown again, and Escape or a press on the dimmed page asks to close. The Dialog keeps the focus inside, makes the page
// behind unusable and puts the focus back where it was.

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList as UiCommandList } from "@ui-sdk/react/command";
import { useMemo, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "./dialog.tsx";
import "./command.css";

export interface CommandEntry {
  /** Names it among the entries, and is what picking it reports: unique among them. */
  readonly key: string;
  readonly label: string;
  /** Said after it, fainter ("Health"). */
  readonly detail?: string;
}

interface Props {
  open: boolean;
  /** Names the dialog and the box ("Jump to"); the list is named by the box. */
  label: string;
  placeholder?: string;
  /** Every entry, in the order to show them; what is typed narrows them and never reorders them. */
  entries: readonly CommandEntry[];
  /** Whether an entry is shown for what is typed; without it, the library's own matching (its label, then its detail). */
  matches?: (entry: CommandEntry, typed: string) => boolean;
  /** Said when nothing matches ("Nothing called that."). */
  none: string;
  /** Drawn before the box (an icon) and after it (a key's hint), in its field. */
  before?: ReactNode;
  after?: ReactNode;
  /** An entry picked, by its key: Enter on the highlighted one, or a press on one. */
  onPick: (key: string) => void;
  /** Asked to close: Escape, or a press on the dimmed page. */
  onClose: () => void;
  /** Its panel's part's name, in place of "command". */
  part?: string;
}

/** A box to type in over a list of entries to pick one from, in a dialog over the page. */
export function CommandList({ open, label, placeholder, entries, matches, none, before, after, onPick, onClose, part = "command" }: Props): ReactNode {
  // An entry's key is its value to the library (which escapes it into its option's id, so a key may hold spaces).
  const byKey = useMemo(() => new Map(entries.map((entry) => [entry.key, entry])), [entries]);
  const filter = useMemo(
    () =>
      matches &&
      ((item: { value: string }, typed: string) => {
        const entry = byKey.get(item.value);
        return entry !== undefined && matches(entry, typed);
      }),
    [byKey, matches],
  );

  // Escape closes at once, typed or not (the library's would first clear what is typed). Its default prevented, neither
  // the library nor the Dialog acts on it too; it still reaches the page's own listeners, as before.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onClose();
  };

  return (
    <Dialog open={open} label={label} part={part} closeOnOutsidePress onClose={onClose}>
      <Command
        data-part="command-body"
        filter={filter}
        loop
        onAction={(key) => onPick(key)}
      >
        <div data-part="command-field">
          {before}
          <CommandInput data-part="command-input" aria-label={label} placeholder={placeholder} onKeyDown={onKeyDown} />
          {after}
        </div>
        <UiCommandList data-part="command-list">
          {entries.map((entry) => (
            <CommandItem key={entry.key} value={entry.key} label={entry.label} keywords={entry.detail ? [entry.detail] : undefined} data-part="command-item">
              <span data-part="command-label">{entry.label}</span>
              {/* A space between them, for a screen reader's name of it ("Calendar Events"); a flex row draws none. */}
              {entry.detail !== undefined && (
                <>
                  {" "}
                  <span data-part="command-detail">{entry.detail}</span>
                </>
              )}
            </CommandItem>
          ))}
        </UiCommandList>
        <CommandEmpty data-part="command-none">{none}</CommandEmpty>
      </Command>
    </Dialog>
  );
}
