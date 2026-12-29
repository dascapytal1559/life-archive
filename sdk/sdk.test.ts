// The SDK is the modules' only way into the core, and the loaders the core's only way into the modules: every import a
// module makes of a file outside its own folder is one of the SDK's files (server.ts, viewer.ts, page.ts, wire.ts, calendar.ts, command.ts, demo.ts,
// connector.ts, testing.ts and testingDom.ts for its tests and their helpers in its testing/ folder alone, and testConfig.ts
// for its vitest.config.ts alone, the test settings of a module kept in a folder of its own), and no file of the core's imports modules/ by name
// (server/modules/loader.ts and viewer/modules.ts find them from the one list of modules, server/modules/installed.ts: the
// checkout's modules/, and each kept beside it). Held here as vendor.test.ts holds the pinned
// files, so a module stays one that can be split out (M7 of the plan). A module's own page (modules/<id>/page/, an app
// of its own in a frame) takes of the SDK only what such a page may: page.ts (the seam and the skin's reader, and
// nothing that reaches the console's registry or a module, which this test holds too), wire.ts and demo.ts; and of its
// own module, outside its own folder, only the files the module names for it (its `page.reads`: what its halves share).
// The SDK holds the core's own code alone: no file of it is a module's (friend map's contract was one, sdk/contract.ts,
// until the contract went home).
//
// An exception to reading behaviour rather than source, as vendor.test.ts and fixtures/madeUpNames.test.ts are: the
// boundary is the source's own text, the imports it is written with, so its text is what is held. A specifier that is
// not a literal is not seen.
//
// A module names a file of the SDK by its place (`../../sdk/server.ts`) or, from SDK 1.20.0, by the SDK's name
// (`life-archive/sdk/server.ts`): the root package's own name, whose `exports` open the SDK's files and nothing else,
// linked into node_modules by npm. Both spellings are read here as one (`lands`), and the door is held to the SDK's
// files: what the name opens is what this test lists.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { parseAst, parseSync } from "vite";
import { describe, expect, it } from "vitest";
import { REPO } from "../server/dataHome.ts";
import { PAGE_READS } from "../server/modulePages.ts";
import { installedModules, type ListedModule } from "../server/modules/installed.ts";
import { namedFile, SDK_MAJOR, SDK_NAME, SDK_VERSION } from "../src/sdkVersion.ts";

/**
 * The SDK's files, from the repository's root: what a module may import of the core; testing.ts (a life archive on a
 * testing folder) and testingDom.ts (where a component test starts) its tests alone.
 */
const SDK = ["sdk/server.ts", "sdk/viewer.ts", "sdk/page.ts", "sdk/wire.ts", "sdk/calendar.ts", "sdk/command.ts", "sdk/connector.ts", "sdk/demo.ts", "sdk/testing.ts", "sdk/testingDom.ts", "sdk/testConfig.ts"];
const TESTS_ONLY = ["sdk/testing.ts", "sdk/testingDom.ts"];
/**
 * A module's test settings (the tests' own, made from a module's folder), which one file of a module imports and no
 * other: its vitest.config.ts, at its folder's root. It brings the core's test settings, which no code that runs in
 * the server or a page, and no test, has any use for.
 */
const TEST_SETTINGS = "sdk/testConfig.ts";
const TEST_SETTINGS_FILE = "vitest.config.ts";
/** What the SDK hands on that is no code: the compiler's settings a module's own tsconfig.json extends, as the root's does. */
const SDK_SETTINGS = ["sdk/module.tsconfig.json"];

/**
 * Whether the module file `file`, of the module whose folder is `own`, may import the SDK's file `to`: any of the
 * SDK's, but the testing SDK outside its tests and their helpers, and the test settings outside its vitest.config.ts.
 */
function mayImport(file: string, own: string, to: string): boolean {
  if (!SDK.includes(to)) return false;
  if (to === TEST_SETTINGS) return file === `${own}/${TEST_SETTINGS_FILE}`;
  // A test, or a module's test helpers (its testing/ folder), which only its tests import.
  const test = /\.test\.tsx?$/.test(file) || file.startsWith(`${own}/testing/`);
  return test || !TESTS_ONLY.includes(to);
}

