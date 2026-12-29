// Each package is listed once, where it belongs, and installed once (docs/modules.md's "Packages"). The core's packages
// are those the root's package.json lists (server/corePackages.ts); a module lists in its own package.json what only it
// uses, installed with the core's by npm install at the root, through the root's workspaces. This fails:
//
//   - on code that imports a package nobody lists for it: a module's, one that neither its own package.json nor the
//     root's lists (one only another module lists is found today only because npm lifted it to the root); the core's,
//     one the root's does not list (the core installs without any module); shipped/'s, one no package.json lists;
//   - on a module that lists a package the root lists: the core provides it, and a module never brings its own copy;
//   - on the root listing a package the core imports nowhere and a module does (its types, `@types/…`, with it): the
//     root's list is the core's, and a package only modules use is each one's to list, so the core installs without it;
//   - on a module that lists a package not installed where its code would find it (npm install at the root installs
//     only what a workspace lists: howInstalled says how each is installed, server/modules/ownPackages.ts);
//   - on two copies of one of the core's packages installed anywhere: under the root's node_modules, at any depth, or
//     under a module's own. Vite resolves each to the root's copy (`resolve.dedupe`), but the server, run by Node, would
//     load the copy beside the file, and a second React or Effect in one process is two that do not know each other;
//   - on two versions installed of a package more than one first-party module lists: each lists what it uses, so a
//     package two of them use is listed twice, and one that installs its own packages has a copy of its own beside
//     the root's. Two copies of one version run in one server
//     without fault; two versions are two that do not know each other, and of a native library two that may not
//     load together. So every installed copy of such a package, the root's (node_modules/<name>) and each
//     first-party module's own (modules/<id>/node_modules/<name>), is one version. (A package the root lists too
//     is held harder, by the line above: one copy.) Which modules are first-party is .gitignore's to say, and
//     one that does not read fails the check, saying why, never taken for a list of none;
//   - on a module whose package.json does not parse: nothing of its packages can be judged.
//
// Imports are read with Vite's parser: every import, re-export, `import()`, `require()`,
// `import = require()`, type-only import, `typeof import()` and `import.meta.resolve()` whose source is a package,
// written as a string or as a template literal; one with ${…} in it that is not a path of the module's own (./, ../ or
// /) is refused, as which package it names cannot be told, and so, in a module's code, is one whose source is not
// written out at all (a variable, a call). A module is any folder under modules/
// with a package.json, a private one too, read from disk; the core's files are those git lists (coreAlone.ts's).
// packages.test.ts runs this on the repository.
//
// With --folder, it judges one module's folder against this checkout's core, wherever the folder is: in the checkout
// (modules/<id>/, or another folder of it that git ignores, its packages installed there), or kept in a folder of its own outside
// it (docs/writing-a-module.md's "A module in a folder of its own"). The check fails, in the whole check's sentences,
// on a package it lists that the root lists, one its code imports that neither lists, one it lists that is not
// installed where its code would find it, a copy of one of the core's installed under its own node_modules at any
// depth (said with the root's copy beside it), and a package it lists that a first-party module in modules/ lists too,
// installed in two versions among its own copy, the root's and those modules' own. It judges nothing else: not the
// core, not shipped/, not another module.
//
// A module in the checkout is named by its folder's name, its files are shown from the checkout's root, and its code
// finds a package in its own node_modules or one above it, up to the root's. A module outside the checkout is named by
// what its package.json's name gives (installed.ts's idOfName; its folder need not be named by its id), its files are
// shown from its own folder, and its code finds a package in its own node_modules alone: its own packages installed
// there, and the join's links (server/modules/joined.ts) to the life archive and to the core's copy of each package
// the core provides. A link to the core's copy is no second copy; a real folder is, and so is a link to another
// checkout's. Two more findings are its alone: a package of the core's its code imports with no link to it there
// (or no link to the life archive at all), and a link to the life archive that leads to another checkout than this
// one. Each says to join it (tools/module/cli.ts link), as a plain `npm install` there takes the links away.
//   npm run packages
//   npm run packages -- --folder <a module's folder>   absolute, or from the checkout's root
//   npm run packages -- --folder <folder> --before-install   what it lists and imports alone, for one whose packages
//                                                           are not installed yet: no word of what is not installed
//   npm run packages -- --sizes   what the core's packages weigh, and what each module's add (packageSizes.ts)
//   npm run packages -- --write-locks   writes each first-party module's own lockfile again from the root's
//                                       (moduleLock.ts), after a change to the root's or to a module's list; one
//                                       that lists packages and is no workspace of the root keeps its own, and is
//                                       passed over by name

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseAst, parseSync } from "vite";
import { corePackages, listedIn, type Listing } from "../../server/corePackages.ts";
import { SDK_NAME } from "../../src/sdkVersion.ts";
import { REPO } from "../../server/dataHome.ts";
import { firstPartyModules, idOfName, isModuleId, MODULES_DIR } from "../../server/modules/installed.ts";
import { joinCommand, joinedTo, realOf } from "../../server/modules/joined.ts";
import { howInstalled, installedFor, joinInstalls, ROOT_INSTALLS } from "../../server/modules/ownPackages.ts";
import { coreFiles, SHIPPED_DIR } from "./coreAlone.ts";
import { LOCKFILE, readLock } from "./lockfile.ts";
import { LockRefused, writeModuleLocks } from "./moduleLock.ts";
import { bytesOnDisk, packageSizes, sizeLines } from "./packageSizes.ts";

