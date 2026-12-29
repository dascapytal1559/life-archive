// On a touch screen a control is drawn as it is at a desk: the same size, in the same place, its row as tall. What a
// finger needs is the area it can press, and that grows unseen, by the seam's one rule (viewer/ui/touch.css), to one of
// the skin's two sizes: `--c-touch` each way for a common action (44 px, Apple's 44 x 44 pt), `--c-touch-small` each way
// for a rare one, and up and down for a common one where room that way is scarce (28 px, Apple's minimum). So a rule
// that holds only for one kind of pointer (`@media (pointer: coarse)`, `(hover: none)`, and their `any-` and other
// values, a desk's `(hover: hover)` and a bare `(hover)` among them) sets nothing that sizes or places a box: no width,
// height, padding, margin, border, size of type, line height, gap, display or position, and no custom property a size
// is worked out from in any sheet of the checkout, whatever it holds (sizingProperties). A control grown that way looks right on the
// page it was tried on and breaks the others (3 December 2026: every seam button grown to 44 px each way made the
// Habits page's check boxes 44 px squares and its rows uneven).
//
// The declarations that do are on a list (touch-sizes.json), each named by its sheet, its selector and its property,
// with why its sheet may: an option of a list he opens, a page's layout for a phone held sideways. Two things need no
// entry, in any sheet: an unseen area itself, which sizes no box (unseenAreas: a pseudo-element placed absolutely, the
// control made what it is placed in, how far it reaches each way), and a text box's type at 16 px, so an iPhone does
// not zoom in on it (isTheNoZoomSize). An unseen area is as big as a tier says and no other size: one given a length of
// its own (`inset: -8px`, `width: 40px`) is judged as a box sized by the pointer is (isOffTheTiers). A declaration off
// the list is a problem, and so is one listed that is gone (the list only ever says what is there). The list is its
// owner's: the core's sheets are judged by the one at the repository's root, and each first-party module's by the one
// in its own folder, with paths from there (none: no sheet of it may), as tokenLint.ts's is.
// touchLint.test.ts runs this on the repository. docs/skins.md has the rule. What a finger meets on a page is measured,
// not read from a sheet: the browsers' lane does that at a phone's size (shipped/tools/browser, docs/browsers.md).
//   npm run touch-lint                    the repository against the lists
//   npm run touch-lint -- <sheet.css>...  each such declaration in those sheets, by line
//   npm run touch-lint -- --lists         every sheet's declarations now, as each list's JSON would hold them (the whys are yours)

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { byOwner, checkedFiles } from "./coreAlone.ts";
import { sheetsIn } from "./tokenLint.ts";

/** The list, at its owner's root (the repository's, or a module's folder): each sheet of it that sizes something by the pointer, by its path from there. */
export const TOUCH_FILE = "touch-sizes.json";

/** A sheet's entry of the list: why it may, and each declaration that does, as `selector { property }`. */
export interface TouchEntry {
  readonly why: string;
  readonly sets: readonly string[];
}

export type TouchList = Readonly<Record<string, TouchEntry>>;

