// The token lint and its ratchet (tokenLint.ts): on made-up sheets, on a made-up checkout, and on this repository.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FIRST_PARTY_FILE, firstPartyText } from "../../server/modules/installed.ts";
import { BASELINE_FILE, bypassCounts, bypassesIn, bypassKinds, declarationsOf, isTokenFile, repositoryTokenProblems, stylesheets, tokenFileProblems, tokenLintProblems } from "./tokenLint.ts";

const check = (sheets: Record<string, number>, baseline: Record<string, number> = {}) => tokenLintProblems({ sheets: new Map(Object.entries(sheets)), baseline });

describe("a declaration", () => {
  it("draws with tokens alone, whatever it lays out", () => {
    for (const [property, value] of [
      ["color", "var(--c-text)"],
      ["background", "var(--c-surface) no-repeat"],
      ["border", "1px solid var(--c-line)"],
      ["font", "500 var(--c-size-md)/1.3 var(--c-sans)"],
      ["font", "500 var(--c-size-xs)/22px var(--c-mono)"],
      ["font", "inherit"],
      ["font-size", "inherit"],
      ["font-family", "var(--c-mono)"],
      ["border-radius", "var(--c-radius) var(--c-radius) 0 0"],
      ["border-radius", "0"],
      ["box-shadow", "var(--c-shadow-pop)"],
      ["transition", "opacity var(--c-dur) var(--c-ease), transform var(--c-dur) var(--c-ease)"],
      ["transition", "none"],
      ["animation", "spin var(--c-dur-slow) var(--c-ease-linear) infinite"],
      ["padding", "0 28px 12px"],
      ["width", "200px"],
      ["color", "currentColor"],
      ["background", "transparent"],
      ["white-space", "nowrap"],
      ["content", '"black"'],
      ["background", "color-mix(in srgb, var(--c-blue) 14%, transparent)"],
      ["border", "1px solid color-mix(in srgb, var(--cat) 55%, var(--c-surface))"],
      ["mask-image", "linear-gradient(to right, #000 80%, transparent)"],
      ["-webkit-mask-image", "linear-gradient(to right, #000 80%, transparent)"],
    ] as const) {
      expect(bypassKinds(property, value), `${property}: ${value}`).toEqual([]);
    }
  });

  it("bypasses them with a colour, however it is written", () => {
    for (const value of ["#fff", "#0f0f0f", "rgba(0, 0, 0, 0.12)", "rgb(255 255 255 / 0.06)", "hsl(120 50% 50%)", "oklch(0.7 0.1 200)", "white", "color-mix(in srgb, var(--c-blue) 14%, #fff)"]) {
      expect(bypassKinds("background", value), value).toEqual(["colour"]);
    }
    expect(bypassKinds("border", "1px solid #ddd")).toEqual(["colour"]);
    expect(bypassKinds("background", "linear-gradient(var(--c-page), #000)")).toEqual(["colour"]);
  });

  it("bypasses them with a token's fallback written outright, however deep it is", () => {
    expect(bypassKinds("color", "var(--c-accent, #15803d)")).toEqual(["colour"]);
    expect(bypassKinds("background", "var(--zone, #888)")).toEqual(["colour"]);
    expect(bypassKinds("box-shadow", "var(--c-shadow, 0 1px 2px rgba(0, 0, 0, 0.04))")).toEqual(["colour", "shadow"]);
    expect(bypassKinds("box-shadow", "var(--c-shadow, 0 8px 24px var(--c-line))")).toEqual(["shadow"]);
    expect(bypassKinds("color", "var(--a, var(--b, white))")).toEqual(["colour"]);
    expect(bypassKinds("font-size", "var(--c-size-sm, 12px)")).toEqual(["size of type"]);
    // A fallback that is itself a token follows the skin.
    expect(bypassKinds("background", "var(--zone, var(--c-faint))")).toEqual([]);
    expect(bypassKinds("color", "var(--a, color-mix(in srgb, var(--c-blue) 14%, transparent))")).toEqual([]);
  });

  it("draws with tokens alone in a colour function whose every argument is a token, or an element's own property with a number to fall back on", () => {
    for (const [property, value] of [
      ["background", "oklch(var(--cal-face-lightness) var(--cal-face-chroma) var(--face-h, 200))"],
      ["background", "oklch(var(--l) var(--c) var(--h, 200deg) / var(--a, 50%))"],
      ["color", "rgb(var(--r), var(--g), var(--b))"],
      ["color", "HSL(VAR(--h) VAR(--s) VAR(--l))"],
      ["color", "oklch(var(--l) var(--c) var(--h, var(--c-hue)))"],
      ["color", "color(display-p3 var(--r) var(--g) var(--b))"],
      ["background", "linear-gradient(oklch(var(--l) var(--c) var(--h)), var(--c-page))"],
      ["box-shadow", "0 0 0 2px lch(var(--l) var(--c) var(--h))"],
      ["--face", "oklch(var(--l) var(--c) var(--h, 200))"],
      ["color", "var(--x, oklch(var(--l) var(--c) var(--h)))"],
    ] as const) {
      expect(bypassKinds(property, value), `${property}: ${value}`).toEqual([]);
    }
  });

  it("bypasses them with a number written among a colour function's arguments, or a fallback that is not a number", () => {
    for (const value of [
      "oklch(0.9 0.035 var(--face-h, 200))",
      "oklch(var(--l) var(--c) 200)",
      "oklch(var(--l) 0.04 var(--h))",
      "rgb(var(--r) var(--g) var(--b) / 0.5)",
      "oklch(var(--l, #fff) var(--c) var(--h))",
      "oklch(var(--l) var(--c) var(--h, var(--hh, 200 0)))",
      "oklch(var(--l) var(--c) calc(var(--h) + 10))",
      "oklch(from var(--c-accent) l c h)",
      "color(srgb 1 var(--g) var(--b))",
      "oklch(var(--l) var(--c) var(--h)) #fff",
      "oklch()",
    ]) {
      expect(bypassKinds("background", value), value).toEqual(["colour"]);
    }
    // Each function is judged by itself: one of tokens beside one with a number still bypasses them.
    expect(bypassKinds("background", "linear-gradient(oklch(var(--l) var(--c) var(--h)), oklch(0.5 var(--c) var(--h)))")).toEqual(["colour"]);
    expect(bypassKinds("--face", "oklch(0.9 var(--c) var(--h))")).toEqual(["colour"]);
  });

  it("is read whatever case it is written in", () => {
    expect(bypassKinds("background", "#FFF")).toEqual(["colour"]);
    expect(bypassKinds("color", "White")).toEqual(["colour"]);
    expect(bypassKinds("background", "RGBA(0, 0, 0, 0.5)")).toEqual(["colour"]);
    expect(bypassKinds("font-size", "12PX")).toEqual(["size of type"]);
    expect(bypassKinds("transition", "opacity 120MS EASE")).toEqual(["duration", "easing"]);
    expect(bypassKinds("color", "VAR(--c-text)")).toEqual([]);
  });

  it("bypasses them with any of CSS's named colours, not a word that holds one", () => {
    for (const value of ["tomato", "rebeccapurple", "cornflowerblue", "lightgray", "1px solid crimson"]) expect(bypassKinds("background", value), value).toEqual(["colour"]);
    for (const value of ["transparent", "currentColor", "none", "no-repeat", "var(--c-red-line)"]) expect(bypassKinds("background", value), value).toEqual([]);
  });

  it("bypasses them with a system colour (CSS Color 4), the browser's pick, not a word that holds one", () => {
    for (const value of ["Field", "FieldText", "Canvas", "canvastext", "AccentColor", "Highlight", "ButtonFace", "GrayText", "LinkText", "Mark", "1px solid ButtonBorder"]) expect(bypassKinds("background", value), value).toEqual(["colour"]);
    for (const value of ["var(--c-field)", "url(#marker)", "no-repeat"]) expect(bypassKinds("background", value), value).toEqual([]);
    expect(bypassKinds("--panel", "Canvas")).toEqual(["colour"]);
  });

  it("bypasses them with a size of type named by a keyword, not with a variant that holds one", () => {
    for (const value of ["small", "x-large", "xxx-large", "medium", "smaller", "Larger"]) expect(bypassKinds("font-size", value), value).toEqual(["size of type"]);
    expect(bypassKinds("font", "italic small var(--c-sans)")).toEqual(["size of type"]);
    expect(bypassKinds("font", "small-caps 600 var(--c-size-sm) var(--c-sans)")).toEqual([]);
    expect(bypassKinds("font-size", "var(--c-size-sm)")).toEqual([]);
  });

  it("bypasses them with a size of type in any unit, not with nothing or a line height", () => {
    for (const value of ["90%", "11pt", "2vw", "1.2ch"]) expect(bypassKinds("font-size", value), value).toEqual(["size of type"]);
    expect(bypassKinds("font", "500 var(--c-size-sm)/120% var(--c-sans)")).toEqual([]);
    expect(bypassKinds("font-size", "0%")).toEqual([]);
  });

  it("bypasses them with a typeface, a size of type, a corner", () => {
    expect(bypassKinds("font-size", "12px")).toEqual(["size of type"]);
    expect(bypassKinds("font-size", "0.85em")).toEqual(["size of type"]);
    expect(bypassKinds("font", "500 13px/1 var(--c-sans)")).toEqual(["size of type"]);
    expect(bypassKinds("font", '12.5px/1.45 ui-monospace, "SF Mono", Menlo, monospace')).toEqual(["typeface", "size of type"]);
    expect(bypassKinds("font-family", "Georgia, serif")).toEqual(["typeface"]);
    expect(bypassKinds("border-radius", "8px")).toEqual(["radius"]);
    expect(bypassKinds("border-top-left-radius", "3px")).toEqual(["radius"]);
    expect(bypassKinds("border-radius", "50%")).toEqual(["radius"]);
    expect(bypassKinds("border-radius", "var(--c-radius) 4px 0 0")).toEqual(["radius"]);
  });

  it("bypasses them with a shadow that has depth, not with a line drawn as one", () => {
    expect(bypassKinds("box-shadow", "0 16px 40px var(--c-line)")).toEqual(["shadow"]);
    expect(bypassKinds("box-shadow", "0 8px 24px -10px rgba(0, 0, 0, 0.4)")).toEqual(["colour", "shadow"]);
    expect(bypassKinds("box-shadow", "var(--c-shadow), 0 4px 14px rgba(0, 0, 0, 0.06)")).toEqual(["colour", "shadow"]);
    expect(bypassKinds("filter", "drop-shadow(0 2px 4px var(--c-line))")).toEqual(["shadow"]);
    // A ring, and a hairline at an edge: no blur, a token for the colour.
    expect(bypassKinds("box-shadow", "inset 0 0 0 1px var(--c-line)")).toEqual([]);
    expect(bypassKinds("box-shadow", "0 0 0 3px var(--c-surface)")).toEqual([]);
    expect(bypassKinds("box-shadow", "inset -1px 0 0 var(--c-line)")).toEqual([]);
    expect(bypassKinds("box-shadow", "0 0 0 1.5px var(--c-surface), 0 0 0 3px var(--c-text)")).toEqual([]);
    expect(bypassKinds("box-shadow", "0 0 0 3px #111")).toEqual(["colour"]);
  });

  it("bypasses them with a duration or an easing", () => {
    expect(bypassKinds("transition", "opacity 0.12s ease")).toEqual(["duration", "easing"]);
    expect(bypassKinds("transition", "opacity var(--c-dur-fast) ease-out")).toEqual(["easing"]);
    expect(bypassKinds("transition-duration", "240ms")).toEqual(["duration"]);
    expect(bypassKinds("animation", "pulse 2.2s cubic-bezier(0.2, 0.8, 0.2, 1) infinite")).toEqual(["duration", "easing"]);
    expect(bypassKinds("transition-delay", "0s")).toEqual([]);
  });

  it("of a custom property may hold a length of its sheet's layout, never a colour", () => {
    expect(bypassKinds("--cal-gutter", "72px")).toEqual([]);
    expect(bypassKinds("--me", "var(--c-accent)")).toEqual([]);
    expect(bypassKinds("--pb-trail", "#ff7a2f")).toEqual(["colour"]);
  });

  it("is found whatever its name holds, a digit among it", () => {
    expect(bypassesIn(".chart { --series-2: #d95926; --h2: 12px }")).toEqual([{ line: 1, kinds: ["colour"], text: "--series-2: #d95926" }]);
  });
});

