// The console's addresses (viewer/console/Console.tsx): the console at /life-archive, the viewer's own path (the site's
// root in the demo: /events, ../wire.ts's DEMO_BASE), an aspect a
// step below it (/life-archive/medical-record) and a view another step below (/life-archive/medical-record/records), so a
// reload, the back button or a link opens the same place. An aspect's address alone is its first view's, as the
// viewer's pages write their first tab (/life-archive/medical-record is Health's All); a view's slug is its `section` in
// the registry (registry.ts). Nothing here knows the registry: Console.tsx reads a place from the address with these
// and the registry's lists, and writes one back with consolePath. The server answers the console's page only at the
// addresses of the console's pages (server/archive/server.ts's consoleAnswers), beside its own routes, Vite's files and
// the modules' pages (one step under MODULE_PAGES) under the same path.

import { VIEWER_BASE } from "../wire.ts";

/** The console's own path, every place of it a step below: the viewer's (/life-archive; "", the site's root, in the demo). */
export const CONSOLE_PATH = VIEWER_BASE;

/** The aspect's and the view's slugs an address names, each "" when it does not: /life-archive/medical-record/records is ["medical-record", "records"]. */
export function stepsOf(pathname: string): [aspect: string, section: string] {
  if (!pathname.startsWith(`${CONSOLE_PATH}/`)) return ["", ""];
  const [aspect = "", section = ""] = pathname.slice(CONSOLE_PATH.length + 1).split("/");
  return [aspect, section];
}

/**
 * The address of a place in the console: the console itself with no aspect (its home), an aspect's first view with its slug alone, and
 * any other view with the aspect's slug and its own.
 */
export function consolePath(aspect?: string, section?: string): string {
  if (!aspect) return CONSOLE_PATH || "/";
  return section ? `${CONSOLE_PATH}/${aspect}/${section}` : `${CONSOLE_PATH}/${aspect}`;
}

/** Opens `address` in place, a step back can return from, and tells what follows the address (popstate): the console, and a view keeping its state in the query. Nothing for the address already open. */
export function openAddress(address: string): void {
  if (address === location.pathname + location.search) return;
  history.pushState(null, "", address);
  dispatchEvent(new PopStateEvent("popstate"));
}

/** A slug as the console writes one: lowercase words joined by dashes, nothing else, so an address holds it as it is. */
export function isSlug(text: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text);
}
