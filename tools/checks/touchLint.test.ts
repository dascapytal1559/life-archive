// The touch lint and its list (touchLint.ts): on made-up sheets, and on this repository.

import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asksThePointer, folderTouchProblems, hasItsOwnLength, isTheNoZoomSize, nameOf, placedDeclarations, repositoryTouchProblems, sizesABox, sizingProperties, TIERS, touchLintProblems, touchSizesIn, type TouchList } from "./touchLint.ts";

const check = (sheets: Record<string, string>, list: TouchList = {}, at = "") => touchLintProblems({ sheets: new Map(Object.entries(sheets).map(([path, css]) => [path, touchSizesIn(css)])), list, at });

describe("a sheet's declarations", () => {
  it("are found with the @media conditions and the selector they stand under, wherever the lines and braces fall", () => {
    const css = `
      /* a comment { with: braces; } */
      .a, .b:hover { color: red; width: 10px }
      @media (pointer: coarse) {
        .c > [data-part="x"] {
          min-height:
            44px;
        }
        @media (max-width: 560px) { .d { gap: 4px } }
      }
      @supports (display: grid) { .e { display: grid } }
    `;
    expect(placedDeclarations(css).map(({ media, selector, property, value }) => ({ media, selector, property, value }))).toEqual([
      { media: [], selector: ".a, .b:hover", property: "color", value: "red" },
      { media: [], selector: ".a, .b:hover", property: "width", value: "10px" },
      { media: ["(pointer: coarse)"], selector: '.c > [data-part="x"]', property: "min-height", value: "44px" },
      { media: ["(pointer: coarse)", "(max-width: 560px)"], selector: ".d", property: "gap", value: "4px" },
      { media: [], selector: ".e", property: "display", value: "grid" },
    ]);
    expect(placedDeclarations(css)[2].line).toBe(6);
  });

  it("of a rule nested in another are under both selectors, and a rule's own @media is a condition round them", () => {
    const css = `.card { padding: 4px; @media (hover: none) { .more { height: 30px } } }`;
    expect(placedDeclarations(css).map(({ media, selector, property }) => ({ media, selector, property }))).toEqual([
      { media: [], selector: ".card", property: "padding" },
      { media: ["(hover: none)"], selector: ".card .more", property: "height" },
    ]);
  });

  it("are read past a brace or a semicolon in a string, and an escaped one", () => {
    const css = `@media (pointer: coarse) { .a::before { content: "};{"; width: 1px } .b\\{c { height: 2px } }`;
    expect(touchSizesIn(css).map(nameOf)).toEqual([".a::before { content }", ".a::before { width }", ".b\\{c { height }"]);
  });
});

describe("a condition", () => {
  it("asks the pointer when it names the pointer or whether it hovers, of any of the screen's pointers, whatever the answer", () => {
    for (const condition of ["(pointer: coarse)", "(pointer:fine)", "(hover: none)", "(hover: hover) and (pointer: fine)", "(any-pointer: coarse)", "(any-hover: none)", "(max-width: 560px), (max-height: 500px) and (pointer: coarse)", "not (hover: hover)", "(hover)", "( pointer )", "(any-pointer)", "not (hover)"]) {
      expect(asksThePointer(condition), condition).toBe(true);
    }
    for (const condition of ["(max-width: 899px)", "(prefers-reduced-motion: reduce)", "(prefers-color-scheme: dark)", "print", "(min-width: 900px) and (orientation: landscape)"]) {
      expect(asksThePointer(condition), condition).toBe(false);
    }
  });
});

