// Which pages a life archive offers (docs/modules.md's "Marks"). There is nothing on by default: a new archive is the
// base alone, the core's Events page and the base's own module (the Logbook), and every other module is off until its
// owner adds it, which is switching it on (`npm run modules -- on <id>`, its switch under `modules` in settings.json). Every module
// this repository ships carries a mark, its package.json's `lifeArchive.mark` (server/modules/installed.ts reads it):
//
//   base        part of the base: on in every archive (the Logbook)
//   ready       ready for anyone, and off until added; MODULES.md, the registry agents read, offers it
//   unfinished  off, and offered only as unfinished, until its owner switches it on by name
//
// settings.json's `pages` says what a module not switched by name follows: "added", the base alone (the default);
// "ready", the base and every ready module (an archive made before nothing was on by
// default); or "all", every module, the unfinished too. The core's one page, Events, the home, is always on and has no
// mark. A private module, one its owner put under modules/ and this repository does not ship, carries no mark and is on,
// as it always was: putting it there was adding it.
//
// The server decides what is on (the modules it loads, by pageOn) and tells the page; the public demo's is recorded
// from a server run the same way, with `"pages": "all"` (tools/demo/record.ts).

/** A module's mark (its package.json's `lifeArchive.mark`). */
export const MARKS = ["base", "ready", "unfinished"] as const;
export type Mark = (typeof MARKS)[number];

/** settings.json's `pages`: what a module not switched on or off by name follows. */
export const PAGE_CHOICES = ["added", "ready", "all"] as const;
export type PageChoice = (typeof PAGE_CHOICES)[number];

/**
 * Whether a module is on: its switch when settings.json names it; else on when it is the base's or a private module's
 * (no mark), when every module is asked for, or when it is ready and every ready one is.
 */
export const pageOn = (mark: Mark | null, switched: boolean | undefined, pages: PageChoice): boolean =>
  switched ?? (mark === null || mark === "base" || pages === "all" || (pages === "ready" && mark === "ready"));