/** What a module is told of an import it may not make, after "a module imports the core through the SDK alone". */
const rule = (to: string): string => (to === TEST_SETTINGS ? `, and the test settings in its ${TEST_SETTINGS_FILE} alone` : TESTS_ONLY.includes(to) ? ", and the testing SDK in its tests alone" : "");
/**
 * What a module's own page (modules/<id>/page/: an app of its own, framed by the console) may import of the SDK: never
 * viewer.ts (the console's page half, whose ApiError brings the registry and, through viewer/modules.ts, every module's
 * viewer.tsx), nor the server's or the commands' files; its tests the testing SDK too.
 */
const PAGE_SDK = ["sdk/page.ts", "sdk/wire.ts", "sdk/demo.ts"];
/** What sdk/page.ts may draw in, from the repository's root: the seam and the skin's reader, and nothing of the console's but those. */
const PAGE_REACHES = ["viewer/ui/", "viewer/skin/"];

/** The made-up module's folder, from the repository's root: the one the core's tests install (server/fixtures/garden.ts). */
const MADE_UP = "server/fixtures/garden";
/** The template a new module is copied from (`npm run modules -- new`, server/manager/new.ts): written as a module is, at a module's depth. */
const TEMPLATE = "templates/module";

const moduleDirs = (() => {
  try {
    return readdirSync(join(REPO, "modules"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `modules/${entry.name}`)
      .sort();
  } catch {
    return [] as string[];
  }
})();

/** The installed modules' own pages (modules/<id>/page/), from the repository's root. */
const modulePages = () => moduleDirs.map((dir) => `${dir}/page/index.html`).filter((file) => existsSync(resolve(REPO, file)));

function walkFiles(dir: string, exts: readonly string[], out: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(resolve(REPO, dir), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules") continue;
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walkFiles(rel, exts, out);
    else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) out.push(rel);
  }
  return out;
}

