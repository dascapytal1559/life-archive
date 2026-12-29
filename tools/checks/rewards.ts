// The reward register (docs/skins.md, "Feel"): the bouncy feel, kept for the actions the owner has named a reward
// himself. His rule (17 November 2026): "calm on normal navigation. bouncy on rewarding actions, which by definition
// should be used sparingly because what makes something rewarding and positively reinforcing is that it has a ratio to
// the non-rewarding parts of navigating." So a code file may reach the register (a token whose name says `reward`, such
// as `--c-ease-reward`, the feel kind "reward", or any easing curve that overshoots) only when feel-rewards.json lists
// it, with the action, the day he said yes, his words and each use the action makes there, counted. That list starts
// empty, and only his word adds to it, a use as much as an entry: a bounce cannot spread by habit, since a use he has
// not named fails the tests, a second one in a file he approved for one included. The list is its owner's: the core's
// files are judged by the one at the repository's root, and each first-party module's by the one in its own folder,
// its entries naming its files from there (none: it uses the register nowhere), as they are in a repository of its own
// (tools/module/check.ts judges one module's folder so). rewards.test.ts runs this on the repository. A curve a script computes (a canvas's own easing function) is past what it can read, and a use is known
// by what it is, not where: an approved use moved within its file still passes.

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { MODULES_DIR } from "../../server/modules/installed.ts";
import { byOwner, checkedFiles } from "./coreAlone.ts";
import { CODE_EXTENSIONS } from "./fileSize.ts";
import { withoutComments } from "./seam.ts";

/** The approved list, at its owner's root (the repository's, or a module's folder), its entries naming its files from there. */
export const REWARDS_FILE = "feel-rewards.json";

/**
 * One reward the owner has named: the file that draws it, what the person does there, the day he said yes, his words,
 * and each use of the register the action makes in that file, written as the check writes a use (`--c-ease-reward`,
 * `"reward"`, `cubic-bezier(…), an overshoot`), the same use twice when it is made twice.
 */
export interface ApprovedReward {
  file: string;
  action: string;
  approved: string;
  words: string;
  uses: string[];
}

/** The file that defines the register's sound and haptic (the feel kinds, `reward` among them): it names it without using it. */
export const REGISTER_FILE = "viewer/ui/feel.ts";

