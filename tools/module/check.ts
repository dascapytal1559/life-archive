// Whether a module kept in a folder of its own would run on this life archive (tools/module/cli.ts's `check`), said as
// the module manager says its own (server/manager/check.ts), and tried in its order:
//
//   1. It says it runs here, and 2. it compiles here: the module manager's two gates, on the folder.
//   3. Its packages: the packages check on its folder (tools/checks/packages.ts), which says too whether it is joined
//      to this checkout.
//
// Then the rules every module of the life archive keeps, which the repository's own checks hold for the modules in it
// (tools/checks/), on this folder's files alone and by the lists in it: its files as git would list them were the
// folder a repository of its own (coreAlone.ts's filesOfFolder: what its .gitignore leaves out is not read).
//
//   4. Its files' size: no code file over 1000 lines, or over its ceiling in its own oversized-files.json (fileSize.ts).
//   5. Its style tokens: no stylesheet writes a colour, a size of type or the like outright, beyond its ceiling in its
//      own token-bypasses.json (tokenLint.ts).
//   6. Its touch sizes: no stylesheet sizes a box by the pointer, but what its own touch-sizes.json lists (touchLint.ts).
//   7. The seam: its pages reach the UI library through the seam alone, and write no widget's role by hand beyond its
//      own widget-roles.json (seam.ts).
//   8. Its rewards: it uses the reward register nowhere but where its own feel-rewards.json names a reward (rewards.ts).
//   9. The machine: it runs no macOS program without asking the platform, none of the core's (launchd, the Keychain,
//      the Mac's notifications), and no test of it starts a program a machine may not have, but what its own
//      machine-exceptions.json lets by (machine.ts).
//  10. What it carries: its licence, the Node it runs on (this life archive's), and compiler and test settings that
//      take the SDK's (carries.ts). A module that is a repository of its own holds itself to these here, since the
//      core's own test of them (shipped/modules/carries.test.ts) holds only the modules the core's git tracks.
//
// A module that fails only among these seven would still run here: the check says so, and fails all the same.
//
// A folder outside the checkout that is not joined to it cannot compile: TypeScript finds neither the SDK nor the core's
// packages from there. The second gate then says so, and how to join, where the manager's own words would say to
// install the life archive, which is no help for a folder beside it.
//
// None of it runs a line of the module's code. Plain synchronous code: it runs once, in a command.

import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { insideCheckout, isJoinedTo, joinCommand } from "../../server/modules/joined.ts";
import { checkedName, checkModule, gateLines, GATE_NAMES, type CheckedModule, type Gate } from "../../server/manager/check.ts";
import type { Typechecked } from "../../server/manager/typecheck.ts";
import { isModuleId, type BrokenModule, type FoundModule } from "../../server/modules/installed.ts";
import { filesOfFolder } from "../checks/coreAlone.ts";
import { BASELINE_FILE as OVERSIZED_FILE, folderFileSizeProblems, MAX_LINES } from "../checks/fileSize.ts";
import { folderReport } from "../checks/packages.ts";
import { folderMachineProblems, LIST_FILE as MACHINE_FILE } from "../checks/machine.ts";
import { moduleRewardProblems, REWARDS_FILE } from "../checks/rewards.ts";
import { moduleSeamProblems, ROLES_FILE } from "../checks/seam.ts";
import { BASELINE_FILE as BYPASSES_FILE, folderTokenProblems } from "../checks/tokenLint.ts";
import { folderTouchProblems, TOUCH_FILE } from "../checks/touchLint.ts";
import { carriedGate } from "./carries.ts";
import { moduleIn } from "./folder.ts";

/** What the check said of a module's folder. */
export interface FolderChecked {
  /** The module manager's two gates. */
  readonly checked: CheckedModule;
  /** The packages check on its folder. */
  readonly packages: Gate;
  /** The rules every module keeps, on its own files and by its own lists, in the order they are said (RULES). */
  readonly rules: Readonly<Record<Rule, Gate>>;
}

/** The rules every module keeps, as the check names them, in the order it says them. */
export const RULES = ["its files' size", "its style tokens", "its touch sizes", "the seam", "its rewards", "the machine", "what it carries"] as const;
export type Rule = (typeof RULES)[number];

/** Whether a module's folder would run here: the first three parts. */
export const wouldRun = ({ checked, packages }: FolderChecked): boolean => checked.runsHere.pass && checked.compiles?.pass === true && packages.pass;

/** Whether a module's folder passed every part of the check. */
export const folderPassed = (said: FolderChecked): boolean => wouldRun(said) && RULES.every((rule) => said.rules[rule].pass);

