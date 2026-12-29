// The join: a module kept in a folder of its own beside a checkout, joined to that checkout (tools/module/cli.ts's
// `link`; docs/writing-a-module.md's "A module in a folder of its own"). Nothing is written outside the module's folder.
//
//   1. Its own packages are installed in its folder (packagesOf.ts's
//      installPackages: every install script off, peers left to the core, a copy of one of the core's packages taken
//      away where the core's version serves).
//   2. Links are made in its own node_modules: `life-archive` to this checkout, by which its code finds the SDK by name;
//      each package the core provides (corePackages.ts's packagesOnce) to the checkout's copy, so Node, TypeScript and
//      Vite find from the module's folder the one copy the core loads; .bin/tsc and .bin/vitest, so `npx tsc` and
//      `npx vitest` run there; and .bin/life-archive-module, this checkout's own command for a module's folder
//      (cli.ts, by its file, never through the checkout's own .bin, which a copy of a checkout borrows), so the
//      module's scripts name it there as they do in the checkout (`life-archive-module demo`). After the install,
//      which would take them away: so before one, the links of an earlier join are taken away first, and npm never
//      meets a link that leads into the checkout.
//   3. Its tsconfig.json and vitest.config.ts are written when it has none: the few lines that take the SDK's two
//      settings (sdk/module.tsconfig.json, sdk/testConfig.ts). One that is there is never written over.
//   4. The packages check judges the folder (tools/checks/packages.ts's folderReport).
//
// Run again, it leaves the folder as it was: the same links, the same files. A real folder where a link belongs (a copy
// of one of the core's packages that the install left, the core's version being outside what the module's packages ask)
// is left there and said, never replaced: the module's packages would silently get a version they did not ask for.
// Plain synchronous code: it runs once, in a command, and waits for the one process it starts.

import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { listedIn, packagesOnce, type Listing } from "../../server/corePackages.ts";
import { REPO } from "../../server/dataHome.ts";
import { installPackages, type PackagesReport } from "../../server/manager/packagesOf.ts";
import { insideCheckout } from "../../server/modules/joined.ts";
import { SDK_NAME } from "../../src/sdkVersion.ts";
import { folderReport } from "../checks/packages.ts";
import { FolderRefused, soundModuleIn } from "./folder.ts";

const NODE_MODULES = "node_modules";

/** The commands linked into a module's node_modules/.bin, each the checkout's own: TypeScript's and vitest's. */
export const LINKED_COMMANDS = ["tsc", "vitest"] as const;

/** The life archive's own command for a module's folder, by the name the root's package.json's `bin` gives it, and its file from the checkout's root. */
export const MODULE_COMMAND = { name: "life-archive-module", file: join("tools", "module", "cli.ts") } as const;

/** A module's own tsconfig.json, as the join writes it: the SDK's compiler settings, over its own folder. */
export const MODULE_TSCONFIG = `{\n  "extends": "${SDK_NAME}/sdk/module.tsconfig.json",\n  "include": ["."],\n  "exclude": ["**/node_modules"]\n}\n`;

/** A module's own vitest.config.ts, as the join writes it: the SDK's test settings, made from its own folder. */
export const MODULE_VITEST_CONFIG = `import { moduleTestConfig } from "${SDK_NAME}/sdk/testConfig.ts";\n\nexport default moduleTestConfig(import.meta.dirname);\n`;

/** The two settings files the join writes into a module's folder that has none, by name. */
export const SETTINGS_FILES: Readonly<Record<string, string>> = { "tsconfig.json": MODULE_TSCONFIG, "vitest.config.ts": MODULE_VITEST_CONFIG };

