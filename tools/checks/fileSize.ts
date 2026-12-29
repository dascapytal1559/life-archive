// Every hand-written code file is at most 1000 lines, so an agent can read one whole and the file tree stays the map of
// what does what. The files that were longer when the cap came in are on a ratchet (oversized-files.json): each may not
// grow past the length it records, its ceiling is lowered as it shrinks, and it leaves the list once it fits.
// The list is its owner's: the core's files are judged by the one at the repository's root, and each first-party
// module's by the one in its own folder, with paths from there (none: no file of it may be over), as they are in a
// repository of its own (tools/module/check.ts judges one module's folder so). fileSize.test.ts runs this on the
// repository.
//   npm run file-size

import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { byOwner, checkedFiles } from "./coreAlone.ts";

export const MAX_LINES = 1000;

/** The ratchet, at its owner's root (the repository's, or a module's folder): each oversized file of it, by its path from there, and the most lines it may have. */
export const BASELINE_FILE = "oversized-files.json";

export const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".css", ".swift", ".sh", ".command", ".c", ".html", ".js", ".mjs"]);

/** Whether a file is code: by its extension, or, with none, by starting as a script does (`#!`). */
export const isCode = (path: string, text: () => string): boolean => {
  const name = basename(path);
  return name.includes(".") ? CODE_EXTENSIONS.has(extname(name)) : text().startsWith("#!");
};

/** The lines a text has, a last line without its newline counted too. */
export const lineCount = (text: string): number => {
  if (text === "") return 0;
  const newlines = text.split("\n").length - 1;
  return text.endsWith("\n") ? newlines : newlines + 1;
};

const SPLIT = "split it by responsibility (each part with one job), not by line count";

/**
 * What is wrong with these code files' lengths, given the ratchet; none when all is well. `at` is where the files'
 * owner is from the checkout's root ("modules/<id>/" for a module judged in a checkout; nothing for the core, and for
 * a folder judged alone), which names each file and the list in what is said.
 */
export function fileSizeProblems({ files, baseline, at = "" }: { files: ReadonlyMap<string, number>; baseline: Readonly<Record<string, number>>; at?: string }): string[] {
  const problems: string[] = [];
  const list = `${at}${BASELINE_FILE}`;
  for (const [path, lines] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const ceiling = baseline[path];
    if (ceiling === undefined) {
      if (lines > MAX_LINES) problems.push(`${at}${path} has ${lines} lines, over the ${MAX_LINES}-line limit: ${SPLIT}.`);
    } else if (lines <= MAX_LINES) {
      problems.push(`${at}${path} has ${lines} lines, within the ${MAX_LINES}-line limit: remove it from ${list}.`);
    } else if (lines > ceiling) {
      problems.push(`${at}${path} has ${lines} lines, over its ceiling of ${ceiling} in ${list} (the limit is ${MAX_LINES}, and a file over it may not grow): ${SPLIT}.`);
    } else if (lines < ceiling) {
      problems.push(`${at}${path} shrank to ${lines} lines: lower its ceiling in ${list} from ${ceiling} to ${lines}.`);
    }
  }
  for (const path of Object.keys(baseline).sort()) {
    if (!files.has(path)) problems.push(`${at}${path} is no longer a code file in the repository: remove it from ${list}.`);
  }
  return problems;
}

/** The lines of each code file among `paths` (from `folder`) that is still there. */
export function codeLines(folder: string, paths: readonly string[]): Map<string, number> {
  const files = new Map<string, number>();
  for (const path of paths) {
    const file = join(folder, path);
    if (!existsSync(file) || !statSync(file).isFile()) continue;
    let text: string | undefined;
    const read = () => (text ??= readFileSync(file, "utf8"));
    if (isCode(path, read)) files.set(path, lineCount(read()));
  }
  return files;
}

/**
 * Each code file git tracks, or would (new files it does not ignore), in the checkout at `root`,
 * with its lines.
 */
export const codeFileLines = (root = REPO): Map<string, number> => codeLines(root, checkedFiles(root));

/** The ratchet of the owner whose root is `folder`; none for one that keeps no list. */
export const readBaseline = (folder = REPO): Record<string, number> => (existsSync(join(folder, BASELINE_FILE)) ? JSON.parse(readFileSync(join(folder, BASELINE_FILE), "utf8")) : {});

/**
 * The problems of one owner's files: `paths`, from its root `folder` (the repository's for the core, a module's own
 * folder), judged by the ratchet there. `at` names that folder from the checkout's root in what is said.
 */
export const folderFileSizeProblems = (folder: string, paths: readonly string[], at = ""): string[] => fileSizeProblems({ files: codeLines(folder, paths), baseline: readBaseline(folder), at });

/** The problems in the checkout at `root`: the core's files by the root's ratchet, and each first-party module's by its own (coreAlone.ts's byOwner). */
export function repositoryFileSizeProblems(root = REPO): string[] {
  return byOwner(checkedFiles(root), root).flatMap(({ at, paths }) => folderFileSizeProblems(join(root, at), paths, at));
}

if (import.meta.main) {
  const problems = repositoryFileSizeProblems();
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`Every code file is within ${MAX_LINES} lines, or within its ceiling in its owner's ${BASELINE_FILE} (the root's, or its module's own).`);
}
