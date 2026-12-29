// What a module carries in its own folder (docs/modules.md's "What a module carries"), as its own check holds it
// (check.ts's "what it carries"): what a repository of its own must hold for itself, since nothing above its folder is
// its own there. Read from the folder's files alone, against the life archive it is checked against.
//
//   - Its licence. One of this project's own modules (the first-party ones of the life archive it is checked against,
//     those .gitignore names) carries that life archive's: its LICENSE, the root's byte for byte, and "license": "MIT" in
//     its package.json (firstPartyLicenceProblems). Any other module that has a LICENSE or says a licence must
//     have both, whatever they are; a private module that says no licence carries none.
//   - The Node it runs on: its .node-version is the pin of the life archive it is checked against, since a module runs
//     in that life archive's process and on no Node of its own. Asked of this project's own modules; another module's,
//     when it has one, must still be that pin.
//   - Its compiler and test settings: a tsconfig.json that extends the SDK's (sdk/module.tsconfig.json) and a
//     vitest.config.ts that imports the SDK's (sdk/testConfig.ts), each by the life archive's name. The join writes
//     both for a folder that has none (link.ts's SETTINGS_FILES); a module may add to them, so they are held to what
//     they take from the SDK and never to the join's exact text.
//
// The core's own test holds the same of the first-party modules its git tracks, to the root's files byte for byte
// (shipped/modules/carries.test.ts); a module that is a repository of its own is held by this, in its own check.
//
// A list of first-party modules that cannot be read fails the part, saying why:
// whether a module is one of this project's own, and so what it must carry, is never guessed.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import type { Gate } from "../../server/manager/check.ts";
import { NODE_VERSION_FILE } from "../../server/manager/new.ts";
import { firstPartyModules } from "../../server/modules/installed.ts";
import { SDK_NAME } from "../../src/sdkVersion.ts";

/** The file a module's licence is in, in its own folder, as the root's is at the root. */
export const LICENSE_FILE = "LICENSE";

/** The licence every first-party module is under, as its package.json says it ("license"): the root's LICENSE. */
export const LICENSE_FIELD = "MIT";

/** What each settings file takes from the SDK, by the life archive's name. */
const TSCONFIG = { file: "tsconfig.json", takes: `${SDK_NAME}/sdk/module.tsconfig.json` } as const;
const VITEST_CONFIG = { file: "vitest.config.ts", takes: `${SDK_NAME}/sdk/testConfig.ts` } as const;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a tsconfig.json's text extends `takes`: alone, or among several. */
const extendsIt = (text: string, takes: string): boolean => new RegExp(`"extends"\\s*:\\s*(?:"${escaped(takes)}"|\\[[^\\]]*"${escaped(takes)}"[^\\]]*\\])`).test(text);

/** Whether a settings file's code imports `takes`. */
const importsIt = (text: string, takes: string): boolean => new RegExp(`(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*)["']${escaped(takes)}["']`).test(text);

/** A file's text; null when it is not there. */
const textOf = (file: string): string | null => (existsSync(file) ? readFileSync(file, "utf8") : null);

/**
 * What is wrong with the licence a first-party module carries (see the top): its LICENSE (`own`, null where it is not
 * there) is the root's (`rootLicence`) byte for byte, and its package.json's "license" (`says`, undefined where it says
 * none) is LICENSE_FIELD. Each thing wrong is a sentence without its end, naming the files from
 * `at` (a folder's path and a slash, or nothing), for the caller to end with what else to do; none for a licence that
 * is right.
 */
export function firstPartyLicenceProblems(own: string | null, says: unknown, rootLicence: string, at = ""): string[] {
  const problems: string[] = [];
  if (own === null) problems.push(`${at}${LICENSE_FILE} is not there, and a first-party module carries the root's ${LICENSE_FILE} in its own folder: copy the root's there`);
  else if (own !== rootLicence) problems.push(`${at}${LICENSE_FILE} is not the root's ${LICENSE_FILE}, which every first-party module is under: copy the root's over it`);
  if (says !== LICENSE_FIELD) {
    problems.push(`${at}package.json says ${says === undefined ? "no licence" : `the licence ${JSON.stringify(says)}`}, and every first-party module is under ${LICENSE_FIELD}, its ${LICENSE_FILE}: write "license": ${JSON.stringify(LICENSE_FIELD)} after its "version"`);
  }
  return problems;
}

/**
 * What is wrong with the licence a private module carries (any module but this project's own; see the top): none at
 * all, or both its LICENSE (`licensed`, whether it is there) and the licence its package.json says (`says`, null where
 * it says none), whatever they are. Each
 * thing wrong is a sentence without its end, naming the files from `at` (a folder's path and a slash, or nothing).
 */