describe("a declaration", () => {
  it("sizes or places a box by its size, its room, its edge, its type, its gaps and its layout", () => {
    for (const property of ["width", "height", "min-width", "min-height", "max-width", "max-height", "inline-size", "min-block-size", "padding", "padding-top", "padding-inline", "margin", "margin-block", "margin-right", "border", "border-width", "border-top", "border-left-width", "border-inline-start-width", "font", "font-size", "line-height", "letter-spacing", "gap", "row-gap", "column-gap", "flex", "flex-basis", "flex-direction", "flex-wrap", "grid-template-columns", "grid-auto-rows", "display", "position", "inset", "inset-block", "top", "right", "bottom", "left", "float", "aspect-ratio", "box-sizing", "white-space", "content", "zoom"]) {
      expect(sizesABox(property, "1px"), property).toBe(true);
    }
  });

  it("draws, moves or answers without sizing one", () => {
    for (const property of ["color", "background", "background-color", "border-color", "border-radius", "border-style", "outline", "outline-offset", "box-shadow", "opacity", "scale", "transform", "translate", "transition", "transition-duration", "cursor", "visibility", "z-index", "text-decoration", "font-weight", "filter", "pointer-events", "-webkit-tap-highlight-color", "touch-action", "scroll-snap-type", "overflow"]) {
      expect(sizesABox(property, "1px"), property).toBe(false);
    }
  });

  it("of a custom property sizes one when it holds a length, which some rule then lays out with", () => {
    expect(sizesABox("--control-h", "38px")).toBe(true);
    expect(sizesABox("--strip-fade", "calc(var(--strip-step) + 2rem)")).toBe(true);
    expect(sizesABox("--hover", "var(--c-surface-2)")).toBe(false);
    expect(sizesABox("--n", "3")).toBe(false);
    expect(sizesABox("--shown", "0")).toBe(false);
  });

  it("of a custom property sizes one, whatever it holds, when a size is worked out from it", () => {
    const sizing = new Set(["--box", "--scale"]);
    expect(sizesABox("--box", "var(--c-touch)", sizing)).toBe(true);
    expect(sizesABox("--scale", "2", sizing)).toBe(true);
    expect(sizesABox("--hover", "var(--c-surface-2)", sizing)).toBe(false);
  });

  it("is the one size any sheet may set by the pointer when it is a size of type at the skin's 16 px and nothing else", () => {
    expect(isTheNoZoomSize("font-size", "var(--c-size-xl)")).toBe(true);
    expect(isTheNoZoomSize("font-size", "var( --c-size-xl )")).toBe(true);
    expect(isTheNoZoomSize("font-size", "16px")).toBe(false);
    expect(isTheNoZoomSize("font-size", "var(--c-size-5xl)")).toBe(false);
    expect(isTheNoZoomSize("font-size", "var(--c-size-xl, 20px)")).toBe(false);
    expect(isTheNoZoomSize("font", "var(--c-size-xl)")).toBe(false);
    expect(isTheNoZoomSize("min-height", "var(--c-size-xl)")).toBe(false);
  });
});

describe("a sheet", () => {
  it("passes when it sizes nothing by the pointer: a colour under the pointer, a size by the width, a text box at 16 px", () => {
    const css = `
      .a { min-height: 30px }
      @media (hover: hover) { .a:hover { color: var(--c-text); scale: 1.02 } }
      @media (max-width: 899px) { .a { min-height: 44px; padding: 13px 10px } }
      @media (pointer: coarse) { .field { font-size: var(--c-size-xl) } .a { -webkit-tap-highlight-color: transparent } }
    `;
    expect(touchSizesIn(css)).toEqual([]);
    expect(check({ "viewer/a.css": css })).toEqual([]);
  });

  it("fails for each box it sizes by the pointer, naming the line, the property, the selector and where the touch area grows instead", () => {
    const css = `.a { height: 24px }\n@media (pointer: coarse) {\n  .a,\n  .b { min-width: var(--c-touch) !important; min-height: 44px }\n}\n@media (hover: hover) and (pointer: fine) { .c { padding: 2px } }`;
    expect(check({ "viewer/a.css": css })).toEqual([
      'viewer/a.css:4 sets min-width of `.a, .b` by the pointer (@media (pointer: coarse)): on a touch screen a control is drawn as at a desk, and its touch area alone grows, unseen (viewer/ui/touch.css, docs/skins.md\'s "Touch").',
      'viewer/a.css:4 sets min-height of `.a, .b` by the pointer (@media (pointer: coarse)): on a touch screen a control is drawn as at a desk, and its touch area alone grows, unseen (viewer/ui/touch.css, docs/skins.md\'s "Touch").',
      'viewer/a.css:6 sets padding of `.c` by the pointer (@media (hover: hover) and (pointer: fine)): on a touch screen a control is drawn as at a desk, and its touch area alone grows, unseen (viewer/ui/touch.css, docs/skins.md\'s "Touch").',
    ]);
  });

  it("names its owner's folder in what is said", () => {
    expect(check({ "viewer/a.css": "@media (pointer: coarse) { .a { height: 44px } }" }, {}, "modules/garden/")[0]).toMatch(/^modules\/garden\/viewer\/a\.css:1 sets height of `\.a`/);
  });
});

