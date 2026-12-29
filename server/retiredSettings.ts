// Keys settings.json once had and has no more (docs/settings.md's "Keys it no longer takes"): each is refused wherever
// it is written, in the archive's own settings.json and in a file LIFE_ARCHIVE_SETTINGS names alike, saying where its
// setting goes, so a key from before stops the process with its answer rather than being read in silence or left as a
// default. Nothing moves them: an archive's settings.json is written once by hand, as the refusal says.
//
// Three sections that were the core's are modules' own (18 November 2026), a key of the module's section under the same
// name and in the same shape: `"vault": {...}` is `"journal": {"vault": {...}}`, and so `llmSessions` (AI usage's) and
// `maps` (exercise's). And one was a module's and is the core's (2 December 2026): the export browser's,
// `exportBrowser`, never `"friend-map": {"exports": {"browser": {...}}}`, as more modules than friend map drive it.

/** Each section that is a module's own now, by its old top-level key: the module whose section holds it under that key. */
const NOW_MODULES: Readonly<Record<string, string>> = { vault: "journal", llmSessions: "ai-usage", maps: "exercise" };

/** Each of the core's sections once written inside a module's, by its key: where it was, from that module's id. */
const FROM_MODULES: Readonly<Record<string, readonly [string, ...string[]]>> = {
  exportBrowser: ["friend-map", "exports", "browser"],
};

/**
 * The modules the core's old sections went into, for good or for a while: a section of theirs that a checkout without
 * the module finds is left to the checkouts that have it (settings.ts), as every archive made before has one.
 */
export const HELD_CORE_SECTIONS: ReadonlySet<string> = new Set([...Object.values(NOW_MODULES), ...Object.values(FROM_MODULES).map(([id]) => id)]);

/** Whether `key` is a top-level key settings.json no longer takes: no module may have it as its id. */
export const isRetiredKey = (key: string): boolean => Object.hasOwn(NOW_MODULES, key);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The first key `written` (settings.json as parsed) has that it no longer takes, saying where its setting goes; null when none. */
export function retiredKeyProblem(written: Record<string, unknown>): string | null {
  for (const [key, id] of Object.entries(NOW_MODULES)) {
    if (Object.hasOwn(written, key)) return `"${key}" is the ${id} module's setting now: write "${id}": {"${key}": ${JSON.stringify(written[key])}} instead (docs/settings.md)`;
  }
  for (const [key, path] of Object.entries(FROM_MODULES)) {
    let section: unknown = written;
    for (const step of path.slice(0, -1)) section = isObject(section) ? section[step] : undefined;
    const last = path.at(-1)!;
    if (!isObject(section) || !Object.hasOwn(section, last)) continue;
    const where = `${path.slice(0, -1).map((step) => `"${step}": {`).join("")}"${last}"${"}".repeat(path.length - 1)}`;
    return `${where} is the core's setting: write "${key}": ${JSON.stringify(section[last])} at the top level instead (docs/settings.md)`;
  }
  return null;
}
