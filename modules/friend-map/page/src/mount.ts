// Where the page was opened: under friend-map's own path (https://<host>/life-archive/pages/friend-map/spider, where the
// archive's server serves it, and the same path on the static demo's site), or at the root of its host (the tests),
// read once from the address as it opens. The views and the usage record go by the app's own paths (/spider,
// /orbits-3d), which appPath reads from the address; every link, history entry and request to the server goes through
// address, so it stays under the mount the page was opened at.
//
// The page's own path is what its document says: the core writes it into the page's html, served and built, as
// <meta name="life-archive-page-mount" content="/life-archive/pages/friend-map">. A document with no such tag
// (the tests') has it from Vite's base, as the page did when a Vite of its own served it at its path. Served and built,
// that base is the console's (/life-archive/; the demo site's root, /), never the page's, so there the tag alone says
// where the page is.

/** The name of the tag in the page's document that says where the page is served. */
export const MOUNT_META = "life-archive-page-mount";

const withoutEndSlash = (path: string): string => path.trim().replace(/\/+$/, "");

/** Vite's base, no slash at its end: "" in the tests; the console's served (server/vite.ts: "/life-archive") and the demo site's root built (tools/demo/vite.ts: ""), where the tag is always written. */
const VITE_BASE: string = withoutEndSlash(import.meta.env?.BASE_URL ?? "/");

/**
 * friend-map's own path, no slash at its end: what `doc`'s <meta name="life-archive-page-mount"> says ("" when it says
 * the root), else `fallback` (Vite's base).
 */
export function pageBase(doc: Pick<Document, "querySelector"> | undefined = globalThis.document, fallback: string = VITE_BASE): string {
  const said = doc?.querySelector(`meta[name="${MOUNT_META}"]`)?.getAttribute("content");
  return said == null ? fallback : withoutEndSlash(said);
}

/** friend-map's own path, read once from the page's document as it opens. */
const BASE: string = pageBase();

/** The mount `pathname` is under: `base` when it is that or under it, else "" (the root). */
export function mountOf(pathname: string, base: string = BASE): string {
  return base !== "" && (pathname === base || pathname.startsWith(`${base}/`)) ? base : "";
}

/** The mount this page was opened at, for the life of the page. */
export const mount: string = mountOf(globalThis.location?.pathname ?? "/");

/** The app's own path of an address's path, the mount taken off: /life-archive/pages/friend-map/spider is /spider, /life-archive/pages/friend-map is /. */
export function appPath(pathname: string, at: string = mount): string {
  return at !== "" && (pathname === at || pathname.startsWith(`${at}/`)) ? pathname.slice(at.length) || "/" : pathname;
}

/** The address of one of the app's paths (a view, /api/...), under the mount: /spider is /life-archive/pages/friend-map/spider there. */
export function address(path: string, at: string = mount): string {
  return `${at}${path}`;
}