describe("a sheet's declarations", () => {
  it("are found wherever its lines and braces fall, and nothing else is", () => {
    const css = `/* a comment: color: #fff; */
@layer ui-sdk;
.one { color: var(--c-text); background: #fff }
.two,
.three:hover {
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.04),
    0 4px 14px rgba(0, 0, 0, 0.06);
}
@media (max-width: 899px) {
  .four::after { content: "a; b { c }"; font-size: 12px; }
}
@keyframes spin { from { opacity: 0 } 50% { opacity: 1 } }`;
    expect(declarationsOf(css).map(({ line, property }) => `${line} ${property}`)).toEqual(["3 color", "3 background", "6 box-shadow", "11 content", "11 font-size", "13 opacity", "13 opacity"]);
    expect(bypassesIn(css)).toEqual([
      { line: 3, kinds: ["colour"], text: "background: #fff" },
      { line: 6, kinds: ["colour", "shadow"], text: "box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 4px 14px rgba(0, 0, 0, 0.06)" },
      { line: 11, kinds: ["size of type"], text: "font-size: 12px" },
    ]);
  });
});

describe("a sheet's text", () => {
  it("is read past a quote escaped in a string, and a comment's marks in one", () => {
    const css = `.a::before { content: "\\""; color: #f00 }\n.b::after { content: "/*"; background: #0f0 }\n.c { color: var(--c-text) /* #00f */ }\n.d::after { content: '*/'; border-color: red }`;
    expect(bypassesIn(css).map(({ line, text }) => `${line} ${text}`)).toEqual(["1 color: #f00", "2 background: #0f0", "4 border-color: red"]);
  });

  it("is read past an escaped brace or semicolon outside a string", () => {
    expect(declarationsOf(".a\\{b { color: #fff }\n.c { content: \\; ; font-size: 12px }").map(({ line, property }) => `${line} ${property}`)).toEqual(["1 color", "2 content", "2 font-size"]);
  });
});

