// What the browser's tab says on every page of the life archive: "Life Archive", whatever page, tab or item is open (the
// captain's word of 9 December 2026, "Let's keep it always Life Archive.": a title that put the open page's names first,
// "Daily · Habits · Life archive", left a narrow tab without the archive's name).
//
// One place says it: the console's Vite writes it into every html it serves (archiveTitle, in vite.config.ts), the
// console's own and each module's page's (modulePages.ts: its html goes through the same Vite), and the demo's build
// into the console's html (tools/demo/vite.ts); no html of the archive's writes a title of its own, and no page writes
// document.title as it runs (tools/checks/titleWrites.test.ts holds every code file of the checkout to that). The sign-in
// pages a connector serves itself (Google Calendar's, Polar's) say it too, through the SDK (ARCHIVE_TITLE). A module's
// page built as a site of its own keeps the title its demo html gives it (friend map's, "Friend Map", its own product):
// the demo's build writes none into a page's html, and inside the archive's demo it is framed, under the console's.

import type { Plugin } from "vite";

/** The tab's title on every page of the archive. */
export const ARCHIVE_TITLE = "Life Archive";

const TITLE = /<title\b[^>]*>[\s\S]*?<\/title\s*>/gi;

/** `html` with the archive's title as its one title: in place of the first it had, else at the end of its head. */
export function withArchiveTitle(html: string): string {
  const titled = `<title>${ARCHIVE_TITLE}</title>`;
  let first = true;
  const replaced = html.replace(TITLE, () => (first ? ((first = false), titled) : ""));
  if (!first) return replaced;
  const head = /<\/head\s*>/i.exec(html);
  if (!head) throw new Error("an html of the archive's has no </head> to put its title in");
  return `${html.slice(0, head.index)}${titled}\n  ${html.slice(head.index)}`;
}

/**
 * The plugin that gives every html its Vite serves or builds the archive's title (withArchiveTitle), or, with `only`,
 * each html whose file it says yes to (the demo's build: the console's html, not a page built as a site of its own).
 */
export function archiveTitle(only?: (file: string) => boolean): Plugin {
  return {
    name: "life-archive:title",
    transformIndexHtml: {
      order: "pre",
      handler: (html, { filename }) => (only && !only(filename) ? undefined : withArchiveTitle(html)),
    },
  };
}