/** What a join did. */
export interface Linked {
  readonly id: string;
  /** The module's folder, and the checkout it was joined to. */
  readonly folder: string;
  readonly root: string;
  /** Its own packages, as installPackages installs and counts them (its problems are among `problems`). */
  readonly packages: PackagesReport;
  /** The links made in its node_modules, each by its path from there ("life-archive", "@ui-sdk/core", ".bin/tsc"), sorted. */
  readonly made: readonly string[];
  /** Those that were there already, leading where they should, and left. */
  readonly kept: readonly string[];
  /** The settings files written (it had none of that name), sorted. */
  readonly wrote: readonly string[];
  /** The packages check's one line for a sound folder; null when it found a problem. */
  readonly sound: string | null;
  /** What is wrong, one a line; none for a module joined and sound. */
  readonly problems: readonly string[];
}

/** Whether what is at `place` is a link that leads to `target`. */
const leadsTo = (place: string, target: string): boolean => existsSync(place) && realpathSync(place) === realpathSync(target);

/** Each link the join makes in the node_modules of a module joined to the checkout at `root`: its path from there, and where it leads. */
function wantedLinks(root: string): Array<readonly [name: string, target: string]> {
  const installed = join(resolve(root), NODE_MODULES);
  return [
    [SDK_NAME, resolve(root)] as const,
    ...packagesOnce(root).map((name) => [name, join(installed, name)] as const),
    ...LINKED_COMMANDS.map((name) => [`.bin/${name}`, join(installed, ".bin", name)] as const),
    [`.bin/${MODULE_COMMAND.name}`, join(resolve(root), MODULE_COMMAND.file)] as const,
  ];
}

