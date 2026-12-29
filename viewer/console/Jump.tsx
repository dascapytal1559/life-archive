// Jump to: the console's palette (⌘K, Ctrl+K, or the bar's button), a box to type in over a list of every place in the
// console (each aspect, each view under an aspect that has several, and each table the archive keeps, which Events'
// Tables opens: jumpEntries), narrowed by the words typed; ↑ and ↓ move, Enter opens, Esc closes. Keyboard navigation
// across the whole console in one place, and the one search the console has. The seam's command list
// (viewer/ui/command.tsx) gives it its keys, its focus and its dialog; this file says what it lists and how typing
// narrows it.

import { useMemo } from "react";
import { CommandList, type CommandEntry } from "../ui/command.tsx";
import { Icon } from "./icons.tsx";

export interface JumpEntry {
  label: string;
  /** Where it is ("Health"), under the label. */
  detail: string;
  path: string;
}

/** A place Jump to can open: its name and its address. */
export interface JumpPlace {
  label: string;
  path: string;
}

/**
 * Everything Jump to lists, in the rail's order: each page (`pages`: an aspect, at its first view), each view of a page
 * that has several (a page of one view is listed once, as itself: its view has no tab to be known by), then each table
 * the archive keeps (`tables`), said to be at `tablesAt` ("Events · Tables"), so a table is found by its name from
 * anywhere, whichever module's it is.
 */
export function jumpEntries(pages: ReadonlyArray<JumpPlace & { views: readonly JumpPlace[] }>, tables: readonly JumpPlace[], tablesAt: string): JumpEntry[] {
  return [
    ...pages.flatMap((page) => [
      { label: page.label, detail: "Aspect", path: page.path },
      ...(page.views.length > 1 ? page.views.map((view) => ({ label: view.label, detail: page.label, path: view.path })) : []),
    ]),
    ...tables.map((table) => ({ label: table.label, detail: tablesAt, path: table.path })),
  ];
}

/** An entry's key: two may share a path (a page and its first view) and two a label and where it is (two tables of one name), never all three. */
const keyOf = (entry: JumpEntry): string => `${entry.path} ${entry.detail}/${entry.label}`;

/** Every word typed is found, case ignored, in the entry's label and where it is together; nothing is ranked. */
const byWords = (entry: CommandEntry, typed: string): boolean => {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${entry.label} ${entry.detail ?? ""}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

/** Jump to, open: drawn by the console only while it is. */
export function Jump({ entries, onGo, onClose }: { entries: readonly JumpEntry[]; onGo: (path: string) => void; onClose: () => void }) {
  const places = useMemo(() => new Map(entries.map((entry) => [keyOf(entry), entry])), [entries]);
  const listed = useMemo(() => [...places].map(([key, { label, detail }]): CommandEntry => ({ key, label, detail })), [places]);
  return (
    <CommandList
      open
      part="jump"
      label="Jump to"
      placeholder="Jump to an aspect, a view or a table"
      entries={listed}
      matches={byWords}
      none="Nothing called that."
      before={<Icon name="search" />}
      after={<kbd>Esc</kbd>}
      onPick={(key) => {
        const place = places.get(key);
        if (place) onGo(place.path);
      }}
      onClose={onClose}
    />
  );
}
