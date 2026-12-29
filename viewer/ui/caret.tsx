// The seam's caret (docs/skins.md): the small triangle after what a button opening a list says (pick.tsx, choice.tsx),
// in the button's colour. Drawn, not written: a "▾" in the button's text is part of what VoiceOver reads as its value,
// hidden or not (WebKit takes a combobox's value from all of its text: "App All ▾, App, combo box"), where a drawing
// is no text at all. A drawing inside the seam's own controls, not a control: modules are handed the controls it is in.

import type { ReactNode } from "react";

/** A caret under the part name `part` ("pick-caret"), as tall as the button's words are. */
export function caret(part: string): ReactNode {
  return (
    <svg data-part={part} aria-hidden="true" viewBox="0 0 10 10" width="0.55em" height="0.55em" style={{ flex: "none" }}>
      <path d="M1.5 3.5h7L5 7.5z" fill="currentColor" />
    </svg>
  );
}