/** A declaration with where it stands: the conditions of the `@media` rules round it, and its rule's selector. */
export interface Placed {
  /** The line it starts on, from 1. */
  readonly line: number;
  /** Each `@media` round it, outermost first, by its condition as written. */
  readonly media: readonly string[];
  /** Its rule's selector, on one line; a nested rule's with those it is nested in before it. */
  readonly selector: string;
  readonly property: string;
  readonly value: string;
  /** It is an unseen area's, given a length of its own where a tier's belongs (isOffTheTiers); set by touchSizesIn alone. */
  readonly area?: true;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A sheet's declarations, each with the `@media` conditions and the selector it stands under; comments are no part of it. */
export function placedDeclarations(css: string): Placed[] {
  const found: Placed[] = [];
  /** The blocks open now, outermost first: an at-rule by its name and words, a style rule by its selector. */
  const open: Array<{ at?: string; words: string }> = [];
  let statement = "";
  let startLine = 1;
  let line = 1;
  let parens = 0;
  let quote: string | null = null;
  const flush = () => {
    const declared = statement.match(/^\s*([\w-]+)\s*:([\s\S]*)$/);
    if (declared && !statement.trimStart().startsWith("@")) {
      found.push({
        line: startLine,
        media: open.filter(({ at }) => at === "media").map(({ words }) => words),
        selector: open.filter(({ at }) => at === undefined).map(({ words }) => words).join(" "),
        property: declared[1].toLowerCase(),
        value: oneLine(declared[2]),
      });
    }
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
      if (char === "{") {
        const words = oneLine(statement);
        const rule = words.match(/^@([\w-]+)\s*(.*)$/);
        open.push(rule ? { at: rule[1].toLowerCase(), words: rule[2] } : { words });
        statement = "";
      } else {
        flush();
        if (char === "}") open.pop();
      }
      continue;
    }
    if (statement.trim() === "") startLine = line;
    statement += char;
  }
  flush();
  return found;
}

/** Whether an `@media` condition asks what kind of pointer the screen has (a finger, a mouse; whether it can hover), with an answer or bare (`(hover)`: one that can). */
export const asksThePointer = (condition: string): boolean => /\(\s*(?:any-)?(?:pointer|hover)\s*[:)]/i.test(condition);

// What sizes or places a box, by its property: its own size, the room in and round it, its edge, its type's size and
// lines, the room between what it holds, and how it is laid out.
const SIZES =
  /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|padding(?:-.+)?|margin(?:-.+)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-width)?|font|font-size|line-height|letter-spacing|gap|row-gap|column-gap|flex(?:-(?:basis|grow|shrink|direction|wrap|flow))?|grid(?:-.+)?|display|position|inset(?:-.+)?|top|right|bottom|left|float|aspect-ratio|box-sizing|white-space|content|zoom)$/;

/**
 * Whether a declaration sizes or places a box. A custom property does when it holds a length (a page's own
 * `--control-h`), which some rule then lays out with, and whatever it holds when it is one of `sizing`, those a size
 * is worked out from (sizingProperties: `--box: var(--c-touch)` read by `width: var(--box, 12px)`, a `--scale: 2` in a
 * `calc()`).
 */
export function sizesABox(property: string, value: string, sizing: ReadonlySet<string> = new Set()): boolean {
  if (property.startsWith("--")) return sizing.has(property) || /(?<![\w.-])\d*\.?\d+(?:px|rem|em|ch|vw|vh|%)(?![\w%])/i.test(value);
  return SIZES.test(property);
}

/** The custom properties a value reads (`var(--box, 12px)` reads `--box`). */
const readIn = (value: string): string[] => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((found) => found[1]!);

/**
 * The one size every sheet may set by the pointer, with no entry: a text box's type at the skin's 16 px (`--c-size-xl`),
 * under which an iPhone zooms the page in on the box as it takes the focus, and leaves it zoomed.
 */
export const isTheNoZoomSize = (property: string, value: string): boolean => property === "font-size" && /^var\(\s*--c-size-xl\s*\)$/.test(value);

const rule = ({ media, selector }: Pick<Placed, "media" | "selector">): string => `${media.join(" and ")} { ${selector}`;

/** A rule's selectors, one each: its list cut at the commas that are in no bracket (`:where(a, b)::before, c::after` is two). */
function selectorsOf(selector: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < selector.length; index++) {
    const char = selector[index];
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (char === "," && depth === 0) {
      found.push(selector.slice(from, index).trim());
      from = index + 1;
    }
  }
  return [...found, selector.slice(from).trim()];
}

/** Whether every selector of a rule names a pseudo-element of something (`::before`, `::after`), and nothing else. */
const isOfPseudoElements = (selector: string): boolean => selectorsOf(selector).every((one) => /::(?:before|after)$/.test(one));

