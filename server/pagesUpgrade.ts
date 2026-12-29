// The upgrades of what is on by default (src/pages.ts), once per archive: an upgrade must switch nothing off that an
// archive had on. The archive's own settings.json, when it says nothing of `pages`, is given the `pages` that keeps what
// it had (a file LIFE_ARCHIVE_SETTINGS names is never written: the mark that says the upgrade was had is the archive's,
// so the upgrade goes into the archive's own file whichever file a process reads):
//   - "all" for an archive made before the ready marks, which had every page on;
//   - "ready" for one made after them but before nothing was on by default, which had every ready page on.
// A fresh install keeps the default, "added": the base alone. settings.ts runs this before it first reads the settings.
// A module whose mark went down from ready to unfinished (MARKED_DOWN) was on in an archive on every ready page, and
// would be off at its next start: such an archive, made before the mark went down, has it switched on by name, once.
//
// What tells them apart is the core's database (coreDb.ts): the code that knows each change marks it (READY_MARKS_KEY,
// then BASE_ALONE_KEY, in its meta) the first time it opens it. An archive is older when its core.sqlite lacks a mark.
// One from the layout before the core had a database of its own (archive.sqlite alone) is refused as it opens
// (archive/index.ts's unmovedArchive), and has nothing upgraded here.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PageChoice } from "../src/pages.ts";
import { BASE_ALONE_KEY, CORE_FILE, MARKED_DOWN_KEY, READY_MARKS_KEY } from "./archive/coreDb.ts";
import { atomicWriteSync, isMissingFile } from "./files.ts";

/**
 * The modules whose mark went down from ready to unfinished (MARKED_DOWN_KEY's: AI usage and Folder history, for the
 * first release, the core, Friend Map and Rituals): an archive on every ready page that names none of them had them on.
 */
export const MARKED_DOWN: readonly string[] = ["ai-usage", "folder-history"];

/** Whether the core's database at `folder` has key `key` in its meta; null when it has no core.sqlite. */
function coreMarked(folder: string, key: string): boolean | null {
  const core = join(folder, CORE_FILE);
  if (!existsSync(core)) return null;
  const db = new DatabaseSync(core, { readOnly: true, timeout: 10_000 });
  try {
    const hasMeta = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'meta'").get() !== undefined;
    return hasMeta && db.prepare("SELECT 1 FROM meta WHERE key = ?").get(key) !== undefined;
  } finally {
    db.close();
  }
}

/** The `pages` that keeps on what the archive kept at `folder` had on, when it was made before a change to them; null for a fresh one, or one made since. */
export function pagesItHad(folder: string): Exclude<PageChoice, "added"> | null {
  const ready = coreMarked(folder, READY_MARKS_KEY);
  if (ready === null) return null;
  return !ready ? "all" : !coreMarked(folder, BASE_ALONE_KEY) ? "ready" : null;
}

/**
 * Gives `file` (the settings.json of the archive kept at `folder`) what keeps on what the archive had on, once: the
 * `pages` it had (pagesItHad) when it says nothing of `pages` and the archive was made before a change to them; and,
 * on every ready page, each of MARKED_DOWN it does not switch by name, switched on, when the archive was made before
 * their marks went down (`markedDown`, MARKED_DOWN unless a test gives its own made-up ones). True when it wrote. A file that is not a JSON object, or whose `modules` is not one, is left
 * for loadSettings to refuse.
 */
export function upgradePages(folder: string, file: string, markedDown: readonly string[] = MARKED_DOWN): boolean {
  let text = "{}"; // none yet: an older archive gets one with this key alone
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if (!isMissingFile(error)) return false;
  }
  let written: unknown;
  try {
    written = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof written !== "object" || written === null || Array.isArray(written)) return false;
  let next = written as Record<string, unknown>;
  const said: string[] = [];
  if (!("pages" in next)) {
    const pages = pagesItHad(folder);
    if (pages !== null) {
      next = { ...next, pages };
      const had = pages === "all" ? "was made before ready pages and had every page on" : "was made before nothing was on by default and had every ready page on";
      said.push(`"pages": "${pages}" written, as this archive ${had}; remove it to keep the base alone and the modules switched on by name (docs/settings.md)`);
    }
  }
  const modules = next.modules ?? {};
  if (next.pages === "ready" && coreMarked(folder, MARKED_DOWN_KEY) === false && typeof modules === "object" && modules !== null && !Array.isArray(modules)) {
    const on = markedDown.filter((id) => !(id in modules));
    if (on.length > 0) {
      next = { ...next, modules: { ...modules, ...Object.fromEntries(on.map((id) => [id, true])) } };
      said.push(`${on.map((id) => `"${id}": true`).join(" and ")} written under "modules", as this archive had ${on.length === 1 ? "it" : "them"} on before ${on.length === 1 ? "its mark" : "their marks"} went down to unfinished; switch ${on.length === 1 ? "it" : "them"} off by name to have ${on.length === 1 ? "it" : "them"} off (docs/modules.md's "Marks")`);
    }
  }
  if (said.length === 0) return false;
  atomicWriteSync(file, `${JSON.stringify(next, null, 2)}\n`);
  for (const line of said) console.error(`${file}: ${line}`);
  return true;
}
