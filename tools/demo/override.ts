// This Mac's demo override (docs/demo.md's "This Mac's override"): demo-override.json in the archive's folder, never
// in git, naming what a demo built here takes from the real local data instead of the made-up data:
//
//   { "real": { "rituals": "today" }, "workspace": ["rail", "friend-map"] }
//
// "real" names each module whose real data it takes, by id: one whose module.ts declares it may be (sdk/server.ts's
// `demo.real`: rituals' store). "today" takes a fresh snapshot of its store at each build (snapshot.ts), "2026-11-11"
// uses that day's snapshot. "workspace" names the owner's
// own settings it takes, so the build looks like his own archive: "rail", the rail's order (the archive's copy of it,
// server/viewer/railOrder.ts), and a module's id for the module's own (sdk/server.ts's `demo.workspace`: friend map's
// is its look, his saved view settings, the Spider web's colour among them). When the file is there, `npm run build:demo` uses it by
// itself (build.ts), and the build is marked real and for this Mac alone (realData.ts), as with --real-<id>;
// without it, the build is the repository's made-up data. Every build for deploying (deploy.ts) never reads it.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { installedModules, FIRST_PARTY_ONLY } from "../../server/modules/installed.ts";
import { readRailOrder } from "../../server/viewer/railOrder.ts";
import { EVENTS_ASPECT } from "../../viewer/console/eventsPaths.ts";
import type { Workspace } from "../../viewer/workspace.ts";
import { realIds, type DemoModule } from "./realData.ts";
import type { RealData } from "./snapshot.ts";

/** The override's file, in the archive's folder. */
export const OVERRIDE_FILE = "demo-override.json";