/** The skin's two sizes of a touch area: a common action's each way, and a rare one's (and a common one's up and down, where room that way is scarce). */
export const TIERS = ["--c-touch", "--c-touch-small"] as const;

/** How far past a control's own edge its area may go: both ways along one line (`--touch-inline`, `--touch-block`), or one way (`--touch-inline-start`, `--touch-block-end`). */
const isAReach = (property: string): boolean => /^--touch-(?:inline|block)(?:-(?:start|end))?$/.test(property);

/** The rules of pseudo-elements alone that place them absolutely and give them no content (`content: ""`): an unseen area's own box. */
const areaRules = (placed: readonly Placed[]): Set<string> => {
  const of = (property: string, matches: (value: string) => boolean) => new Set(placed.filter((one) => isOfPseudoElements(one.selector) && one.property === property && matches(one.value)).map(rule));
  const empty = of("content", (value) => value === '""' || value === "''");
  return new Set([...of("position", (value) => value === "absolute")].filter((one) => empty.has(one)));
};

/**
 * The declarations among `placed` that make an unseen area and size no box, so any sheet may set them by the pointer
 * with no entry: all of a rule of pseudo-elements alone that places them absolutely with no content (the area's own
 * box, which takes no room in its control and draws nothing), `position: relative` on anything (the control made what that box is placed in: it moves
 * nothing), and how far an area may reach (`--touch-inline`, `--touch-block`, and each for one side alone). Anything
 * else is judged: a `min-height` of the control itself, as on 3 December 2026, and a pseudo-element left in the flow,
 * which takes room.
 */
export function unseenAreas(placed: readonly Placed[]): Set<Placed> {
  const areas = areaRules(placed);
  return new Set(placed.filter((one) => areas.has(rule(one)) || (one.property === "position" && one.value === "relative") || isAReach(one.property)));
}

/**
 * Whether a value holds a length of its own: a number with a unit that is not nought (`-8px`, `2.5rem`). A share of
 * the control (`50%`, `max(100%, var(--c-touch))`), nought and a token are none.
 */
export const hasItsOwnLength = (value: string): boolean => [...value.matchAll(/(?<![\w.-])-?(\d*\.?\d+)(?:px|rem|em|ch|vw|vh)(?![\w%])/gi)].some(([, number]) => Number.parseFloat(number) !== 0);

/**
 * The declarations among `placed` that give an unseen area a size off the tiers: in a rule that makes one (see
 * unseenAreas), a length of its own. An area is as big as the skin's `--c-touch` or `--c-touch-small` says, so that
 * the two sizes are said once, in the skin, and no sheet has a third.
 */
export function isOffTheTiers(placed: readonly Placed[]): Set<Placed> {
  const areas = areaRules(placed);
  return new Set(placed.filter((one) => areas.has(rule(one)) && hasItsOwnLength(one.value)));
}

/**
 * The custom properties a box's size is worked out from, in these sheets taken together: each that a declaration
 * sizing a box reads (an unseen area's own sizes none), and each that one of those reads in turn. Set by the pointer,
 * any of them sizes a box by the pointer, whatever its value.
 */
export function sizingProperties(sheets: Iterable<readonly Placed[]>): Set<string> {
  const reads = new Map<string, Set<string>>();
  const sizing = new Set<string>();
  for (const placed of sheets) {
    const unseen = unseenAreas(placed.filter((one) => one.media.some(asksThePointer)));
    for (const one of placed) {
      if (unseen.has(one)) continue;
      if (one.property.startsWith("--")) {
        const read = reads.get(one.property) ?? new Set<string>();
        for (const name of readIn(one.value)) read.add(name);
        reads.set(one.property, read);
      } else if (SIZES.test(one.property)) for (const name of readIn(one.value)) sizing.add(name);
    }
  }
  const next = [...sizing];
  for (let name = next.pop(); name !== undefined; name = next.pop()) {
    for (const read of reads.get(name) ?? []) if (!sizing.has(read)) (sizing.add(read), next.push(read));
  }
  return sizing;
}

