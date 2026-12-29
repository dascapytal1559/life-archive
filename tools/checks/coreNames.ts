// The core names no module (docs/modules.md's "Tests, fixtures and documents"): it finds each by its place under
// modules/, and nothing of its own, code or test, holds one's id. This reads every code file of the core's (all but
// modules/ and shipped/, the tests of the shipped modules together) for the ids of the first-party modules
// (.gitignore's list, so it reads the same in a copy of the core alone), outside comments, which may explain by
// example: a string that is an id, a path into modules/<id>, and, for an id that is no plain word (one with a hyphen),
// the id as a whole word anywhere. What is left is listed, each file with the ids it may name and why
// (core-names.json): the one-time moves that have shipped, the paths his installed jobs still run, the project's own
// old name, and a plain word that is not the module. The list only shrinks: an entry nothing needs is a problem too.
// And the root's package.json: no script of it runs a file under modules/, since a module's command is its own cli.ts,
// run by `npm run module -- <id>` (server/moduleCommand.ts), wherever the module is kept; this has no list of
// exceptions. coreNames.test.ts runs both on the repository.
//   npm run core-names

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { firstPartyModules } from "../../server/modules/installed.ts";
import { coreFiles } from "./coreAlone.ts";
import { isCode } from "./fileSize.ts";

/** The list of what is left, from the repository's root: each file with the ids it may name, and why. */
export const EXCEPTIONS_FILE = "core-names.json";

/** A file's entry in the list: the modules' ids it may name, and why it does. */
export interface Exception {
  readonly names: readonly string[];
  readonly why: string;
}

/** One place a file names a module: its line, the id, and the line as written, cut short. */
export interface Naming {
  readonly line: number;
  readonly id: string;
  readonly text: string;
}

/**
 * `code` with its comments blanked (`/* … *\/`, `<!-- … -->`, and `// …` to its line's end), line for line, read past
 * the strings, template literals and regular expressions that may hold their marks, so a comment is never begun inside
 * one. A quote or a regular expression ends at its line's end at the latest, so an apostrophe in a page's text never
 * hides the lines after it.
 */
export function uncommented(code: string): string {
  let out = "";
  // The last character of code outside a string that is no space: what says whether a `/` begins a regular expression.
  let previous = "";
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  for (let at = 0; at < code.length; ) {
    const char = code[at]!;
    const block = code.startsWith("/*", at) ? "*/" : code.startsWith("<!--", at) ? "-->" : null;
    if (block) {
      const end = code.indexOf(block, at + 2);
      const comment = code.slice(at, end === -1 ? code.length : end + block.length);
      out += blank(comment);
      at += comment.length;
      continue;
    }
    if (code.startsWith("//", at)) {
      const end = code.indexOf("\n", at);
      const comment = code.slice(at, end === -1 ? code.length : end);
      out += blank(comment);
      at += comment.length;
      continue;
    }
    const regex = char === "/" && (previous === "" || "(,=:[!&|?;{}".includes(previous));
    if (char === '"' || char === "'" || char === "`" || regex) {
      let end = at + 1;
      for (; end < code.length; end++) {
        if (code[end] === "\\") end++;
        else if (code[end] === "\n" && char !== "`") break;
        else if (code[end] === char) {
          end++;
          break;
        }
      }
      out += code.slice(at, end);
      at = end;
      previous = char;
      continue;
    }
    out += char;
    if (!/\s/.test(char)) previous = char;
    at++;
  }
  return out;
}

const escaped = (id: string) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** How a line names module `id`: as a string that is the id, as a path into its folder, and, for an id that is no plain word, as a whole word anywhere. */
const namesOf = (id: string): RegExp[] => [
  new RegExp(`(["'\`])${escaped(id)}\\1`),
  new RegExp(`modules/${escaped(id)}(?![\\w-])`),
  ...(/^[a-z0-9]+$/i.test(id) ? [] : [new RegExp(`(?<!\\w)${escaped(id)}(?!\\w)`)]),
];

