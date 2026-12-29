// What stands behind a table's rows, as its owner draws it: opened from a row's drawer only when its reader asks
// ("Show the chat"), over the page. The drawer (RowDrawer.tsx) knows no table: it asks here for the table's own, each
// loaded module's (sdk/viewer.ts's `content`; the core draws none of its own), so a module whose rows have
// more behind them than plain text (friend map's chat, the AI usage module's session, read a page at a time) brings
// what draws it. What it draws sits in the core's frame (contentFrame.tsx's ContentDialog and useContentPages, which the
// SDK hands on), so it looks and reads as the core's do.
//
// A table has one owner, so one content: the registry leaves out whole a module whose page half declares what draws a
// table an earlier module's draws already (console/claims.ts), and moduleViewers gives it no viewer. Should one reach
// this all the same, the second is left out here and said on the console's error log, naming its module.
//
// A row whose content is plain text needs none of this: its owner's detail says where it is read (RowDetail's `read`),
// and the drawer shows it as text.

import type { ReactNode } from "react";
import { moduleViewers, type ModuleViewer } from "./modules.ts";

/** What draws the content behind one table's rows. */
export interface RowContent {
  /** The table, by its kind (the server's tab kind). */
  kind: string;
  /** The drawer's words for opening it: "Show the conversation". */
  label: string;
  /**
   * Draws it over the page for the row whose content id is `id` (RowDetail's `content`, else the row's own id), until
   * `onClose`. Called as the drawer draws, once a press and again as the drawer draws again, so it gives an element (a
   * component of the module's, which keeps its own state and reads its first page as it mounts) and keeps nothing itself.
   */
  open: (at: { id: number; onClose: () => void }) => ReactNode;
}

/**
 * Every table's content by its kind, from each loaded module's in the modules' order (one that failed to load has
 * none). A second for a kind already taken is left out and said on the console's error log, naming the module that
 * declared it and the table's owner.
 */
export function contentByKind(modules: readonly ModuleViewer[]): ReadonlyMap<string, RowContent> {
  const owners = new Map<string, string>();
  const byKind = new Map<string, RowContent>();
  for (const { id, viewer } of modules) {
    for (const content of viewer?.content ?? []) {
      const first = owners.get(content.kind);
      if (first !== undefined) {
        console.error(`The ${id} module's page declares what draws the ${content.kind} table's rows, which the ${first} module draws already; a table has one owner, so its is left out.`);
        continue;
      }
      owners.set(content.kind, id);
      byKind.set(content.kind, content);
    }
  }
  return byKind;
}

/** The last list made, and the modules' list it was made from: made again only when they were loaded again. */
let made: { from: readonly ModuleViewer[]; byKind: ReadonlyMap<string, RowContent> } | null = null;

/**
 * What draws the content behind table `kind`'s rows, a loaded module's; undefined for a table that has none. Reads the modules' viewers when asked, never as this file loads (they are loaded after it, by viewer/main.tsx).
 */
export function rowContentOf(kind: string): RowContent | undefined {
  const modules = moduleViewers();
  if (made?.from !== modules) made = { from: modules, byKind: contentByKind(modules) };
  return made.byKind.get(kind);
}
