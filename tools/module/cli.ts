#!/usr/bin/env node
// The commands for one module's folder (docs/writing-a-module.md's "A module in a folder of its own"), run in the
// module's folder by the checkout's own file, so the life archive they join to, check against and build with is the
// one whose file is run and nothing has to be told which. The file is the life archive's command, `life-archive-module`
// (the root's package.json's `bin`): npm links it into the checkout's node_modules/.bin, where `npm run` finds it from
// any module's folder under the checkout, and the join links it into the node_modules/.bin of a module kept in a
// folder of its own, so a module's scripts name it and never a path to the core.
//
//   life-archive-module link [<folder>] [--offline]
//       joins a module kept in a folder of its own beside the checkout to this life archive: its own packages
//       installed with every install script off, the links to the life archive, to each package the core
//       provides and to this command, its tsconfig.json and vitest.config.ts written when it has none, and the
//       packages check on its folder (link.ts). --offline keeps npm to its cache. Before the first join the command
//       has no name there: node <the life archive>/tools/module/cli.ts link.
//   life-archive-module check [<folder>]
//       whether it would run on this life archive: it says it runs here, it compiles here, and its packages; then the rules every module keeps, on its own files and by its own lists:
//       its files' size, its style tokens, its touch sizes, the seam, its rewards and what it carries (its licence,
//       the Node it runs on, its settings: check.ts)
//   life-archive-module test [<folder>] [-- <vitest's arguments>]
//       its tests, from its own folder with its own vitest.config.ts (tests.ts)
//   life-archive-module demo [<folder>] [--open <place>] [--out <folder>] [--keep]
//       its own demo: the life archive's demo with that module alone beside the base, on made-up data and with no
//       network, opening on <place> (demo.ts), in the checkout's dist-demo/ unless --out names another folder; --keep
//       keeps the made-up folder it was built from. A module's `demo` script is this, with its place.
//
// The folder is the one the command is run in, unless given. By the file it is `node <the life archive>/tools/module/cli.ts
// <verb>`, and from the life archive's own folder `npm run module-folder -- <verb> <folder>`. link, check and test open
// no archive and read no settings: they need no LIFE_ARCHIVE_DATA. It exits 0 when all is well, 1 when a join, a check
// or a build found a problem (or a test failed, with vitest's own code), and 2 when it was asked for what it cannot do.

import "../../server/onPinnedNode.ts";
import { checkFolder, checkLines, folderPassed } from "./check.ts";
import { runDemo } from "./demo.ts";
import { FolderRefused } from "./folder.ts";
import { link, linkLines, MODULE_COMMAND } from "./link.ts";
import { runTests } from "./tests.ts";

const USAGE = `${MODULE_COMMAND.name} link [<folder>] [--offline] | check [<folder>] | test [<folder>] [-- <vitest's arguments>] | demo [<folder>] [--open <place>] [--out <folder>] [--keep]`;

const VERBS = ["link", "check", "test", "demo"] as const;
type Verb = (typeof VERBS)[number];

/** Each verb's own options: those that are said or not, and those that take the word after them (or after an =). */
const SWITCHES: Readonly<Record<Verb, readonly string[]>> = { link: ["--offline"], check: [], test: [], demo: ["--keep"] };
const VALUED: Readonly<Record<Verb, readonly string[]>> = { link: [], check: [], test: [], demo: ["--open", "--out"] };

/**
 * What the command was asked: the verb, the module's folder (the one it is run in, unless named), whether npm stays
 * offline (link), what is left for vitest (test), and for a demo the place it opens on, the folder it is built into
 * and whether the made-up folder is kept.
 */
export interface Asked {
  readonly verb: Verb;
  readonly folder: string;
  readonly offline: boolean;
  readonly rest: readonly string[];
  readonly open?: string;
  readonly out?: string;
  readonly keep?: boolean;
}

/** The command's arguments, read; throws a FolderRefused with how it is used for what it does not know. */
export function asked(args: readonly string[], cwd: string): Asked {
  const [verb, ...after] = args;
  if (!(VERBS as readonly (string | undefined)[]).includes(verb)) throw new FolderRefused(`${verb === undefined ? "No command was given" : `${JSON.stringify(verb)} is no command of it`}: ${USAGE}`);
  const the = verb as Verb;
  const split = after.indexOf("--");
  const own = split === -1 ? after : after.slice(0, split);
  const rest = split === -1 ? [] : after.slice(split + 1);
  const [switches, folders, unknown]: string[][] = [[], [], []];
  const valued: Record<string, string> = {};
  for (let at = 0; at < own.length; at++) {
    const word = own[at]!;
    const name = word.startsWith("--") ? word.split("=", 1)[0]! : word;
    if (VALUED[the].includes(name)) {
      const value = word.includes("=") ? word.slice(name.length + 1) : own[++at];
      if (value === undefined || value === "") throw new FolderRefused(`${name} of ${the} takes a word after it: ${USAGE}`);
      valued[name] = value;
    } else if (SWITCHES[the].includes(word)) switches!.push(word);
    else (word.startsWith("-") ? unknown! : folders!).push(word);
  }
  if (unknown!.length > 0) throw new FolderRefused(`${unknown!.join(", ")} is no option of ${the}${the === "test" ? " (vitest's arguments go after a --)" : ""}: ${USAGE}`);
  if (folders!.length > 1) throw new FolderRefused(`${the} takes one module's folder, and ${folders!.length} were named (${folders!.join(", ")}): ${USAGE}`);
  if (rest.length > 0 && the !== "test") throw new FolderRefused(`${the} takes nothing after a --: ${USAGE}`);
  const demo = the === "demo" ? { ...(valued["--open"] === undefined ? {} : { open: valued["--open"] }), ...(valued["--out"] === undefined ? {} : { out: valued["--out"] }), keep: switches!.includes("--keep") } : {};
  return { verb: the, folder: folders![0] ?? cwd, offline: switches!.includes("--offline"), rest, ...demo };
}

if (import.meta.main) {
  try {
    const { verb, folder, offline, rest, open, out, keep } = asked(process.argv.slice(2), process.cwd());
    if (verb === "link") {
      const linked = link(folder, { offline });
      for (const line of linkLines(linked)) console.log(line);
      process.exit(linked.problems.length === 0 ? 0 : 1);
    } else if (verb === "check") {
      const said = checkFolder(folder);
      for (const line of checkLines(said)) console.log(line);
      process.exit(folderPassed(said) ? 0 : 1);
    } else if (verb === "demo") process.exit(runDemo(folder, { ...(open === undefined ? {} : { open }), ...(out === undefined ? {} : { out }), ...(keep === undefined ? {} : { keep }) }));
    else process.exit(runTests(folder, rest));
  } catch (error) {
    if (error instanceof FolderRefused) {
      console.error(error.message);
      process.exit(2);
    }
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