/** The packages check on `folder` as a gate: its one line for a sound folder, or its problems. */
function packagesGate(folder: string, root: string): Gate {
  const { lines, code } = folderReport(root, folder);
  return code === 0 ? { pass: true, words: lines[0]!.replace(/^\S+ lists/, "it lists") } : { pass: false, words: `the packages check finds ${lines.length === 1 ? "a problem" : `${lines.length} problems`}`, output: lines.join("\n") };
}

/** A rule's problems as a gate: `kept` when there is none, else how many, with each on a line of its own. */
const ruleGate = (problems: readonly string[], kept: string): Gate => (problems.length === 0 ? { pass: true, words: kept } : { pass: false, words: problems.length === 1 ? "a problem" : `${problems.length} problems`, output: problems.join("\n") });

/** The rules every module keeps, on the files of the module `id` in `folder` alone and by the lists in it, the last against the life archive at `root` (see the top). */
function rulesOf(id: string, folder: string, root: string): Record<Rule, Gate> {
  const files = filesOfFolder(folder);
  // A folder whose package.json gives it no id is still read: the rules know its files by a module's place, whatever it is called.
  const named = isModuleId(id) ? id : "module";
  return {
    "its files' size": ruleGate(folderFileSizeProblems(folder, files), `every code file is within ${MAX_LINES} lines, or within its ceiling in its ${OVERSIZED_FILE}`),
    "its style tokens": ruleGate(folderTokenProblems(folder, files), `every stylesheet draws with the tokens, or bypasses them no more than its ceiling in its ${BYPASSES_FILE}`),
    "its touch sizes": ruleGate(folderTouchProblems(folder, files), `no stylesheet sizes a box by the pointer (a touch screen's controls are drawn as a desk's), but what its ${TOUCH_FILE} lists`),
    "the seam": ruleGate(moduleSeamProblems(named, folder, files), `its pages reach the UI library through the seam alone, and write no widget's role by hand beyond its ${ROLES_FILE}`),
    "its rewards": ruleGate(moduleRewardProblems(named, folder, files), `it uses the reward register nowhere but where its ${REWARDS_FILE} names a reward`),
    "the machine": ruleGate(folderMachineProblems(folder, files), `it runs no macOS program without asking the platform, none of the core's, and no test starts a program a machine may not have, but what its ${MACHINE_FILE} lets by`),
    "what it carries": carriedGate(id, folder, root),
  };
}

/**
 * Checks the module in `folder` against the checkout at `root` (see the top). `compile` is the second gate (the module
 * manager's typecheck, unless given). Refuses (FolderRefused) a folder that is not there or is no module's; a module
 * whose package.json gives it no id, or says what no module says, is said by the first gate, in the loader's sentence.
 */
export function checkFolder(folder: string, { root = REPO, compile }: { root?: string; compile?: (what: { root: string; include: readonly string[] }) => Typechecked } = {}): FolderChecked {
  const module: FoundModule | BrokenModule = moduleIn(folder, root);
  const tried = checkModule(module, { root, ...(compile ? { compile } : {}) });
  const unjoined = tried.compiles?.pass === false && !insideCheckout(module.folder, root) && !isJoinedTo(module.folder, root);
  const checked: CheckedModule = unjoined
    ? { ...tried, compiles: { ...tried.compiles!, words: `it is not joined to this life archive, so TypeScript finds neither the SDK nor the core's packages from its folder: run ${joinCommand(root)} there, then check again` } }
    : tried;
  return {
    checked,
    packages: packagesGate(module.folder, root),
    rules: rulesOf(module.id, module.folder, root),
  };
}

const PACKAGES = "its packages";
const WIDTH = Math.max(...[...GATE_NAMES, PACKAGES, ...RULES].map((name) => name.length));

/**
 * What `check` prints of a module's folder: its name, each part with yes or no and why, then whether it would run
 * here, and, of one that would, whether it keeps the rules every module keeps.
 */
export function checkLines(said: FolderChecked): string[] {
  const { checked, packages, rules } = said;
  const parts: Array<[string, Gate | null]> = [[GATE_NAMES[0], checked.runsHere], [GATE_NAMES[1], checked.compiles], [PACKAGES, packages]];
  const failed = parts.filter(([, gate]) => gate?.pass !== true).map(([name]) => name);
  const broken = RULES.filter((rule) => !rules[rule].pass);
  const breaks = `breaks a rule every module keeps: see ${broken.join(", ")}`;
  return [
    checkedName(checked),
    ...parts.flatMap(([name, gate]) => gateLines(name, gate, WIDTH)),
    ...RULES.flatMap((rule) => gateLines(rule, rules[rule], WIDTH)),
    "",
    failed.length > 0
      ? `${checked.id} would not run on this life archive as it is: see ${failed.join(", ")}${broken.length > 0 ? `; and it ${breaks}` : ""}.`
      : broken.length > 0
        ? `${checked.id} would run on this life archive, but ${breaks}.`
        : `${checked.id} would run on this life archive.`,
  ];
}
