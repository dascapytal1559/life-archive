// What keeps a demo built with real data (build.ts's --real-<id>, or this Mac's override, with a module's real data or
// its owner's workspace; snapshot.ts takes a module's snapshot, override.ts reads the settings) off the web
// (docs/demo.md's "Real data, for this Mac only"): the mark such a build carries (demo-data/real-data.json), which the
// check refuses (check.ts), the deploy builds refuse (deploy.ts and moduleSite.ts, through realDataRefusal) and serve.ts announces as it starts; where it may be
// written: the archive's folder's demo-builds/ by default, never inside a git checkout; and what of such a build is
// real, which the check compares with the archive's files: what each module whose real data it holds declares it
// reaches of its own (its `demo.real`), and what each module that asks a service handing that data on declares it
// reaches of theirs (their `demo.dependsOn`), with no list here. Nothing here reads any data or loads a module: the
// modules' declarations are handed in (snapshot.ts's demoModules), so check.ts and serve.ts load it without loading one.

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DEMO_DATA } from "../../sdk/demo.ts";
import { demoAddress } from "./address.ts";
import type { AnyModuleDefinition, DemoReach } from "../../sdk/server.ts";
import { CALENDAR_FILE } from "../../server/calendar/db.ts";
import { moduleDatabaseFile } from "../../server/modules/store.ts";
import { API_BASE, CALENDAR_DAYS_API } from "../../viewer/wire.ts";

/** A module as the demo knows it, by its id and what it declares (server/modules/loader.ts's LoadedModule). */
export interface DemoModule {
  readonly id: string;
  readonly definition: Pick<AnyModuleDefinition, "database" | "tabs" | "demo">;
}

/** What of a build with real data is real (reachOf): its databases (by their names in DEMO_DATA/db/), and its answers. */
export interface RealReach {
  readonly databases: readonly string[];
  /** The questions' paths whose answers are real, and every one under each. */
  readonly questions: readonly string[];
  /** The paths under which only some answers are real: those each names from the build's recorded answer to its `answer`. */
  readonly listed: ReadonlyArray<NonNullable<DemoReach["listed"]>>;
}

/** The flag of `npm run build:demo` that names a snapshot of the module `id`'s real data (build.ts): real-rituals for rituals. */
export const realFlag = (id: string): string => `real-${id}`;

/** The modules of `modules` whose real data a demo may hold (their `demo.real`), by id. */
export const realIds = (modules: readonly DemoModule[]): string[] => modules.flatMap((m) => (m.definition.demo?.real ? [m.id] : []));

/**
 * `reach` of the module `module`, as the build's databases and the paths its pages ask, on the demo's site: a module
 * declares the questions as the archive's server answers them, and the build keeps each answer at its address on the
 * demo's site (address.ts's demoAddress).
 */
function resolved(module: DemoModule, reach: DemoReach): RealReach {
  const { database, tabs } = module.definition;
  const { listed } = reach;
  return {
    databases: [...(reach.calendar ? [CALENDAR_FILE] : []), ...(reach.database && database ? [moduleDatabaseFile("", module.id, database)] : [])],
    questions: [
      ...(reach.questions ?? []),
      ...(reach.tables ? (tabs ?? []).map((tab) => `${API_BASE}/${tab.spec.kind}`) : []),
      ...(reach.calendar ? [CALENDAR_DAYS_API] : []),
    ].map(demoAddress),
    listed: listed
      ? [{ ...listed, under: demoAddress(listed.under), answer: demoAddress(listed.answer), paths: (answer) => listed.paths(answer)?.map(demoAddress) ?? null }]
      : [],
  };
}

/**
 * What the real data of the modules `ids` reaches in a build with it, of `modules`' declarations: each one's own
 * (its `demo.real.reaches`), and what each module declares of its own that it reaches through a service it asks
 * (`demo.dependsOn`) that one of them hands its real data on through (`demo.real.services`), by the service's key.
 * Null when one of `ids` declares no real data here (a module since gone): what it reached is not known.
 */
