// The seam's pointer title (docs/skins.md): a hint the browser shows as a title while a pointer rests on an element, on
// an element a screen reader reads as part of something bigger. A table's cell is one: WebKit puts a cell's title into
// its row's name, before its value, so VoiceOver read every row of the Calls table as "Not editable: an imported call's
// time is as its source says, 20 Nov 2026 2:51 am, Not editable: …, Gus Testington, …". The element keeps its words
// in `data-title` and takes them as its title only while a pointer is on it, which a screen reader never is; what the
// hint says must be said elsewhere too (a row's drawer says why a field cannot be edited, and edits it).

import type { PointerEvent } from "react";

/** What an element spreads to carry `text` as a pointer's title. Its leaving always takes the title away, so a hint the element no longer has goes with it. */
export function pointerTitle(text: string | undefined): {
  "data-title": string | undefined;
  onPointerEnter: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: PointerEvent<HTMLElement>) => void;
} {
  return { "data-title": text, onPointerEnter: showTitle, onPointerLeave: hideTitle };
}

function showTitle(event: PointerEvent<HTMLElement>) {
  const text = event.currentTarget.dataset.title;
  if (text !== undefined) event.currentTarget.setAttribute("title", text);
}

function hideTitle(event: PointerEvent<HTMLElement>) {
  event.currentTarget.removeAttribute("title");
}
