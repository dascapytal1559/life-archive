// Every view of the map: Orbits 2D, the flat sky, hidden from the switcher
// for now (`hidden`) but still at /orbits; Orbits, the same sky as a solar
// system (at /orbits-3d; its slug, "orbits-3d", is the name its usage and
// settings are kept under); the same map in friend circles (Circles), the
// same map as a spider's web (Spider web), the City (the same closeness as a
// cyberspace city) and the Time river (messages, calls or hangouts over time,
// in the river's look; the Table of everyone and the Calendar that sat before
// it folded into the Events page's on 10 November 2026),
// then the frozen views, which keep working on the same data but get no new
// work. The view switcher lists them in this order, the main views
// (MAIN_VIEWS: Orbits, the Spider web and the City) first, as a group of
// their own. How much each view is used is counted in usage.jsonl in the
// page's folder.
//
// The page opens on the Spider web (DEFAULT_VIEW), in a demo as in the app: the
// bare address, /, which is no view's own, leads to it, as does any address that
// names no view.
//
// A view that reads more of the backend than the map (`needs`) is offered only
// where the backend's handshake says it serves that (src/contract/handshake.ts).
// A demo (demoMode.ts) offers two views alone, Orbits and the Spider web
// (DEMO_VIEWS): every other address in it leads to the view it opens on.
// friend-map's public demo (PUBLIC_DEMO) is this page on a site of its own, on
// the made-up crowd (../../demo-site.json): the app's switcher's Demo opens it.

import type { Capability } from "./archive.ts";
import { offers } from "./contract/handshake.ts";
import { demoMode } from "./demoMode.ts";

export interface ViewInfo {
  /** The name usage is recorded under. */
  slug: string;
  path: string;
  title: string;
  /** Frozen: kept as it is, not extended; see AGENTS.md. */
  frozen: boolean;
  /** Left out of the view switcher, though its address still opens it. */
  hidden?: boolean;
  /** What of the data contract it reads beside `map` (archive.ts, CAPABILITIES): a backend without them has no such view. */
  needs?: readonly Capability[];
}

export const VIEWS: ViewInfo[] = [
  { slug: "orbits", path: "/orbits", title: "Orbits 2D", frozen: false, hidden: true },
  { slug: "orbits-3d", path: "/orbits-3d", title: "Orbits", frozen: false },
  { slug: "circles", path: "/circles", title: "Circles", frozen: false },
  { slug: "web", path: "/spider", title: "Spider web", frozen: false },
  { slug: "city", path: "/city", title: "City", frozen: false },
  { slug: "time-river", path: "/time-river", title: "Time river", frozen: false, needs: ["river"] },
  { slug: "river", path: "/river", title: "The river", frozen: true },
  { slug: "reciprocity", path: "/reciprocity", title: "Reciprocity", frozen: true },
];

/** The main views, listed first in the switcher, under "Main views", each naming as many as its own Show top names says (topNames.ts). */
export const MAIN_VIEWS: readonly string[] = ["orbits", "orbits-3d", "web", "city"];

/**
 * The view the page opens on, at its bare address and at any that names none of its views: the Spider web, in a demo
 * too (the captain, 29 December 2026, of the life archive's demo: "default this to spider web as well").
 */
export const DEFAULT_VIEW = "web";

/**
 * The views a demo offers: Orbits, the main view, and the Spider web (the captain, 8 December 2026: "So there's just
 * two views, orbits and spiderweb"). The others stay the app's alone.
 */
export const DEMO_VIEWS: readonly string[] = ["orbits-3d", "web"];

/** The views a page offers: those whose backend serves what they read (`offered`), and in a demo DEMO_VIEWS alone. */
export function viewsFor({ offered = offers, demo = demoMode }: { offered?: (capability: Capability) => boolean; demo?: boolean } = {}): ViewInfo[] {
  return VIEWS.filter((view) => (!demo || DEMO_VIEWS.includes(view.slug)) && (view.needs ?? []).every(offered));
}

/**
 * friend-map's public demo: this page alone on the made-up crowd, built by the life archive's demo build and deployed
 * every night from main (the core's tools/demo/moduleSite.ts, docs/demo.md's "Friend Map's own site"), whose root
 * opens the page. Where the Demo in the app's switcher opens, in a tab of its own (a demo's switcher has none).
 */
export const PUBLIC_DEMO = "https://friend-map.dascapytal.com/";

/** The view at `pathname` among `views` (every view, unless a page offers fewer); undefined for an address that names none. */
export function viewAt(pathname: string, views: readonly ViewInfo[] = VIEWS): ViewInfo | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return views.find((view) => view.path === path);
}

/**
 * The view the bare address, /, opens (DEFAULT_VIEW), its query and hash kept, so /?person=3 opens that person's
 * panel there; in a demo, so does every address that is none of its views' (a view the demo does not offer among them);
 * null for any other address, which is a view's own or none.
 */
export function homeAddress(at: Pick<Location, "pathname" | "search" | "hash">, demo: boolean = demoMode): string | null {
  const bare = /^\/?$/.test(at.pathname);
  // Asked before the backend's handshake: the demo's views read nothing but the map, so it is not needed.
  const notDemos = demo && viewAt(at.pathname, viewsFor({ offered: () => true, demo })) === undefined;
  if (!bare && !notDemos) return null;
  return `${VIEWS.find((view) => view.slug === DEFAULT_VIEW)!.path}${at.search}${at.hash}`;
}
