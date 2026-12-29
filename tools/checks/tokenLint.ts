// A stylesheet draws with the skin's tokens (viewer/skin/console.tokens.css, and a module's own `<name>.tokens.css`),
// so that another skin is one file of values and no page changes: it writes no colour, typeface, size of type, corner,
// shadow, duration or easing outright. The sheets that did when the rule came in are on a ratchet
// (token-bypasses.json): each may not write more than the count it records, its ceiling is lowered as it is converted,
// and it leaves the list once it writes none. The list is its owner's: the core's sheets are judged by the one at the
// repository's root, and each first-party module's by the one in its own folder, with paths from there (none: no sheet
// of it may bypass the tokens), as they are in a repository of its own (tools/module/check.ts judges one module's
// folder so). tokenLint.test.ts runs this on the repository. docs/skins.md has the rule.
//   npm run token-lint                    the repository against the ratchets
//   npm run token-lint -- <sheet.css>...  each bypass in those sheets, by line
//   npm run token-lint -- --counts        every sheet's count now, as each ratchet's JSON, under its file's name

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { byOwner, checkedFiles } from "./coreAlone.ts";

/** The ratchet, at its owner's root (the repository's, or a module's folder): each sheet of it that bypasses the tokens, by its path from there, and the most declarations of it that may. */
export const BASELINE_FILE = "token-bypasses.json";

/** A token file: it holds a skin's values, so it alone writes them outright. */
export const isTokenFile = (path: string): boolean => path.endsWith(".tokens.css");

export type BypassKind = "colour" | "typeface" | "size of type" | "radius" | "shadow" | "duration" | "easing";

export interface Bypass {
  /** The line the declaration starts on, from 1. */
  readonly line: number;
  readonly kinds: readonly BypassKind[];
  /** The declaration as written, on one line. */
  readonly text: string;
}

interface Declaration {
  readonly line: number;
  readonly property: string;
  readonly value: string;
}

