// A new module from the template, as `npm run modules -- new <id> [--name "<what a person calls it>"]` makes one
// (docs/modules.md's "The module manager"): the template (templates/module/, a small whole module kept as living code,
// which compiles and runs its test where it lies) copied into modules/<id>/ of the checkout, with the template's id
// replaced in every file's name and text, in each form it takes there (formsOf), so every name of the new module that
// another could meet holds its own id. Nothing else is written: no switch, nothing in the archive's folder; a private module is on at the next start by being there. Its manifest says the range of this
// life archive's SDK from the one it is written against on (`>=<SDK_VERSION>`), and its .node-version is this checkout's: the Node it is written
// on. It carries what a module's folder holds for itself (docs/modules.md's "What a module carries"): its compiler and
// test settings and its .gitignore, from the template; no licence, which is its maker's to choose.
//
// It refuses, before writing anything: a word that is no module's id, a key of the archive's own settings, one of the
// manager's own words, an id a module in the checkout or beside it has, and one
// whose data is in the archive's folder already, which the new module would open as its own. The copy is made in a
// dot-folder beside its place (no module, so nothing reads it) and moved there whole.

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { REPO } from "../dataHome.ts";
import { isModuleId, modulesFolder } from "../modules/installed.ts";
import { besideTaken } from "./beside.ts";
import { moduleFolder } from "../modules/store.ts";
import { isCoreSettingsKey } from "../settings.ts";
import { isManagerVerb } from "./verbs.ts";

/** The template, from the repository's root: at the depth of modules/<id>/, so its imports of the SDK are a new module's. */
export const TEMPLATE_DIR = "templates/module";

/** The file that names the Node a checkout runs on, at its root, and a module's own at its folder's root: a new module's is the checkout's. */
export const NODE_VERSION_FILE = ".node-version";

/** The one dot-file the template holds, and a copy takes: what git leaves out of a module's folder. */
const GITIGNORE = ".gitignore";

/** The template's id, which every name of it that another module could meet holds; and its name as a person says it. */
export const TEMPLATE_ID = "sample";
export const TEMPLATE_NAME = "Sample";

/** The forms a module's id takes in its files: `kebab` the id itself, then as words of an identifier, a constant, a row's kind, and a name. */
export interface IdForms {
  readonly kebab: string;
  readonly camel: string;
  readonly pascal: string;
  readonly constant: string;
  readonly snake: string;
  readonly name: string;
}

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** The forms of the id `id` (bird-log: birdLog, BirdLog, BIRD_LOG, bird_log, and as a name "Bird log", or `name` when given). */
export function formsOf(id: string, name?: string): IdForms {
  const words = id.split("-");
  return {
    kebab: id,
    camel: words[0]! + words.slice(1).map(capital).join(""),
    pascal: words.map(capital).join(""),
    constant: words.join("_").toUpperCase(),
    snake: words.join("_"),
    name: name ?? capital(words.join(" ")),
  };
}

const IDENTIFIER = /[A-Za-z0-9_$]/;
const WORD = /[A-Za-z0-9]/;

/**
 * The form the template's id takes at `at` in `text` (where the case-blind match `found` is), by its case and what
 * stands on either side; or what is wrong there, for a match that is part of a longer word or of no form. In lower
 * case and standing alone it is the id itself (a string, a path, a file's name), never an identifier: an identifier
 * holds it as words (sampleModule), which newCommand.test.ts's typecheck of a copy under a two-word id holds.
 */
function formAt(text: string, at: number, found: string): keyof IdForms | { problem: string } {
  const before = text.charAt(at - 1);
  const after = text.charAt(at + found.length);
  const inWord = { problem: `"${found}" in the middle of a word` };
  if (found === TEMPLATE_ID.toUpperCase()) return WORD.test(before) || WORD.test(after) ? inWord : "constant";
  if (found === TEMPLATE_NAME) {
    if (/[a-z0-9]/.test(after)) return inWord;
    // Inside an identifier (writeMadeUpSample), or first in one (SampleView): its words; standing alone, its name.
    return IDENTIFIER.test(before) || /[A-Z]/.test(after) ? "pascal" : "name";
  }
  if (found === TEMPLATE_ID) {
    if (WORD.test(before) || /[a-z0-9]/.test(after)) return inWord;
    return /[A-Z]/.test(after) ? "camel" : after === "_" ? "snake" : "kebab";
  }
  return { problem: `"${found}", in no form of the id` };
}