describe("a custom property set by the pointer", () => {
  it("sizes a box when a size reads it, at once or through another, in any of the sheets taken together", () => {
    const declared = (css: string) => placedDeclarations(css);
    const sizing = sizingProperties([
      declared(`.habit__check { width: var(--box, 12px); color: var(--ink) } .row { --pad: calc(var(--scale) * 4px); padding: var(--pad) }`),
      declared(`.other { height: var(--far) }`),
    ]);
    expect([...sizing].sort()).toEqual(["--box", "--far", "--pad", "--scale"]);
  });

  it("is a problem then, as the Habits page's check boxes were grown on 3 December 2026, and none when only a colour reads it", () => {
    const css = `.habit__check { width: var(--box, 12px); background: var(--fill) }
      .grid { gap: calc(var(--scale, 1) * 4px) }
      @media (pointer: coarse) { .habit { --box: var(--c-touch); --scale: 2; --fill: var(--c-surface-2) } }`;
    expect(touchSizesIn(css).map(nameOf)).toEqual([".habit { --box }", ".habit { --scale }"]);
  });

  it("is judged by what reads it in another sheet of the same checkout, given what sizes are worked out from", () => {
    const set = `@media (pointer: coarse) { .habit { --box: var(--c-touch) } }`;
    expect(touchSizesIn(set)).toEqual([]);
    expect(touchSizesIn(set, sizingProperties([placedDeclarations(`.habit__check { width: var(--box) }`)])).map(nameOf)).toEqual([".habit { --box }"]);
  });

  it("is not one an unseen area alone reads: the seam's own size of an area, which grows no box", () => {
    const css = `@media (pointer: coarse) {
      :where([data-slot="button"]) { position: relative; --touch-size: var(--c-touch) }
      :where([data-slot="button"])::before { content: ""; position: absolute; --_short: max(0px, var(--touch-size) - 100%); inset-block: calc(-1 * var(--_short) / 2) }
    }`;
    expect(touchSizesIn(css)).toEqual([]);
  });

  it("is seen under a bare condition that asks the pointer", () => {
    expect(touchSizesIn(`.a { width: var(--w) } @media (hover) { .a { --w: 3 } }`).map(nameOf)).toEqual([".a { --w }"]);
  });
});