/** Where packages are installed, in a folder that holds a package.json. */
const NODE_MODULES = "node_modules";

/** The files whose imports are read: TypeScript and JavaScript of every sort, declarations among them. */
const CODE = /\.(?:[cm]?[jt]sx?)$/;

const BUILTIN = new Set(builtinModules);

/**
 * The package an import's source names (its scope and name, without a path or query), or null when it names none: a
 * file, a built-in, a virtual module, or the life archive itself by the SDK's name (`life-archive/sdk/server.ts`,
 * src/sdkVersion.ts's SDK_NAME), which is the checkout a module sits in or beside and no package of anyone's list.
 */
export function packageOf(source: string): string | null {
  const bare = source.split("?")[0]!;
  if (!/^[@a-z0-9]/i.test(bare) || bare.startsWith("node:") || bare.startsWith("virtual:") || bare.startsWith("@/") || bare.startsWith("@@")) return null;
  const parts = bare.split("/");
  const name = bare.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
  if (bare.startsWith("@") && parts.length < 2) return null;
  return BUILTIN.has(name) || name === SDK_NAME ? null : name;
}

interface Node {
  readonly type?: string;
  readonly [key: string]: unknown;
}

/** A template literal's parts: its fixed texts, and how many ${…} stand between them; null for another node. */
const templateOf = (node: unknown): { texts: string[]; holes: number } | null => {
  const template = node as { type?: unknown; quasis?: Array<{ value?: { cooked?: unknown } }>; expressions?: unknown[] } | null | undefined;
  if (template?.type !== "TemplateLiteral") return null;
  return { texts: (template.quasis ?? []).map((quasi) => (typeof quasi.value?.cooked === "string" ? quasi.value.cooked : "")), holes: template.expressions?.length ?? 0 };
};

/** A string literal's value, or a template literal's with no ${…} in it. */
const stringOf = (node: unknown): string | undefined => {
  const value = (node as { value?: unknown } | null | undefined)?.value;
  if (typeof value === "string") return value;
  const template = templateOf(node);
  return template && template.holes === 0 ? template.texts.join("") : undefined;
};

/** The source of an import a node is, as written, if it is one: a declaration's, an `import()`'s, a `require()`'s, an `import = require()`'s, a `typeof import()`'s, an `import.meta.resolve()`'s. */
function sourceOf(node: Node): unknown {
  switch (node.type) {
    case "ImportDeclaration":
    case "ExportAllDeclaration":
    case "ExportNamedDeclaration":
    case "ImportExpression":
      return node.source;
    case "TSImportType":
      return node.source ?? (node.argument as Node | undefined)?.literal ?? node.argument;
    case "TSImportEqualsDeclaration": {
      const reference = node.moduleReference as Node | undefined;
      return reference?.type === "TSExternalModuleReference" ? reference.expression : undefined;
    }
    case "CallExpression": {
      const callee = node.callee as Node | undefined;
      const resolves = callee?.type === "MemberExpression" && (callee.object as Node | undefined)?.type === "MetaProperty" && (callee.property as Node | undefined)?.name === "resolve";
      const requires = callee?.type === "Identifier" && callee.name === "require";
      return resolves || requires ? (node.arguments as unknown[])[0] : undefined;
    }
    default:
      return undefined;
  }
}

/** What may stand between two tokens: spaces, line ends and comments, or nothing at all (`export*from`, `export{x}from`). */
const GAP = String.raw`(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/.*[\n\r\u2028\u2029])*`;

/** A call name written with a unicode escape (`requ\u0069re("x")`), which the word `require` alone would not find. */
const ESCAPED_CALL = String.raw`\\u[0-9a-fA-F{][^\n;]*\(`;

/**
 * Patterns that require walking the full AST rather than reading `parseSync`'s module metadata alone:
 * inline `import()`, `declare module` / `namespace` blocks, empty `export {} from` re-exports (which oxc omits from
 * `staticExports`), unicode-escaped call identifiers, or the word `require` anywhere: a call of it takes too many shapes
 * to list (`require?.()`, `require<T>()`, `(require)()`), and few files hold the word.
 */
const NEEDS_AST = new RegExp(String.raw`\brequire\b|\bimport${GAP}\(|\bdeclare${GAP}(?:module|namespace)\b|\bnamespace${GAP}\w|\bexport${GAP}(?:type${GAP})?\{${GAP}\}${GAP}from\b|${ESCAPED_CALL}`);

/** Any import, `require`, or re-export construct that could appear after a file's top-level import block. */
const REST_HAS_IMPORT = new RegExp(String.raw`\bimport\b|\brequire\b|\bexport${GAP}(?:type${GAP})?[*{]|${ESCAPED_CALL}`);

/**
 * Fast path for the common file shape: static `import` statements at the top of the file followed by code with no
 * further `import`, `require`, or `export ... from`. Returns null on any unusual syntax so `parseSync` handles it.
 */
