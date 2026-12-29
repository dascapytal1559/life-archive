// T3 Code's kinds of work, kept in the archive so the AI usage page breaks usage down by them as T3's Usage page does
// (fork/README.md's "Kinds of work"). The captain names groups in T3 (Settings → Providers → Kinds of work), each
// holding projects or folders; T3 counts every model call to one of them, or to none, and its export says which
// (t3Usage.ts's `work`), and, in a group that opens into its members, which project or folder in it placed the call
// (t3Usage.ts's `member`). What the page needs besides is the groups as he set them: their order (a group's colour is
// its place in it, unless he gave it one); which are shared, spread over the others in each bar, Other (usage in no
// group) among them when he says so; which open into their members (none shared, and not with Members off); and in
// those, which members show (a group lists the ones to show, or the ones to hide) and the colours he gave them. Each
// night reads those from T3's settings file, `<T3 home>/userdata/settings.json`, with T3's projects and their folders
// from its state database, and keeps them whole in the module's meta (WORK_SETTINGS_KEY), in place of the last
// night's. T3's page draws by its settings as they are now, so the archive's page does too; the projects and folders a
// group holds place Infinitary's calls, which T3 never sees (../infinitaryWork.ts).

import { existsSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expandHome, getMeta, readOnlyAddress, setMeta, type Db } from "life-archive/sdk/server.ts";
import { WORK_SETTINGS_KEY } from "../db.ts";

/** A kind of work as T3's settings name it: its colour (`#rrggbb`) when he gave it one, and whether it is spread over the others. */
export interface T3WorkGroup {
  name: string;
  colour: string | null;
  shared: boolean;
  /** Whether it opens into its members: not shared, and Members not off. */
  opens: boolean;
  /** The members it shows, by key, when it lists those (the rest are hidden); null when it lists the hidden ones instead. */
  shown: string[] | null;
  /** The members it hides, by key, when it does not list the shown ones. */
  hidden: string[];
  /** The colours he gave its members (`#rrggbb`), by key. */
  memberColours: Record<string, string>;
  /** Whether it counts what no other group places. */
  isDefault: boolean;
  /** The projects in it, by T3's ids. */
  projectIds: string[];
  /** The folders in it: each as he wrote it (its member key is `folder:` and this) and as a path. */
  folders: Array<{ entry: string; folder: string }>;
}

/** A project of T3's: its id, its title and its folder. */
export interface T3Project {
  id: string;
  name: string;
  folder: string;
}

/** Whether a group's member, by key, gets no row of its own (it still counts to the group), as T3 decides. */
export const memberHidden = (group: T3WorkGroup, key: string): boolean => (group.shown !== null ? !group.shown.includes(key) : group.hidden.includes(key));

/** T3's kinds of work in its settings' order, and whether usage in none (Other) is spread over them too. */
export interface T3WorkSettings {
  groups: T3WorkGroup[];
  shareOther: boolean;
  /** T3's projects, which place a folder in the group that holds its project. */
  projects: T3Project[];
}

/** None named: what an archive that has never read T3's settings has. */
export const NO_WORK: T3WorkSettings = { groups: [], shareOther: false, projects: [] };

/** T3's settings file under its home (T3Command's `home`). */
export const settingsFile = (home: string): string => join(home, "userdata", "settings.json");

const HEX = /^#[0-9a-f]{6}$/i;
const colourOf = (value: unknown): string | null => (typeof value === "string" && HEX.test(value) ? value.toLowerCase() : null);
const keysOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((key): key is string => typeof key === "string") : []);

/**
 * T3's kinds of work from its settings file's text, or why there are none to read. A key left out is T3's default for
 * the archive's purpose: no groups, Other not shared, a group opening into its members and hiding none. A name given
 * twice is one group, as T3 counts it, its first entry's settings.
 */