const ID_ANYWHERE = new RegExp(TEMPLATE_ID, "gi");

/** Each place in `text` where the template's id stands in no form a copy can replace, with its line: none for a template a copy is whole of. */
export function templateProblems(text: string): string[] {
  return [...text.matchAll(ID_ANYWHERE)].flatMap((match) => {
    const form = formAt(text, match.index, match[0]);
    return typeof form === "string" ? [] : [`line ${text.slice(0, match.index).split("\n").length}: ${form.problem}`];
  });
}

/** `text` with the template's id in each of its forms replaced by `forms`' same form. Throws for a place in no form (templateProblems). */
export function renamed(text: string, forms: IdForms): string {
  return text.replace(ID_ANYWHERE, (found, at: number) => {
    const form = formAt(text, at, found);
    if (typeof form !== "string") throw new Error(`the template holds ${form.problem}, which a copy cannot replace`);
    return forms[form];
  });
}

/**
 * The files of the template, or of a module made from it, under `dir`, each by its path from there: every file but
 * installed packages and dot-files, the two a module carries at its root excepted (its .gitignore and its .node-version).
 */
export function templateFiles(dir: string, under = ""): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true })
    .filter((entry) => (!entry.name.startsWith(".") || (under === "" && (entry.name === GITIGNORE || entry.name === NODE_VERSION_FILE))) && entry.name !== "node_modules")
    .flatMap((entry) => (entry.isDirectory() ? templateFiles(dir, join(under, entry.name)) : [join(under, entry.name)]))
    .sort();
}