function fastStaticImports(code: string): string[] | null {
  // A comment also ends at each of these, and the scan below ends one at \n alone: it would skip the imports after it.
  if (/\r(?!\n)|[\u2028\u2029]/.test(code)) return null;
  let i = 0;
  const n = code.length;
  if (code.startsWith("#!")) {
    const nl = code.indexOf("\n");
    i = nl === -1 ? n : nl + 1;
  }
  const found = new Set<string>();
  while (i < n) {
    while (i < n) {
      const c = code.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xfeff) {
        i++;
        continue;
      }
      if (c === 47 && code.charCodeAt(i + 1) === 47) {
        const nl = code.indexOf("\n", i + 2);
        i = nl === -1 ? n : nl + 1;
        continue;
      }
      if (c === 47 && code.charCodeAt(i + 1) === 42) {
        const end = code.indexOf("*/", i + 2);
        if (end === -1) return null;
        i = end + 2;
        continue;
      }
      break;
    }
    if (i >= n) break;
    if (code.startsWith("import", i) && !/[\w$]/.test(code[i + 6] ?? "")) {
      let j = i + 6;
      while (j < n && (code[j] === " " || code[j] === "\t" || code[j] === "\n" || code[j] === "\r")) j++;
      if (code[j] === "(" || code[j] === ".") return null;
      if (code[j] === '"' || code[j] === "'") {
        const end = code.indexOf(code[j]!, j + 1);
        if (end === -1) return null;
        const spec = code.slice(j + 1, end);
        if (spec.includes("\\") || spec.includes("\n")) return null;
        found.add(spec);
        i = end + 1;
        while (i < n && (code[i] === " " || code[i] === "\t")) i++;
        if (code[i] === ";") i++;
        continue;
      }
      let k = j;
      let spec: string | null = null;
      let inBraces = false;
      while (k < n) {
        const ch = code[k];
        if (ch === "/" && (code[k + 1] === "/" || code[k + 1] === "*")) return null;
        if (ch === "=" || ch === ";" || ch === "`") return null;
        if (inBraces && (ch === '"' || ch === "'")) return null;
        if (ch === "{") {
          inBraces = true;
          k++;
          continue;
        }
        if (ch === "}") {
          inBraces = false;
          k++;
          continue;
        }
        if (!inBraces && ch === "f" && code.startsWith("from", k) && !/[\w$]/.test(code[k - 1] ?? "") && !/[\w$]/.test(code[k + 4] ?? "")) {
          let s = k + 4;
          while (s < n && (code[s] === " " || code[s] === "\t" || code[s] === "\n" || code[s] === "\r")) s++;
          const q = code[s];
          if (q !== '"' && q !== "'") return null;
          const end = code.indexOf(q, s + 1);
          if (end === -1) return null;
          spec = code.slice(s + 1, end);
          if (spec.includes("\\") || spec.includes("\n")) return null;
          i = end + 1;
          while (i < n && (code[i] === " " || code[i] === "\t")) i++;
          if (code[i] === ";") i++;
          break;
        }
        k++;
      }
      if (spec === null) return null;
      found.add(spec);
      continue;
    }
    break;
  }
  if (REST_HAS_IMPORT.test(code.slice(i))) return null;
  return [...found];
}

/**
 * Every source `code` (the file `file`) imports from, in any of the ways the top says, as written. With `module` (a
 * module's file), an import whose source is not written out (a variable, a call) is refused, as which package it names
 * cannot be told.
 */
export function importedSources(code: string, file: string, { module = false }: { module?: boolean } = {}): string[] {
  const fast = fastStaticImports(code);
  if (fast !== null) return fast;
  const lang = /\.[cm]?tsx$/.test(file) ? "tsx" : /\.[cm]?ts$/.test(file) ? "ts" : /x$/.test(file) ? "jsx" : "js";
  const found = new Set<string>();
  // parseAst's own setting: with parentheses kept as nodes, sourceOf would not see through `(require)("x")` or `import(("x"))`.
  const parsed = parseSync(file, code, { lang, preserveParens: false });
  if (parsed.errors.length === 0) {
    const mod = parsed.module;
    const needsAst =
      mod.dynamicImports.length > 0 ||
      (mod.importMetas.length > 0 && code.includes("resolve")) ||
      NEEDS_AST.test(code);
    if (!needsAst) {
      for (const imp of mod.staticImports) found.add(imp.moduleRequest.value);
      for (const exp of mod.staticExports) {
        for (const entry of exp.entries) {
          const source = entry.moduleRequest?.value;
          if (source !== undefined) found.add(source);
        }
      }
      return [...found];
    }
  }
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) visit(node[i]);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const written = sourceOf(node as Node);
    const open = templateOf(written);
    if (open && open.holes > 0 && !/^[./]/.test(open.texts[0] ?? "")) {
      throw new Error(`${file} imports from \`${open.texts.join("${…}")}\`, a source with \${…} in it, so which package it is cannot be told: write the package's name out`);
    }
    const source = stringOf(written);
    if (module && written !== undefined && written !== null && source === undefined && open === null) {
      throw new Error(`${file} imports from a source that is not written out (a variable or an expression), so which package it is cannot be told: write the package's name, or the path of the module's own file, out`);
    }
    if (source !== undefined) found.add(source);
    for (const key in node) {
      const value = (node as Node)[key];
      if (value !== null && typeof value === "object") visit(value);
    }
  };
  visit(parsed.errors.length > 0 ? parseAst(code, { lang }, file) : parsed.program);
  return [...found];
}

/** Every package `code` imports (importedSources), each once, sorted. */
export function importedPackages(code: string, file: string, options: { module?: boolean } = {}): string[] {
  const names = importedSources(code, file, options).flatMap((source) => packageOf(source) ?? []);
  return [...new Set(names)].sort();
}