describe("the list", () => {
  const css = `@media (pointer: coarse) { [data-part="option"] { min-height: 44px } }`;
  const entry = { why: "an option of a list he opens: a row of its own popup", sets: ['[data-part="option"] { min-height }'] };

  it("passes a sheet whose every such declaration it names", () => {
    expect(check({ "viewer/list.css": css }, { "viewer/list.css": entry })).toEqual([]);
  });

  it("fails a listed sheet that adds one, and only for the one added", () => {
    const more = `${css} @media (pointer: coarse) { .row { padding: 8px } }`;
    expect(check({ "viewer/list.css": more }, { "viewer/list.css": entry })).toEqual([expect.stringMatching(/^viewer\/list\.css:1 sets padding of `\.row` by the pointer/)]);
  });

  it("asks for a declaration that is gone to leave the list, and the sheet with its last", () => {
    const two = { why: entry.why, sets: [...entry.sets, ".gone { height }"] };
    expect(check({ "viewer/list.css": css }, { "viewer/list.css": two })).toEqual(["viewer/list.css no longer sets `.gone { height }` by the pointer: remove it from touch-sizes.json."]);
    expect(check({ "viewer/list.css": ".a { color: red }" }, { "viewer/list.css": entry })).toEqual(['viewer/list.css no longer sets `[data-part="option"] { min-height }` by the pointer: remove it from touch-sizes.json, and the sheet with it.']);
  });

  it("asks for a listed sheet that is gone to leave the list, and for a why", () => {
    expect(check({}, { "viewer/list.css": entry })).toEqual(["viewer/list.css is no longer a stylesheet in the repository: remove it from touch-sizes.json."]);
    expect(check({ "viewer/list.css": css }, { "viewer/list.css": { ...entry, why: " " } })).toEqual(["viewer/list.css is in touch-sizes.json with no why: say why its sizes may follow the pointer."]);
  });
});

describe("an owner's folder", () => {
  const ROW = `@media (pointer: coarse) { .row { min-height: 44px } }`;
  const judged = (files: Record<string, string>, at = ""): string[] => {
    const folder = mkdtempSync(join(tmpdir(), "touch-lint-"));
    try {
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(folder, path, ".."), { recursive: true });
        writeFileSync(join(folder, path), text);
      }
      return folderTouchProblems(folder, Object.keys(files), at);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };

  it("is judged by the list at its root, and by none when it keeps none", () => {
    const list = JSON.stringify({ "viewer/pond.css": { why: "A row of a list he opens.", sets: [".row { min-height }"] } });
    expect(judged({ "viewer/pond.css": ROW, "touch-sizes.json": list })).toEqual([]);
    expect(judged({ "viewer/pond.css": ROW }, "modules/pond/")).toEqual([expect.stringMatching(/^modules\/pond\/viewer\/pond\.css:1 sets min-height of `\.row` by the pointer/)]);
  });
});