export function reachOf(ids: readonly string[], modules: readonly DemoModule[]): RealReach | null {
  const parts: RealReach[] = [];
  for (const id of ids) {
    const module = modules.find((m) => m.id === id);
    const real = module?.definition.demo?.real;
    if (!module || !real) return null;
    parts.push(resolved(module, real.reaches));
    const keys = new Set((real.services ?? []).map((service) => service.key));
    for (const asker of modules) {
      for (const dependence of asker.definition.demo?.dependsOn ?? []) if (keys.has(dependence.service.key)) parts.push(resolved(asker, dependence));
    }
  }
  return {
    databases: [...new Set(parts.flatMap((part) => part.databases))],
    questions: [...new Set(parts.flatMap((part) => part.questions))],
    listed: parts.flatMap((part) => part.listed),
  };
}

/**
 * What is wrong with the modules' `demo.dependsOn`, a line each: a service named that no module hands its real data on
 * through (no `demo.real.services` has its key), so what it says is reached never is.
 */
export function dependenceProblems(modules: readonly DemoModule[]): string[] {
  const handed = new Set(modules.flatMap((m) => (m.definition.demo?.real?.services ?? []).map((service) => service.key)));
  return modules.flatMap((m) =>
    (m.definition.demo?.dependsOn ?? []).flatMap((dependence) =>
      handed.has(dependence.service.key) ? [] : [`${m.id}'s demo.dependsOn names ${dependence.service.key}, which no module's demo.real hands its real data on through`],
    ),
  );
}

/** A question's path as the recorder keeps it (sdk/demo.ts's answerKey: the URL's own encoding). */
export const pathOf = (question: string): string => new URL(question, "http://demo.invalid").pathname;

/**
 * The paths each of `reach`'s `listed` names, by its `under`, from the build's recorded answers (`recorded`: the
 * answer to a question's path, or null for none that reads): null for one whose answer it cannot read, so that every
 * one under it is taken as real.
 */
export function listedPaths(reach: RealReach, recorded: (path: string) => unknown): Map<string, ReadonlySet<string> | null> {
  return new Map(reach.listed.map((listed) => {
    const paths = listed.paths(recorded(listed.answer));
    return [pathOf(listed.under), paths === null ? null : new Set(paths.map(pathOf))] as const;
  }));
}

/** Whether `reach` holds the answer to the question at `path` real, in a build whose listed paths are `listed` (listedPaths). */
export function reachedBy(reach: RealReach, path: string, listed: ReadonlyMap<string, ReadonlySet<string> | null>): boolean {
  for (const [under, paths] of listed) if (path.startsWith(`${under}/`)) return paths === null || paths.has(path);
  return reach.questions.some((reached) => path === pathOf(reached) || path.startsWith(`${pathOf(reached)}/`));
}

/** The folders a build with real data works in, in REAL_BUILDS_FOLDER, named by its process: removed as it ends, and by the next once that process is gone. */
const REAL_SCRATCH_PREFIX = ".scratch-";

/** The start of the name of this process's working folder, for mkdtemp to finish. */
export const realScratchPrefix = (builds: string): string => join(builds, `${REAL_SCRATCH_PREFIX}${process.pid}-`);

/** Whether the process `pid` is running (one of another user's too). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The working folders of builds with real data in `builds`, each with the process that made it and whether it is still running. */
export function realScratches(builds: string): Array<{ path: string; pid: number | null; running: boolean }> {
  const names = existsSync(builds) ? readdirSync(builds).filter((name) => name.startsWith(REAL_SCRATCH_PREFIX)) : [];
  return names.map((name) => {
    const found = /^\.scratch-(\d+)-/.exec(name)?.[1];
    const pid = found === undefined ? null : Number(found);
    return { path: join(builds, name), pid, running: pid !== null && running(pid) };
  });
}

/** What the check and a build with real data say of the working folder at `path` whose process `pid` is running: a number another process may have taken since. */
export const stillBuildingLine = ({ path, pid }: { path: string; pid: number | null }): string =>
  `${path}: process ${pid} looks like it is still building with real data (if it is not a demo build, remove ${path})`;