/** Each package the files at `paths` (from `root`) import, with the files that import it. */
function importsOf(root: string, paths: readonly string[], module = false): Map<string, string[]> {
  const imports = new Map<string, string[]>();
  for (const path of paths.filter((path) => CODE.test(path))) {
    for (const name of importedPackages(readFileSync(join(root, path), "utf8"), path, { module })) imports.set(name, [...(imports.get(name) ?? []), path]);
  }
  return imports;
}

/** The code files under `folder`, from `root` ("" for `root` itself), but those of installed packages and of hidden folders. */
export function codeFilesUnder(root: string, folder: string): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === NODE_MODULES || entry.name.startsWith(".") ? [] : codeFilesUnder(root, path);
    return entry.isFile() && CODE.test(entry.name) ? [path] : [];
  });
}

/** A module as the check reads it: its id, what its package.json lists, and what its code imports. */
export interface ModulePackages {
  readonly id: string;
  readonly listed: readonly string[];
  readonly imports: ReadonlyMap<string, readonly string[]>;
}

/** One installed copy of a package: where it is, from the checkout's root, and its version. */
export interface Copy {
  readonly path: string;
  readonly version: string;
}

/** Everything the check judges, read from a checkout (packageFacts) or made up (its test). */
export interface PackageFacts {
  /** What the root's package.json lists: the core's packages. */
  readonly core: readonly string[];
  /** What the core's code imports, each package with its files. */
  readonly coreImports: ReadonlyMap<string, readonly string[]>;
  /** What shipped/'s code imports (the tests of the modules this repository ships together), each package with its files. */
  readonly shippedImports: ReadonlyMap<string, readonly string[]>;
  readonly modules: readonly ModulePackages[];
  /** Each package a module lists that is not installed where its code would find it, with how that module's packages are installed (howInstalled; the root's install, where none is said). */
  readonly uninstalled: ReadonlyArray<{ readonly id: string; readonly name: string; readonly how?: string }>;
  /** Each of the core's packages, with every copy of it installed. */
  readonly copies: ReadonlyMap<string, readonly Copy[]>;
  /** Each module whose package.json does not parse, with why: nothing of its packages can be judged. */
  readonly unreadable: ReadonlyArray<{ readonly id: string; readonly problem: string }>;
  /** Each package more than one first-party module lists and the root does not, with who lists it and every installed copy one of them would load. */
  readonly shared: ReadonlyMap<string, Shared>;
}

/** A package more than one of ours lists: who lists it, and each installed copy one of them would load (the root's, and each one's own). */
export interface Shared {
  readonly listedBy: readonly string[];
  readonly copies: readonly Copy[];
}

/** The package an entry of a list stands for when asking who uses it: the one an `@types/` entry describes (`@types/pond__charts`, `@pond/charts`), else itself. */
export function describedBy(name: string): string {
  if (!name.startsWith("@types/")) return name;
  const bare = name.slice("@types/".length);
  return bare.includes("__") ? `@${bare.replace("__", "/")}` : bare;
}

const listOf = (names: readonly string[]): string => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The files that import a package, as a sentence's subject with its verb: "a.ts imports", "a.ts and 2 more files import". */
const filesImport = (files: readonly string[]): string => (files.length === 1 ? `${files[0]} imports` : `${files[0]} and ${files.length - 1} more file${files.length === 2 ? "" : "s"} import`);

const sorted = <T>(map: ReadonlyMap<string, T>): Array<[string, T]> => [...map].sort(([a], [b]) => a.localeCompare(b));

/** What is wrong with what one module lists and imports: a package its code imports that neither it nor the root lists, and one it lists that the root lists. */
function moduleProblems(isCore: ReadonlySet<string>, { id, listed, imports }: ModulePackages): string[] {
  const own = new Set(listed);
  return [
    ...sorted(imports)
      .filter(([name]) => !isCore.has(name) && !own.has(name))
      .map(([name, files]) => `${filesImport(files)} ${name}, which neither ${id}'s package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.`),
    ...listed
      .filter((name) => isCore.has(name) && name !== SDK_NAME)
      .map((name) => `${id}'s package.json lists ${name}, which the root's package.json lists too: the core provides it, and a module never brings its own copy. Take it out of ${id}'s package.json.`),
    ...listed
      .filter((name) => name === SDK_NAME)
      .map((name) => `${id}'s package.json lists ${name}, which is the life archive itself and no package: a module reaches the SDK through the life archive it sits in or beside, and never installs one. Take it out of ${id}'s package.json.`),
  ];
}

/** The start of the sentence for a package module `id` lists that is not installed where its code would find it, up to its colon. */
const notInstalled = (id: string, name: string): string => `${id}'s package.json lists ${name}, which is not installed where its code would find it`;

/** The sentence for more than one copy of the core's package `name`. */
const copiesProblem = (name: string, found: readonly Copy[]): string =>
  `${name}, one of the core's packages, is installed ${found.length} time${found.length === 1 ? "" : "s"} (${found.map(({ path, version }) => `${path}, ${version}`).join("; ")}): the core provides one copy, the root's, and a second in the server or a page is one that does not know the first. Find what brought it (npm ls ${name}) and make it take the root's.`;

