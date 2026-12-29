// The seam (docs/skins.md): a control's keyboard, focus and ARIA come from UI SDK, and UI SDK is reached only through
// viewer/ui/, one small file a kind of control, each exporting a control with props of this project's own. So the
// library can change under the pages, or be changed for another, by rewriting those files alone. Three things hold it:
// only the seam imports the library; the seam imports nothing of a page's; and the seam's stylesheets style named parts
// alone, so they never reach an element that is not theirs (but one a page handed them by saying `data-touch`, which
// asks the seam for a touch area: touch.css). A fourth, on a ratchet (widget-roles.json): a page writes
// no widget's role by hand, which is the seam's to give. The ratchet is its owner's: the core's pages are judged by the
// one at the repository's root, and each first-party module's by the one in its own folder, with paths from there
// (none: it may write none), as they are in a repository of its own (tools/module/check.ts judges one module's folder
// so). seam.test.ts runs these on the repository.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { MODULES_DIR } from "../../server/modules/installed.ts";
import { byOwner, checkedFiles } from "./coreAlone.ts";
import { CODE_EXTENSIONS } from "./fileSize.ts";

/** The seam's folder, from the repository's root. */
export const SEAM = "viewer/ui/";

/** The kinds of file whose imports the seam's rules read: every code file but a stylesheet. */
const IMPORTING = [...CODE_EXTENSIONS].filter((extension) => extension !== ".css");

/** The packages only the seam imports. */
export const LIBRARY = /^@ui-sdk\//;