export function readWorkSettings(text: string): T3WorkSettings | string {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return "not JSON";
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "not an object";
  const listed = raw.usageWorkGroups ?? [];
  if (!Array.isArray(listed)) return "usageWorkGroups is not a list";
  const groups: T3WorkGroup[] = [];
  for (const entry of listed as Array<Record<string, unknown>>) {
    if (!entry || typeof entry.name !== "string" || !entry.name) return "a group with no name";
    if (groups.some((g) => g.name === entry.name)) continue;
    const shared = entry.shared === true;
    groups.push({
      name: entry.name,
      colour: colourOf(entry.color),
      shared,
      opens: !shared && entry.opensIntoMembers !== false,
      shown: Array.isArray(entry.shownMembers) ? keysOf(entry.shownMembers) : null,
      hidden: keysOf(entry.hiddenMembers),
      memberColours: Object.fromEntries(
        Object.entries(entry.memberColors && typeof entry.memberColors === "object" ? (entry.memberColors as Record<string, unknown>) : {}).flatMap(([key, colour]) => {
          const own = colourOf(colour);
          return own === null ? [] : [[key, own]];
        }),
      ),
      isDefault: entry.default === true,
      projectIds: keysOf(entry.projectIds),
      folders: keysOf(entry.folders).flatMap((written) => {
        const folder = expandHome(written);
        return isAbsolute(folder) ? [{ entry: written, folder: resolve(folder) }] : [];
      }),
    });
  }
  return { groups, shareOther: raw.usageWorkShareOther === true, projects: [] };
}

/** T3's projects, read from its state database at `file` (never written); none when it has none to read. */
export function readProjects(file: string): T3Project[] {
  if (!existsSync(file)) return [];
  const state = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  try {
    // A live project comes before a deleted one of the same folder.
    const rows = state.prepare("SELECT project_id AS id, title, workspace_root AS folder FROM projection_projects ORDER BY deleted_at IS NOT NULL").all() as Array<{ id: string; title: string | null; folder: string | null }>;
    return rows.flatMap(({ id, title, folder }) => (folder ? [{ id, name: title || basename(folder), folder: resolve(folder) }] : []));
  } finally {
    state.close();
  }
}

/** T3's kinds of work and projects under its home, as they are now: none when there is no settings file (T3 has saved no setting); fails on one it cannot read. */
export function readWork(home: string): T3WorkSettings {
  const file = settingsFile(home);
  const read = existsSync(file) ? readWorkSettings(readFileSync(file, "utf8")) : NO_WORK;
  if (typeof read === "string") throw new Error(`T3's settings (${file}): ${read}`);
  return { ...read, projects: readProjects(join(home, "userdata", "statev2.sqlite")) };
}

/** `work` kept in `db`, in place of what was kept before. */
export const fileWorkSettings = (db: Db, work: T3WorkSettings): void => setMeta(db, WORK_SETTINGS_KEY, JSON.stringify(work));

/**
 * What about `work` decides the group and member T3 files a call under, as text: a change of it moves calls already
 * filed. Colours, sharing and which members show are only how the page draws them.
 */
export const workPlacing = ({ groups, projects }: T3WorkSettings): string => {
  const roots = new Map(projects.map((project) => [project.id, project.folder]));
  return JSON.stringify(
    groups.map((group) => ({
      name: group.name,
      opens: group.opens,
      isDefault: group.isDefault,
      folders: group.folders.map((folder) => folder.folder),
      // A project added to the default group counted there already.
      projects: group.isDefault ? [] : [...group.projectIds].sort().map((id) => [id, roots.get(id) ?? null]),
    })),
  );
};

/** T3's kinds of work as last kept (written by fileWorkSettings alone); NO_WORK before the first. */
export function workSettings(db: Db): T3WorkSettings {
  const kept = getMeta(db, WORK_SETTINGS_KEY);
  if (kept === null) return NO_WORK;
  // Settings kept before the groups' projects and folders were.
  const read = JSON.parse(kept) as T3WorkSettings;
  return { ...read, projects: read.projects ?? [], groups: read.groups.map((group) => ({ ...group, isDefault: group.isDefault ?? false, projectIds: group.projectIds ?? [], folders: group.folders ?? [] })) };
}

/** What the page spreads over the other groups: the shared groups' names, and Other's key ("") when it is shared. */
export const sharedWork = (settings: T3WorkSettings, other: string): string[] => [...settings.groups.filter((g) => g.shared).map((g) => g.name), ...(settings.shareOther ? [other] : [])];
