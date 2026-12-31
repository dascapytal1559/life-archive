import { existsSync, globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkedFiles } from "../../tools/checks/coreAlone.ts";
import { firstPartyModules, MODULES_DIR } from "../modules/installed.ts";
import { CROWD_FIRST, CROWD_LAST, FIRST_NAMES, GROUP_TITLES, HANDLES, isMadeUpName, LAST_NAMES, madeUpName, NICKNAMES, PLACES, PUBLIC_FIGURES, SINGLE_NAMES, STAND_INS, WHOLE_NAMES } from "./madeUpNames.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

// What the core's tests, and those of the modules together (shipped/), write that reads like a name but is not a name
// at all. They let a word by wherever it is written. A word only one module's own files write is that module's to
// keep, in its own folder (OWN_WORDS_FILE), and lets it by in that module's files alone.
const NOT_NAMES = [
  "Apple Health", "Application Support", "Claude Code", "Default Title", "Delete Morning", "Deleted Morning", "Friend Map", "From Messenger", "Gift Cards", "Gold Coast", "Life Archive", "New York",
  "Polar Flow", "Pond Demo", "Sample Person", "Since Aug", "Take Bea", "Take Bruno", "Take Cleo", "The Sample", "West End",
  // Chrome's own files and profiles.
  "Guest Profile", "Local State",
  // The console's words to the reader (a filter's button: its name, then what is chosen).
  "App All",
];

// Single words in a person's place (a sender, an alias, a member, or beside a made-up name in a list) that are no one's name.
const NOT_SINGLE_NAMES = ["Anyone", "Me"];

// What the tests write in a handle's shape that is no one's handle: a package scope, a plain word.
const NOT_HANDLES = ["@pond", "@types", "@typescript", "@ui"];

/**
 * A first-party module's own words, in its folder: what its tests, fixtures and testing data write that reads like a
 * name and is not one (an activity's name, a typeface, a column of an export), as `names` (two words), `singleNames`
 * (one word in a person's place) and `handles`, each a list and each left out when it has none. They let a word by in
 * that module's files alone.
 */
const OWN_WORDS_FILE = "not-names.json";
interface OwnWords {
  readonly names: readonly string[];
  readonly singleNames: readonly string[];
  readonly handles: readonly string[];
}
const NO_WORDS: OwnWords = { names: [], singleNames: [], handles: [] };
const ownWords: ReadonlyMap<string, OwnWords> = new Map(
  firstPartyModules(ROOT).flatMap((id) => {
    const file = `${ROOT}${MODULES_DIR}/${id}/${OWN_WORDS_FILE}`;
    return existsSync(file) ? [[id, { ...NO_WORDS, ...(JSON.parse(readFileSync(file, "utf8")) as Partial<OwnWords>) }] as const] : [];
  }),
);

/** The own words of the first-party module that `file` (from the root) is a file of; none for any other file. */
const ownWordsOf = (file: string): OwnWords => ownWords.get(new RegExp(`^${MODULES_DIR}/([^/]+)/`).exec(file)?.[1] ?? "") ?? NO_WORDS;