/** A sheet's declarations (`property: value`), wherever its braces and lines fall; comments, selectors and at-rules' own words are not among them. */
export function declarationsOf(css: string): Declaration[] {
  const declarations: Declaration[] = [];
  let statement = "";
  let startLine = 1;
  let line = 1;
  let parens = 0;
  let quote: string | null = null;
  const flush = () => {
    // A property's name may hold a digit (--c-series-1).
    const found = statement.match(/^\s*([\w-]+)\s*:([\s\S]*)$/);
    if (found && !statement.trimStart().startsWith("@")) declarations.push({ line: startLine, property: found[1].toLowerCase(), value: found[2].replace(/\s+/g, " ").trim() });
    statement = "";
  };
  for (let at = 0; at < css.length; at++) {
    const char = css[at];
    if (quote === null && char === "/" && css[at + 1] === "*") {
      const end = css.indexOf("*/", at + 2);
      const comment = css.slice(at, end === -1 ? css.length : end + 2);
      line += comment.split("\n").length - 1;
      statement += " ";
      at += comment.length - 1;
      continue;
    }
    if (char === "\n") line++;
    if (char === "\\") {
      // An escaped character is a character of the text, never a quote, a bracket or a brace.
      const escaped = css[++at] ?? "";
      if (escaped === "\n") line++;
      if (statement.trim() === "") startLine = line;
      statement += char + escaped;
      continue;
    }
    if (quote !== null) {
      statement += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") parens++;
    else if (char === ")") parens = Math.max(0, parens - 1);
    if (parens === 0 && quote === null && (char === "{" || char === "}" || char === ";")) {
      // What stands before a `{` is a selector or an at-rule's words, never a declaration.
      if (char === "{") statement = "";
      else flush();
      continue;
    }
    if (statement.trim() === "") startLine = line;
    statement += char;
  }
  flush();
  return declarations;
}

// A colour written outright: a hex, a function of colour, or any of CSS's named colours. A mix of tokens
// (`color-mix(in srgb, var(--c-blue) 22%, transparent)`) is not one: it holds no colour of its own, and follows the skin;
// nor is a colour function of tokens alone (withoutTokenColours).
const NAMED = "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen";
// The system's colours (CSS Color 4): a colour the browser picks for a kind of thing (a field, a button), not the skin.
const SYSTEM = "AccentColor AccentColorText ActiveText ButtonBorder ButtonFace ButtonText Canvas CanvasText Field FieldText GrayText Highlight HighlightText LinkText Mark MarkText SelectedItem SelectedItemText VisitedText";
const COLOUR = new RegExp(`#[0-9a-f]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(|(?<![\\w-])(?:${[...NAMED.split(" "), ...SYSTEM.split(" ")].join("|")})(?![\\w-])`, "i");
// The units a length is written in.
const UNIT = "px|rem|em|pt|pc|ch|ex|vmin|vmax|vw|vh|%";
// A length that is not nothing (`0`, `0px`): `0.85em` is one.
const LENGTH = new RegExp(`(?<![\\w.-])(?!0(?:${UNIT})?(?![\\w.%]))\\d*\\.?\\d+(?:${UNIT})(?![\\w%])`, "i");
// A size of type named by a keyword: its own (`small`) or one from its parent's (`smaller`).
const SIZE_KEYWORD = /(?<![\w-])(?:xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)(?![\w-])/i;
const TIME = /(?<![\w.-])(?!0m?s\b)\d*\.?\d+m?s\b/i;
const EASING = /\b(?:ease(?:-in|-out|-in-out)?|linear|cubic-bezier\(|steps\()/i;
const FACE = /["']|\b(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|BlinkMacSystemFont)\b|-apple-system/i;

/** Where the bracket that opens at `open` closes (the text's end when it never does). */
const closeOf = (text: string, open: number): number => {
  for (let at = open, depth = 0; at < text.length; at++) {
    if (text[at] === "(") depth++;
    else if (text[at] === ")" && --depth === 0) return at;
  }
  return text.length;
};

/** A colour function's arguments, split at the spaces, commas and slashes between them (not those inside a bracket). */
const argumentsOf = (inside: string): string[] => {
  const found: string[] = [];
  let depth = 0;
  let argument = "";
  for (const char of inside) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (depth === 0 && /[\s,/]/.test(char)) {
      if (argument !== "") found.push(argument);
      argument = "";
    } else argument += char;
  }
  return argument === "" ? found : [...found, argument];
};

/** Whether an argument is a token: a `var()` whose fallback, if it has one, is a number or another such `var()`. */
const isTokenArgument = (argument: string): boolean => {
  if (!/^var\(\s*--[\w-]+/i.test(argument) || closeOf(argument, 3) !== argument.length - 1) return false;
  const inside = argument.slice(4, -1);
  const comma = inside.indexOf(",");
  if (comma === -1) return true;
  const fallback = inside.slice(comma + 1).trim();
  return fallback === "" || /^-?\d*\.?\d+(?:%|deg)?$/i.test(fallback) || isTokenArgument(fallback);
};

// A colour function, by its name and opening bracket.
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;

/**
 * A value with each colour function of tokens alone taken out (`oklch(var(--cal-face-lightness) var(--cal-face-chroma)
 * var(--face-h, 200))`): like a mix of tokens, it holds no colour of its own and follows the skin. Every argument is a
 * token, or an element's own custom property with a number for its fallback (`color()`'s space comes first); a number
 * written among them is a colour written outright, and stays.
 */
const withoutTokenColours = (value: string): string => {
  let rest = value;
  for (let from = 0; ; ) {
    COLOUR_FUNCTION.lastIndex = from;
    const found = COLOUR_FUNCTION.exec(rest);
    if (found === null) return rest;
    const open = found.index + found[0].length - 1;
    const close = closeOf(rest, open);
    const all = argumentsOf(rest.slice(open + 1, close));
    const channels = /^color\($/i.test(found[0]) ? all.slice(1) : all;
    if (channels.length > 0 && channels.every(isTokenArgument)) {
      rest = `${rest.slice(0, found.index)} ${rest.slice(close + 1)}`;
      from = found.index;
    } else from = open + 1;
  }
};

/** A value with its tokens taken out: what is left is what the sheet itself wrote, a token's fallback among it. */
const withoutTokens = (value: string): string => {
  let rest = value;
  for (let before = ""; before !== rest; ) {
    before = rest;
    rest = rest.replace(/var\(\s*--[\w-]+\s*(?:,([^()]*(?:\([^()]*\)[^()]*)*))?\)/gi, (_, fallback: string | undefined) => ` ${fallback ?? ""} `);
  }
  return rest;
};

/** A shadow's parts, split at the commas between them (not those inside a colour's brackets). */
const partsOf = (value: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let part = "";
  for (const char of value) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (char === "," && depth === 0) {
      parts.push(part);
      part = "";
    } else part += char;
  }
  return [...parts, part];
};

/** Whether a shadow has depth: a blur. One without (a ring, a hairline at an edge) is a line drawn as a shadow, which is layout. */
const hasBlur = (shadow: string): boolean =>
  partsOf(shadow).some((part) => {
    // Its lengths in order (x, y, blur, spread), a colour's own numbers set aside.
    const lengths = part.replace(/\([^()]*\)|#[0-9a-f]{3,8}\b/gi, " ").match(/(?<![\w.-])-?\d*\.?\d+(?:px|rem|em)?(?![\w.%-])/g) ?? [];
    return lengths.length >= 3 && Number.parseFloat(lengths[2]) !== 0;
  });

/** The ways one declaration bypasses the tokens; none when it draws with them alone (or draws nothing a skin sets). */
export function bypassKinds(property: string, written: string): BypassKind[] {
  const value = withoutTokens(withoutTokenColours(written));
  const kinds: BypassKind[] = [];
  const moves = /^(?:transition|animation)/.test(property);
  // A custom property a sheet sets for itself may hold a length of its layout, never a colour: that is a skin's.
  if (property.startsWith("--")) return COLOUR.test(value) ? ["colour"] : [];
  // A mask's colour is how much shows through, not a colour anyone sees.
  if (COLOUR.test(value) && !moves && !/^(?:content|will-change|grid-template|grid-area|font-family|(?:-webkit-)?mask)/.test(property)) kinds.push("colour");
  if (property === "font-family" && /[a-z"']/i.test(value.replace(/\b(?:inherit|initial|unset|revert(?:-layer)?)\b/gi, ""))) kinds.push("typeface");
  if (property === "font" && FACE.test(value)) kinds.push("typeface");
  // A font's size is what stands before its line height (`13px/1.3`); the line height is layout.
  if ((property === "font-size" || property === "font") && (LENGTH.test(value.replace(new RegExp(`/\\s*[\\d.]+(?:${UNIT})?`, "gi"), " ")) || SIZE_KEYWORD.test(value))) kinds.push("size of type");
  if (property.includes("radius") && (LENGTH.test(value) || /\d%/.test(value))) kinds.push("radius");
  if ((property === "box-shadow" || property === "text-shadow") && hasBlur(value)) kinds.push("shadow");
  if (property === "filter" && /drop-shadow\([^)]*\d/.test(value)) kinds.push("shadow");
  if (moves && TIME.test(value)) kinds.push("duration");
  if (moves && EASING.test(value)) kinds.push("easing");
  return kinds;
}

/** Each declaration of a sheet that bypasses the tokens. */
export const bypassesIn = (css: string): Bypass[] =>
  declarationsOf(css).flatMap(({ line, property, value }) => {
    const kinds = bypassKinds(property, value);
    return kinds.length > 0 ? [{ line, kinds, text: `${property}: ${value}` }] : [];
  });

/** What a token file holds that is not a token: it sets names (and the look's `color-scheme`) and nothing else. */
export const tokenFileProblems = (path: string, css: string): string[] =>
  declarationsOf(css)
    .filter(({ property }) => !property.startsWith("--") && property !== "color-scheme")
    .map(({ line, property }) => `${path}:${line} sets ${property}: a token file sets tokens alone; a part's rules go in its own sheet.`);

const CONVERT = "write it with a token (viewer/skin/console.tokens.css, or the module's own token file)";

/**
 * What is wrong with these sheets' bypass counts, given the ratchet; none when all is well. `at` is where the sheets'
 * owner is from the checkout's root ("modules/<id>/" for a module judged in a checkout; nothing for the core, and for
 * a folder judged alone), which names each sheet and the list in what is said.
 */
export function tokenLintProblems({ sheets, baseline, at = "" }: { sheets: ReadonlyMap<string, number>; baseline: Readonly<Record<string, number>>; at?: string }): string[] {
  const problems: string[] = [];
  const list = `${at}${BASELINE_FILE}`;
  for (const [own, count] of [...sheets].sort(([a], [b]) => a.localeCompare(b))) {
    const path = `${at}${own}`;
    const ceiling = baseline[own];
    const declarations = `declaration${count === 1 ? "" : "s"}`;
    if (ceiling === undefined) {
      if (count > 0) problems.push(`${path} has ${count} ${declarations} that bypass the tokens: ${CONVERT} (npm run token-lint -- ${path} lists them).`);
    } else if (count === 0) {
      problems.push(`${path} bypasses the tokens nowhere now: remove it from ${list}.`);
    } else if (count > ceiling) {
      problems.push(`${path} has ${count} ${declarations} that bypass the tokens, over its ceiling of ${ceiling} in ${list} (a sheet may not add one): ${CONVERT} (npm run token-lint -- ${path} lists them).`);
    } else if (count < ceiling) {
      problems.push(`${path} is down to ${count} ${declarations} that bypass the tokens: lower its ceiling in ${list} from ${ceiling} to ${count}.`);
    }
  }
  for (const own of Object.keys(baseline).sort()) {
    if (!sheets.has(own)) problems.push(`${at}${own} is no longer a stylesheet in the repository: remove it from ${list}.`);
  }
  return problems;
}

/** Each stylesheet among `paths` (from `folder`) that is still there, with its text. */
export function sheetsIn(folder: string, paths: readonly string[]): Map<string, string> {
  const sheets = new Map<string, string>();
  for (const path of paths.filter((listed) => listed.endsWith(".css"))) {
    const file = join(folder, path);
    if (existsSync(file) && statSync(file).isFile()) sheets.set(path, readFileSync(file, "utf8"));
  }
  return sheets;
}

/**
 * Each stylesheet git tracks, or would (new ones it does not ignore), in the checkout at `root`,
 * with its text.
 */
export const stylesheets = (root = REPO): Map<string, string> => sheetsIn(root, checkedFiles(root));

/** How many declarations of each parts sheet (every sheet but the token files) bypass the tokens. */
export const bypassCounts = (sheets: ReadonlyMap<string, string>): Map<string, number> =>
  new Map([...sheets].filter(([path]) => !isTokenFile(path)).map(([path, css]) => [path, bypassesIn(css).length]));

/** The ratchet of the owner whose root is `folder`; none for one that keeps no list. */
export const readBaseline = (folder = REPO): Record<string, number> => (existsSync(join(folder, BASELINE_FILE)) ? JSON.parse(readFileSync(join(folder, BASELINE_FILE), "utf8")) : {});

/**
 * The problems of one owner's sheets: those among `paths`, from its root `folder` (the repository's for the core, a
 * module's own folder): the parts sheets against the ratchet there, and the token files against their one job. `at`
 * names that folder from the checkout's root in what is said.
 */
export function folderTokenProblems(folder: string, paths: readonly string[], at = ""): string[] {
  const sheets = sheetsIn(folder, paths);
  return [
    ...tokenLintProblems({ sheets: bypassCounts(sheets), baseline: readBaseline(folder), at }),
    ...[...sheets].filter(([path]) => isTokenFile(path)).flatMap(([path, css]) => tokenFileProblems(`${at}${path}`, css)),
  ];
}

/** The problems in the checkout at `root`: the core's sheets by the root's ratchet, and each first-party module's by its own (coreAlone.ts's byOwner). */
export function repositoryTokenProblems(root = REPO): string[] {
  return byOwner(checkedFiles(root), root).flatMap(({ at, paths }) => folderTokenProblems(join(root, at), paths, at));
}

if (import.meta.main) {
  const asked = process.argv.slice(2);
  if (asked.includes("--counts")) {
    // Each owner's counts as its own ratchet would hold them, under that ratchet's file from the root.
    const lists = byOwner(checkedFiles()).flatMap(({ at, paths }) => {
      const counts = [...bypassCounts(sheetsIn(join(REPO, at), paths))].filter(([, count]) => count > 0).sort(([a], [b]) => a.localeCompare(b));
      return counts.length > 0 ? [[`${at}${BASELINE_FILE}`, Object.fromEntries(counts)] as const] : [];
    });
    console.log(JSON.stringify(Object.fromEntries(lists), null, 2));
  } else if (asked.length > 0) {
    for (const path of asked) {
      const found = bypassesIn(readFileSync(path, "utf8"));
      for (const bypass of found) console.log(`${path}:${bypass.line}: ${bypass.kinds.join(", ")}: ${bypass.text}`);
      console.log(`${path}: ${found.length} declaration${found.length === 1 ? "" : "s"} bypass the tokens.`);
    }
  } else {
    const problems = repositoryTokenProblems();
    if (problems.length > 0) {
      for (const problem of problems) console.error(problem);
      process.exit(1);
    }
    console.log(`Every stylesheet draws with the tokens, or bypasses them no more than its ceiling in its owner's ${BASELINE_FILE} (the root's, or its module's own).`);
  }
}
