// Location in the person panel: a box that offers the locations people are
// at, the most people first, or takes a new one. Locations that differ only in
// case are one. Every change goes to the server at once, every view
// reloads, and the chip offers to undo it (changeChip.ts). Renaming one for everyone is the CLI's `location rename`.
//
// The box is the seam's SuggestField (sdk/page.ts): what is typed lists the locations that hold it, to arrow through
// and fill in; Enter (filling in none) saves and keeps the focus, leaving the box saves, Escape puts it back.

import { useEffect, useRef, useState } from "react";
import { SuggestField, useRefocus } from "life-archive/sdk/page.ts";
import type { LocationInfo, PersonSummary } from "./archive.ts";
import { saveLocation } from "./changeChip.ts";
import { sameLocation, writtenLocation } from "./locations.ts";
import { holds } from "./names.ts";
import { change } from "./PersonParts.tsx";
import { useReadOnly } from "./readOnly.ts";

/** How many locations the box offers at once. */
const OFFERED = 8;

/** The locations offered for what is typed, the most people first: those holding it, but not the one typed out. */
export function placesFor(values: readonly LocationInfo[] | undefined, typed: string): string[] {
  const words = typed.trim();
  return (values ?? [])
    .filter((v) => (words === "" || holds(v.name, words)) && !sameLocation(v.name, words))
    .slice(0, OFFERED)
    .map((v) => v.name);
}

/**
 * Where they are, as far as you last knew: one value, saved when the box loses focus or Enter is pressed; × clears
 * it, the focus going to the box. Read only: the value alone.
 */
export function PlaceEditor({ person, values }: { person: PersonSummary; values: readonly LocationInfo[] | undefined }) {
  const value = person.location;
  const [draft, setDraft] = useState(value ?? "");
  // What the archive holds, and what was last sent and not refused, so Enter and then leaving the box save once, and a
  // refused save can be sent again.
  const stored = useRef<string | null>(value);
  const sent = useRef<string | null>(value);
  useEffect(() => {
    setDraft(value ?? "");
    stored.current = value;
    sent.current = value;
  }, [value]);
  const readOnly = useReadOnly();
  const box = useRef<HTMLDivElement>(null);
  const refocus = useRefocus();
  if (readOnly) return value !== null ? <span>{value}</span> : <span className="muted">Not said</span>;
  const same = (a: string | null, b: string | null) => a === b || (a !== null && b !== null && sameLocation(a, b));
  const save = async (next: string | null) => {
    if (same(next, sent.current)) return setDraft(sent.current ?? "");
    sent.current = next;
    const saved = await change(() => saveLocation(person.id, next));
    if (saved === undefined && sent.current === next) {
      sent.current = stored.current;
      setDraft((shown) => (same(writtenLocation(shown) || null, next) ? (stored.current ?? "") : shown));
    }
  };
  return (
    <div className="place-editor" ref={box}>
      <SuggestField
        label="Location"
        value={draft}
        options={placesFor(values, draft)}
        onInput={setDraft}
        onEnter={() => void save(writtenLocation(draft) || null)}
        onLeave={() => void save(writtenLocation(draft) || null)}
        onEscape={() => setDraft(value ?? "")}
      />
      {value !== null && (
        <button
          type="button"
          className="place-editor__clear"
          aria-label="Clear location"
          onClick={(e) => {
            // The × goes with the value it clears: the focus to the box, empty for another.
            refocus.after(() => box.current?.querySelector("input"), e.currentTarget);
            setDraft("");
            void save(null);
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}