/** What a file imports: each `from "…"`, bare `import "…"` and `import("…")`. */
export const importsOf = (code: string): string[] =>
  [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(["'])([^"'\n]+)\1/g)].map((match) => match[2]);

/** A selector list's selectors, parted at its own commas (not those inside `:is(…)` or an attribute's brackets). */
const listOf = (list: string): string[] => {
  const selectors: string[] = [];
  let depth = 0;
  let selector = "";
  for (const char of list) {
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    if (char === "," && depth === 0) {
      selectors.push(selector.trim());
      selector = "";
    } else selector += char;
  }
  return [...selectors, selector.trim()].filter(Boolean);
};

/** The selectors of a sheet's rules: what stands before each `{` that is not an at-rule's own words or a keyframe's step. */
export function selectorsOf(css: string): { line: number; selector: string }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const found: { line: number; selector: string }[] = [];
  let statement = "";
  let line = 1;
  let startLine = 1;
  let keyframes = 0;
  const depth: boolean[] = [];
  for (const char of text) {
    if (char === "\n") line++;
    if (char === "{") {
      const prelude = statement.replace(/\s+/g, " ").trim();
      const inKeyframes = keyframes > 0;
      const opensKeyframes = /^@(?:-webkit-)?keyframes\b/.test(prelude);
      if (!prelude.startsWith("@") && !inKeyframes) for (const selector of listOf(prelude)) found.push({ line: startLine, selector });
      depth.push(opensKeyframes);
      if (opensKeyframes) keyframes++;
      statement = "";
    } else if (char === "}") {
      if (depth.pop()) keyframes--;
      statement = "";
    } else if (char === ";") statement = "";
    else {
      if (statement.trim() === "") startLine = line;
      statement += char;
    }
  }
  return found;
}

/** A selector's compounds, parted at its combinators (not those inside `:is(…)` or an attribute's brackets). */
const compoundsOf = (selector: string): string[] => {
  const compounds: string[] = [];
  let depth = 0;
  let compound = "";
  for (const char of selector.trim()) {
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    if (depth === 0 && /[\s>+~]/.test(char)) {
      if (compound !== "") compounds.push(compound);
      compound = "";
    } else compound += char;
  }
  return compound === "" ? compounds : [...compounds, compound];
};

/**
 * Whether a compound selector is a named part: it has `[data-part…]` of its own, or is `:is(…)` or `:where(…)` of
 * named parts alone (a part inside `:not(…)` or `:has(…)` is not one). An element that says `[data-touch…]` counts as
 * one: a page's own element that asks the seam for a touch area (touch.css), handed to the seam by saying so.
 */
const isPart = (compound: string): boolean => {
  let own = "";
  let depth = 0;
  let inner = "";
  let name = "";
  for (const char of compound) {
    if (char === "(" && depth++ === 0) {
      name = own.match(/:([\w-]+)$/)?.[1].toLowerCase() ?? "";
      inner = "";
      continue;
    }
    if (char === ")" && --depth === 0) {
      if ((name === "is" || name === "where") && listOf(inner).every(styledIsPart)) return true;
      continue;
    }
    if (depth > 0) inner += char;
    else own += char;
  }
  return /\[\s*data-(?:part|touch)\s*(?:[~|^$*]?=|\])/i.test(own);
};

/** Whether a selector styles a named part: the last of its compounds is one, never an element a part holds. */
const styledIsPart = (selector: string): boolean => {
  const last = compoundsOf(selector).at(-1);
  return last !== undefined && isPart(last);
};

/** What is wrong with these files, by the seam's three rules; none when all is well. */
export function seamProblems(files: ReadonlyMap<string, string>): string[] {
  const problems: string[] = [];
  for (const [path, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const inSeam = path.startsWith(SEAM);
    if (IMPORTING.some((extension) => path.endsWith(extension))) {
      for (const name of importsOf(text)) {
        if (LIBRARY.test(name) && !inSeam) problems.push(`${path} imports ${name}: only the seam (${SEAM}) imports the library; use, or add, a control there (docs/skins.md).`);
        if (inSeam && name.startsWith(".") && !normalize(join(dirname(path), name)).startsWith(SEAM)) {
          problems.push(`${path} imports ${name}: the seam (${SEAM}) imports nothing of a page's, so its controls stay any page's to use.`);
        }
      }
    } else if (inSeam && path.endsWith(".css")) {
      for (const { line, selector } of selectorsOf(text)) {
        if (!styledIsPart(selector)) problems.push(`${path}:${line} styles \`${selector}\`: the seam's sheets style named parts alone (a selector whose last part is [data-part=…], or [data-touch=…] for what a page marks for a touch area); an element a part holds gets a part of its own, or is styled by the page's sheet.`);
      }
    }
  }
  return problems;
}

/**
 * Each page-side code file, and each of the seam's stylesheets, among `paths` (from `folder`) that is still there,
 * with its text, named with `at` before its path: nothing for a checkout's own files, and "modules/<id>/" for the
 * files of a module's folder judged alone, which the rules then know as the module's files they are in a checkout.
 */
function seamFilesIn(folder: string, paths: readonly string[], at = ""): Map<string, string> {
  const read = (path: string): boolean => IMPORTING.some((extension) => path.endsWith(extension)) || (path.startsWith(SEAM) && path.endsWith(".css"));
  const files = new Map<string, string>();
  for (const path of paths.filter((listed) => read(`${at}${listed}`))) {
    const file = join(folder, path);
    if (existsSync(file) && statSync(file).isFile()) files.set(`${at}${path}`, readFileSync(file, "utf8"));
  }
  return files;
}

/**
 * Each page-side code file, and each of the seam's stylesheets, that git tracks, or would (new ones it does not
 * ignore), in the checkout at `root`, with its text.
 */
export const seamFiles = (root = REPO): Map<string, string> => seamFilesIn(root, checkedFiles(root));

/** The problems in the checkout at `root`. */
export const repositorySeamProblems = (root = REPO): string[] => seamProblems(seamFiles(root));

// A widget's role (how a thing is operated: a menu, a tab, a radio) comes from the seam, with the keyboard and focus its
// pattern asks for; written by hand beside the seam it promises keys nothing gives (docs/skins.md). The pages that did
// when the rule came in are on a ratchet (widget-roles.json), as the stylesheets are on theirs (tokenLint.ts): each may
// not write more than the count it records, its ceiling is lowered as it is converted, and it leaves the list at none.

/** The ratchet, at its owner's root (the repository's, or a module's folder): each page of it that writes a widget's role by hand, by its path from there, and how many it may. */
export const ROLES_FILE = "widget-roles.json";

/** The roles of a widget: a part someone operates with keys and focus, which the seam's controls give (a layer's among them: a dialog, an alert dialog). */
export const WIDGET_ROLES: ReadonlySet<string> = new Set([
  "listbox", "option", "combobox", "menu", "menuitem", "menuitemcheckbox", "menuitemradio", "dialog", "alertdialog", "toolbar", "tablist", "tab", "tabpanel",
  "radiogroup", "radio", "slider", "switch", "tree", "treeitem", "grid", "gridcell", "tooltip",
]);

/**
 * Whether a file is a page's own code the ratchet counts: a code file (a component, a script, a page's HTML) of the
 * viewer's, of a module's viewer's, or of a module's own page (an app of its own, framed by the console: friend-map's),
 * not the seam's or a test.
 */
export const countsRoles = (path: string): boolean =>
  IMPORTING.some((extension) => path.endsWith(extension)) && !/\.test\.\w+$/.test(path) && !path.startsWith(SEAM) && (path.startsWith("viewer/") || /^modules\/[^/]+\/(?:viewer|page)\//.test(path));

/** The literals an expression is written with: the roles it may give. */
const literalsOf = (expression: string): string[] => [...expression.matchAll(/(["'`])([^"'`]*)\1/g)].map((literal) => literal[2]);

/**
 * Code with its comments blanked (`/* … *\/`, `<!-- … -->`, and a line that is a `// …`), read past the strings,
 * template literals and regular expressions that may hold their marks (`"../m/*\/x.ts"`), so a comment is never begun
 * inside one. A quote or a regular expression ends at its line's end, so an apostrophe in a page's text never hides one.
 */
export function withoutComments(code: string): string {
  let out = "";
  const templates: number[] = [];
  let braces = 0;
  let lineStart = true;
  let previous = "";
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  for (let at = 0; at < code.length; ) {
    const char = code[at];
    const inTemplate = templates.length > 0 && templates.at(-1) === -1;
    if (inTemplate) {
      if (char === "\\") {
        out += code.slice(at, at + 2);
        at += 2;
      } else if (char === "`") {
        templates.pop();
        out += char;
        at++;
        previous = char;
      } else if (char === "$" && code[at + 1] === "{") {
        templates[templates.length - 1] = braces;
        braces++;
        out += "${";
        at += 2;
        previous = "{";
      } else {
        out += char;
        at++;
      }
      continue;
    }
    if (char === "/" && code[at + 1] === "*") {
      const end = code.indexOf("*/", at + 2);
      const comment = code.slice(at, end === -1 ? code.length : end + 2);
      out += blank(comment);
      at += comment.length;
      continue;
    }
    if (char === "<" && code.startsWith("<!--", at)) {
      const end = code.indexOf("-->", at + 4);
      const comment = code.slice(at, end === -1 ? code.length : end + 3);
      out += blank(comment);
      at += comment.length;
      continue;
    }
    if (char === "/" && code[at + 1] === "/" && lineStart) {
      const end = code.indexOf("\n", at);
      const comment = code.slice(at, end === -1 ? code.length : end);
      out += blank(comment);
      at += comment.length;
      continue;
    }
    const regex = char === "/" && code[at + 1] !== "/" && (previous === "" || "(,=:[!&|?;{".includes(previous));
    if (char === '"' || char === "'" || regex) {
      let end = at + 1;
      let inClass = false;
      for (; end < code.length && code[end] !== "\n"; end++) {
        if (code[end] === "\\" && code[end + 1] !== "\n") end++;
        else if (regex && code[end] === "[") inClass = true;
        else if (regex && code[end] === "]") inClass = false;
        else if (code[end] === char && !inClass) {
          end++;
          break;
        }
      }
      const literal = code.slice(at, Math.min(end, code.length));
      out += literal;
      at += literal.length;
      previous = char;
      lineStart = false;
      continue;
    }
    if (char === "`") {
      templates.push(-1);
      out += char;
      at++;
      lineStart = false;
      continue;
    }
    if (char === "{") braces++;
    else if (char === "}") {
      braces--;
      if (templates.length > 0 && templates.at(-1) === braces) {
        templates[templates.length - 1] = -1;
        out += char;
        at++;
        continue;
      }
    }
    if (char === "\n") lineStart = true;
    else if (!/\s/.test(char)) {
      lineStart = false;
      previous = char;
    }
    out += char;
    at++;
  }
  return out;
}

/** Where the value a markup's `role=` is given at `at` ends: its closing quote, or the brace that closes its own. */
const valueEnd = (text: string, at: number): number => {
  const open = text[at];
  if (open !== "{") {
    const close = text.indexOf(open, at + 1);
    return close === -1 ? text.length : close + 1;
  }
  let depth = 0;
  for (let end = at; end < text.length; end++) {
    const char = text[end];
    if (char === '"' || char === "'" || char === "`") {
      for (end++; end < text.length && text[end] !== char; end++) if (text[end] === "\\") end++;
    } else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return end + 1;
  }
  return text.length;
};

/**
 * Each way a role is written by hand, its value as `value`: markup's `role="…"` (or `'…'`, or `{…}`, read to its own
 * closing brace: `opens`), a role spread on an element by its own name (`{...{ role }}`), the DOM's `setAttribute("role",
 * …)`, an object's `role: …` (props spread on an element: `{...{ role: "tab" }}`) and an element's `x.role = …`. The
 * first three write nothing but an element's role, so one whose value holds no literal (`role={kind}`), or a template
 * with a hole (`role={`${kind}`}`), writes one the check cannot read, and is counted; the last two may be any data's,
 * so only the widget roles their literals name are.
 */
const WRITES: readonly { pattern: RegExp; unread: boolean; opens?: true }[] = [
  { pattern: /(?<![\w.$[-])role\s*=\s*(?<value>["'{])/g, unread: true, opens: true },
  { pattern: /\{\s*\.\.\.\s*\{[^{}]*?(?<![\w$.])(?<value>role)(?=\s*[,}])/g, unread: true },
  { pattern: /\bsetAttribute\(\s*(["'`])role\1\s*,\s*(?<value>[^)]*)\)/g, unread: true },
  { pattern: /(?<![\w.$[-])(["']?)role\1\s*\??\s*:\s*(?<value>[^,;}\n]*)/g, unread: false },
  { pattern: /\.role\s*=(?!=)\s*(?<value>[^,;}\n]*)/g, unread: false },
];

/**
 * The widget roles a page's code writes by hand, in order (WRITES): each its literals name (`role={open ? "menu" :
 * undefined}` writes `menu`), and, where nothing but a role is written, an expression the check cannot read as itself
 * (`role={kind}` writes `kind`), since it may hold any. Its comments, a selector's `[role=dialog]` and a comparison's
 * `x.role === "…"` are not among them; roles that say what a thing is (`status`, `list`, `region`) are not.
 */
export function widgetRolesIn(code: string): string[] {
  const text = withoutComments(code);
  const found: { at: number; roles: string[] }[] = [];
  for (const { pattern, unread, opens } of WRITES) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index + match[0].length - 1;
      const value = (opens ? text.slice(start, valueEnd(text, start)) : match.groups!.value).trim();
      const literals = literalsOf(value);
      const read = literals.filter((literal) => !literal.includes("${"));
      const expression = value.replace(/^\{([\s\S]*)\}$/, "$1").trim();
      const roles = read.join(" ").split(/\s+/).filter((role) => WIDGET_ROLES.has(role));
      const unreadable = literals.length === 0 ? !["", "undefined", "null"].includes(expression) : read.length < literals.length;
      if (unread && unreadable) roles.push(expression);
      found.push({ at: match.index, roles });
    }
  }
  return found.sort((a, b) => a.at - b.at).flatMap(({ roles }) => roles);
}

/** How many widget roles each file the ratchet counts writes by hand, of these files. */
export const widgetRoleCounts = (files: ReadonlyMap<string, string>): Map<string, number> =>
  new Map([...files].filter(([path]) => countsRoles(path)).map(([path, code]) => [path, widgetRolesIn(code).length]));

const USE_THE_SEAM = "use, or add, a control of the seam (viewer/ui/) that gives it, with its keys and focus (docs/skins.md)";

/**
 * What is wrong with these components' counts of widget roles, given their owner's ratchet; none when all is well.
 * `at` is where the owner is from the checkout's root ("modules/<id>/" for a module's; nothing for the core's): each
 * count is of a file by its path from the checkout's root, which starts with it, and the ratchet names its files from
 * the owner's own root, where the list is.
 */
export function widgetRoleProblems({ counts, baseline, at = "" }: { counts: ReadonlyMap<string, number>; baseline: Readonly<Record<string, number>>; at?: string }): string[] {
  const problems: string[] = [];
  const list = `${at}${ROLES_FILE}`;
  for (const [path, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
    const ceiling = baseline[path.slice(at.length)];
    const roles = `widget role${count === 1 ? "" : "s"}`;
    if (ceiling === undefined) {
      if (count > 0) problems.push(`${path} writes ${count} ${roles} by hand: ${USE_THE_SEAM}.`);
    } else if (count === 0) {
      problems.push(`${path} writes no widget role by hand now: remove it from ${list}.`);
    } else if (count > ceiling) {
      problems.push(`${path} writes ${count} ${roles} by hand, over its ceiling of ${ceiling} in ${list} (a page may not add one): ${USE_THE_SEAM}.`);
    } else if (count < ceiling) {
      problems.push(`${path} is down to ${count} ${roles} written by hand: lower its ceiling in ${list} from ${ceiling} to ${count}.`);
    }
  }
  for (const path of Object.keys(baseline).sort()) {
    if (!counts.has(`${at}${path}`)) problems.push(`${at}${path} is no longer a component the ratchet counts: remove it from ${list}.`);
  }
  return problems;
}

/** The ratchet of the owner whose root is `folder` (the repository's, or a module's own folder); none for one that keeps no list. */
export const readRolesBaseline = (folder = REPO): Record<string, number> => (existsSync(join(folder, ROLES_FILE)) ? JSON.parse(readFileSync(join(folder, ROLES_FILE), "utf8")) : {});

/**
 * The problems in the checkout at `root`: its components' hand-written widget roles, the core's against the root's
 * ratchet and each first-party module's against its own (coreAlone.ts's byOwner), so the root's list excuses no
 * module's file.
 */
export function repositoryRoleProblems(root = REPO): string[] {
  return byOwner(checkedFiles(root), root).flatMap(({ at, paths }) => widgetRoleProblems({ counts: widgetRoleCounts(seamFilesIn(join(root, at), paths, at)), baseline: readRolesBaseline(join(root, at)), at }));
}

/**
 * The seam's problems and the widget roles' of one module's folder judged alone (tools/module/check.ts): its files
 * `paths`, from `folder`, read as the files of modules/<id>/ that they are in a checkout (so a folder of its own named
 * viewer/ui/ is never the seam, and its viewer's and its page's files are the ones whose roles count), and its roles
 * held to its own widget-roles.json, with paths from its folder (none: it may write no widget's role by hand). Each
 * is said by the file's own path.
 */
export function moduleSeamProblems(id: string, folder: string, paths: readonly string[]): string[] {
  const at = `${MODULES_DIR}/${id}/`;
  const files = seamFilesIn(folder, paths, at);
  return [...seamProblems(files), ...widgetRoleProblems({ counts: widgetRoleCounts(files), baseline: readRolesBaseline(folder), at })].map((problem) => problem.replaceAll(at, ""));
}