/** Each place `code` names one of the modules `ids`, outside its comments: once a line for each id. */
export function namingsIn(code: string, ids: readonly string[]): Naming[] {
  const marks = ids.map((id) => ({ id, names: namesOf(id) }));
  return uncommented(code)
    .split("\n")
    .flatMap((text, at) => marks.filter(({ names }) => names.some((name) => name.test(text))).map(({ id }) => ({ line: at + 1, id, text: text.trim().slice(0, 120) })));
}

/** What is wrong, given each file's namings and the list of what is left: a naming the list does not hold, and an entry nothing needs. */
export function coreNameProblems({ namings, exceptions }: { namings: ReadonlyMap<string, readonly Naming[]>; exceptions: Readonly<Record<string, Exception>> }): string[] {
  const problems: string[] = [];
  for (const [file, found] of [...namings].sort(([a], [b]) => a.localeCompare(b))) {
    const allowed = new Set(exceptions[file]?.names ?? []);
    for (const { line, id, text } of found) {
      if (!allowed.has(id)) problems.push(`${file}:${line} names the ${id} module (${text}): the core names none. A test takes a made-up module as its example; a test of the modules this repository ships goes in shipped/.`);
    }
  }
  for (const [file, { names }] of Object.entries(exceptions).sort(([a], [b]) => a.localeCompare(b))) {
    const named = new Set((namings.get(file) ?? []).map(({ id }) => id));
    for (const id of names) {
      if (!named.has(id)) problems.push(`${file} no longer names the ${id} module: remove it from ${EXCEPTIONS_FILE}.`);
    }
  }
  return problems;
}

/** Each code file of the core's in the checkout at `root` that names one of `ids`, with where. */
export function coreNamings(root = REPO, ids: readonly string[] = firstPartyModules(root)): Map<string, Naming[]> {
  const namings = new Map<string, Naming[]>();
  for (const path of coreFiles(root)) {
    let text: string | undefined;
    const read = () => (text ??= readFileSync(join(root, path), "utf8"));
    if (!isCode(path, read)) continue;
    const found = namingsIn(read(), ids);
    if (found.length > 0) namings.set(path, found);
  }
  return namings;
}

/** The root's package.json, as far as this check reads it. */
export interface RootPackage {
  readonly scripts?: Readonly<Record<string, string>>;
  readonly workspaces?: readonly string[];
}

/** A path into the root's modules/ in a script: one that begins there, so never the core's own server/modules/ nor node_modules/. */
const MODULES_PATH = /(?:^|[\s"'=])(?:\.\/)?(modules\/\S*)/;

/**
 * What is wrong with the root's package.json: each script that runs a file under modules/, said with its name and what
 * to do. Its `workspaces` are let by: each names a module whose packages npm installs with the core's.
 */
export function rootScriptProblems({ scripts = {} }: RootPackage): string[] {
  return Object.entries(scripts).flatMap(([name, script]) => {
    const path = MODULES_PATH.exec(script)?.[1];
    return path === undefined ? [] : [`package.json's script ${name} runs a file of a module's (${path}): the root names no module's file. A module's command is the cli.ts in its own folder, run by npm run module -- <id> [its arguments].`];
  });
}

export const readRootPackage = (root = REPO): RootPackage => JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

export const readExceptions = (root = REPO): Record<string, Exception> => JSON.parse(readFileSync(join(root, EXCEPTIONS_FILE), "utf8"));

/** The problems in the checkout at `root`. */
export const repositoryCoreNameProblems = (root = REPO): string[] => [
  ...coreNameProblems({ namings: coreNamings(root), exceptions: readExceptions(root) }),
  ...rootScriptProblems(readRootPackage(root)),
];

if (import.meta.main) {
  const problems = repositoryCoreNameProblems();
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`No code file of the core's names a module, but those ${EXCEPTIONS_FILE} lists with why, and no script of package.json runs a file under modules/.`);
}
