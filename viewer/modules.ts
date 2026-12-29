// The page's half of the module loader (server/modules/loader.ts is the server's): every installed module's viewer.tsx
// (sdk/viewer.ts's defineViewer), by its id, from the page's list of modules, which Vite makes from the server's own
// list as the page is served (server/moduleList.ts's MODULE_VIEWERS), so the two halves agree on which modules there
// are, wherever a module's folder is, and adding a module is cloning its folder. Only the modules the server said are on are loaded (viewer/wire.ts's
// PageSettings.modules), by viewer/main.tsx before anything of the console loads, as it sets the page's settings: a
// module switched off, broken or unnamed is never fetched, so nothing in its viewer.tsx can break the console. One that
// is on but cannot load (a syntax error, a name the SDK no longer exports, no default export) is told as failed, which
// the registry (viewer/console/registry.ts), reading what was loaded here as it loads, makes a page of its own in the
// rail saying so (console/ViewFailed.tsx); every other page goes on.
//
// The registry then holds what loaded to one owner per claim (console/claims.ts) and keeps its judgement here
// (keepModuleViewers): a module whose page half claims what the life archive or an earlier module holds is left out
// whole, and from then on every reader of moduleViewers (the calendar's kinds, a table's row content, its icons, the
// places that moved, the edits a module hears of) reads it as left out, with nothing of its page half. Kept here
// too, for the Modules page: whether each module's page half loaded, failed to load, or was left out, and why
// (pageHalfOutcomes). This file imports no other of the page's, so Vite can serve it alone (server/vite.test.ts).

/// <reference path="./moduleList.d.ts" />
import { viewers } from "virtual:life-archive/module-viewers";
import type { ViewerDefinition } from "../sdk/viewer.ts";

/**
 * Why the registry left a page half out: its viewer.tsx declares what the console cannot take (`declares`), or it claims
 * what the life archive holds (`core`), or what another module holds (`module`).
 */
export type Refusal = "declares" | "core" | "module";

/**
 * A module's page half, by its id: what its viewer.tsx declares, why it did not load (`failed`), or
 * why the registry left it out (`refused`: the claim and who holds it, in a sentence, and `refusal`, which of the three).
 */
export type ModuleViewer =
  | { readonly id: string; readonly viewer: ViewerDefinition; readonly failed?: undefined; readonly refused?: undefined; readonly refusal?: undefined }
  | { readonly id: string; readonly viewer?: undefined; readonly failed: string; readonly refused?: undefined; readonly refusal?: undefined }
  | { readonly id: string; readonly viewer?: undefined; readonly failed?: undefined; readonly refused: string; readonly refusal: Refusal };

/** Each installed module's viewer.tsx, not yet loaded, by id, in the ids' order. */
const INSTALLED: ReadonlyArray<{ id: string; load: () => Promise<ViewerDefinition> }> = Object.entries(viewers)
  .map(([id, load]) => ({ id, load }))
  .sort((a, b) => a.id.localeCompare(b.id));

/** The ids of every module with a viewer.tsx, loaded or not. */
export const installedViewers = (): string[] => INSTALLED.map(({ id }) => id);

let loaded: readonly ModuleViewer[] = [];
let kept: readonly ModuleViewer[] | null = null;
let loading = false;

/** The page halves loaded; throws while they still load. */
function loadedNow(): readonly ModuleViewer[] {
  // Read while they load, it would be an incomplete list kept for good: the registry reads it once, as it loads, so a
  // module's viewer.tsx that reached the registry would leave every module out.
  if (loading) throw new Error("the modules' viewers were read while they were still loading (does a viewer.tsx import the registry?)");
  return loaded;
}

/**
 * The page halves, in the ids' order, as the registry kept them (keepModuleViewers): one it left out has no viewer,
 * only why (`refused`). Before the registry has judged them (it loads before anything of the console draws), as they
 * were loaded; none before they were.
 */
export function moduleViewers(): readonly ModuleViewer[] {
  return kept ?? loadedNow();
}

/** The page halves as they were loaded (loadModuleViewers), before the registry judged them: what it judges. */
export function loadedModuleViewers(): readonly ModuleViewer[] {
  return loadedNow();
}

/**
 * Keeps the registry's judgement of the page halves loaded (console/claims.ts's settleViewers): the same modules, in
 * the same order, each loaded, failed or left out; what moduleViewers answers from now on.
 */
export function keepModuleViewers(judged: readonly ModuleViewer[]): void {
  const ids = (list: readonly ModuleViewer[]) => list.map(({ id }) => id).join(" ");
  if (ids(judged) !== ids(loadedNow())) throw new Error(`the registry judged the modules ${ids(judged)}, and the page loaded ${ids(loaded)}`);
  kept = judged;
}

/** What became of a module's page half: loaded and shown, failed to load (the error's message), or left out by the registry (the sentence saying which claim and who holds it). */
export type PageHalfOutcome = { readonly state: "loaded" } | { readonly state: "failed"; readonly message: string } | { readonly state: "refused"; readonly sentence: string; readonly refusal: Refusal };

/**
 * What became of each module's page half the page loaded, by its id (`modules`: moduleViewers, as the registry kept
 * them); a module switched off, broken or unnamed is never loaded, so not here.
 */
export function pageHalfOutcomes(modules: readonly ModuleViewer[] = moduleViewers()): Readonly<Record<string, PageHalfOutcome>> {
  return Object.fromEntries(
    modules.map((module): [string, PageHalfOutcome] => [
      module.id,
      module.viewer ? { state: "loaded" } : module.failed !== undefined ? { state: "failed", message: module.failed } : { state: "refused", sentence: module.refused, refusal: module.refusal },
    ]),
  );
}

/** Loads the page half of each module `on` names as on, each on its own: one that fails takes only its own page. */
export async function loadModuleViewers(on: Readonly<Record<string, boolean>>): Promise<readonly ModuleViewer[]> {
  loading = true;
  kept = null;
  try {
    loaded = await Promise.all(
      INSTALLED.filter(({ id }) => on[id] === true).map(async ({ id, load }): Promise<ModuleViewer> => {
        try {
          const viewer = await load();
          if (!Array.isArray(viewer?.aspects) || !Array.isArray(viewer?.views)) throw new Error("its viewer.tsx has no default export of defineViewer's shape");
          return { id, viewer };
        } catch (cause) {
          const failed = cause instanceof Error ? cause.message : String(cause);
          console.error(`The ${id} module's page did not load:`, cause);
          return { id, failed };
        }
      }),
    );
  } finally {
    loading = false;
  }
  return loaded;
}