/** Where a real-data build goes, in the archive's folder, unless --out names another place outside git. */
export const REAL_BUILDS_FOLDER = "demo-builds";

/** The mark a real-data build carries, from the build's root. */
export const REAL_DATA_MARK = `${DEMO_DATA.slice(1)}/real-data.json`;

/** What the mark says. */
export interface RealDataMark {
  readonly notice: string;
  /** Each module whose real data it holds, by id, with its snapshot's day, YYYY-MM-DD. */
  readonly real?: Readonly<Record<string, string>>;
  /** The owner's own settings it holds (override.ts's CORE_WORKSPACE, or a module's id), when it holds any. */
  readonly workspace?: readonly string[];
  readonly builtAt: string;
  /** A mark that does not read, a mark all the same: which modules' real data it holds is not known. */
  readonly unreadable?: true;
}

/** What the mark names besides the modules' real data; any other key of a mark from before `real` is a module's id. */
const MARK_FIELDS = new Set(["notice", "real", "workspace", "builtAt", "unreadable"]);

/**
 * The modules whose real data the build marked `mark` holds, by id, with each snapshot's day: its `real`, or for a mark
 * written before modules declared their real data, each module named at its top with its day ({"rituals": "2026-11-11"}).
 */
export function realOfMark(mark: RealDataMark): Readonly<Record<string, string>> {
  if (mark.real) return mark.real;
  return Object.fromEntries(Object.entries(mark).filter(([key, value]) => !MARK_FIELDS.has(key) && typeof value === "string"));
}

export const REAL_DATA_NOTICE = "This demo holds REAL data from this Mac. It is for this Mac only and must never be published.";

/** What a build's mark says it holds: "the rituals snapshot of 2026-03-15", "the owner's rail, friend-map settings", or both. */
export function realDataWhat(mark: RealDataMark): string {
  const held = [
    ...Object.entries(realOfMark(mark)).map(([id, day]) => `the ${id} snapshot of ${day}`),
    ...(mark.workspace?.length ? [`the owner's ${mark.workspace.join(", ")} settings`] : []),
  ];
  return held.length > 0 ? held.join(" and ") : "real data of an unknown kind";
}

/**
 * Where a real-data build goes by default: the archive's folder, demo-builds/, named by the modules' snapshots it holds
 * (`real`, each id with its day: real-rituals-2026-11-11), or "workspace" for the owner's settings alone.
 */
export const realBuildOut = (archive: string, real: Readonly<Record<string, string>> = {}): string => {
  const held = Object.entries(real).map(([id, day]) => `${id}-${day}`);
  return join(archive, REAL_BUILDS_FOLDER, held.length > 0 ? `real-${held.join("-")}` : "workspace");
};

/** Whether `path` (made absolute, its links followed) is inside a git checkout: it or a folder above it holds a .git (a folder, or a linked worktree's file). */
export function insideGit(path: string): boolean {
  let made = resolve(path);
  while (!existsSync(made) && dirname(made) !== made) made = dirname(made);
  for (let dir = realpathSync(made); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return true;
    if (dirname(dir) === dir) return false;
  }
}

/** The real-data mark of the build at `out`, or null for a build of made-up data alone. */
export function realDataOf(out: string): RealDataMark | null {
  const file = join(out, REAL_DATA_MARK);
  if (!existsSync(file)) return null;
  const unreadable: RealDataMark = { notice: REAL_DATA_NOTICE, builtAt: "unknown", unreadable: true };
  try {
    const read: unknown = JSON.parse(readFileSync(file, "utf8"));
    // A mark that does not read as one (not an object: null, false, a number, a list) is a mark all the same.
    return typeof read === "object" && read !== null && !Array.isArray(read) ? (read as RealDataMark) : unreadable;
  } catch {
    return unreadable;
  }
}

/** Why the build at `out` may not be deployed for its data, or null: a build carrying the real-data mark never is. */
export function realDataRefusal(out: string): string | null {
  const real = realDataOf(out);
  return real ? `${REAL_DATA_MARK}: built with real data (${realDataWhat(real)}): a deployed demo is made-up data alone` : null;
}