/** The sentence for a package more than one of ours lists whose installed copies are not one version; null when they are. */
function versionsProblem(name: string, { listedBy, copies }: Shared): string | null {
  const versions = new Set(copies.map(({ version }) => version));
  if (versions.size < 2) return null;
  return `${name}, which ${listOf(listedBy)} each list, is installed in ${versions.size} versions (${copies.map(({ path, version }) => `${path}, ${version}`).join("; ")}): every installed copy of a package more than one of ours lists is one version, as two versions in the one server are two that do not know each other, and of a native library two that may not load together. Bring them to one: give each one's package.json the same range and write its lockfile again, then install again (npm install at the root for the root's copy, npm install --ignore-scripts --legacy-peer-deps in a module's folder for its own).`;
}

/** One of ours whose own node_modules may hold a copy: what it is called, what it lists, where its node_modules is, and how that is shown. */
interface Lister {
  readonly who: string;
  readonly listed: readonly string[];
  readonly installedIn: string;
  readonly shown: string;
}

/**
 * Each package more than one of `listers` lists (but those `skip` holds: the root's, held to one copy), with who
 * lists it and every installed copy of it: in the node_modules `rootInstalled` (shown as `rootShown`), and in each
 * lister's own. A real folder is counted once, whatever links lead to it. With `of`, only the packages it lists.
 */
function sharedAmong(listers: readonly Lister[], skip: ReadonlySet<string>, rootInstalled: string, rootShown: string, of?: readonly string[]): Map<string, Shared> {
  const listedBy = new Map<string, string[]>();
  for (const { who, listed } of listers) for (const name of listed) if (!skip.has(name)) listedBy.set(name, [...(listedBy.get(name) ?? []), who]);
  const shared = new Map<string, Shared>();
  for (const [name, by] of sorted(listedBy)) {
    if (by.length < 2 || (of !== undefined && !of.includes(name))) continue;
    const seen = new Set<string>();
    const copies: Copy[] = [];
    for (const [installedIn, shown] of [[rootInstalled, rootShown], ...listers.map((lister) => [lister.installedIn, lister.shown])] as Array<[string, string]>) {
      const dir = join(installedIn, name);
      if (!existsSync(join(dir, "package.json"))) continue;
      const real = realpathSync(dir);
      if (seen.has(real)) continue;
      seen.add(real);
      copies.push({ path: `${shown}/${name}`, version: (JSON.parse(readFileSync(join(real, "package.json"), "utf8")) as { version?: string }).version ?? "no version" });
    }
    shared.set(name, { listedBy: by, copies });
  }
  return shared;
}

/** The first-party modules of the checkout at `root` by id; throws, saying why, where its list does not read, so the check that they share one version of a package is never passed over unsaid. */
const firstPartyOf = (root: string): ReadonlySet<string> => new Set(firstPartyModules(root));

/** A first-party module in the modules/ of the checkout at `root` as one that may hold a copy of its own, shown from `shownFrom` ("" for the checkout's root). */
const listerOf = (root: string, { id, listed }: Pick<ModulePackages, "id" | "listed">, shownFrom = ""): Lister => ({ who: id, listed, installedIn: join(root, MODULES_DIR, id, NODE_MODULES), shown: join(shownFrom, MODULES_DIR, id, NODE_MODULES) });

/** What is wrong, given what was read; none when every package is listed once, where it belongs, and installed once. */
export function packageProblems({ core, coreImports, shippedImports, modules, uninstalled, copies, unreadable, shared }: PackageFacts): string[] {
  const problems: string[] = unreadable.map(({ id, problem }) => `${MODULES_DIR}/${id}/package.json does not parse (${problem}), so nothing of ${id}'s packages could be judged: mend it, then run this again.`);
  const isCore = new Set(core);
  for (const [name, files] of sorted(coreImports)) {
    if (!isCore.has(name)) problems.push(`${filesImport(files)} ${name}, which the root's package.json does not list: the core imports only the packages it lists, never one only a module brings, so it installs and runs without any module.`);
  }
  for (const name of [...core].sort()) {
    const used = describedBy(name);
    const users = modules.filter(({ imports }) => imports.has(used)).map(({ id }) => id).sort();
    if (users.length === 0 || coreImports.has(used)) continue;
    const what = used === name ? name : `${name}, the types of ${used}`;
    problems.push(`The root's package.json lists ${what}, which the core imports nowhere and ${listOf(users)} ${users.length === 1 ? "does" : "do"}: the root's list is the core's, and a package only modules use is each one's to list, so the core installs without it. Move it to ${users.length === 1 ? `${users[0]}'s package.json` : "each one's package.json"}.`);
  }
  for (const module of [...modules].sort((a, b) => a.id.localeCompare(b.id))) problems.push(...moduleProblems(isCore, module));
  for (const { id, name, how } of [...uninstalled].sort((a, b) => a.id.localeCompare(b.id) || a.name.localeCompare(b.name))) {
    problems.push(`${notInstalled(id, name)}: ${how ?? `${ROOT_INSTALLS}.`}`);
  }
  const anyListed = new Set([...core, ...modules.flatMap(({ listed }) => listed)]);
  for (const [name, files] of sorted(shippedImports)) {
    if (!anyListed.has(name)) problems.push(`${filesImport(files)} ${name}, which no package.json lists: neither the root's nor any module's.`);
  }
  for (const [name, found] of sorted(copies)) {
    if (found.length > 1) problems.push(copiesProblem(name, found));
  }
  for (const [name, found] of sorted(shared)) problems.push(...[versionsProblem(name, found)].filter((problem) => problem !== null));
  return problems;
}

/** The folder of each package installed under `folder` (a node_modules), scoped ones by their scope, each with its name; hidden entries (.bin, Vite's .vite) are none. */
function packagesIn(folder: string): Array<{ name: string; dir: string }> {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).flatMap((entry) => {
    if (entry.startsWith(".")) return [];
    if (!entry.startsWith("@")) return [{ name: entry, dir: join(folder, entry) }];
    const scope = join(folder, entry);
    return lstatSync(scope).isDirectory() ? readdirSync(scope).filter((name) => !name.startsWith(".")).map((name) => ({ name: `${entry}/${name}`, dir: join(scope, name) })) : [];
  });
}

