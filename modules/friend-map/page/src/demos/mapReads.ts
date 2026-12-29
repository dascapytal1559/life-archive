// What the map views are drawn from, asked together: the map's report (with the archived people a query, `q`, reveals,
// where the backend runs queries), the page's settings and every tag. The view asks for them (view.tsx's useDemoModel),
// and so does the page's entry, once the handshake answers (../main.tsx's openingReads): the map and the tags are kept for the
// archive's state as it is (useArchive.ts's keptForVersion), and the settings for the first to ask (appHttp.ts), so the
// opening view finds them on their way, or come. No React here, and little to load: the page's entry imports it before
// anything else.

import { appApi } from "../appApi.ts";
import { archiveApi } from "../archiveApi.ts";

export function mapReads(q = "", reveal = false) {
  return Promise.all([archiveApi.relationships(q, reveal), appApi.settings(), archiveApi.tags()] as const);
}

/** What the page's entry asks for as it starts, for the opening view's mapReads to find: the map, the settings and the tags. */
export function openingReads() {
  appApi.prefetchSettings();
  return Promise.all([archiveApi.relationships(), archiveApi.tags()] as const);
}
