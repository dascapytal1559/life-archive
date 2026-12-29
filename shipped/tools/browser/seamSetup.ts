// The page each of the seam's test files starts on in a real browser (seam.config.ts): the console skin, as the
// viewer's pages have it, and nothing a control does able to take the page away. The tests run in a frame of a page
// that hears their results: a frame gone elsewhere ends the whole run, not one test.

import { userEvent } from "vitest/browser";
import { afterEach } from "vitest";
import "../../../viewer/skin/console.tokens.css";

document.documentElement.dataset.skin = "console";
document.documentElement.dataset.theme = "light";

// A link's press opens its page, as it should: heard by the test, and stopped here.
navigation.addEventListener("navigate", (event) => {
  if (!event.hashChange) event.preventDefault();
});

// Playwright's build of Safari's engine goes a page back on a Backspace nothing took, as Safari itself long since does not.
window.addEventListener("keydown", (event) => {
  const writing = event.target instanceof Element && event.target.matches("input, textarea, [contenteditable]");
  if (event.key === "Backspace" && !writing) event.preventDefault();
});

// The pointer stays where a test left it, and rests on whatever the next one draws there: back to the page's corner,
// which nothing is drawn over.
afterEach(() => userEvent.hover(document.documentElement, { position: { x: 0, y: 0 }, force: true }));