describe("a token file", () => {
  it("is one by its name, and sets tokens alone", () => {
    expect(isTokenFile("viewer/skin/console.tokens.css")).toBe(true);
    expect(isTokenFile("viewer/console/console.css")).toBe(false);
    const css = `[data-skin="console"] { color-scheme: light; --c-page: #ffffff; }\n.part { color: var(--c-text); }`;
    expect(tokenFileProblems("skin.tokens.css", css)).toEqual(["skin.tokens.css:2 sets color: a token file sets tokens alone; a part's rules go in its own sheet."]);
  });
});

describe("the ratchet", () => {
  it("passes a sheet that bypasses nothing and a listed sheet at its ceiling", () => {
    expect(check({ "a.css": 0, "old.css": 40 }, { "old.css": 40 })).toEqual([]);
  });

  it("fails a sheet off the list that bypasses the tokens, naming it, how many, and how to list them", () => {
    const [problem, ...rest] = check({ "viewer/new.css": 2 });
    expect(rest).toEqual([]);
    expect(problem).toContain("viewer/new.css has 2 declarations that bypass the tokens");
    expect(problem).toContain("npm run token-lint -- viewer/new.css");
  });

  it("fails a listed sheet that adds one", () => {
    const [problem] = check({ "old.css": 41 }, { "old.css": 40 });
    expect(problem).toContain("old.css has 41 declarations that bypass the tokens, over its ceiling of 40");
  });

  it("asks for a listed sheet's ceiling to be lowered as it is converted, and for it to leave the list at none", () => {
    expect(check({ "old.css": 12 }, { "old.css": 40 })).toEqual([`old.css is down to 12 declarations that bypass the tokens: lower its ceiling in ${BASELINE_FILE} from 40 to 12.`]);
    expect(check({ "old.css": 0 }, { "old.css": 40 })).toEqual([`old.css bypasses the tokens nowhere now: remove it from ${BASELINE_FILE}.`]);
  });

  it("asks for a listed sheet that is gone to leave the list", () => {
    expect(check({}, { "gone.css": 3 })).toEqual([`gone.css is no longer a stylesheet in the repository: remove it from ${BASELINE_FILE}.`]);
  });
});