/** The core's own settings a local demo may take, each by its name in the file; a module's is named by its id (sdk/server.ts's `demo.workspace`). */
export const CORE_WORKSPACE = ["rail"] as const;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** What the override takes from the real local data: each module's snapshot's day, or "today" for a fresh one, by id; and the owner's settings it takes. */
export interface DemoOverride {
  readonly real?: Readonly<Record<string, string>>;
  readonly workspace?: readonly string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The override in the archive's folder `archive`, or null when there is none; a file that is there and wrong is thrown,
 * never passed over. `real` are the modules whose real data a local demo may take (realData.ts's realIds).
 */
export function readOverride(archive: string, real: readonly string[]): DemoOverride | null {
  const file = join(archive, OVERRIDE_FILE);
  if (!existsSync(file)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} does not read as JSON: ${(error as Error).message}`);
  }
  // Its examples name a module this checkout has whose real data a demo may take, where it has one.
  const example = `{"${real[0] ?? "<id>"}": "today"}`;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error(`${file} is not an object (such as {"real": ${example}, "workspace": ["rail"]})`);
  const { real: named, workspace } = parsed as { real?: unknown; workspace?: unknown };
  if (named === undefined && workspace === undefined) throw new Error(`${file} has no "real" object nor "workspace" list (such as {"real": ${example}, "workspace": ["rail"]})`);
  const override: { real?: Record<string, string>; workspace?: string[] } = {};
  if (named !== undefined) {
    if (typeof named !== "object" || named === null || Array.isArray(named)) throw new Error(`${file}'s "real" is an object (such as ${example})`);
    const unknown = Object.keys(named).filter((id) => !real.includes(id));
    if (unknown.length > 0) throw new Error(`${file} names ${unknown.join(", ")}: a demo can take only ${real.join(", ") || "nothing"} from the real data`);
    for (const [id, day] of Object.entries(named)) {
      if (typeof day !== "string" || (day !== "today" && !DAY.test(day))) throw new Error(`${file}'s "${id}" is "today" or a snapshot's day, YYYY-MM-DD, not ${JSON.stringify(day)}`);
    }
    if (Object.keys(named).length > 0) override.real = named as Record<string, string>;
  }
  if (workspace !== undefined) {
    if (!Array.isArray(workspace) || !workspace.every((name) => typeof name === "string" && NAME.test(name))) {
      throw new Error(`${file}'s "workspace" is a list of the settings it takes, each "rail" or a module's id (such as ["rail"])`);
    }
    override.workspace = [...new Set(workspace as string[])];
  }
  return override;
}

/**
 * The real data a local build of the archive `archive` takes by its override, of `modules`' declarations: none without
 * one (or one naming none); else each module's snapshot it names, or today's, taken now (snapshot.ts).
 */
export async function overrideReal(archive: string, override: DemoOverride | null, modules: readonly DemoModule[]): Promise<RealData[]> {
  if (override?.real === undefined) return [];
  // snapshot.ts loads every module: imported only when the override asks for real data.
  const { realData } = await import("./snapshot.ts");
  return realData(archive, override.real, modules, { take: true });
}

/** The owner's settings a local build takes (build.ts): what the pages are told, and how to put the modules' parts in the made-up folder. */
export interface LocalWorkspace {
  /** The settings the override names. */
  readonly names: readonly string[];
  /** What the pages are told (viewer/workspace.ts). */
  readonly pages: Workspace;
  /** Puts each module's part (its `demo.workspace`) in the made-up folder `folder`. */
  readonly place: (folder: string) => Promise<void>;
}

/**
 * Every page key the console of the checkout at `root` has as this repository ships it: the core's (Events) and those
 * each first-party module here names in its manifest (its package.json's `lifeArchive.pages`; server/modules/installed.ts),
 * never a private module's, installed here or not. It fails closed, as installedModules does: where the list of
 * first-party modules cannot be read, it throws.
 */
export function repositoryAspects(root = REPO): string[] {
  return [EVENTS_ASPECT, ...installedModules(root, { [FIRST_PARTY_ONLY]: "1" }).flatMap((m) => ("pages" in m && m.pages ? m.pages.map((page) => page.key) : []))];
}

/** The modules' workspace parts (sdk/server.ts's `demo.workspace`), by module id: a first-party module's alone. */
async function moduleParts(): Promise<Map<string, (archive: string, folder: string) => Promise<void>>> {
  const modules = await (await import("./snapshot.ts")).demoModules();
  return new Map(modules.flatMap((module) => (module.definition.demo?.workspace ? [[module.id, module.definition.demo.workspace] as const] : [])));
}

/**
 * The settings of the archive `archive` its override names (none without one, or one naming none): read as the live
 * archive keeps them now. Only the rail's places `known` names are kept (repositoryAspects: the
 * core's and this repository's modules' pages), so a private module's place is left out, installed here or not. A name neither the core's ("rail") nor a module's with a workspace part is
 * thrown. `log` hears what is missing. `parts` are the modules' parts, for the tests.
 */
export async function overrideWorkspace(
  archive: string,
  override: DemoOverride | null,
  known: readonly string[],
  log: (line: string) => void,
  parts?: ReadonlyMap<string, (archive: string, folder: string) => Promise<void>>,
): Promise<LocalWorkspace | undefined> {
  const names = override?.workspace ?? [];
  if (names.length === 0) return undefined;
  const modules = names.filter((name) => !(CORE_WORKSPACE as readonly string[]).includes(name));
  const found = modules.length > 0 ? (parts ?? (await moduleParts())) : new Map();
  const unknown = modules.filter((name) => !found.has(name));
  if (unknown.length > 0) {
    throw new Error(`${join(archive, OVERRIDE_FILE)}'s "workspace" names ${unknown.map((name) => JSON.stringify(name)).join(", ")}: a demo can take only ${[...CORE_WORKSPACE, ...found.keys()].join(", ")} of the owner's settings`);
  }
  let pages: Workspace = modules.length > 0 ? { modules } : {};
  if (names.includes("rail")) {
    const { order } = readRailOrder(archive);
    if (order === null) log("The archive keeps no rail order yet (it is sent as the console opens with an order of its own, or as one is dragged): the rail's own order.");
    else pages = { rail: order.filter((key) => known.includes(key)), ...pages };
  }
  return {
    names,
    pages,
    place: async (folder) => {
      for (const id of modules) await found.get(id)!(archive, folder);
    },
  };
}

/** The flags of `npm run build:demo` that choose what it takes beyond the made-up data (build.ts). */
export interface SourceFlags {
  /** The snapshots --real-<id> <day> names, each module's day by its id. */
  readonly real?: Readonly<Record<string, string>> | undefined;
  readonly noOverride?: boolean | undefined;
}

/**
 * What a build on this Mac takes of the archive `archive` beyond the made-up data, by its flags: the snapshots
 * --real-<id> names, and nothing of the override; else, unless --no-override, what
 * this Mac's override names; else nothing. `known` and `log` are overrideWorkspace's; `modules` the modules' declarations
 * (snapshot.ts's demoModules, loaded only when real data or the override is asked for), for the tests.
 */
export async function demoSource(
  archive: string,
  flags: SourceFlags,
  known: readonly string[],
  log: (line: string) => void,
  modules?: readonly DemoModule[],
): Promise<{ real?: RealData[]; workspace?: LocalWorkspace }> {
  const declared = async () => modules ?? (await (await import("./snapshot.ts")).demoModules());
  if (flags.real !== undefined && Object.keys(flags.real).length > 0) {
    const { realData } = await import("./snapshot.ts");
    return { real: await realData(archive, flags.real, await declared(), { take: false }) };
  }
  if (flags.noOverride || !existsSync(join(archive, OVERRIDE_FILE))) return {};
  const all = await declared();
  const override = readOverride(archive, realIds(all));
  const real = await overrideReal(archive, override, all);
  const workspace = await overrideWorkspace(archive, override, known, log);
  return { ...(real.length > 0 ? { real } : {}), ...(workspace ? { workspace } : {}) };
}
