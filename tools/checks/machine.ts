// What the code asks of the machine it runs on, held so the archive keeps working on Linux as well as macOS (SETUP.md's
// "Linux: what works and what does not yet"). It reads each script of the core's and of each first-party module's (the
// files coreAlone.ts's checkedFiles lists) for the programs it runs: a whole string that is a program's name, or a path
// ending in it, handed on as an argument or as the first word of a command's list. Three rules, each an AGENTS.md rule:
//
//   unasked      A macOS program (MAC_PROGRAMS) is run only after a check that says, off macOS, what to do instead. So
//                a file that runs one, tests aside, asks which platform it is on: it names "darwin".
//   moduleCalls  A module does not run launchd, the Keychain or the Mac's notifications itself (CORE_PROGRAMS): those
//                are the core's to run, once, and hand on (sdk/server.ts's keychainStore, server/jobs.ts,
//                server/notifier/).
//   tests        A test assumes nothing of the machine it runs on. So a test that starts a program by a path from the
//                root (but /bin/sh, which every POSIX system has) or one of UNSURE_PROGRAMS by name asks for it first in
//                its own file (existsSync of that path, or process.platform) and skips where it is absent; Node is
//                process.execPath.
//
// A file may break a rule only where its owner's list lets it (LIST_FILE: the core's at the repository's root, a
// first-party module's in its own folder, each entry a file by its path from there, the rules it is let off and why, in
// a line). The list is a ratchet: an entry that lets by a file that keeps the rule, or one that is gone, fails until it
// is taken off. machine.test.ts runs this on the repository; tools/module/check.ts on a module's folder alone.
//
// What it cannot see: a program named in a variable and run by that name, and a script that is not JavaScript or
// TypeScript (a shell script, which runs on a Mac by nature).
//   npm run machine-lint

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { byOwner, checkedFiles } from "./coreAlone.ts";
import { uncommented } from "./coreNames.ts";

/** The programs only macOS has. */
export const MAC_PROGRAMS = ["launchctl", "security", "plutil", "sips", "osascript", "clang", "codesign"] as const;

/** What a module leaves to the core: launchd, the Keychain and the Mac's notifications. */
export const CORE_PROGRAMS = ["launchctl", "security", "osascript"] as const;

/** The programs a system might or might not have, by name: macOS's own, and the checksum tools, which differ between systems. */
export const UNSURE_PROGRAMS = [...MAC_PROGRAMS, "shasum", "sha256sum"] as const;

/** An owner's list, at its root (the repository's, or a module's folder). */
export const LIST_FILE = "machine-exceptions.json";

/** The rules, as a list's entries name them (see the top). */
export const MACHINE_RULES = ["unasked", "moduleCalls", "tests"] as const;
export type MachineRule = (typeof MACHINE_RULES)[number];

/** A file's entry in its owner's list: the rules it is let off, and why, in a line. */
export interface MachineException {
  readonly rules: readonly MachineRule[];
  readonly why: string;
}

/** An owner's list, each entry keyed by a file's path from the owner's root. */
export type MachineList = Readonly<Record<string, MachineException>>;

const SCRIPT = /\.[cm]?[jt]sx?$/;
const TEST = /\.test\.[cm]?[jt]sx?$/;

/** The line of `index` in `text`, from 1. */
const lineAt = (text: string, index: number): number => text.slice(0, index).split("\n").length;

/** A whole string that is one of `names`, or a path ending in one, where an argument or a list's member begins. */
const runs = (names: readonly string[]): RegExp => new RegExp(`[(,[]\\s*(["'\`])((?:/[\\w.-]+)*/)?(${names.join("|")})\\1`, "g");

/** Each of `names` that `code` (comments already blanked) runs, with the line of each: `<line>: <program>`. */
export const programsRun = (code: string, names: readonly string[]): string[] =>
  [...code.matchAll(runs(names))].map((match) => `${lineAt(code, match.index)}: ${match[3]}`);

