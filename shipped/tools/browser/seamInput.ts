// `@testing-library/user-event` for the seam's tests in a real browser (seam.config.ts puts this in its place): the
// calls they make of it, each sent as a real key or a real press, in place of events a script makes up.

import { getConfig } from "@testing-library/dom";
import { server, userEvent as real } from "vitest/browser";

/** Waits for what React does with an input, as the library's own calls do. */
const acted = <T>(act: () => Promise<T>): Promise<T> => getConfig().asyncWrapper(act) as Promise<T>;

/** `text` as this browser is given it. Safari's Tab stops at text boxes and lists alone, as a Mac has it; with Option, at every control, as Chrome's does. */
const keys = (text: string) => (server.browser === "webkit" ? text.replaceAll("{Tab}", "{Alt>}{Tab}{/Alt}") : text);

/** Where in a thing a press may land, as shares of its width and height: its middle, else near a corner. */
const PLACES = [[0.5, 0.5], [0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98]] as const;

/**
 * Where to press `el`. Playwright refuses a press whose place another element covers (a backdrop's middle, under its
 * dialog) and one on a disabled control: the first goes where `el` itself shows, and the second is sent anyway, since
 * that it does nothing is what the test asks.
 */
function where(el: Element): { position?: { x: number; y: number }; force?: boolean } {
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (el.closest(':disabled, [aria-disabled="true"]') !== null) return { force: true };
  const { left, top, width, height } = el.getBoundingClientRect();
  for (const [x, y] of PLACES) {
    const hit = document.elementFromPoint(left + width * x, top + height * y);
    if (hit !== null && el.contains(hit)) return x === 0.5 ? {} : { position: { x: width * x, y: height * y } };
  }
  return { force: true };
}

function setup() {
  const user = real.setup();
  const press = (el: Element) => acted(() => user.click(el, where(el)));
  return {
    click: press,
    hover: (el: Element) => acted(() => user.hover(el)),
    unhover: (el: Element) => acted(() => user.unhover(el)),
    clear: (el: Element) => acted(() => user.clear(el)),
    type: (el: Element, text: string) => acted(() => user.type(el, text)),
    keyboard: (text: string) => acted(() => user.keyboard(keys(text))),
    tab: ({ shift = false }: { shift?: boolean } = {}) => acted(() => user.keyboard(keys(shift ? "{Shift>}{Tab}{/Shift}" : "{Tab}"))),
    // A tap is a click here: a page on a desk is sent no touch.
    pointer: ({ target }: { keys: string; target: Element }) => press(target),
  };
}

export default { setup };