export function privateLicenceProblems(licensed: boolean, says: string | null, at = ""): string[] {
  const problems: string[] = [];
  if (!licensed && says !== null) problems.push(`${at}${LICENSE_FILE} is not there, and its package.json says the licence ${says}: a module carries its licence's text in its own folder`);
  if (licensed && says === null) problems.push(`${at === "" ? "its " : at}package.json says no licence ("license"), and its ${LICENSE_FILE} is there: say the licence that ${LICENSE_FILE} is, after its "version"`);
  return problems;
}

/**
 * What the module `id` in `folder` carries, held against the life archive at `root` (see the top), as a gate of its
 * check: what it carries, in a line, or each thing wrong on a line of its own.
 */
export function carriedGate(id: string, folder: string, root = REPO): Gate {
  let ours: boolean;
  try {
    ours = firstPartyModules(root).includes(id);
  } catch (error) {
    return { pass: false, words: "a problem", output: `${(error as Error).message}. Whether ${id} is one of this project's own modules, and so what it must carry, cannot be said until that list reads.` };
  }
  const problems: string[] = [];
  const kept: string[] = [];

  let license: unknown;
  try {
    license = (JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { license?: unknown }).license;
  } catch {
    // A package.json that does not read is the first part's to say.
  }
  const says = typeof license === "string" && license.trim() !== "" ? license : null;
  const licensed = existsSync(join(folder, LICENSE_FILE));
  if (ours) {
    const rootLicence = textOf(join(root, LICENSE_FILE));
    const wrong = rootLicence === null
      ? [`this life archive has no ${LICENSE_FILE} at its root (${root}), and a first-party module's is held to it`]
      : firstPartyLicenceProblems(textOf(join(folder, LICENSE_FILE)), license, rootLicence);
    problems.push(...wrong.map((problem) => `${problem}.`));
    if (wrong.length === 0) kept.push(`its licence (${LICENSE_FILE}, ${LICENSE_FIELD})`);
  } else {
    const wrong = privateLicenceProblems(licensed, says);
    problems.push(...wrong.map((problem) => `${problem}.`));
    if (wrong.length === 0) kept.push(says === null ? "no licence (asked of this project's own modules alone)" : `its licence (${LICENSE_FILE}, ${says})`);
  }

  const pin = textOf(join(root, NODE_VERSION_FILE))?.trim() ?? null;
  const own = textOf(join(folder, NODE_VERSION_FILE))?.trim() ?? null;
  if (pin === null) kept.push(`no Node held (this life archive pins none in a ${NODE_VERSION_FILE})`);
  else if (own === null && ours) problems.push(`${NODE_VERSION_FILE} is not there: a module says the Node it runs on, which is this life archive's (${pin}): write that there.`);
  else if (own === null) kept.push(`no ${NODE_VERSION_FILE} (asked of this project's own modules alone)`);
  else if (own !== pin) problems.push(`${NODE_VERSION_FILE} says ${own}, and the life archive it is checked against runs on ${pin}: a module runs on its life archive's Node, so write ${pin} there.`);
  else kept.push(`the Node this life archive runs on (${NODE_VERSION_FILE}, ${pin})`);

  const tsconfig = textOf(join(folder, TSCONFIG.file));
  if (tsconfig === null) problems.push(`${TSCONFIG.file} is not there: a module carries its compiler settings, a few lines that extend ${TSCONFIG.takes} (the join writes them for a folder that has none).`);
  else if (!extendsIt(tsconfig, TSCONFIG.takes)) problems.push(`${TSCONFIG.file} does not extend ${TSCONFIG.takes}: a module's compiler settings are the SDK's, with what it adds ("extends": "${TSCONFIG.takes}").`);
  const vitestConfig = textOf(join(folder, VITEST_CONFIG.file));
  if (vitestConfig === null) problems.push(`${VITEST_CONFIG.file} is not there: a module carries its test settings, a few lines that import ${VITEST_CONFIG.takes} (the join writes them for a folder that has none).`);
  else if (!importsIt(vitestConfig, VITEST_CONFIG.takes)) problems.push(`${VITEST_CONFIG.file} does not import ${VITEST_CONFIG.takes}: a module's test settings are made from the SDK's (moduleTestConfig), with what it adds.`);
  if (tsconfig !== null && vitestConfig !== null && problems.every((problem) => !problem.startsWith(TSCONFIG.file) && !problem.startsWith(VITEST_CONFIG.file))) kept.push(`settings that take the SDK's (${TSCONFIG.file}, ${VITEST_CONFIG.file})`);

  if (problems.length > 0) return { pass: false, words: problems.length === 1 ? "a problem" : `${problems.length} problems`, output: problems.join("\n") };
  return { pass: true, words: kept.length < 3 ? kept.join(" and ") : `${kept.slice(0, -1).join(", ")} and ${kept.at(-1)}` };
}
