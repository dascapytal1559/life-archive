// The registry of modules (docs/modules.md's "The registry"): what each module that could be switched on tracks, when an
// agent should suggest it, what it needs and where its code is, so an agent always knows what could be added and for
// what. Nobody writes it by hand: a module states its lines in its own package.json's `lifeArchive` (installed.ts's
// ModuleLines). `npm run docs` writes MODULES.md at the repository's root from the first-party modules in the checkout
// (.gitignore names them: installed.ts's firstPartyModules; tools/docs/registryDoc.ts), held by tools/docs/docs.test.ts.
// The agents' door's start_here lists the entries of the modules switched off in the archive it serves
// (server/mcp/door.ts).

import { REPO } from "../dataHome.ts";
import { FIRST_PARTY_ONLY, installedModules, type ListedModule } from "./installed.ts";

/** A module of the base, on in every archive: its name and what it keeps. */
export interface BaseEntry {
  readonly id: string;
  readonly name: string;
  readonly tracks: string;
}

/** What every module off until added states: what it keeps, when to suggest it and what it needs. */
interface AddableLines extends BaseEntry {
  readonly mark: "ready" | "unfinished";
  readonly suggestWhen: readonly string[];
  readonly needs: readonly string[];
}

/** A module off until added. */
export interface RegistryEntry extends AddableLines {
  /** Where its code is: its folder in this checkout ("modules/<id>/"), or the one it is kept in beside it. */
  readonly repository: string;
}

export interface Registry {
  readonly base: readonly BaseEntry[];
  /** Those off until added: the ready ones first, then the unfinished, each in the order of their ids. */
  readonly addable: readonly RegistryEntry[];
  /** Each module with a mark whose lines are missing or cannot be read, in words: a module is not shipped without them. */
  readonly problems: readonly string[];
}

const ORDER = { ready: 0, unfinished: 1 } as const;

/** The ready first, then the unfinished, each in the order of their ids. */
const byMarkThenId = (a: RegistryEntry, b: RegistryEntry): number => ORDER[a.mark] - ORDER[b.mark] || a.id.localeCompare(b.id);

/** The registry of `modules`, each with a mark (a private module, which has none, is its owner's and is left out). */
export function registryOf(modules: ReadonlyArray<ListedModule>): Registry {
  const base: BaseEntry[] = [];
  const addable: RegistryEntry[] = [];
  const problems: string[] = [];
  for (const module of [...modules].sort((a, b) => a.id.localeCompare(b.id))) {
    if ("problem" in module) {
      problems.push(`${module.id}: ${module.problem}`);
      continue;
    }
    if (module.mark === null) continue;
    const { name, tracks, suggestWhen, needs } = module.lines;
    const missing = [
      ...(name ? [] : ["name"]),
      ...(tracks ? [] : ["tracks"]),
      ...(module.mark === "base" ? [] : [...(suggestWhen?.length ? [] : ["suggestWhen"]), ...(needs ? [] : ["needs"])]),
    ];
    if (missing.length > 0) {
      problems.push(`${module.id}: its package.json's lifeArchive says no ${missing.join(", ")} (docs/modules.md's "The registry")`);
      continue;
    }
    if (module.mark === "base") base.push({ id: module.id, name: name!, tracks: tracks! });
    else addable.push({ id: module.id, name: name!, tracks: tracks!, mark: module.mark, repository: module.beside ? module.folder : `modules/${module.id}/`, suggestWhen: suggestWhen!, needs: needs! });
  }
  addable.sort(byMarkThenId);
  return { base, addable, problems };
}

/**
 * The registry of the first-party modules in the checkout at `root` (never a private one, nor one kept beside it): the
 * same in every checkout that has them all, as MODULES.md is.
 */
export function firstPartyRegistry(root = REPO): Registry {
  return registryOf(installedModules(root, { [FIRST_PARTY_ONLY]: "1" }));
}
