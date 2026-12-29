// Which kind of work (warehouse/t3Work.ts) a call of Infinitary's counts to, on the AI usage page (usage.ts). Infinitary
// records no kind of work, and T3 never sees its calls, so each is placed by the folder of its task's repository as T3
// places its own sessions' folders: the closest of the groups' folder entries and T3's projects holding it (a folder
// entry on a tie), else the default group. In a group it is a row of its repository's name; a T3 project higher up (a
// home folder, a folder of projects) gives its group alone, never its name. The archive's settings come first
// (`ai-usage.infinitaryWork`): the folders they name for a group, T3's own records there too, and the group
// Infinitary's first mate counts to when its turn names no task. Folders match whatever their case, as the Mac's file
// system does.

import { basename, resolve } from "node:path";
import { expandHome } from "life-archive/sdk/server.ts";
import type { T3WorkSettings } from "./warehouse/t3Work.ts";

/** `ai-usage.infinitaryWork` in the archive's settings. */
export interface InfinitaryWork {
  /** By a kind of work's name, the folders whose Infinitary tasks and T3 sessions count to it. */
  folders?: Readonly<Record<string, readonly string[]>>;
  /** The kind of work Infinitary's first mate counts to in a turn that names no task. */
  firstMate?: string;
}

/** Where a call counts: its group and the member of it, `shown` when the archive's settings placed it there. */
export interface WorkPlace {
  group: string;
  key: string;
  name: string;
  shown: boolean;
}

/** The folder of a call of Infinitary's: null for its first mate's own. */
export interface InfinitaryFolder {
  folder: string;
  repo: string | null;
}

/** T3's key for what no project or folder places. */
const NO_PROJECT = "noProject";

/** Infinitary's own workspace for a task of no project: a folder of this name in its data folder, with no repository. */
const DEFAULT_WORKSPACE = "default-workspace";
/** What Infinitary calls that project. */
const SCRATCH = "Scratch";

/** How deep `folder` is under `root` (0 for the same), or null when it is not in it. */
function depthUnder(root: string, folder: string): number | null {
  const from = root.toLowerCase().replace(/\/+$/, "");
  const at = folder.toLowerCase();
  if (at === from) return 0;
  return at.startsWith(`${from}/`) ? at.slice(from.length + 1).split("/").length : null;
}

/** The one of `entries` whose folder holds `folder` most closely, the first of equals. */
function closest<T>(entries: Iterable<{ folder: string; value: T }>, folder: string): { value: T; depth: number } | null {
  let best: { value: T; depth: number } | null = null;
  for (const entry of entries) {
    const depth = depthUnder(entry.folder, folder);
    if (depth !== null && (best === null || depth < best.depth)) best = { value: entry.value, depth };
  }
  return best;
}

const namedFolders = (own: InfinitaryWork) =>
  Object.entries(own.folders ?? {}).flatMap(([group, folders]) => folders.map((written) => ({ folder: resolve(expandHome(written)), value: group })));

/** Where the archive's settings place a T3 record of `member` (a T3 project's id, or `folder:<entry>`), as they place Infinitary's calls; null where they say nothing and T3's own kind of work stands. */
export function t3Places(work: T3WorkSettings, own: InfinitaryWork = {}): (member: string | null) => WorkPlace | null {
  const named = namedFolders(own);
  const members = new Map([
    ...work.groups.flatMap((group) => group.folders.map(({ entry, folder }) => [`folder:${entry}`, { folder, name: basename(folder) }] as const)),
    ...work.projects.map((project) => [project.id, project] as const),
  ]);
  return (key) => {
    const member = key === null ? undefined : members.get(key);
    const set = member && closest(named, member.folder);
    return set ? { group: set.value, key: key!, name: member.name, shown: true } : null;
  };
}

/** Where Infinitary's calls from `from` count (null: its first mate); null for no kind of work. */
export function infinitaryPlaces(work: T3WorkSettings, own: InfinitaryWork = {}): (from: InfinitaryFolder | null) => WorkPlace | null {
  const fallback = work.groups.find((group) => group.isDefault)?.name;
  const unplaced: WorkPlace | null = fallback === undefined ? null : { group: fallback, key: NO_PROJECT, name: "No project", shown: false };
  const named = namedFolders(own);
  const entries = work.groups.flatMap((group) => group.folders.map(({ entry, folder }) => ({ folder, value: { group: group.name, entry, folder } })));
  const projects = work.projects.map((project) => ({ folder: project.folder, value: project }));
  return (from) => {
    if (from === null) {
      const group = own.firstMate ?? fallback;
      return group === undefined ? null : { group, key: "infinitary:firstmate", name: "Infinitary's first mate", shown: true };
    }
    const repo = from.repo ?? (basename(from.folder) === DEFAULT_WORKSPACE ? SCRATCH : null);
    const name = repo ?? basename(from.folder);
    const set = closest(named, from.folder);
    if (set) return { group: set.value, key: `infinitary:${name}`, name, shown: true };
    const entry = closest(entries, from.folder);
    const project = closest(projects, from.folder);
    if (entry && (!project || entry.depth <= project.depth)) return { group: entry.value.group, key: `folder:${entry.value.entry}`, name: basename(entry.value.folder), shown: false };
    if (!project) return unplaced;
    const group = work.groups.find((g) => g.projectIds.includes(project.value.id))?.name ?? fallback;
    if (group === undefined) return null;
    return project.depth > 0 && repo !== null
      ? { group, key: `infinitary:${repo}`, name: repo, shown: true }
      : { group, key: project.value.id, name: project.value.name, shown: false };
  };
}