/** Whether `code` asks which platform it is on: it names "darwin". */
const asksPlatform = (code: string): boolean => /(["'`])darwin\1/.test(code);

/** The first word handed to a call that starts a process, when it is a path from the root or one of UNSURE_PROGRAMS. */
const STARTED = new RegExp(`\\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|run)\\(\\s*(["'\`])((?:/[\\w.-]+)+|${UNSURE_PROGRAMS.join("|")})\\1`, "g");

/** What every POSIX system has at its path. */
const EVERYWHERE: ReadonlySet<string> = new Set(["/bin/sh"]);

/** Whether `code` asks for `program` before it runs it: which platform it is on, or whether the program's file is there. */
const asksFor = (code: string, program: string): boolean => /\bprocess\.platform\b/.test(code) || ['"', "'", "`"].some((quote) => code.includes(`existsSync(${quote}${program}${quote})`));

/** What is wrong with a script's code (comments blanked) by each rule; null when it keeps it. */
const BROKEN: Readonly<Record<MachineRule, (code: string, path: string) => string | null>> = {
  unasked: (code, path) => {
    const run = TEST.test(path) ? [] : programsRun(code, MAC_PROGRAMS);
    return run.length === 0 || asksPlatform(code) ? null : `runs a macOS program (${run.join(", ")}) without asking the platform: ask first (process.platform === "darwin"), and off macOS say what to do instead.`;
  },
  moduleCalls: (code, path) => {
    const run = TEST.test(path) ? [] : programsRun(code, CORE_PROGRAMS);
    return run.length === 0 ? null : `runs ${run.join(", ")} itself: launchd, the Keychain and the Mac's notifications are the core's to run (sdk/server.ts's keychainStore, server/jobs.ts, server/notifier/), so use its door, or write the new need once in the core and hand it on.`;
  },
  tests: (code, path) => {
    if (!TEST.test(path)) return null;
    const run = [...code.matchAll(STARTED)].filter((match) => !EVERYWHERE.has(match[2]!) && !asksFor(code, match[2]!)).map((match) => `${lineAt(code, match.index)}: ${match[2]}`);
    return run.length === 0 ? null : `starts a program a machine may not have (${run.join(", ")}): ask for it first in this file (existsSync of its path, or process.platform) and skip where it is absent, or start what every machine running the tests has (process.execPath for Node).`;
  },
};

/** Some of an owner's files and its list, judged by the rules. */
export interface Judged {
  /** The owner's scripts, each path (from the owner's root) with its text. */
  readonly files: ReadonlyMap<string, string>;
  /** The owner's list; none when it keeps none. */
  readonly list?: MachineList;
  /** Where the owner is from the checkout's root ("modules/<id>/"; nothing for the core). */
  readonly at?: string;
  /** Whether the owner is a module, held to moduleCalls too; the core runs its own programs. */
  readonly module?: boolean;
}

/** What is wrong with the list itself: an entry that names no rule, one that is not a rule (or not the owner's), or gives no reason in a line. */
function listProblems(list: MachineList, at: string, module: boolean): string[] {
  const named = `${at}${LIST_FILE}`;
  return Object.entries(list).flatMap(([path, entry]) => {
    const rules: readonly unknown[] = Array.isArray(entry?.rules) ? entry.rules : [];
    const wrong = rules.filter((rule) => !(MACHINE_RULES as readonly unknown[]).includes(rule));
    return [
      ...(rules.length === 0 ? [`${named}'s entry for ${path} lets it off no rule: name the rules (${MACHINE_RULES.join(", ")}), or take the entry off.`] : []),
      ...wrong.map((rule) => `${named}'s entry for ${path} names ${JSON.stringify(rule)}, which is no rule: the rules are ${MACHINE_RULES.join(", ")}.`),
      ...(!module && rules.includes("moduleCalls") ? [`${named}'s entry for ${path} lets it off moduleCalls, a module's rule: the core runs its own programs, so take it off.`] : []),
      ...(typeof entry?.why === "string" && entry.why.trim() !== "" && !entry.why.includes("\n") ? [] : [`${named}'s entry for ${path} says no reason: give its \`why\`, in a line.`]),
    ];
  });
}

/** What is wrong with these scripts by the rules, given their owner's list; none when all is well. */
export function machineProblems({ files, list = {}, at = "", module = false }: Judged): string[] {
  const problems = listProblems(list, at, module);
  const rules = MACHINE_RULES.filter((rule) => module || rule !== "moduleCalls");
  for (const [path, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (!SCRIPT.test(path)) continue;
    const code = uncommented(text);
    const letOff = new Set(list[path]?.rules ?? []);
    for (const rule of rules) {
      const found = BROKEN[rule](code, path);
      if (found !== null && !letOff.has(rule)) problems.push(`${at}${path} ${found}`);
      else if (found === null && letOff.has(rule)) problems.push(`${at}${path} keeps the rule ${rule} now: take it off the file's entry in ${at}${LIST_FILE} (and the entry, once it lets nothing by).`);
    }
  }
  for (const path of Object.keys(list).sort()) if (!files.has(path)) problems.push(`${at}${path} is no script of ${at === "" ? "the core's" : at} any more: take its entry off ${at}${LIST_FILE}.`);
  return problems;
}

/** The owner's list in `folder`; none for one that keeps no list. */
export const readMachineList = (folder: string): MachineList => (existsSync(join(folder, LIST_FILE)) ? JSON.parse(readFileSync(join(folder, LIST_FILE), "utf8")) : {});

/** Each script among `paths` (from `folder`) that is still there, with its text. */
function scripts(folder: string, paths: readonly string[]): Map<string, string> {
  const files = new Map<string, string>();
  for (const path of paths) if (SCRIPT.test(path) && existsSync(join(folder, path))) files.set(path, readFileSync(join(folder, path), "utf8"));
  return files;
}

/** The problems of a module's folder alone, by its own list, its files (`paths`, from the folder) as coreAlone.ts's filesOfFolder lists them. */
export const folderMachineProblems = (folder: string, paths: readonly string[]): string[] => machineProblems({ files: scripts(folder, paths), list: readMachineList(folder), module: true });

/** The problems in the checkout at `root`: the core's files by the root's list, and each first-party module's by its own (coreAlone.ts's byOwner). */
export function repositoryMachineProblems(root = REPO): string[] {
  return byOwner(checkedFiles(root), root).flatMap(({ id, at, paths }) => machineProblems({ files: scripts(join(root, at), paths), list: readMachineList(join(root, at)), at, module: id !== null }));
}

if (import.meta.main) {
  const problems = repositoryMachineProblems();
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`The code asks nothing of the machine but what its owners' ${LIST_FILE} let by (the root's, and each module's own).`);
}