/**
 * A finder of the installed copies of `names`, each real folder counted once however many links lead to it. `take`
 * looks at one package's folder `dir`, shown as `path` (where it is as the checkout has it, from its root, whatever links
 * lead there), keeps it if it is a copy of one of `names`, and answers its real folder, or null when it is none to
 * look under: a link that leads out of every node_modules (npm's link to a workspace, which is the module's folder,
 * read as a module), a link to a folder no longer there (a module moved out), or a folder seen already. A link that
 * leads into a node_modules is followed (a copy of the core alone lends its packages so). `scan` takes every package
 * under the node_modules `folder`, shown as `shown`, at any depth.
 */
function copyFinder(names: readonly string[]) {
  const wanted = new Set(names);
  const copies = new Map<string, Copy[]>();
  const seen = new Set<string>();
  const take = (name: string, dir: string, path: string): string | null => {
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (!info) return null;
    const real = existsSync(dir) ? realpathSync(dir) : null;
    if (real === null || (info.isSymbolicLink() && !real.includes(`${sep}${NODE_MODULES}${sep}`))) return null;
    if (seen.has(real) || !lstatSync(real).isDirectory()) return null;
    seen.add(real);
    if (wanted.has(name) && existsSync(join(real, "package.json"))) {
      const { version } = JSON.parse(readFileSync(join(real, "package.json"), "utf8")) as { version?: string };
      copies.set(name, [...(copies.get(name) ?? []), { path, version: version ?? "no version" }]);
    }
    return real;
  };
  const scan = (folder: string, shown: string): void => {
    for (const { name, dir } of packagesIn(folder)) {
      const path = `${shown}/${name}`;
      const real = take(name, dir, path);
      if (real !== null) scan(join(real, NODE_MODULES), `${path}/${NODE_MODULES}`);
    }
  };
  return { copies, take, scan };
}

/**
 * Every installed copy of each of `names` in the checkout at `root`: under its node_modules at any depth, and under each
 * module's own (copyFinder says which links it follows).
 */
export function installedCopies(root: string, names: readonly string[]): Map<string, Copy[]> {
  const finder = copyFinder(names);
  finder.scan(join(root, NODE_MODULES), NODE_MODULES);
  for (const id of moduleFolders(root)) finder.scan(join(root, MODULES_DIR, id, NODE_MODULES), `${MODULES_DIR}/${id}/${NODE_MODULES}`);
  return finder.copies;
}

/** The modules in the checkout at `root`: every folder under modules/ with a package.json, private ones too. */
function moduleFolders(root: string): string[] {
  const dir = join(root, MODULES_DIR);
  if (!existsSync(dir)) return [];
  // A folder whose name is no module's id is no module, to the loader (installed.ts) and so here.
  return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && isModuleId(entry.name) && existsSync(join(dir, entry.name, "package.json"))).map((entry) => entry.name).sort();
}

/** What the check judges in the checkout at `root`. A module whose package.json does not parse is said so, its packages unjudged. */
export function packageFacts(root = REPO): PackageFacts {
  const core = corePackages(root);
  const listed = coreFiles(root);
  const firstParty = firstPartyOf(root);
  const unreadable: Array<{ id: string; problem: string }> = [];
  const modules = moduleFolders(root).flatMap((id): ModulePackages[] => {
    const folder = `${MODULES_DIR}/${id}`;
    let listing: Listing;
    try {
      listing = JSON.parse(readFileSync(join(root, folder, "package.json"), "utf8")) as Listing;
    } catch (error) {
      unreadable.push({ id, problem: (error as Error).message });
      return [];
    }
    return [{ id, listed: listedIn(listing), imports: importsOf(root, codeFilesUnder(root, folder), true) }];
  });
  return {
    core,
    coreImports: importsOf(root, listed),
    shippedImports: existsSync(join(root, SHIPPED_DIR)) ? importsOf(root, codeFilesUnder(root, SHIPPED_DIR)) : new Map(),
    modules,
    uninstalled: modules.flatMap(({ id, listed }) => listed.filter((name) => !installedFor(root, `${MODULES_DIR}/${id}`, name)).map((name) => ({ id, name, how: howInstalled(root, `${MODULES_DIR}/${id}`) }))),
    copies: installedCopies(root, core),
    unreadable,
    shared: sharedAmong(modules.filter(({ id }) => firstParty.has(id)).map((module) => listerOf(root, module)), new Set(core), join(root, NODE_MODULES), NODE_MODULES),
  };
}

/** The problems in the checkout at `root`. */
export const repositoryPackageProblems = (root = REPO): string[] => packageProblems(packageFacts(root));