describe("an unseen area", () => {
  const AREA = `@media (pointer: coarse) {
    :where([data-slot="button"]) { position: relative }
    :where([data-slot="button"], [data-slot="links-item"]):where(:not(:disabled, [data-disabled]))::before { content: ""; position: absolute; inset-block: clamp(-1 * var(--touch-block, var(--c-touch)), (100% - var(--c-touch)) / 2, 0px) }
    :where([data-slot="links"]) { --touch-inline: 0px }
    .pair > button:first-child { --touch-inline-end: 0px }
    .pair > button:last-child { --touch-inline-start: 0px; --touch-block-start: 6px; --touch-block-end: 2px }
  }`;
  const GROWN = `@media (pointer: coarse) { [data-slot="button"] { min-width: var(--c-touch) !important; min-height: var(--c-touch) !important } }`;

  it("needs no entry, in any sheet: its box, the control it is placed in, and how far it reaches", () => {
    expect(touchSizesIn(AREA)).toEqual([]);
    // A page's own, for a control that is not the seam's: a box in its middle, a finger's size, with nothing to see.
    expect(touchSizesIn(`@media (pointer: coarse) { .title { position: relative } .title::after, .mark::after { content: ""; position: absolute; top: 50%; left: 50%; width: max(100%, var(--c-touch)); height: max(100%, var(--c-touch)); translate: -50% -50% } }`)).toEqual([]);
  });

  it("is a pseudo-element placed absolutely and nothing else: one left in the flow takes room, and a control that is moved is placed", () => {
    const named = (css: string) => touchSizesIn(css).map(nameOf);
    expect(named(`@media (pointer: coarse) { .tick::before { content: "✓"; margin-right: 4px } }`)).toEqual([".tick::before { content }", ".tick::before { margin-right }"]);
    // Placed absolutely in another rule, or under another condition, is not this rule's.
    expect(named(`.tick::after { position: absolute } @media (pointer: coarse) { .tick::after { width: 44px } }`)).toEqual([".tick::after { width }"]);
    expect(named(`@media (pointer: coarse) { .tick::after, .tick { position: absolute; inset: -8px } }`)).toEqual([".tick::after, .tick { position }", ".tick::after, .tick { inset }"]);
    expect(named(`@media (pointer: coarse) { .tick { position: relative; top: 2px } .bar { position: sticky } }`)).toEqual([".tick { top }", ".bar { position }"]);
    // One with something to see is drawn, however it is placed: a badge's words, or a pseudo-element with no content said.
    expect(named(`@media (pointer: coarse) { .badge::after { content: "New"; position: absolute; font-size: var(--c-size-3xl); padding: 4px } }`)).toEqual([
      ".badge::after { content }", ".badge::after { position }", ".badge::after { font-size }", ".badge::after { padding }",
    ]);
    expect(named(`@media (pointer: coarse) { .badge::after { position: absolute; inset: -8px } }`)).toEqual([".badge::after { position }", ".badge::after { inset }"]);
  });

  it("is as big as a tier says: one given a length of its own is a problem, said in its own words, whatever makes the length", () => {
    expect(TIERS).toEqual(["--c-touch", "--c-touch-small"]);
    const own = `@media (pointer: coarse) {
      .fold::after { content: ""; position: absolute; inset: -7px 0 }
      .mark::after { content: ""; position: absolute; top: 50%; width: max(100%, 40px); height: calc(var(--c-touch) - 4px) }
    }`;
    expect(touchSizesIn(own).map((placed) => [nameOf(placed), placed.area])).toEqual([
      [".fold::after { inset }", true],
      [".mark::after { width }", true],
      [".mark::after { height }", true],
    ]);
    expect(check({ "viewer/a.css": own })[0]).toBe(
      'viewer/a.css:2 sets inset of `.fold::after` to a length of its own, -7px 0 (@media (pointer: coarse)): an unseen area is as big as a tier says, var(--c-touch) for a common action or var(--c-touch-small) for a rare one, and has no length of its own (docs/skins.md\'s "Touch").',
    );
    // Listed with why, it passes as any other does, and leaves the list when it is gone.
    const list = { "viewer/a.css": { why: "A fold's row, from before the tiers.", sets: [".fold::after { inset }", ".mark::after { width }", ".mark::after { height }"] } };
    expect(check({ "viewer/a.css": own }, list)).toEqual([]);
    expect(check({ "viewer/a.css": "" }, list)).toHaveLength(3);
  });

  it("has a length of its own when a number carries a unit and is not nought: a share, a token and nought are none", () => {
    for (const value of ["-8px", "40px", "max(100%, 2.5rem)", "calc(var(--c-touch) - 4px)", "-.5em", "10vh"]) expect(hasItsOwnLength(value), value).toBe(true);
    for (const value of ["0px", "0", "50%", "-50% -50%", "var(--c-touch)", "max(100%, var(--c-touch-small))", "calc(-1 * var(--touch-size))", "absolute", '""'])
      expect(hasItsOwnLength(value), value).toBe(false);
  });

  it("does not excuse a control grown itself, as every button of the seam's was on 3 December 2026", () => {
    expect(touchLintProblems({ sheets: new Map([["viewer/ui/touch.css", touchSizesIn(GROWN)]]), list: {} })).toEqual([
      expect.stringMatching(/^viewer\/ui\/touch\.css:1 sets min-width of `\[data-slot="button"\]` by the pointer/),
      expect.stringMatching(/^viewer\/ui\/touch\.css:1 sets min-height of `\[data-slot="button"\]` by the pointer/),
    ]);
  });
});

describe("this repository", () => {
  it("sizes no box by the pointer, but what each owner's touch-sizes.json lists", () => {
    expect(repositoryTouchProblems()).toEqual([]);
  });
});
