// The page's list of modules, made from the server's own (modules/installed.ts's installedModules), so the two halves
// cannot disagree about which modules there are: a module in the checkout's modules/ and one kept in a folder of its
// own beside the checkout are listed alike, each by its id and its folder, wherever that is.
//
// The page cannot read a folder as it runs, so the list is given to it as it is compiled, by one Vite plugin
// (moduleList), used wherever the page's files are compiled: the server's Vite (vite.config.ts), the tests'
// (vitest.config.ts) and the demo's build (tools/demo/vite.ts). It serves the list as two modules, since one of them is
// loaded by every page and the other by the demo alone:
//
//   MODULE_VIEWERS   each module's page half (its viewer.tsx), by id, not yet loaded: viewer/modules.ts loads those the
//                    server says are on
//   MODULE_DEMOS     each module's half of the static demo (its demo.ts), by id, loaded: viewer/demo/backend.ts
//
// A module with no viewer.tsx, or no demo.ts, adds nothing to that list. The same plugin gives Vite what else it needs
// of the modules: each module's viewer.tsx as a place its scan for the packages to bundle ahead starts from (it does
// not follow a module a plugin serves), and, where it serves files by path under an allow list, the folder of each
// module kept beside the checkout (the checkout's modules/ is allowed whole already). The two guards over a module's
// files (vite.config.ts) know them by the same list (moduleOfFile).

import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { REPO } from "./dataHome.ts";
import { installedModules } from "./modules/installed.ts";

/** The module the plugin serves each module's page half by: `viewers`, each module's viewer.tsx's default export by id, as a function that loads it. */
export const MODULE_VIEWERS = "virtual:life-archive/module-viewers";

/** The module the plugin serves each module's half of the demo by: `demos`, each module's demo.ts's default export by id. */
export const MODULE_DEMOS = "virtual:life-archive/module-demos";

/** A module as the page's list has it: its id, its folder, whether that is beside the checkout, and its page half's and its demo half's files where it has them. */
export interface PageModule {
  readonly id: string;
  readonly folder: string;
  /** Its folder with every link in its path followed, where that is another path: Vite names a file it has resolved so. */
  readonly real?: string;
  readonly beside: boolean;
  readonly viewer?: string;
  readonly demo?: string;
}

/** Which modules the page's list is of. */
export interface PageModulesOptions {
  /** The checkout whose modules they are (this one, unless given). */
  readonly root?: string;
  /** Which of them the list holds, by id: every one, unless given (the demo's build holds the first-party ones alone). */
  readonly only?: (id: string) => boolean;
  /** The folders of the modules kept beside the checkout: for this checkout those named for it (installed.ts's besideFolders), unless given. */
  readonly beside?: readonly string[];
}

/**
 * The modules the page's list holds, in the ids' order: the server's own list for the checkout (a broken module too,
 * whose page half the server says is off), read once, as the server reads its list as it starts.
 */
export function pageModules({ root = REPO, only, beside }: PageModulesOptions = {}): PageModule[] {
  const half = (folder: string, name: string): string | undefined => (existsSync(join(folder, name)) ? join(folder, name) : undefined);
  const realOf = (folder: string): string => {
    try {
      return realpathSync(folder);
    } catch {
      return folder;
    }
  };
  return installedModules(root, process.env, beside)
    .filter((module) => only === undefined || only(module.id))
    .map((module): PageModule => {
      const [viewer, demo, real] = [half(module.folder, "viewer.tsx"), half(module.folder, "demo.ts"), realOf(module.folder)];
      return { id: module.id, folder: module.folder, ...(real === module.folder ? {} : { real }), beside: module.beside === true, ...(viewer ? { viewer } : {}), ...(demo ? { demo } : {}) };
    });
}

/**
 * A path with forward slashes: Vite names every file so, even on Windows (C:/Users/...), where the system's own paths
 * (join, realpathSync) use backslashes, so a path is made one way before it is compared with Vite's or given to it.
 */
export const slashed = (path: string): string => path.replaceAll("\\", "/");

/** A file's path as Vite names it, whatever it was asked by: without a query, and without the prefix of a file served by its path (on Windows /@fs/C:/..., which leaves a slash before the drive). */
const pathOf = (id: string): string => slashed(id.split("?")[0]!).replace(/^\/@fs(?=\/)/, "").replace(/^\/(?=[A-Za-z]:\/)/, "");

/** The module of `modules` that `file` (as Vite names it) is in the folder of, if any. */
export function moduleOfFile<M extends { readonly folder: string; readonly real?: string }>(modules: readonly M[], file: string): M | undefined {
  const path = pathOf(file);
  return modules.find((module) => path.startsWith(`${slashed(module.folder)}/`) || (module.real !== undefined && path.startsWith(`${slashed(module.real)}/`)));
}

/** Whether `file` (as Vite names it) is the page half of a module of `modules`: the viewer.tsx at its folder's root. */
export function isModuleViewer(modules: readonly PageModule[], file: string): boolean {
  const path = pathOf(file);
  return modules.some((module) => module.viewer !== undefined && (path === slashed(module.viewer) || (module.real !== undefined && path === slashed(join(module.real, "viewer.tsx")))));
}

/** MODULE_VIEWERS' text for `modules`: each page half behind a function that loads it, as the page loads only those on. */
export function viewersSource(modules: readonly PageModule[]): string {
  const lines = modules.flatMap((module) => (module.viewer ? [`  ${JSON.stringify(module.id)}: () => import(${JSON.stringify(slashed(module.viewer))}).then((module) => module.default),`] : []));
  return `export const viewers = {\n${lines.join("\n")}\n};\n`;
}

/** MODULE_DEMOS' text for `modules`: each demo half imported as the module is, since the demo's backend is made of them all. */
export function demosSource(modules: readonly PageModule[]): string {
  const held = modules.flatMap((module) => (module.demo ? [{ id: module.id, file: module.demo }] : []));
  const imports = held.map(({ file }, at) => `import demo${at} from ${JSON.stringify(slashed(file))};`);
  const lines = held.map(({ id }, at) => `  ${JSON.stringify(id)}: demo${at},`);
  return `${imports.join("\n")}\nexport const demos = {\n${lines.join("\n")}\n};\n`;
}

/** The plugin that serves the page's list of `modules` (see the top), and gives Vite their page halves to scan from and the folders kept beside the checkout to serve from. */
export function moduleList(modules: readonly PageModule[]): Plugin {
  const served = new Map([[MODULE_VIEWERS, viewersSource], [MODULE_DEMOS, demosSource]]);
  const resolved = (name: string): string => `\0${name}`;
  const beside = modules.filter((module) => module.beside).flatMap((module) => [module.folder, ...(module.real ? [module.real] : [])]).map(slashed);
  const viewers = modules.flatMap((module) => (module.viewer ? [slashed(module.viewer)] : []));
  return {
    name: "life-archive:module-list",
    config: (config) => ({
      // Vite's own default, kept, beside each page half: else it finds a module's packages only as its page first
      // loads, bundles again and reloads every open document.
      ...(viewers.length > 0 ? { optimizeDeps: { entries: [...(config.optimizeDeps?.entries === undefined ? ["**/*.html"] : []), ...viewers] } } : {}),
      ...(config.server?.fs?.allow && beside.length > 0 ? { server: { fs: { allow: beside } } } : {}),
    }),
    resolveId: (source) => (served.has(source) ? resolved(source) : null),
    load(id) {
      const source = [...served].find(([name]) => resolved(name) === id)?.[1];
      return source ? source(modules) : null;
    },
  };
}