function directFiles(dir: string, exts: readonly string[]): string[] {
  let entries;
  try {
    entries = readdirSync(resolve(REPO, dir), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && exts.some((ext) => entry.name.endsWith(ext)))
    .map((entry) => `${dir}/${entry.name}`)
    .sort();
}

let cachedModuleCodeFiles: readonly string[] | undefined;

function moduleCodeFiles(): readonly string[] {
  if (cachedModuleCodeFiles) return cachedModuleCodeFiles;
  const out: string[] = [];
  for (const dir of moduleDirs) walkFiles(dir, [".ts", ".tsx"], out);
  walkFiles(MADE_UP, [".ts"], out);
  walkFiles(TEMPLATE, [".ts", ".tsx"], out);
  cachedModuleCodeFiles = out.sort();
  return cachedModuleCodeFiles;
}

const textCache = new Map<string, string>();
const importsCache = new Map<string, readonly string[]>();

function readText(file: string): string {
  let text = textCache.get(file);
  if (text === undefined) {
    text = readFileSync(resolve(REPO, file), "utf8");
    textCache.set(file, text);
  }
  return text;
}

const COMMENT_LINE = /^[^\S\n]*(?:\/\/|\/?\*)[^\n]*(?:\n|$)/gm;
const STATEMENT_ALL = /^\s*(?:import|export)\s[^;]*?\sfrom\s+["']([^"']+)["']/gm;
const STATEMENT_VALUES = /^\s*(?:import|export)\s(?!type\s)[^;]*?\sfrom\s+["']([^"']+)["']/gm;
const SIDE_EFFECT_IMPORT = /^\s*import\s+["']([^"']+)["']/gm;
const DYNAMIC_IMPORT = /^(?:(?!\/\/)[^"'`\n])*?\bimport\(\s*["']([^"']+)["']\s*\)/gm;

/**
 * Every module specifier `text` imports: static imports and re-exports, side-effect imports, and dynamic imports in a
 * statement, the first of a line. An import shown in a comment or a string is none.
 */
function importsIn(text: string, { values = false } = {}): string[] {
  if (!text.includes("import") && !text.includes("export")) return [];
  const code = text.replace(COMMENT_LINE, "");
  const out: string[] = [];
  // `values`: what a browser loads, so not an `import type` or `export type`, which the compiler erases.
  if (code.includes("from")) {
    for (const match of code.matchAll(values ? STATEMENT_VALUES : STATEMENT_ALL)) out.push(match[1]!);
  }
  if (code.includes("import")) {
    for (const match of code.matchAll(SIDE_EFFECT_IMPORT)) out.push(match[1]!);
    if (code.includes("import(")) {
      for (const match of code.matchAll(DYNAMIC_IMPORT)) out.push(match[1]!);
    }
  }
  return out;
}

function importsOf(file: string, options?: { values?: boolean }): readonly string[] {
  const key = `${options?.values ? "v" : "a"}:${file}`;
  const hit = importsCache.get(key);
  if (hit) return hit;
  const found = importsIn(readText(file), options);
  importsCache.set(key, found);
  return found;
}

/** Parses value re-exports statically so checking seam parity does not pull React, UI libraries and stylesheets through Vite. */
function reexportsOf(file: string): Map<string, { from: string; name: string }> {
  const parsed = parseSync(file, readText(file), { lang: file.endsWith(".tsx") ? "tsx" : "ts" });
  if (parsed.errors.length > 0) throw new Error(`${file} could not be parsed: ${parsed.errors[0]!.message}`);
  const imported = new Map<string, { from: string; name: string }>();
  for (const imp of parsed.module.staticImports) {
    const from = lands(file, imp.moduleRequest.value);
    if (from === null) continue;
    for (const entry of imp.entries) {
      if (entry.isType || !entry.importName.name) continue;
      imported.set(entry.localName.value, { from, name: entry.importName.name });
    }
  }
  const map = new Map<string, { from: string; name: string }>();
  for (const exp of parsed.module.staticExports) {
    for (const entry of exp.entries) {
      if (entry.isType || !entry.exportName.name) continue;
      if (entry.moduleRequest && entry.importName.name) {
        const from = lands(file, entry.moduleRequest.value);
        if (from !== null) map.set(entry.exportName.name, { from, name: entry.importName.name });
      } else if (!entry.moduleRequest && entry.localName.name) {
        const via = imported.get(entry.localName.name);
        if (via) map.set(entry.exportName.name, via);
      }
    }
  }
  return map;
}

/** The names `file` exports that a browser would find there: its types are none of them. */
const valueExportsOf = (file: string): string[] =>
  parseAst(readText(file), { lang: file.endsWith(".tsx") ? "tsx" : "ts" }).body.flatMap((statement) => {
    if (statement.type !== "ExportNamedDeclaration" || statement.exportKind === "type") return [];
    const { declaration, specifiers } = statement;
    if (declaration?.type === "VariableDeclaration") return declaration.declarations.flatMap(({ id }) => (id.type === "Identifier" ? [id.name] : []));
    if (declaration?.type === "FunctionDeclaration" || declaration?.type === "ClassDeclaration") return declaration.id ? [declaration.id.name] : [];
    return specifiers.flatMap((specifier) => (specifier.exportKind !== "type" && specifier.exported.type === "Identifier" ? [specifier.exported.name] : []));
  });

interface NativeLoadedModules {
  readonly on: ReadonlyArray<{ readonly id: string; readonly definition: { readonly id: string; readonly page?: { readonly reads?: readonly string[] } } }>;
  readonly broken: readonly unknown[];
}

interface NativeLoader {
  readonly loadModules: (options: { all: boolean }) => Promise<NativeLoadedModules>;
  readonly loadListed: (installed: readonly ListedModule[], options: { all: boolean }) => Promise<NativeLoadedModules>;
}

const nativeRequire = createRequire(join(REPO, "package.json"));
let cachedNativeLoader: NativeLoader | undefined;

/**
 * Loads `server/modules/loader.ts` through Node's own module loader instead of Vitest's Vite transform server:
 * importing every installed module through Vite's single-threaded dev server contended with parallel test workers and
 * hit the 30 s test limit on busy machines. Native Node runs the exact module graph the server runs, in-process.
 */
function nativeLoader(): NativeLoader {
  if (!cachedNativeLoader) {
    nativeRequire("./server/onSettings.ts");
    cachedNativeLoader = nativeRequire("./server/modules/loader.ts") as NativeLoader;
  }
  return cachedNativeLoader;
}

/** Where a relative specifier from `file` lands, from the repository's root. */
const target = (file: string, specifier: string) => relative(REPO, resolve(dirname(resolve(REPO, file)), specifier));

/**
 * Where a specifier written in `file` lands in the checkout, from its root: a relative one by its place, one written
 * by the SDK's name (`life-archive/sdk/server.ts`) by the name; null for a package's.
 */
const lands = (file: string, specifier: string): string | null => (specifier.startsWith(".") ? target(file, specifier) : namedFile(specifier));

/** Every file `starts` reach by imports of the checkout's files (by place or by the SDK's name), as far as they go, from the repository's root (a package's own files are not followed); `values`, by what a browser loads alone. */
function reachOf(starts: readonly string[], options?: { values?: boolean }): Set<string> {
  const reached = new Set<string>();
  const walk = (file: string) => {
    if (reached.has(file)) return;
    reached.add(file);
    if (!/\.tsx?$/.test(file)) return;
    for (const specifier of importsOf(file, options)) {
      const to = lands(file, specifier);
      if (to !== null) walk(to);
    }
  };
  for (const start of starts) walk(start);
  return reached;
}

describe("the SDK", () => {
  it("reads what a file imports, and not what a comment or a string shows", () => {
    const text = [
      `import { a } from "./static.ts";`,
      `import type {`,
      `  B,`,
      `} from "./multiline.ts";`,
      `export { c } from "./reexport.ts";`,
      `import "./side-effect.ts";`,
      `const d = await import("./dynamic.ts");`,
      `// import("./line-comment.ts");`,
      `/** import { e } from "./doc-comment.ts"; */`,
      ` * const f = await import("./block-comment.ts");`,
      `const g = "await import('./string.ts')";`,
      `run(); // import("./trailing-comment.ts")`,
    ].join("\n");
    expect(importsIn(text).toSorted()).toEqual(["./dynamic.ts", "./multiline.ts", "./reexport.ts", "./side-effect.ts", "./static.ts"]);
  });

  it("is all a module imports of the core: its own files, the packages, and the SDK's files alone, the testing SDK in its tests alone", () => {
    // Every installed module's, the made-up module's, which is written as one is (server/fixtures/garden.ts), and the
    // template's, which every new module starts as.
    const files = moduleCodeFiles();
    expect(files.filter((file) => file.startsWith(`${MADE_UP}/`)).length).toBeGreaterThan(0);
    expect(files.filter((file) => file.startsWith(`${TEMPLATE}/`)).length).toBeGreaterThan(0);
    const wrong: string[] = [];
    for (const file of files) {
      const own = file.startsWith(`${MADE_UP}/`) ? MADE_UP : file.startsWith(`${TEMPLATE}/`) ? TEMPLATE : file.split("/").slice(0, 2).join("/");
      for (const specifier of importsOf(file)) {
        const to = lands(file, specifier);
        if (to === null) continue;
        if (to.startsWith(`${own}/`) || mayImport(file, own, to)) continue;
        wrong.push(`${file} imports ${specifier} (${to}): a module imports the core through the SDK alone${rule(to)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("gives the test settings to a module's vitest.config.ts at its folder's root, and to no other file of it", () => {
    expect(mayImport("modules/pond/vitest.config.ts", "modules/pond", TEST_SETTINGS)).toBe(true);
    for (const file of ["modules/pond/module.ts", "modules/pond/server/rows.test.ts", "modules/pond/testing/pond.ts", "modules/pond/page/vitest.config.ts"]) expect(mayImport(file, "modules/pond", TEST_SETTINGS), file).toBe(false);
    // The rest as before: the testing SDK in a test and a test's helper, never in the module's code or its settings.
    expect(mayImport("modules/pond/server/rows.test.ts", "modules/pond", "sdk/testing.ts")).toBe(true);
    expect(mayImport("modules/pond/testing/pond.ts", "modules/pond", "sdk/testingDom.ts")).toBe(true);
    expect(mayImport("modules/pond/module.ts", "modules/pond", "sdk/testing.ts")).toBe(false);
    expect(mayImport("modules/pond/vitest.config.ts", "modules/pond", "sdk/testing.ts")).toBe(false);
    expect(mayImport("modules/pond/module.ts", "modules/pond", "sdk/server.ts")).toBe(true);
    expect(mayImport("modules/pond/module.ts", "modules/pond", "server/dataHome.ts")).toBe(false);
  });

  it("gives a module's own page page.ts, wire.ts and demo.ts alone, the testing SDK in its tests", () => {
    const files = moduleCodeFiles().filter((file) => /^modules\/[^/]+\/page\//.test(file));
    // None where no module installed has a page of its own (the core alone: tools/checks/coreAlone.ts).
    expect(files.length > 0).toBe(modulePages().length > 0);
    const wrong: string[] = [];
    for (const file of files) {
      if (!readText(file).includes("sdk")) continue;
      const test = /\.test\.tsx?$/.test(file);
      for (const specifier of importsOf(file)) {
        const to = lands(file, specifier);
        if (to === null) continue;
        if (!SDK.includes(to) || PAGE_SDK.includes(to) || (test && TESTS_ONLY.includes(to))) continue;
        wrong.push(`${file} imports ${specifier} (${to}): a module's own page imports the core through ${PAGE_SDK.join(", ")} alone`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("draws into a module's own page through page.ts the seam and the skin's reader alone, never the registry or a module", () => {
    const reached = reachOf(["sdk/page.ts"]);
    reached.delete("sdk/page.ts");
    expect(reached.size).toBeGreaterThan(0);
    expect([...reached].filter((file) => !PAGE_REACHES.some((folder) => file.startsWith(folder))).sort()).toEqual([]);
    for (const off of ["viewer/modules.ts", "viewer/api.ts", "viewer/console/registry.ts"]) expect(reached.has(off), off).toBe(false);
  });

  it("hands a module's own page every control of the seam (each component each .tsx of viewer/ui/ but a test exports) and the whole skin's reader, as viewer.ts hands the console's", () => {
    const controls = directFiles("viewer/ui", [".tsx"]).filter((file) => !file.endsWith(".test.tsx"));
    expect(controls.length).toBeGreaterThan(0);
    const page = reexportsOf("sdk/page.ts");
    const viewer = reexportsOf("sdk/viewer.ts");
    const missing: string[] = [];
    for (const file of controls) {
      for (const name of valueExportsOf(file)) {
        if (!/^[A-Z][a-z]/.test(name)) continue;
        const handed = page.get(name);
        if (!handed || handed.from !== file || handed.name !== name) missing.push(`${file}: ${name}`);
      }
    }
    for (const name of valueExportsOf("viewer/skin/read.ts")) {
      const onPage = page.get(name);
      const onViewer = viewer.get(name);
      if (!onPage || onPage.from !== "viewer/skin/read.ts" || onPage.name !== name) missing.push(`page.ts: viewer/skin/read.ts's ${name}`);
      if (!onViewer || onViewer.from !== "viewer/skin/read.ts" || onViewer.name !== name) missing.push(`viewer.ts: viewer/skin/read.ts's ${name}`);
    }
    expect(missing).toEqual([]);
  });

  it("lets a module's own page load, of the core's files, those server/modulePages.ts's PAGE_READS names alone", () => {
    // What a browser loads of the page's app (page/src/, its tests aside; the demo's entry is built, not served). A rule
    // of what the page imports, not of serving: the console's one Vite, which serves the page, serves more.
    const app = moduleCodeFiles().filter((file) => /^modules\/[^/]+\/page\/src\//.test(file) && !/\.test\.tsx?$/.test(file));
    const outside = [...reachOf(app, { values: true })].filter((file) => !file.startsWith("modules/"));
    expect(outside.length > 0).toBe(modulePages().length > 0);
    const allowed = (file: string) => PAGE_READS.some((read) => file === read || file.startsWith(`${read}/`));
    expect(outside.filter((file) => !allowed(file)).sort()).toEqual([]);
  });

  it("lets a module's own page load, of its module's files outside the page's folder, those the module names for it alone (its page.reads)", async () => {
    // What a browser loads of the page's app, as above: a file of the module's it reaches outside page/ must be one the
    // module's declaration names (what its halves share), though the console's Vite serves every module's files.
    const pages = modulePages();
    if (pages.length === 0) return;
    const pageIds = new Set(pages.map((page) => page.split("/")[1]!));
    const modules = await nativeLoader().loadListed(
      installedModules().filter((module) => pageIds.has(module.id)),
      { all: true },
    );
    const unnamed: string[] = [];
    for (const page of pages) {
      const own = dirname(dirname(page));
      const app = moduleCodeFiles().filter((file) => file.startsWith(`${own}/page/src/`) && !/\.test\.tsx?$/.test(file));
      const reads = (modules.on.find((module) => `modules/${module.id}` === own)?.definition.page?.reads ?? []).map((read) => relative(REPO, read));
      const named = (file: string) => reads.some((read) => file === read || file.startsWith(`${read}/`));
      for (const file of reachOf(app, { values: true })) if (file.startsWith(`${own}/`) && !file.startsWith(`${own}/page/`) && !named(file)) unnamed.push(file);
    }
    expect(unnamed.sort()).toEqual([]);
  });

  it("holds the core's own code alone: no file of the SDK's imports a file under modules/, so none hands on a module's", () => {
    const wrong = directFiles("sdk", [".ts"]).flatMap((file) => importsOf(file).filter((specifier) => lands(file, specifier)?.startsWith("modules/")).map((specifier) => `${file} imports ${specifier}`));
    expect(wrong).toEqual([]);
  });

  it("is the core's only door into the modules: no file of the core's imports a file under modules/", () => {
    const files = [
      ...walkFiles("server", [".ts"]),
      ...walkFiles("viewer", [".ts", ".tsx"]),
      ...walkFiles("src", [".ts"]),
      ...directFiles("sdk", [".ts"]),
      ...walkFiles("tools", [".ts"]),
    ].sort();
    // Every core folder is a sibling of modules/, so no lexical path or named SDK import can land under modules/ unless the file mentions "modules".
    const wrong = files.flatMap((file) =>
      readText(file).includes("modules")
        ? importsOf(file)
            .filter((specifier) => lands(file, specifier)?.startsWith("modules/"))
            .map((specifier) => `${file} imports ${specifier}: the core finds a module by its place (the loaders), never by name`)
        : [],
    );
    expect(wrong).toEqual([]);
  });

  it("names its files as this test holds them", () => {
    expect(directFiles("sdk", [".ts"]).filter((file) => !file.endsWith(".test.ts"))).toEqual(SDK.toSorted());
    expect(directFiles("sdk", [".tsconfig.json"])).toEqual(SDK_SETTINGS);
  });

  it("keeps the compiler's settings in one copy: the root's tsconfig.json extends the SDK's and says only which files are the checkout's", () => {
    const root = JSON.parse(readFileSync(resolve(REPO, "tsconfig.json"), "utf8")) as Record<string, unknown>;
    expect(Object.keys(root).sort()).toEqual(["exclude", "extends", "include"]);
    expect(root.extends).toBe(`./${SDK_SETTINGS[0]}`);
    const handed = JSON.parse(readFileSync(resolve(REPO, SDK_SETTINGS[0]!), "utf8")) as Record<string, unknown>;
    expect(Object.keys(handed)).toEqual(["compilerOptions"]);
  });

  it("reads a module's import of the core by its place and by the SDK's name alike, and a package's as neither", () => {
    expect(lands("modules/pond/server/rows.ts", "../../../sdk/server.ts")).toBe("sdk/server.ts");
    expect(lands("modules/pond/server/rows.ts", `${SDK_NAME}/sdk/server.ts`)).toBe("sdk/server.ts");
    expect(lands("modules/pond/server/rows.ts", `${SDK_NAME}/server/dataHome.ts`)).toBe("server/dataHome.ts");
    expect(lands("modules/pond/server/rows.ts", "effect")).toBeNull();
    expect(lands("modules/pond/server/rows.ts", `${SDK_NAME}-pond/sdk/server.ts`)).toBeNull();
  });

  it("is opened by its name to its own files and nothing else of the core: the root's exports are this test's list, each file by its own name", () => {
    const root = JSON.parse(readFileSync(resolve(REPO, "package.json"), "utf8")) as { name?: string; exports?: Record<string, string>; bin?: Record<string, string>; dependencies?: Record<string, string> };
    expect(root.name).toBe(SDK_NAME);
    expect(root.exports).toEqual(Object.fromEntries([...SDK, ...SDK_SETTINGS].toSorted().map((file) => [`./${file}`, `./${file}`])));
    // What makes npm link the checkout into its own node_modules, where Node and TypeScript find the name.
    expect(root.dependencies?.[SDK_NAME]).toBe("file:.");
    // And its one command, which a module's scripts name (`life-archive-module demo`): npm links it into the checkout's
    // node_modules/.bin, where `npm run` finds it from any module's folder under the checkout, and the join into a
    // lone module's own (tools/module/link.ts). One entry, that file, which a system can run as it is: Node's line
    // first, and a mode that lets it.
    expect(root.bin).toEqual({ "life-archive-module": "tools/module/cli.ts" });
    const command = resolve(REPO, root.bin!["life-archive-module"]!);
    expect(readFileSync(command, "utf8").startsWith("#!/usr/bin/env node\n")).toBe(true);
    expect(statSync(command).mode & 0o111).toBe(0o111);
  });

  it("is one SDK by its name and by its place, here and in Node, which refuses by name what is not the SDK's", async () => {
    const byName: Record<string, unknown> = await import("life-archive/sdk/wire.ts");
    expect(byName).toBe(await import("./wire.ts"));
    // Node itself, as the server and every command load a module: one file, and the door shut on the rest of the core.
    const nodeByName: unknown = nativeRequire(`${SDK_NAME}/sdk/server.ts`);
    const nodeByPlace: unknown = nativeRequire("./sdk/server.ts");
    let refused = "";
    try {
      nativeRequire.resolve(`${SDK_NAME}/server/dataHome.ts`);
    } catch (error) {
      refused = (error as { code?: string }).code ?? "";
    }
    expect({ same: nodeByName === nodeByPlace, refused }).toEqual({ same: true, refused: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
  });

  it("loads every installed module, none broken, none naming a major of the SDK", async () => {
    const installed = installedModules();
    const modules = await nativeLoader().loadModules({ all: true });
    expect(modules.broken).toEqual([]);
    expect(modules.on.map((m) => m.id)).toEqual(installed.map((m) => m.id));
    for (const module of modules.on) {
      expect(module.definition.id).toBe(module.id);
      expect(module.definition, `${module.id} names a major of the SDK (sdk), which nothing reads since 5.7.0`).not.toHaveProperty("sdk");
    }
    // The major on its way out is the version's own.
    expect(SDK_VERSION.split(".")[0]).toBe(String(SDK_MAJOR));
    expect(SDK_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