/** One module's folder as the check judges it against the checkout at a root. */
interface JudgedFolder {
  /** Its full path. */
  readonly at: string;
  /** Whether it is outside the checkout: a module kept in a folder of its own, joined to the checkout by links. */
  readonly outside: boolean;
  /** The folder its files are shown from: the checkout's root, or for one outside the checkout its own folder. */
  readonly base: string;
  /** Its path from `base`: "" for one outside the checkout. */
  readonly path: string;
  /** What the sentences call it: its folder, as the checkout has it, or for one outside the checkout its full path. */
  readonly shown: string;
}

/**
 * The folder `folder` (absolute, or from `root`) as the check judges it against the checkout at `root`, inside it or
 * not by their real paths (a temporary folder may be reached through a link); throws a plain Error for a folder that
 * is not there, or is the checkout itself.
 */
function judgedFolder(root: string, folder: string): JudgedFolder {
  const at = resolve(root, folder);
  if (!existsSync(at) || !statSync(at).isDirectory()) throw new Error(`No folder at ${at}.`);
  const path = relative(realpathSync(root), realpathSync(at));
  if (path === "") throw new Error(`${at} is this checkout itself, not a module's folder: a module is judged in its own folder, in the checkout (modules/<id>/) or kept beside it.`);
  if (path.startsWith("..") || isAbsolute(path)) return { at, outside: true, base: at, path: "", shown: at };
  const inside = path.split(sep).join("/");
  return { at: join(root, inside), outside: false, base: root, path: inside, shown: inside };
}

/** The name a judged folder's module is said by: its folder's name, or for one outside the checkout what its package.json's name gives, when that is an id. */
function nameOfJudged(judged: JudgedFolder, listing: unknown): string {
  const name = judged.outside && typeof listing === "object" && listing !== null ? (listing as { name?: unknown }).name : undefined;
  const id = typeof name === "string" ? idOfName(name) : "";
  return isModuleId(id) ? id : basename(judged.at);
}

/** A judged folder's package.json, read; throws a plain Error when it has none, or it is not JSON. */
function listingOf(judged: JudgedFolder): Listing {
  const manifest = join(judged.at, "package.json");
  const named = judged.outside ? manifest : `${judged.path}/package.json`;
  if (!existsSync(manifest)) throw new Error(`${judged.shown} has no package.json, so it is no module.`);
  try {
    return JSON.parse(readFileSync(manifest, "utf8")) as Listing;
  } catch (error) {
    throw new Error(`${named} is not JSON (${(error as Error).message}).`);
  }
}

/**
 * What is wrong with how a module kept outside the checkout at `root` (in `at`, named `id`) is joined to it: a link to
 * the life archive that is not there or leads to another checkout, and a package of the core's its code imports
 * (`imports`) with no link to the core's copy in its own node_modules.
 */
function joinProblems(root: string, at: string, id: string, core: ReadonlySet<string>, imports: ReadonlyMap<string, readonly string[]>): string[] {
  const how = `join it to this life archive (${joinCommand(root)}, run in that folder), which makes the links`;
  const found = joinedTo(at);
  const unlinked = [...imports.keys()].filter((name) => core.has(name) && !existsSync(join(at, NODE_MODULES, name, "package.json"))).sort();
  return [
    ...(found === null ? [`${at} has no link to the life archive (${NODE_MODULES}/${SDK_NAME}), by which a module kept outside a checkout finds the SDK: ${how}.`] : []),
    ...(found !== null && found !== realOf(root) ? [`${at}'s link to the life archive (${NODE_MODULES}/${SDK_NAME}) leads to ${found}, another checkout than the one judging it (${resolve(root)}): ${how}.`] : []),
    ...(unlinked.length > 0
      ? [`${id}'s code imports ${listOf(unlinked)}, which the core provides, and ${at} has no link to the core's copy of ${unlinked.length === 1 ? "it" : "each"} (${NODE_MODULES}/${unlinked.length === 1 ? unlinked[0] : "<its name>"} there): ${how}.`]
      : []),
  ];
}

/**
 * What is wrong with the one module in `folder` (absolute, or from `root`), judged against the core of the checkout at
 * `root` wherever the folder is: a package it lists that the root lists, one its code imports that neither lists, one
 * it lists that is not installed where its code would find it, and a copy of one of the core's under its own
 * node_modules at any depth (with the root's copy, the one the core loads, beside it); and, of one outside the
 * checkout, how it is joined to it (joinProblems). Throws a plain Error for a folder that is no module: not there, the
 * checkout itself, or without a package.json that parses.
 */