/** A reward token: a custom property with `reward` as a whole word of its name (`--c-ease-reward`, `--c-reward-from`). */
const TOKEN = /--(?:[\w-]*-)?reward(?:-[\w-]*)?(?![\w-])/g;
/** The feel kind, as a literal (`feel("reward")`, or a kind kept to pass to it). */
const KIND = /(["'`])reward\1/g;
/** An easing curve written out: `cubic-bezier(…)` or `linear(…)`, in a sheet or a script's string. */
const CURVE = /\b(cubic-bezier|linear)\(([^()]*)\)/g;

/**
 * Whether a curve goes past its place on the way (an overshoot, the spring's squash and stretch): a `cubic-bezier`
 * whose control points leave 0 to 1, or a `linear()` with a stop outside it. The owner's word for a reward (18
 * November 2026): "exaggerated ... that kind of squash and expand like overshoot", where "a smooth motion is just
 * expected"; so a curve that overshoots is the reward register whatever its token is called.
 */
export function overshoots(kind: string, args: string): boolean {
  const outside = (value: number) => value < 0 || value > 1;
  if (kind === "cubic-bezier") {
    const points = args.split(",").map((value) => Number(value.trim()));
    return points.length === 4 && points.every(Number.isFinite) && (outside(points[1]) || outside(points[3]));
  }
  return args.split(",").some((stop) => {
    const value = Number(stop.trim().split(/\s+/)[0]);
    return Number.isFinite(value) && outside(value);
  });
}

/** Whether `at` stands in the value a skin's token file gives a reward token itself (`--c-ease-reward: linear(…)`). */
const inRewardDeclaration = (path: string, text: string, at: number): boolean => {
  if (!path.endsWith(".tokens.css")) return false;
  const statement = text.slice(0, at).split(/[{};]/).at(-1) ?? "";
  const property = statement.match(/^\s*(--[\w-]+)\s*:/)?.[1];
  return property !== undefined && new RegExp(`^${TOKEN.source}$`).test(property);
};

/** One use of the register: where, and what was written. */
export interface RewardUse {
  line: number;
  text: string;
}

/** Whether a file is one the check reads: code of any kind, not a test (whose made-up uses prove the check). */
export const countsRewards = (path: string): boolean => [...CODE_EXTENSIONS].some((extension) => path.endsWith(extension)) && !/\.test\.\w+$/.test(path) && path !== REGISTER_FILE;

const lineAt = (text: string, at: number): number => text.slice(0, at).split("\n").length;

/** A sheet with its comments blanked, line for line: a `/*` in a string (`content: "/*"`) opens none. */
const sheetWithoutComments = (code: string): string =>
  code.replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\/\*[\s\S]*?(?:\*\/|$)/g, (found, string?: string) => string ?? found.replace(/[^\n]/g, " "));

/**
 * Whether `at` in a script stands after a trailing `//` comment on its line (`done(); // feel("reward") one day`).
 * `withoutComments` blanks only a line that is a `// …`, so this finds the rest: a `//` after a space or a tab (so a
 * link in a page's text, `https://…`, opens none) that stands in code, which `withoutComments` itself says by blanking
 * an empty block comment set there and leaving it in a string, a template or a regular expression.
 */
const inTrailingComment = (path: string, code: string, text: string, at: number): boolean => {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const markup = /\.(?:[jt]sx|html)$/.test(path);
  for (const slashes of text.slice(start, at).matchAll(/(?<=[ \t])\/\//g)) {
    const opens = start + slashes.index;
    if (markup && !inCode(text, opens)) continue;
    if (withoutComments(`${code.slice(0, opens)}/**/${code.slice(opens)}`).startsWith("    ", opens)) return true;
  }
  return false;
};

/**
 * Whether `at` stands in code rather than in markup's text (JSX's `<p>a // b {feel("reward")}</p>`, a page's
 * `<p>1 // 2</p>`), where slashes are words. Code when what stands right before it (past spaces, and past an expression
 * `{…}` skipped whole) ends a statement or a call (`;`, `)`, `,`), or when the nearest mark before it is an arrow, a
 * comparison or an open `{` or `<`; text when that mark is a tag's closing `>` (a `<` right before a name, a `/` or a
 * `>`). A `(`, `)` or `;` met among the words in between says neither, so it is taken as text: the use after it is kept.
 */
const inCode = (text: string, at: number): boolean => {
  let edge = true;
  for (let back = at - 1; back >= 0; back--) {
    const char = text[back]!;
    if (/\s/.test(char)) continue;
    if (edge && ";),".includes(char)) return true;
    edge = false;
    if (char === "}") {
      let depth = 0;
      for (; back >= 0; back--) {
        if (text[back] === "}") depth++;
        else if (text[back] === "{" && --depth === 0) break;
      }
      edge = true;
      continue;
    }
    if (char === ">") {
      if (text[back - 1] === "=") return true;
      const opens = text.lastIndexOf("<", back);
      return !(opens !== -1 && /[A-Za-z/>]/.test(text[opens + 1] ?? ""));
    }
    if ("();".includes(char)) return false;
    if ("{<".includes(char)) return true;
  }
  return true;
};

/**
 * Each use of the register in a file's code, in order: a reward token named anywhere (a `var(…)`, a style set from a
 * script, a token of a skin made from it), the literal "reward" in a script, and an easing curve that overshoots
 * (`overshoots`), whatever holds it. A skin's token file setting a reward token's own value (`--c-ease-reward:
 * linear(…)`) is not a use; its comments, and any code's (a sheet's `/* … *\/`; a script's `/* … *\/`, `<!-- … -->`,
 * and `// …` on a line of its own or after code), are not either: a use is code.
 */
export function rewardUsesIn(path: string, code: string): RewardUse[] {
  const css = path.endsWith(".css");
  const text = css ? sheetWithoutComments(code) : withoutComments(code);
  const uses: { at: number; text: string }[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const declares = path.endsWith(".tokens.css") && /^\s*:/.test(text.slice(match.index + match[0].length)) && /(?:^|[{;])\s*$/.test(text.slice(0, match.index));
    if (!declares) uses.push({ at: match.index, text: match[0] });
  }
  if (!css) for (const match of text.matchAll(KIND)) uses.push({ at: match.index, text: match[0] });
  for (const match of text.matchAll(CURVE)) {
    if (overshoots(match[1], match[2]) && !inRewardDeclaration(path, text, match.index)) uses.push({ at: match.index, text: `${match[1]}(…), an overshoot` });
  }
  return uses
    .filter((use) => css || !inTrailingComment(path, code, text, use.at))
    .sort((a, b) => a.at - b.at)
    .map(({ at, text: written }) => ({ line: lineAt(text, at), text: written }));
}

/** The rule and the way in, said wherever a use is refused, with `list` the approved list the file's owner keeps. */
export const howARewardIsAdded = (list: string = REWARDS_FILE): string =>
  "The bouncy reward feel (an overshoot, a squash and stretch: anything exaggerated) is kept for actions the owner has named a reward himself (\"calm on normal navigation. bouncy on rewarding actions, which by definition should be used sparingly\"; docs/skins.md, \"Feel\"). " +
  `Keep this control's motion smooth and unexaggerated, with the everyday feel tokens (--c-dur-press, --c-dur-release, --c-press-scale, --c-dur-mark) and feel("choose"). ` +
  `A reward is added only when the owner names this action one, in his own words (on a polish step's board): then add {"file", "action", "approved", "words", "uses"} for it to ${list}, with the day he said yes, what he said, and each use of the register the action makes in that file as this check writes it (a use made twice, twice). ` +
  `A use added to an entry needs his word as a new entry does: an entry's "uses" is what he approved, not a way to approve another bounce.`;

/** The rule and the way in, by the repository's own list. */
export const HOW_A_REWARD_IS_ADDED = howARewardIsAdded();

/** Whether `text` is a day of the calendar, YYYY-MM-DD: one Date.parse would roll over (2026-02-31) is not. */
const isDay = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && new Date(text).toISOString().slice(0, 10) === text;

const filled = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";

/** An action as the list compares it: "Ticking off  today's habit" is "ticking off today's habit". */
const actionKey = (action: string): string => action.trim().replace(/\s+/g, " ").toLowerCase();

/** What is wrong with the list itself: each entry needs its five fields, a real day, and a file once per action. */
function listProblems(list: unknown, name: string): string[] {
  if (!Array.isArray(list)) return [`${name} is not a list: it holds the rewards the owner has named, [] when there are none.`];
  const problems: string[] = [];
  const first = new Map<string, number>();
  list.forEach((entry: unknown, index) => {
    const fields = entry !== null && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
    const missing: string[] = (["file", "action", "approved", "words"] as const).filter((field) => !filled(fields[field]));
    if (!Array.isArray(fields.uses) || fields.uses.length === 0 || !fields.uses.every(filled)) missing.push("uses");
    if (missing.length > 0) {
      problems.push(`${name}, entry ${index + 1}, lacks ${missing.join(", ")}: each reward names its file, the action, the day the owner said yes (YYYY-MM-DD), his words, and the uses of the register the action makes in that file, as the check writes them.`);
      return;
    }
    if (!isDay(fields.approved as string)) problems.push(`${name}, entry ${index + 1}, says it was approved on "${fields.approved}": write the day as YYYY-MM-DD.`);
    const key = JSON.stringify([fields.file, actionKey(fields.action as string)]);
    const earlier = first.get(key);
    if (earlier === undefined) first.set(key, index);
    else problems.push(`${name}, entry ${index + 1}, names the same file and action as entry ${earlier + 1} (${fields.file}, ${fields.action}): a file once per action, with every use the action makes there in that one entry.`);
  });
  return problems;
}

/** Each use the entries for a file list, with how many times and which entries' actions list it. */
function listedUses(approved: readonly ApprovedReward[]): Map<string, Map<string, { count: number; actions: string[] }>> {
  const byFile = new Map<string, Map<string, { count: number; actions: string[] }>>();
  for (const reward of approved) {
    const listed = byFile.get(reward.file) ?? new Map<string, { count: number; actions: string[] }>();
    byFile.set(reward.file, listed);
    for (const use of reward.uses) {
      const held = listed.get(use) ?? { count: 0, actions: [] };
      held.count++;
      if (!held.actions.includes(reward.action)) held.actions.push(reward.action);
      listed.set(use, held);
    }
  }
  return byFile;
}

const times = (count: number): string => (count === 1 ? "once" : count === 2 ? "twice" : `${count} times`);

/**
 * What is wrong with a file's uses against those its entries list, counted: a use made more often than listed (one
 * more bounce, or one more of an approved token) is named with its lines; one made less often asks for its entry to
 * be trimmed. A use is known by what it is, not where: an approved use moved within its file still passes.
 */
function usesProblems(path: string, uses: readonly RewardUse[], listed: ReadonlyMap<string, { count: number; actions: string[] }>, name: string): string[] {
  const found = new Map<string, number[]>();
  for (const use of uses) found.set(use.text, [...(found.get(use.text) ?? []), use.line]);
  const problems: string[] = [];
  const beyond = [...found].filter(([use, lines]) => lines.length > (listed.get(use)?.count ?? 0));
  if (beyond.length > 0) {
    const what = beyond.map(([use, lines]) => `${use} ${times(lines.length)} (line ${lines.join(", ")}) where its entries approve it ${listed.has(use) ? times(listed.get(use)!.count) : "nowhere"}`);
    problems.push(`${path} uses the reward register beyond what ${name} approves there: ${what.join("; ")}. ${howARewardIsAdded(name)}`);
  }
  for (const [use, { count, actions }] of listed) {
    const made = found.get(use)?.length ?? 0;
    if (made < count) {
      const entries = actions.map((action) => `"${action}"`).join(" or ");
      problems.push(`${path} makes ${use} ${made === 0 ? "nowhere" : times(made)} now, and ${name} lists it ${times(count)} there: take ${count - made === 1 ? "one" : count - made} out of the "uses" of its entry for ${entries}.`);
    }
  }
  return problems;
}

/**
 * What is wrong with these files' uses of the register, given the approved list; none when all is well. `name` is the
 * list as it is said: the repository's own, unless it is a module's (ownerRewardProblems).
 */
export function rewardProblems(files: ReadonlyMap<string, string>, list: unknown, name: string = REWARDS_FILE): string[] {
  const problems = listProblems(list, name);
  if (problems.length > 0) return problems;
  const approved = list as ApprovedReward[];
  const listed = listedUses(approved);
  const using = new Set<string>();
  for (const [path, code] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (!countsRewards(path)) continue;
    const uses = rewardUsesIn(path, code);
    if (uses.length === 0) continue;
    using.add(path);
    const ofFile = listed.get(path);
    if (ofFile !== undefined) {
      problems.push(...usesProblems(path, uses, ofFile, name));
      continue;
    }
    const where = uses.map((use) => `line ${use.line} (${use.text})`).join(", ");
    const toWrite = JSON.stringify(uses.map((use) => use.text));
    problems.push(`${path} uses the reward register at ${where}, and ${name} names no reward there. ${howARewardIsAdded(name)} Its uses, as an entry writes them: ${toWrite}.`);
  }
  for (const reward of approved) {
    if (!using.has(reward.file)) problems.push(`${name} names a reward in ${reward.file} (${reward.action}), which uses the reward register nowhere now: remove its entry.`);
  }
  return problems;
}

/**
 * Each code file the check reads among `paths` (from `folder`) that is still there, with its text, named with `at`
 * before its path: nothing for a checkout's own files, and "modules/<id>/" for the files of a module's folder judged
 * alone, which the check then knows as the module's files they are in a checkout.
 */
function rewardFilesIn(folder: string, paths: readonly string[], at = ""): Map<string, string> {
  const code = [...CODE_EXTENSIONS];
  const files = new Map<string, string>();
  for (const path of paths.filter((listed) => code.some((extension) => listed.endsWith(extension)))) {
    const file = join(folder, path);
    if (countsRewards(`${at}${path}`) && existsSync(file) && statSync(file).isFile()) files.set(`${at}${path}`, readFileSync(file, "utf8"));
  }
  return files;
}

/**
 * Each code file git tracks, or would (new ones it does not ignore), in the checkout at `root`,
 * with its text.
 */
export const rewardFiles = (root = REPO): Map<string, string> => rewardFilesIn(root, checkedFiles(root));

/** The approved list of the owner whose root is `folder` (the repository's, or a module's own folder); none for one that keeps no list. */
export const readRewards = (folder = REPO): unknown => (existsSync(join(folder, REWARDS_FILE)) ? JSON.parse(readFileSync(join(folder, REWARDS_FILE), "utf8")) : []);

/**
 * The problems of one owner's files: the uses of the reward register in `paths`, from its root `folder` (the
 * repository's for the core, a module's own folder), against the approved list there, whose entries name its files
 * from that root (none: it uses the register nowhere). `at` names that root from the checkout's ("modules/<id>/" for a
 * module's; nothing for the core's): each file, and the list, is said with it.
 */
function ownerRewardProblems(folder: string, paths: readonly string[], at = ""): string[] {
  const list = readRewards(folder);
  const named = Array.isArray(list) ? list.map((entry: unknown) => (entry !== null && typeof entry === "object" && typeof (entry as { file?: unknown }).file === "string" ? { ...entry, file: `${at}${(entry as { file: string }).file}` } : entry)) : list;
  return rewardProblems(rewardFilesIn(folder, paths, at), named, `${at}${REWARDS_FILE}`);
}

/**
 * The problems of one module's folder judged alone (tools/module/check.ts): the uses of the reward register in its
 * files `paths`, from `folder`, read as the files of modules/<id>/ that they are in a checkout, against its own
 * feel-rewards.json, whose entries name its files from its folder (none: it uses the register nowhere). Each is said
 * by the file's own path.
 */
export function moduleRewardProblems(id: string, folder: string, paths: readonly string[]): string[] {
  const at = `${MODULES_DIR}/${id}/`;
  return ownerRewardProblems(folder, paths, at).map((problem) => problem.replaceAll(at, ""));
}

/**
 * The problems in the checkout at `root`: its uses of the reward register, the core's against the root's approved list
 * and each first-party module's against its own (coreAlone.ts's byOwner), so the root's list approves no use in a
 * module's file.
 */
export function repositoryRewardProblems(root = REPO): string[] {
  return byOwner(checkedFiles(root), root).flatMap(({ at, paths }) => ownerRewardProblems(join(root, at), paths, at));
}