/** How the list names a declaration. */
export const nameOf = ({ selector, property }: Pick<Placed, "selector" | "property">): string => `${selector} { ${property} }`;

/**
 * Each declaration of a sheet that sizes or places a box under a condition that asks the pointer, but an unseen area's
 * and the no-zoom size; and each of an unseen area's that gives it a length of its own (marked `area`). `sizing` is
 * the custom properties a size is worked out from (sizingProperties), the sheet's own unless said.
 */
export function touchSizesIn(css: string, sizing?: ReadonlySet<string>): Placed[] {
  return touchSizesOf(placedDeclarations(css), sizing);
}

function touchSizesOf(declarations: readonly Placed[], sizing: ReadonlySet<string> = sizingProperties([declarations])): Placed[] {
  const asked = declarations.filter((placed) => placed.media.some(asksThePointer));
  const unseen = unseenAreas(asked);
  const offTiers = isOffTheTiers(asked);
  return asked.flatMap((placed) => {
    if (offTiers.has(placed)) return [{ ...placed, area: true as const }];
    return sizesABox(placed.property, placed.value, sizing) && !isTheNoZoomSize(placed.property, placed.value) && !unseen.has(placed) ? [placed] : [];
  });
}

const HOW = "on a touch screen a control is drawn as at a desk, and its touch area alone grows, unseen (viewer/ui/touch.css, docs/skins.md's \"Touch\")";
const HOW_BIG = `an unseen area is as big as a tier says, var(${TIERS[0]}) for a common action or var(${TIERS[1]}) for a rare one, and has no length of its own (docs/skins.md's "Touch")`;

/**
 * What is wrong with these sheets, given the list; none when all is well. `at` is where the sheets' owner is from the
 * checkout's root ("modules/<id>/" for a module judged in a checkout; nothing for the core, and for a folder judged
 * alone), which names each sheet and the list in what is said.
 */
export function touchLintProblems({ sheets, list, at = "" }: { sheets: ReadonlyMap<string, readonly Placed[]>; list: TouchList; at?: string }): string[] {
  const problems: string[] = [];
  const file = `${at}${TOUCH_FILE}`;
  for (const [own, found] of [...sheets].sort(([a], [b]) => a.localeCompare(b))) {
    const path = `${at}${own}`;
    const entry = list[own];
    const listed = new Set(entry?.sets ?? []);
    const named = new Set(found.map(nameOf));
    for (const placed of found) {
      if (listed.has(nameOf(placed))) continue;
      const where = `${path}:${placed.line} sets ${placed.property} of \`${placed.selector}\``;
      const asked = `(@media ${placed.media.filter(asksThePointer).join(" and ")})`;
      problems.push(placed.area ? `${where} to a length of its own, ${placed.value} ${asked}: ${HOW_BIG}.` : `${where} by the pointer ${asked}: ${HOW}.`);
    }
    for (const name of entry?.sets ?? []) {
      if (!named.has(name)) problems.push(`${path} no longer sets \`${name}\` by the pointer: remove it from ${file}${named.size === 0 ? ", and the sheet with it" : ""}.`);
    }
    if (entry !== undefined && found.length > 0 && entry.why.trim() === "") problems.push(`${path} is in ${file} with no why: say why its sizes may follow the pointer.`);
  }
  for (const own of Object.keys(list).sort()) {
    if (!sheets.has(own)) problems.push(`${at}${own} is no longer a stylesheet in the repository: remove it from ${file}.`);
  }
  return problems;
}

/** The list of the owner whose root is `folder`; none for one that keeps no list. */
export const readTouchList = (folder = REPO): TouchList => (existsSync(join(folder, TOUCH_FILE)) ? JSON.parse(readFileSync(join(folder, TOUCH_FILE), "utf8")) : {});

