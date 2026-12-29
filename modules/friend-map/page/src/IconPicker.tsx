// The person panel's identicon, which opens a small picker when clicked: a
// place to draft them a new one (iconDraft.ts); the one they have stays in
// view in the panel beside it. Colour and picture change apart: a row of
// colours and a hue slider recolour the draft, keeping its picture; beside the
// draft, New picture keeps its colour and New colour keeps its picture.
// Nothing is saved while drafting: Save saves the draft as one change, with the chip's Undo and in the change log (changeChip.ts's
// saveIdenticon), and closes the picker. ×, Esc or a click elsewhere closes it
// without saving. On a read-only page the identicon is only a picture.
//
// The picker is the seam's Popover (sdk/page.ts): opened, the focus goes to the colour chosen (or New picture when the
// draft's colour is none of the row's); closed by ×, Save or Escape, back to the identicon. Its Escape is the picker's
// alone (the library marks it used, so the person panel's pageKey listener does not hear it). The colours are one Tab
// stop, the arrows moving and choosing (the seam's Segmented, each swatch named by its hue).

import { useEffect, useRef, useState } from "react";
import { Popover, Segmented } from "life-archive/sdk/page.ts";
import type { PersonSummary } from "./archive.ts";
import { drafted, draftHue, newColour, newPicture, recolour, saveDraft, startDraft, type IconDraft } from "./iconDraft.ts";
import { pickedColour } from "../../identicon.ts";
import { Identicon } from "./Identicon.tsx";
import { change } from "./PersonParts.tsx";
import { useReadOnly } from "./readOnly.ts";

/** The picker's colours: twelve hues a twelfth of the way round from each other, starting at a warm red. */
export const SWATCH_HUES = Array.from({ length: 12 }, (_, i) => 15 + 30 * i);

/** The slider's track: the colours a picked hue gives all the way round. */
const TRACK = `linear-gradient(to right, ${Array.from({ length: 13 }, (_, i) => pickedColour((30 * i) % 360)).join(", ")})`;

/** How big the draft is drawn. */
const DRAFT_SIZE = 64;

/** A swatch's key in the row: its hue. No swatch is chosen while the draft's colour is none of the row's. */
const swatchKey = (hue: number | null): string => (hue === null ? "" : `h${hue}`);

export function IconPicker({ person, size = 32 }: { person: PersonSummary; size?: number }) {
  const readOnly = useReadOnly();
  // The draft while the picker is open; null while it is closed.
  const [draft, setDraft] = useState<IconDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const swatches = useRef<HTMLSpanElement>(null);
  const rerolls = useRef<HTMLSpanElement>(null);
  const open = draft !== null;
  // What the panel shows: the draft, and the last one while the panel goes (a skin may give it time to).
  const last = useRef<IconDraft | null>(null);
  if (draft) last.current = draft;
  const shown = draft ?? last.current;
  // Someone else opened in the panel: the draft was this one's.
  useEffect(() => setDraft(null), [person.id]);

  if (readOnly) return <Identicon seed={person.identiconSeed} hue={person.identiconHue} size={size} className="identicon--round" />;
  const done = draft && drafted(person, draft);
  const save = async () => {
    if (!draft || !done || saving) return;
    setSaving(true);
    const saved = await change(() => saveDraft(person, draft));
    setSaving(false);
    if (saved !== undefined) setDraft(null);
  };
  return (
    <span className="icon-picker">
      <Popover
        label="Their icon"
        buttonLabel="Change their icon"
        title="Change their icon"
        button={<Identicon seed={person.identiconSeed} hue={person.identiconHue} size={size} className="identicon--round" />}
        className="icon-picker__open"
        panelClassName="icon-picker__box"
        open={open}
        onOpenChange={(next) => setDraft(next ? startDraft(person) : null)}
        firstFocus={() => swatches.current?.querySelector<HTMLElement>("[data-checked]") ?? rerolls.current?.querySelector<HTMLElement>("button")}
      >
        {(close) =>
          shown && (
            <>
              <button type="button" className="icon-picker__close" aria-label="Close without saving" title="Close without saving" onClick={close}>
                ×
              </button>
              <span className="icon-picker__draft">
                <Identicon seed={shown.seed} hue={shown.hue} size={DRAFT_SIZE} className="identicon--round" />
                <span className="icon-picker__rerolls" ref={rerolls}>
                  <button type="button" className="icon-picker__reroll" title="New picture in this colour" disabled={saving} onClick={() => setDraft(newPicture(shown))}>
                    <span aria-hidden="true">↻</span> New picture
                  </button>
                  <button type="button" className="icon-picker__reroll" title="New colour for this picture" disabled={saving} onClick={() => setDraft(newColour(shown))}>
                    <span aria-hidden="true">◐</span> New colour
                  </button>
                </span>
              </span>
              <span className="icon-picker__swatches" ref={swatches}>
                <Segmented
                  label="Their colour"
                  part="icon-picker-swatches"
                  chosen={swatchKey(shown.hue)}
                  onChoose={(key) => {
                    if (!saving) setDraft(recolour(shown, Number(key.slice(1))));
                  }}
                  segments={SWATCH_HUES.map((h) => ({
                    key: swatchKey(h),
                    name: `Colour ${h}°`,
                    label: <span className="icon-picker__swatch" style={{ background: pickedColour(h) }} />,
                  }))}
                />
              </span>
              <input
                type="range"
                className="icon-picker__hue"
                aria-label="Hue"
                min={0}
                max={359}
                value={draftHue(shown)}
                style={{ background: TRACK }}
                disabled={saving}
                onChange={(e) => {
                  const hue = Number(e.target.value);
                  setDraft((now) => now && recolour(now, hue));
                }}
              />
              {/* Busy, not disabled, while saving: the focus is on it, and a disabled button would drop it. */}
              <button
                type="button"
                className="button button--primary icon-picker__save"
                disabled={!done}
                aria-disabled={saving || undefined}
                onClick={() => void save()}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </>
          )
        }
      </Popover>
    </span>
  );
}