const PERSON_KEY = /\b(?:sender|senderName|sender_name|author|alias|aliases|person|personName|displayName|display_name|contact|nickname|firstName|first_name|member|members|participant|participants|friend)\b["']?\s*[:=]\s*\[?\s*["'`](\p{Lu}\p{Ll}+)["'`]/gu;
const HANDLE = /\b(?:username|user_name|handle|screen_name|screenName|userName)\b["']?\s*[:=]\s*["'`](@?[\p{L}\d._-]+)["'`]|["'`](@[A-Za-z][\w.]+)["'`]/gu;

const folded = (text: string) => text.toLocaleLowerCase("en").replace(/^@/, "");
const declared = new Set([...HANDLES, ...PLACES, ...GROUP_TITLES].map(folded));
const nameWords = new Set([...FIRST_NAMES, ...SINGLE_NAMES, ...NICKNAMES, ...LAST_NAMES, ...WHOLE_NAMES.flatMap((name) => name.split(/\s+/))].map(folded));

/** The tests, fixtures and testing data, the modules' too. */
function listedFiles(): string[] {
  return globSync(["**/*.test.ts", "**/*.test.tsx", "server/fixtures/*.ts", "server/*/fixtures/*.ts", "modules/*/fixtures/*.ts", "templates/*/fixtures/*.ts", "modules/*/fixtures/data/**/*.json", "modules/*/page/**/*.{ts,tsx}", "testing-data/*.json"], {
    cwd: ROOT,
    // Never into data/, which is private, nor into what is installed or built.
    exclude: (path) => /^(?:data|dist[^/]*)(?:\/|$)|(?:^|\/)node_modules(?:\/|$)/.test(path),
  });
}

/**
 * Those of them the repository's checks read (tools/checks/coreAlone.ts's checkedFiles): what git tracks or would.
 * A private module's own tests, which git ignores, are never published, and are not this list's to hold.
 */
function publishableFiles(): string[] {
  const checked = new Set(checkedFiles(ROOT));
  return listedFiles().filter((file) => checked.has(file));
}

const eachLine = (files: string[], read: (line: string, where: string, file: string) => void) => {
  for (const file of files) readFileSync(ROOT + file, "utf8").split("\n").forEach((line, i) => read(line, `${file}:${i + 1}`, file));
};

/** Each quoted string in the tests, fixtures and testing data that starts with two capitalised words, with where it is and the file it is in. */
function quotedPairs(): Array<{ pair: string; where: string; file: string }> {
  const pairs: Array<{ pair: string; where: string; file: string }> = [];
  eachLine(listedFiles(), (line, where, file) => {
    for (const m of line.matchAll(/["'`]([A-Z][a-z]+ [A-Z][a-z]+)\b/g)) pairs.push({ pair: m[1]!, where, file });
  });
  return pairs;
}