/** What each file is for, by its path, as the README's list under "Its files" says it (`- \`path\`: what`). */
export function filesDescribed(readme: string): Map<string, string> {
  const list = readme.split(/^## /m).find((section) => section.startsWith("Its files")) ?? "";
  return new Map([...list.matchAll(/^- `([^`]+)`: (.+)$/gm)].map((match) => [match[1]!, match[2]!]));
}

/** A file's purpose in a few words: its description to the first colon or semicolon. */
const purpose = (description: string): string => description.split(/[:;] /)[0]!.replace(/\.$/, "");

/** What a name may hold: it goes into strings of code, JSON and a page as it is. */
const NAME = /^[^"'`$\\{}<>\p{Cc}]{1,60}$/u;

export interface NewOptions {
  /** The archive's folder: its modules' data is looked for, never written. */
  readonly archiveFolder: string;
  /** What a person calls it: its id as words, unless given. */
  readonly name?: string;
  /** The checkout: this one, unless given. */
  readonly root?: string;
}

export type NewResult = { readonly ok: true; readonly folder: string; readonly lines: readonly string[] } | { readonly ok: false; readonly lines: readonly [string] };

/** Why a module `id` named `name` cannot be made in the checkout at `root` beside the archive in `archiveFolder`, in a sentence, or null. */
export function newProblem(id: string, { archiveFolder, name, root = REPO }: NewOptions): string | null {
  if (!isModuleId(id)) return `"${id}" is no module's id: lower-case words of letters and digits joined by dashes, a letter first (bird-log, say).`;
  if (isCoreSettingsKey(id)) return `"${id}" is a key of the archive's own settings, so a module of that id could keep no settings of its own: name another id.`;
  if (isManagerVerb(id)) return `"${id}" is one of the module manager's own words, so npm run module -- ${id} would read as the manager's: name another id.`;
  if (name !== undefined && !NAME.test(name.trim())) return `The name "${name}" will not do: up to 60 characters, none of them quotes, backslashes, braces, angle brackets, a dollar sign or a line's end.`;
  const beside = besideTaken(id, root, "name another id");
  if (beside) return beside;
  const folder = join(modulesFolder(root), id);
  if (existsSync(folder)) return `A module ${id} is in this checkout already (${folder}): name another id.`;
  const data = moduleFolder(archiveFolder, id);
  if (existsSync(data)) return `The archive's folder holds data of a module ${id} already (${data}), which a new module of that id would open as its own: name another id, or take that folder away first if nothing in it is wanted.`;
  return null;
}

/** The checkout's path `path` as a person in its root would type it, or as it is when outside it. */
const fromRoot = (root: string, path: string): string => (relative(root, path).startsWith("..") ? path : relative(root, path));

/**
 * Makes the module `id` from the template in the checkout at `root` (this one unless given): its files, renamed,
 * in modulesFolder's <id>/, and nothing else. Answers what it made and what to do next, or why it made nothing.
 */
export function newModule(id: string, options: NewOptions): NewResult {
  const root = options.root ?? REPO;
  const problem = newProblem(id, options);
  if (problem !== null) return { ok: false, lines: [problem] };
  const forms = formsOf(id, options.name?.trim());
  const template = join(root, TEMPLATE_DIR);
  if (!existsSync(template) || !statSync(template).isDirectory()) return { ok: false, lines: [`There is no template in this checkout (${template}): nothing was made.`] };

  // Every file made in memory first, so a template a copy cannot be whole of writes nothing.
  let files: Array<{ path: string; text: string }>;
  try {
    files = templateFiles(template).map((path) => ({ path: renamed(path, forms), text: renamed(readFileSync(join(template, path), "utf8"), forms) }));
  } catch (error) {
    return { ok: false, lines: [`${(error as Error).message} (${template}): nothing was made.`] };
  }
  // Its range is the SDK it is written against, this one: true of whatever it takes of it, as it grows.
  files = files.map((file) => (file.path === "package.json" ? { ...file, text: withRange(file.text) } : file));
  // Its Node is this checkout's, as the checkout's own file says it: the template keeps no second copy to fall behind.
  const pinned = join(root, NODE_VERSION_FILE);
  if (existsSync(pinned)) files = [...files.filter((file) => file.path !== NODE_VERSION_FILE), { path: NODE_VERSION_FILE, text: readFileSync(pinned, "utf8") }];

  const modules = modulesFolder(root);
  const folder = join(modules, id);
  const making = join(modules, `.new-${id}-${process.pid}`);
  try {
    rmSync(making, { recursive: true, force: true });
    for (const { path, text } of files) {
      mkdirSync(dirname(join(making, path)), { recursive: true });
      writeFileSync(join(making, path), text);
    }
    renameSync(making, folder);
  } catch (error) {
    rmSync(making, { recursive: true, force: true });
    return { ok: false, lines: [`${folder} could not be made: ${(error as Error).message}. Nothing was left of it.`] };
  }

  // Its files in the order its README lists them, each with what it is for; any the README leaves out after them.
  const described = filesDescribed(files.find((file) => file.path === "README.md")?.text ?? "");
  const paths = [...[...described.keys()].filter((path) => files.some((file) => file.path === path)), ...files.map((file) => file.path).filter((path) => !described.has(path))];
  const width = Math.max(...paths.map((path) => path.length));
  const at = fromRoot(root, folder);
  const testing = `/tmp/life-archive-${id}`;
  const steps = [`npm run modules -- check ${id}`, `npx vitest run ${at}`];
  const stepWidth = Math.max(...steps.map((step) => step.length));
  return {
    ok: true,
    folder,
    lines: [
      `Made ${forms.name} (${id}) in ${at}/, from the template in ${TEMPLATE_DIR}/:`,
      "",
      ...paths.map((path) => `  ${path.padEnd(width)}  ${described.has(path) ? purpose(described.get(path)!) : ""}`.trimEnd()),
      "",
      `It is a private module: git ignores ${at}/, so none of it is committed. It is on at the archive's server's next start, as every private module is. Nothing was written in the archive's folder: no switch.`,
      "",
      "Next:",
      `  ${steps[0]!.padEnd(stepWidth)}  it says it runs here, and it compiles`,
      `  ${steps[1]!.padEnd(stepWidth)}  its test`,
      `  npm run testing-data -- ${testing}`,
      `  LIFE_ARCHIVE_DATA=${testing} LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start`,
      `      made-up data, and a server of your own on it at a spare port (docs/running.md's "Running"): its tab is at`,
      `      http://127.0.0.1:4651/life-archive/events/${id}, its chip and cards on the Events calendar, its table in Tables`,
      `Then make it yours: its README.md says what to change first, and docs/writing-a-module.md how a module is written.`,
    ],
  };
}

/** A manifest's text with its range of the SDK made this life archive's: from its version on (>=<its version>), a module naming no major. */
function withRange(text: string): string {
  const manifest = JSON.parse(text) as { lifeArchive: Record<string, unknown> };
  manifest.lifeArchive.sdk = `>=${SDK_VERSION}`;
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