export function folderPackageProblems(root: string, folder: string, { beforeInstall = false }: { beforeInstall?: boolean } = {}): string[] {
  const judged = judgedFolder(root, folder);
  const { at, outside, base, path } = judged;
  const listing = listingOf(judged);
  const id = nameOfJudged(judged, listing);
  const core = corePackages(root);
  const isCore = new Set(core);
  const module: ModulePackages = { id, listed: listedIn(listing), imports: importsOf(base, codeFilesUnder(base, path), true) };
  // Before its packages are installed, that none is there is no finding: what it lists and imports is judged alone.
  // A module outside the checkout finds a package in its own node_modules alone; one inside it, in those above it too.
  const installed = (name: string): boolean => (outside ? existsSync(join(at, NODE_MODULES, name, "package.json")) : installedFor(root, path, name));
  const uninstalled = beforeInstall ? [] : module.listed.filter((name) => !installed(name));
  // The root's own copy of each of the core's (not those nested under it: that is the core's business), then the
  // module's. Each is shown from where the module's files are: for one outside the checkout, the root's by its full path.
  const finder = copyFinder(core);
  for (const name of core) finder.take(name, join(root, NODE_MODULES, name), outside ? join(resolve(root), NODE_MODULES, name) : `${NODE_MODULES}/${name}`);
  const own = outside ? `${NODE_MODULES}/` : `${path}/${NODE_MODULES}/`;
  finder.scan(join(at, NODE_MODULES), own.slice(0, -1));
  const how = outside ? joinInstalls(root) : howInstalled(root, path);
  return [
    ...folderVersionProblems(root, judged, module, beforeInstall),
    ...moduleProblems(isCore, module),
    ...uninstalled.map((name) => `${notInstalled(id, name)}: ${how}`),
    ...(outside && !beforeInstall ? joinProblems(root, at, id, isCore, module.imports) : []),
    ...sorted(finder.copies)
      .filter(([, found]) => found.some(({ path: where }) => where.startsWith(own)))
      .map(([name, found]) => copiesProblem(name, found)),
  ];
}

/**
 * What is wrong with the versions installed of each package the judged module lists that a first-party module in the
 * modules/ of the checkout at `root` lists too (another than itself): its own copy, the root's and those modules' own
 * are one version (versionsProblem). Nothing before its packages are installed.
 */
function folderVersionProblems(root: string, { at, outside, path }: JudgedFolder, module: ModulePackages, beforeInstall: boolean): string[] {
  if (beforeInstall) return [];
  const firstParty = firstPartyOf(root);
  const shownFrom = outside ? resolve(root) : "";
  const others = moduleFolders(root)
    .filter((id) => firstParty.has(id) && realOf(join(root, MODULES_DIR, id)) !== realOf(at))
    .flatMap((id): Lister[] => {
      try {
        return [listerOf(root, { id, listed: listedIn(JSON.parse(readFileSync(join(root, MODULES_DIR, id, "package.json"), "utf8")) as Listing) }, shownFrom)];
      } catch {
        // One whose package.json does not parse lists nothing here: the whole check says so.
        return [];
      }
    });
  const own: Lister = { who: module.id, listed: module.listed, installedIn: join(at, NODE_MODULES), shown: outside ? NODE_MODULES : `${path}/${NODE_MODULES}` };
  const shared = sharedAmong([own, ...others], new Set(corePackages(root)), join(root, NODE_MODULES), join(shownFrom, NODE_MODULES), module.listed);
  return sorted(shared).flatMap(([name, found]) => [versionsProblem(name, found)].filter((problem) => problem !== null));
}

/** The lines `npm run packages -- --folder <folder>` prints for the checkout at `root`, and its exit code. */
export function folderReport(root: string, folder: string, options: { beforeInstall?: boolean } = {}): { readonly lines: readonly string[]; readonly code: 0 | 1 } {
  let problems: string[];
  try {
    problems = folderPackageProblems(root, folder, options);
  } catch (error) {
    return { lines: [(error as Error).message], code: 1 };
  }
  if (problems.length > 0) return { lines: problems, code: 1 };
  const judged = judgedFolder(root, folder);
  const id = nameOfJudged(judged, listingOf(judged));
  if (options.beforeInstall) return { lines: [`${id} lists each package it uses once, where it belongs; its packages are not installed yet, so no more of them is judged.`], code: 0 };
  return { lines: [`${id} lists each package it uses once, where it belongs, each is installed where its code would find it, and it brings no copy of one of the core's.`], code: 0 };
}

if (import.meta.main && process.argv.includes("--sizes")) {
  for (const line of sizeLines(packageSizes(readLock(REPO), bytesOnDisk(REPO)))) console.log(line);
} else if (import.meta.main && process.argv.includes("--write-locks")) {
  try {
    const { wrote, same, own } = writeModuleLocks(REPO);
    console.log(wrote.length === 0 ? `Each first-party module's own ${LOCKFILE} is what the root's gives already (${same.length} read): nothing was written.` : `Wrote the own ${LOCKFILE} of ${wrote.join(", ")} from the root's (${MODULES_DIR}/<id>/${LOCKFILE}; ${same.length} left as they were): commit what changed.`);
    if (own.length > 0) console.log(`Passed over ${own.join(", ")}: ${own.length === 1 ? "it is" : "each is"} no workspace of the root, so ${own.length === 1 ? "it keeps its" : "each keeps its"} own ${LOCKFILE}, which its own repository changes.`);
  } catch (error) {
    if (!(error instanceof LockRefused)) throw error;
    console.error(error.message);
    process.exit(1);
  }
} else if (import.meta.main && process.argv.includes("--folder")) {
  const folder = process.argv[process.argv.indexOf("--folder") + 1];
  const { lines, code } = folder === undefined || folder.startsWith("--") ? { lines: ["--folder needs a module's folder: npm run packages -- --folder <folder>"], code: 1 as const } : folderReport(REPO, folder, { beforeInstall: process.argv.includes("--before-install") });
  for (const line of lines) (code === 0 ? console.log : console.error)(line);
  process.exit(code);
} else if (import.meta.main) {
  let problems: string[];
  try {
    problems = repositoryPackageProblems();
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log("Every package is listed once, where it belongs, and each of the core's is installed once.");
}
