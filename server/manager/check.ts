// Whether a module would run on this life archive, as `npm run modules -- check` says it (docs/modules.md's "The
// module manager"): two gates, the second tried only when the first passes.
//
//   1. It says it runs here: its manifest reads, this life archive's SDK is in the range of versions it says it runs
//      on, and it was written for this major of the SDK (modules/judged.ts's sdkRefusal, the loader's own sentence).
//      One that says no range passes, taken as written for the SDK it finds, and is told so.
//   2. It compiles against this core: its whole folder, its tests too, typechecked by the checkout's own TypeScript
//      (typecheck.ts). A range is what a module claims; this is whether the claim holds for this core. Where it does
//      not compile and a package it lists is not installed where its code would find it, that is said first, in one
//      sentence with the command that installs it (ownPackages.ts): the page of compiler errors under it comes of
//      nothing else, and none of them says so.
//
// Neither runs a line of the module's code, so a module can be judged before anyone agrees to run it. What the
// loader checks of a module's definition as it loads (its id against its folder, its privacy lines' keys) is the
// loader's, said in the server's log and by `npm run modules -- list`.

import { SDK_NAME, SDK_VERSION } from "../../src/sdkVersion.ts";
import { REPO } from "../dataHome.ts";
import { type BrokenModule, type FoundModule } from "../modules/installed.ts";
import { sdkRefusal } from "../modules/judged.ts";
import { uninstalledOf, uninstalledWords } from "../modules/ownPackages.ts";
import { typecheck, type Typechecked } from "./typecheck.ts";

/** What one gate said of a module. */
export interface Gate {
  readonly pass: boolean;
  /** Why, in a line; a compile that failed has TypeScript's own lines in `output` beside it. */
  readonly words: string;
  readonly output?: string;
}

export interface CheckedModule {
  readonly id: string;
  readonly version?: string;
  /** Gate 1: it says it runs on this life archive's SDK. */
  readonly runsHere: Gate;
  /** Gate 2: it compiles against this core. Null when gate 1 failed, so it was not tried. */
  readonly compiles: Gate | null;
}

/** Whether a checked module passed both gates. */
export const passed = (checked: CheckedModule): boolean => checked.runsHere.pass && checked.compiles?.pass === true;

/** Gate 1 for `module`, on the SDK whose version is `sdk`. */
function runsHere(module: FoundModule | BrokenModule, sdk: string): Gate {
  if ("problem" in module) return { pass: false, words: module.problem };
  const outside = sdkRefusal(module, { version: sdk });
  if (outside) return { pass: false, words: outside };
  if (!module.sdk) return { pass: true, words: `it says no range of the SDK's versions it runs on, so it is taken as written for this one, ${sdk} (docs/modules.md's "The SDK's version")` };
  return { pass: true, words: `it says SDK ${module.sdk.text}, and this life archive's is ${sdk}` };
}

/**
 * Checks one module found in the checkout at `root` against the SDK whose version is `sdk` (this life archive's,
 * unless given). `compile` is the second gate (typecheck.ts's, unless given).
 */
export function checkModule(
  module: FoundModule | BrokenModule,
  { root = REPO, sdk = SDK_VERSION, compile = typecheck }: { root?: string; sdk?: string; compile?: (what: { root: string; include: readonly string[] }) => Typechecked } = {},
): CheckedModule {
  const first = runsHere(module, sdk);
  const named = { id: module.id, ...("problem" in module || !module.version ? {} : { version: module.version }) };
  if (!first.pass) return { ...named, runsHere: first, compiles: null };
  const compiled = compile({ root, include: [module.folder] });
  const took = `${compiled.seconds.toFixed(1)} s`;
  if (compiled.ok) return { ...named, runsHere: first, compiles: { pass: true, words: `in ${took}` } };
  return { ...named, runsHere: first, compiles: { pass: false, words: `${whyNot(module.folder, root, compiled.output)}, in ${took}`, output: compiled.output } };
}

/**
 * Why the module in `folder` does not compile on the checkout at `root`, before TypeScript's own lines (`output`): the
 * checkout has no link to itself (UNLINKED, the checkout's to mend, and first); else a package the module lists is not
 * installed where its code would find it, said with the command that installs it; else only that TypeScript refuses it.
 */
function whyNot(folder: string, root: string, output: string): string {
  if (NO_SDK_BY_NAME.test(output)) return UNLINKED;
  const uninstalled = uninstalledOf(root, folder);
  return uninstalled === null ? "TypeScript refuses it" : `install its packages, then check again: ${uninstalledWords(uninstalled)} Until then TypeScript refuses it`;
}

/**
 * TypeScript's words when a module imports the SDK by its name and the checkout has no link to itself in its
 * node_modules (the link npm makes from the root's package.json): the fix is the checkout's, not the module's.
 */
const NO_SDK_BY_NAME = new RegExp(`Cannot find module '${SDK_NAME}/`);
const UNLINKED = `TypeScript cannot find the SDK by its name (${SDK_NAME}/sdk/…): run npm install at the life archive's root, which links it, then check again`;

const GATES = ["says it runs here", "compiles here"] as const;
const WIDTH = Math.max(...GATES.map((gate) => gate.length));

/** The lines one gate is said in, under its module: its name (in a column `width` wide), yes or no with why, and what it printed; "not tried" for one not reached. */
export function gateLines(name: string, said: Gate | null, width: number): string[] {
  return said === null
    ? [`  ${name.padEnd(width)}  not tried`]
    : [`  ${name.padEnd(width)}  ${said.pass ? "yes" : "no"}: ${said.words}`, ...(said.output ? said.output.split("\n").map((line) => `    ${line}`) : [])];
}

/** The line a checked module is named in, above its gates: its id, and its version when it states one. */
export const checkedName = (module: Pick<CheckedModule, "id" | "version">): string => `${module.id}${module.version ? ` ${module.version}` : ""}`;

/** The two gates' names, as they are printed: what tools/module/check.ts says its own two beside. */
export const GATE_NAMES = GATES;

/** What `npm run modules -- check` prints for the modules checked: each with its two gates, then how many would run. */
export function checkText(checked: readonly CheckedModule[]): string {
  const lines = checked.flatMap((module) => [checkedName(module), ...gateLines(GATES[0], module.runsHere, WIDTH), ...gateLines(GATES[1], module.compiles, WIDTH)]);
  const failed = checked.filter((module) => !passed(module));
  const end =
    checked.length === 0
      ? "No module is installed here."
      : failed.length === 0
        ? `Every module checked would run on this life archive (${checked.length}).`
        : `${failed.length} of the ${checked.length} checked would not run on this life archive: ${failed.map((module) => module.id).join(", ")}.`;
  return `${[...lines, ...(lines.length ? [""] : []), end].join("\n")}\n`;
}
