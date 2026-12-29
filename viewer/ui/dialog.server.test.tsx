// The seam's sheet and dialog drawn on a server (React's server renderer, in Node: no document, no HTMLElement). Radar
// draws the same controls that way, so neither may name a browser's global as it renders; a closed one draws nothing,
// an open one draws its panel (and no focus is taken: that is the browser's).

import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { Dialog } from "./dialog.tsx";
import { Sheet } from "./sheet.tsx";

test("the test runs with no DOM", () => {
  expect(typeof document).toBe("undefined");
  expect(typeof HTMLElement).toBe("undefined");
});

test("a Dialog draws on a server, closed and open", () => {
  expect(() => renderToString(<Dialog open={false} label="Ada Sample" onClose={() => {}}><p>Hello</p></Dialog>)).not.toThrow();
  expect(() => renderToString(<Dialog open label="Ada Sample" onClose={() => {}}><p>Hello</p></Dialog>)).not.toThrow();
});

test("a Sheet draws on a server, closed and open", () => {
  const draw = (open: boolean) => renderToString(<Sheet open={open} title="Ada Sample" side="right" onClose={() => {}}><p>Hello</p></Sheet>);
  expect(() => draw(false)).not.toThrow();
  expect(() => draw(true)).not.toThrow();
});