/** Takes away each link an earlier join made in `folder`'s node_modules (a link where the join makes one, wherever it leads), so npm installs into a folder with none. */
function unlink(folder: string, root: string): void {
  for (const [name] of wantedLinks(root)) {
    const place = join(folder, NODE_MODULES, name);
    if (lstatSync(place, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(place);
  }
}

/**
 * Makes the join's links in `folder`'s node_modules to the checkout at `root`: those made, those there already and
 * right, and what stopped one (a package the checkout has not installed; a real folder where the link belongs).
 */
function makeLinks(folder: string, root: string): { made: string[]; kept: string[]; problems: string[] } {
  const [made, kept, absent, inTheWay]: string[][] = [[], [], [], []];
  for (const [name, target] of wantedLinks(root)) {
    const place = join(folder, NODE_MODULES, name);
    if (!existsSync(target)) {
      absent!.push(name);
      continue;
    }
    const info = lstatSync(place, { throwIfNoEntry: false });
    if (info?.isSymbolicLink() && leadsTo(place, target)) {
      kept!.push(name);
      continue;
    }
    if (info && !info.isSymbolicLink()) {
      inTheWay!.push(name);
      continue;
    }
    if (info) rmSync(place);
    mkdirSync(dirname(place), { recursive: true });
    symlinkSync(target, place);
    made!.push(name);
  }
  const problems = [
    ...(absent!.length > 0 ? [`The life archive at ${resolve(root)} has not installed ${absent!.join(", ")} (nothing at ${NODE_MODULES}/<its name> there), so no link to ${absent!.length === 1 ? "it" : "them"} was made: run npm ci there, then join again.`] : []),
    ...(inTheWay!.length > 0 ? [`${folder} holds a folder of its own where the link to the core's ${inTheWay!.join(", ")} belongs (${NODE_MODULES}/<its name> there), which is left as it is: a copy of a package the core provides is never the module's to bring, so find what brought it (the packages check below says), then join again.`] : []),
  ];
  return { made: made!.sort(), kept: kept!.sort(), problems };
}

/** Writes each of the join's settings files `folder` does not have; those written, by name, sorted. */
function writeSettings(folder: string): string[] {
  return Object.entries(SETTINGS_FILES).flatMap(([name, text]) => {
    if (lstatSync(join(folder, name), { throwIfNoEntry: false })) return [];
    writeFileSync(join(folder, name), text);
    return [name];
  }).sort();
}

/** What the join takes from the outside: the checkout joined to, whether npm stays offline, and the install (installPackages, unless a test gives another). */
export interface LinkOptions {
  readonly root?: string;
  readonly offline?: boolean;
  readonly install?: typeof installPackages;
}

/**
 * Joins the module in `folder` to the checkout at `root` (see the top). Refuses (FolderRefused) a folder that is not
 * there, one inside the checkout, which needs no join, and one whose package.json does not make it a module. Throws a
 * plain Error when npm fails, with what it said.
 */
export function link(folder: string, { root = REPO, offline = false, install = installPackages }: LinkOptions = {}): Linked {
  const at = resolve(folder);
  if (existsSync(at) && insideCheckout(at, root)) {
    throw new FolderRefused(`${at} is inside this checkout (${resolve(root)}), where a module finds the life archive and the core's packages in the folders above it, so it needs no join: this joins a module kept in a folder of its own outside the checkout.`);
  }
  const module = soundModuleIn(at, root);
  const listed = listedIn(JSON.parse(readFileSync(join(at, "package.json"), "utf8")) as Listing);
  if (listed.length > 0) unlink(at, root);
  // Judged below, once the links are made: before them the check would say each is missing.
  const packages = install(at, { root, offline, judge: false });
  const links = makeLinks(at, root);
  const wrote = writeSettings(at);
  const judged = folderReport(root, at);
  return {
    id: module.id,
    folder: at,
    root: resolve(root),
    packages,
    made: links.made,
    kept: links.kept,
    wrote,
    sound: judged.code === 0 ? judged.lines[0]! : null,
    problems: [...packages.problems, ...links.problems, ...(judged.code === 0 ? [] : judged.lines)],
  };
}

const megabytes = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** What an install of a module's own packages did, in the words a line about it goes on with. */
function ownPackagesWords(packages: PackagesReport): string {
  if (packages.listed.length === 0) return "it lists none";
  if (!packages.installed) return "not installed (see below)";
  return `${packages.packages} installed in its own node_modules${packages.offline ? ", from npm's cache alone" : ""} (${megabytes(packages.bytes)}), every install script off${packages.takenAway.length > 0 ? `; a copy of ${packages.takenAway.map((copy) => copy.name).join(", ")} it brought was taken away, as the core's serves` : ""}${packages.wrote.includes("package-lock.json") ? "; npm wrote its package-lock.json" : ""}`;
}

/** What `link` prints of a join: what it did, a line a thing, then what to run next, or what is wrong. */
export function linkLines(linked: Linked): string[] {
  const { packages, made, kept, wrote } = linked;
  const own = ownPackagesWords(packages);
  const left = Object.keys(SETTINGS_FILES).filter((name) => !wrote.includes(name));
  const did = [
    `Joined ${linked.id} (${linked.folder}) to the life archive at ${linked.root}.`,
    `  its own packages  ${own}`,
    `  links             ${made.length} made in its node_modules${kept.length > 0 ? `, ${kept.length} there already` : ""}: the life archive, each package the core provides, ${LINKED_COMMANDS.join(" and ")}, and ${MODULE_COMMAND.name}`,
    `  settings          ${wrote.length > 0 ? `wrote ${wrote.join(" and ")}` : "none written"}${left.length > 0 ? ` (${left.join(" and ")} left as ${left.length === 1 ? "it is" : "they are"})` : ""}`,
  ];
  if (linked.problems.length > 0) return [...did, "", `${linked.id} is joined, but not sound yet:`, ...linked.problems.map((problem) => `  ${problem}`)];
  const command = `npx ${MODULE_COMMAND.name}`;
  return [
    ...did,
    `  packages check    ${linked.sound}`,
    "",
    `Next, in ${linked.folder}:`,
    `  ${command} check   whether it would run on this life archive`,
    `  ${command} test    its tests (npx vitest run does the same; npx tsc --noEmit checks its types)`,
    `  ${command} demo    its own demo, of made-up data (its package.json's demo script names the place it opens on)`,
    "A plain npm install there takes these links away and can bring a second copy of a package the core provides: run this again after one.",
  ];
}