describe("a checkout's stylesheets", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-token-lint-"));
    execFileSync("git", ["init", "-q"], { cwd: root });
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("are the tracked and new ones git does not ignore; the token files are not counted", async () => {
    await mkdir(join(root, "skin"));
    await writeFile(join(root, ".gitignore"), "ignored.css\n");
    await writeFile(join(root, "tracked.css"), ".a { color: #fff; font-size: 12px }\n");
    await writeFile(join(root, "skin/night.tokens.css"), "[data-skin] { --c-page: #000 }\n");
    execFileSync("git", ["add", "-A"], { cwd: root });
    await writeFile(join(root, "new.css"), ".b { color: var(--c-text) }\n");
    await writeFile(join(root, "ignored.css"), ".c { color: #000 }\n");
    await writeFile(join(root, "notes.md"), "color: #000\n");
    expect(Object.fromEntries(bypassCounts(stylesheets(root)))).toEqual({ "new.css": 0, "tracked.css": 2 });
  });

  it("are judged by their owner's list: the core's by the root's, a first-party module's by the one in its own folder, with paths from there", async () => {
    const list = (entries: Record<string, number>) => `${JSON.stringify(entries)}\n`;
    await mkdir(join(root, "viewer"));
    await mkdir(join(root, "modules/pond/viewer"), { recursive: true });
    // The pond is first-party, and here; the shed is first-party, and not: nothing of it is judged.
    await writeFile(join(root, FIRST_PARTY_FILE), firstPartyText(["pond", "shed"]));
    await writeFile(join(root, "viewer/old.css"), ".a { color: #fff }\n");
    await writeFile(join(root, "modules/pond/viewer/pond.css"), ".b { color: #000; font-size: 12px }\n");
    await writeFile(join(root, "modules/pond/viewer/pond.tokens.css"), "[data-skin] { --pond-water: #08c }\n");
    await writeFile(join(root, BASELINE_FILE), list({ "viewer/old.css": 1 }));
    await writeFile(join(root, "modules/pond", BASELINE_FILE), list({ "viewer/pond.css": 2 }));
    expect(repositoryTokenProblems(root)).toEqual([]);

    // A module's sheet that adds one is said by its path in the checkout, and by its own list; so is its token file.
    await writeFile(join(root, "modules/pond/viewer/pond.css"), ".b { color: #000; font-size: 12px; border-radius: 3px }\n");
    await writeFile(join(root, "modules/pond/viewer/pond.tokens.css"), "[data-skin] { --pond-water: #08c; color: red }\n");
    expect(repositoryTokenProblems(root)).toEqual([
      expect.stringMatching(new RegExp(`^modules/pond/viewer/pond\\.css has 3 declarations that bypass the tokens, over its ceiling of 2 in modules/pond/${BASELINE_FILE} .*npm run token-lint -- modules/pond/viewer/pond\\.css lists them`)),
      expect.stringMatching(/^modules\/pond\/viewer\/pond\.tokens\.css:1 sets color: /),
    ]);

    // The root's list holds the core's alone: a module's sheet named there is no sheet of the core's.
    await writeFile(join(root, BASELINE_FILE), list({ "viewer/old.css": 1, "modules/pond/viewer/pond.css": 3 }));
    expect(repositoryTokenProblems(root)).toContain(`modules/pond/viewer/pond.css is no longer a stylesheet in the repository: remove it from ${BASELINE_FILE}.`);
  });
});

describe("this repository", () => {
  it("draws with the tokens, or bypasses them no more than each sheet's ceiling", () => {
    expect(repositoryTokenProblems()).toEqual([]);
  });
});