/** The single capitalised words a line of `line` puts in a person's place: under a person's key, or in a list beside a made-up name. */
function singleNamesIn(line: string): string[] {
  const words = [...line.matchAll(PERSON_KEY)].map((m) => m[1]!);
  for (const list of line.matchAll(/\[([^[\]]*)\]/g)) {
    const items = [...list[1]!.matchAll(/["'`]([^"'`]+)["'`]/g)].map((m) => m[1]!);
    if (items.some((item) => item.includes(" ") && isMadeUpName(item))) words.push(...items.filter((item) => /^\p{Lu}\p{Ll}+$/u.test(item)));
  }
  return words;
}

/** Whether a word in a person's place is declared: a made-up name's word, a group's title or a known non-name, the own words of the module `own` among those. */
const knownSingle = (word: string, own: OwnWords = NO_WORDS) =>
  nameWords.has(folded(word)) || declared.has(folded(word)) || NOT_SINGLE_NAMES.includes(word) || own.singleNames.includes(word) || PUBLIC_FIGURES.some((name) => name.split(" ").includes(word));

/** Whether a handle is on the list (the own words of the module `own` among it), or made wholly of the made-up names' words (ada_sample, @cleo.example). */
function knownHandle(handle: string, own: OwnWords = NO_WORDS): boolean {
  if (NOT_HANDLES.includes(handle) || own.handles.includes(handle) || declared.has(folded(handle))) return true;
  const words = handle.toLocaleLowerCase("en").match(/\p{L}+/gu) ?? [];
  return words.every((word) => nameWords.has(word));
}

describe("made-up names", () => {
  it("name everyone the tests, fixtures and testing data name, or the pair is a public figure or not a name", () => {
    const known = (pair: string, file: string) =>
      isMadeUpName(pair) || WHOLE_NAMES.some((name) => name.startsWith(`${pair} `)) || declared.has(folded(pair)) || [...PUBLIC_FIGURES, ...STAND_INS, ...NOT_NAMES, ...ownWordsOf(file).names].includes(pair);
    const unknown = quotedPairs().filter(({ pair, file }) => !known(pair, file)).map(({ pair, where }) => `${where} ${pair}`);
    // A new made-up name, place or group title goes in madeUpNames.ts first; an ordinary phrase, a public figure or a dictionary stand-in goes in this file's lists, or, when only one module's files write it, in that module's own not-names.json.
    expect(unknown).toEqual([]);
  });

  it("let a module's own words by in that module's files alone", () => {
    const [id, words] = [...ownWords].find(([, own]) => own.names.length > 0) ?? [];
    // With no first-party module here (the core alone), there is none to hold.
    if (id === undefined || words === undefined) return;
    expect(ownWordsOf(`${MODULES_DIR}/${id}/server/any.test.ts`).names).toEqual(words.names);
    expect(ownWordsOf("server/any.test.ts")).toBe(NO_WORDS);
    expect(ownWordsOf(`shipped/${MODULES_DIR}/${id}/any.test.ts`)).toBe(NO_WORDS);
    // Each is a list of words: a file that says anything else would let nothing by, or everything.
    for (const [module, own] of ownWords) for (const list of [own.names, own.singleNames, own.handles]) expect(Array.isArray(list) && list.every((word) => typeof word === "string"), `${MODULES_DIR}/${module}/${OWN_WORDS_FILE}`).toBe(true);
  });

  it("hold a single name in a person's place to the list, as they do a pair", () => {
    const unknown: string[] = [];
    eachLine(publishableFiles(), (line, where, file) => {
      for (const word of singleNamesIn(line)) if (!knownSingle(word, ownWordsOf(file))) unknown.push(`${where} ${word}`);
    });
    // A new made-up one-word name goes in SINGLE_NAMES (or NICKNAMES) in madeUpNames.ts first; a word that is no one's name goes in NOT_SINGLE_NAMES here, or in the one module's own not-names.json whose files write it.
    expect(unknown).toEqual([]);
  });

  it("would have caught a one-word name off the list, in a person's place or beside a made-up name", () => {
    const off = (line: string) => singleNamesIn(line).filter((word) => !knownSingle(word));
    const name = ["Zeb", "edee"].join(""); // in pieces, or this file would fail its own guard
    expect(off(`{ id: 1, sender: "${name}" }`)).toEqual([name]);
    expect(off(`aliases: ["${name}"]`)).toEqual([name]);
    expect(off(`expect(options()).toEqual(["Ada Sample", "${name}"]);`)).toEqual([name]);
    expect(off('expect(options()).toEqual(["Ada Sample", "Adele"]);')).toEqual([]);
    expect(off('{ label: "Save" }')).toEqual([]); // not a person's place
  });

  it("hold every handle the tests and fixtures write to the list, or to the made-up names' words", () => {
    const unknown: string[] = [];
    eachLine(publishableFiles(), (line, where, file) => {
      for (const m of line.matchAll(HANDLE)) if (!knownHandle(m[1] ?? m[2]!, ownWordsOf(file))) unknown.push(`${where} ${m[1] ?? m[2]}`);
    });
    // A new made-up handle goes in HANDLES in madeUpNames.ts first; what is no one's handle goes in NOT_HANDLES here, or in the one module's own not-names.json whose files write it.
    expect(unknown).toEqual([]);
    expect(knownHandle(["@", "zebedee.real"].join(""))).toBe(false);
    expect(knownHandle("ada_sample")).toBe(true);
  });

  it("keep the crowd's pools first, never the dictionary's stand-in, and none twice", () => {
    expect(FIRST_NAMES.slice(0, CROWD_FIRST.length)).toEqual(CROWD_FIRST);
    expect(LAST_NAMES.slice(0, CROWD_LAST.length)).toEqual(CROWD_LAST);
    for (const name of [...PUBLIC_FIGURES, ...STAND_INS]) expect(isMadeUpName(name)).toBe(false);
    for (const list of [FIRST_NAMES, LAST_NAMES, WHOLE_NAMES, SINGLE_NAMES, NICKNAMES, HANDLES, PLACES, GROUP_TITLES]) expect(new Set(list).size).toBe(list.length);
  });

  it("declare a handle without its @, and leave the public figures and stand-ins off the mock lists", () => {
    expect(HANDLES.filter((handle) => handle.startsWith("@"))).toEqual([]);
    const mock = new Set([...SINGLE_NAMES, ...NICKNAMES, ...HANDLES, ...PLACES, ...GROUP_TITLES].map(folded));
    expect([...PUBLIC_FIGURES, ...STAND_INS].filter((name) => mock.has(folded(name)))).toEqual([]);
  });

  it("give as many different names as the pools make", () => {
    const count = FIRST_NAMES.length * LAST_NAMES.length;
    const names = Array.from({ length: count }, (_, n) => madeUpName(n));
    expect(new Set(names).size).toBe(count);
    expect(names.every(isMadeUpName)).toBe(true);
    expect(madeUpName(0)).toBe("Ada Sample");
    expect(madeUpName(count)).toBe("Ada Sample");
  });
});
