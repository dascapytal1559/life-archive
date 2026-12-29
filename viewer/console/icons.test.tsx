// The console's icons (icons.tsx), drawn: a named one is its stroked path in the console's box; a module's drawing of a
// stroked path (plain data) is the very same element a name with that path would be, so a mark moved out of the
// console's set into a module draws as it did; a drawing of a box and a body draws that body in that box; and a name
// the console does not know is a ring.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Icon, type IconName } from "./icons.tsx";

const CHECK = "M5 12l4 4 10-10";
const svg = (inside: string, className = "icon", viewBox = "0 0 24 24") => `<svg class="${className}" viewBox="${viewBox}" aria-hidden="true" focusable="false">${inside}</svg>`;

describe("the console's icons", () => {
  it("draw a name as its stroked path in the console's box, with the class asked for beside its own", () => {
    expect(renderToStaticMarkup(<Icon name="check" />)).toBe(svg(`<path d="${CHECK}"></path>`));
    expect(renderToStaticMarkup(<Icon name="check" className="tables__go" />)).toBe(svg(`<path d="${CHECK}"></path>`, "icon tables__go"));
  });

  it("draw a module's stroked path exactly as a name with that path", () => {
    expect(renderToStaticMarkup(<Icon name={{ path: CHECK }} className="tables__icon" />)).toBe(renderToStaticMarkup(<Icon name="check" className="tables__icon" />));
    expect(renderToStaticMarkup(<Icon name={{ path: "M4 4h16v16H4z" }} />)).toBe(svg(`<path d="M4 4h16v16H4z"></path>`));
  });

  it("draw a module's picture as its body in its own box", () => {
    const picture = { viewBox: "0 0 32 32", body: <circle cx="16" cy="16" r="4" fill="currentColor" /> };
    expect(renderToStaticMarkup(<Icon name={picture} />)).toBe(svg(`<circle cx="16" cy="16" r="4" fill="currentColor"></circle>`, "icon", "0 0 32 32"));
  });

  it("draw a name they do not know as a ring", () => {
    expect(renderToStaticMarkup(<Icon name={"kite" as IconName} />)).toBe(svg(`<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z"></path>`));
  });

  it("draw a ring, never throwing, for an icon a module left out or brought malformed", () => {
    const ring = svg(`<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z"></path>`);
    for (const malformed of [undefined, null, {}, 7]) expect(renderToStaticMarkup(<Icon name={malformed as unknown as IconName} />)).toBe(ring);
  });
});