/** Each sheet's declarations, read once. */
const declarationsIn = (sheets: ReadonlyMap<string, string>): Map<string, Placed[]> => new Map([...sheets].map(([path, css]) => [path, placedDeclarations(css)]));

/** Each sheet's declarations that size by the pointer, given the custom properties a size is worked out from: those of these sheets unless said. */
const foundIn = (sheets: ReadonlyMap<string, readonly Placed[]>, sizing: ReadonlySet<string> = sizingProperties(sheets.values())): Map<string, Placed[]> =>
  new Map([...sheets].map(([path, placed]) => [path, touchSizesOf(placed, sizing)]));

/**
 * The problems of one owner's sheets: those among `paths`, from its root `folder` (the repository's for the core, a
 * module's own folder), against the list there. `at` names that folder from the checkout's root in what is said.
 * `sizing` is the custom properties a size is worked out from (sizingProperties), its own sheets' unless said.
 */
export const folderTouchProblems = (folder: string, paths: readonly string[], at = "", sizing?: ReadonlySet<string>): string[] =>
  touchLintProblems({ sheets: foundIn(declarationsIn(sheetsIn(folder, paths)), sizing), list: readTouchList(folder), at });

/** Every owner's sheets in the checkout at `root`, with its declarations, and the custom properties a size is worked out from in all of them (a module's sheet may size by one the core's sets). */
function ownersIn(root: string) {
  const owners = byOwner(checkedFiles(root), root).map(({ at, paths }) => ({ at, sheets: declarationsIn(sheetsIn(join(root, at), paths)) }));
  return { owners, sizing: sizingProperties(owners.flatMap(({ sheets }) => [...sheets.values()])) };
}

/** The problems in the checkout at `root`: the core's sheets by the root's list, and each first-party module's by its own (coreAlone.ts's byOwner). */
export function repositoryTouchProblems(root = REPO): string[] {
  const { owners, sizing } = ownersIn(root);
  return owners.flatMap(({ at, sheets }) => touchLintProblems({ sheets: foundIn(sheets, sizing), list: readTouchList(join(root, at)), at }));
}

if (import.meta.main) {
  const asked = process.argv.slice(2);
  if (asked.includes("--lists")) {
    // Each owner's declarations as its own list would hold them, under that list's file from the root; a why kept where there is one.
    const { owners, sizing } = ownersIn(REPO);
    const lists = owners.flatMap(({ at, sheets: declared }) => {
      const kept = readTouchList(join(REPO, at));
      const sheets = [...foundIn(declared, sizing)].filter(([, found]) => found.length > 0).sort(([a], [b]) => a.localeCompare(b));
      const list = Object.fromEntries(sheets.map(([path, found]) => [path, { why: kept[path]?.why ?? "", sets: [...new Set(found.map(nameOf))] }]));
      return sheets.length > 0 ? [[`${at}${TOUCH_FILE}`, list] as const] : [];
    });
    console.log(JSON.stringify(Object.fromEntries(lists), null, 2));
  } else if (asked.length > 0) {
    for (const path of asked) {
      const found = touchSizesIn(readFileSync(path, "utf8"));
      for (const placed of found) console.log(`${path}:${placed.line}: @media ${placed.media.join(" and ")}: ${nameOf(placed)}: ${placed.value}`);
      console.log(`${path}: ${found.length} declaration${found.length === 1 ? "" : "s"} size${found.length === 1 ? "s" : ""} a box by the pointer.`);
    }
  } else {
    const problems = repositoryTouchProblems();
    if (problems.length > 0) {
      for (const problem of problems) console.error(problem);
      process.exit(1);
    }
    console.log("No stylesheet sizes a box by the pointer, or an unseen area off the two tiers, but those touch-sizes.json lists.");
  }
}
