// The console's views, one typed list (docs/console.md's "The console"): each view says which aspects it sits under, its slug
// there (its section, which makes its address: /life-archive/<aspect>/<section>), what it is in a line, and what
// draws it. Adding a view to the console is one entry here, or one entry in the list a view's own file gives
// (eventsViews and the rest), or, for a module, one in its viewer.tsx (sdk/viewer.ts). An aspect is an angle on the
// whole archive, not a bucket of it, so a view may sit under
// several aspects and an aspect holds any number of views; an aspect's views are its page's own tabs in this list's
// order, or the order a view's `order` gives (the rail lists the aspects alone), and its address alone opens the first; after them an aspect's links, tabs
// that open a page elsewhere in a browser tab of their own (a module's, from what its settings told the page). An
// address is only ever its page's key and its view's section as they are now: a page renamed leaves its old address
// answering 404 (the server answers the console only at its pages' keys), and a tab moved leaves its old one opening
// the page's first tab. registryProblems says what is wrong with a list, and
// registry.test.ts keeps this one right.
//
// The rail is two groups (railGroups): the pages of his life, which he may drag into an order of his own, and under a
// thin line at its foot the core's pages about the archive itself (ARCHIVE_ASPECTS: Modules), fixed and never in his
// order. Both are aspects like any other here, so an address, Jump to and the page's title find them the same way.
//
// The modules' aspects and views (viewer/modules.ts: the viewer.tsx of each module the server said is on, loaded before
// this loads) join the core's here, so a module's page is a page like any other, and a module's view listing a core
// aspect among its own is a tab on that page. ASPECTS and VIEWS are every loaded module's with the core's; what this archive shows (aspectsOn, viewsOn)
// leaves out a module the server said is off or broken, or did not name (PageSettings.modules). Where a module's page
// sits in the rail is its own to say, in its manifest (its package.json's `lifeArchive.pages`, which the server tells
// the page as PageSettings' menuPages, read without importing the module): railOrder places them by it, and a module
// whose viewer.tsx did not load says so at the pages it names there (moduleStandIn). The core names no module's page.
//
// As it loads, the registry holds the page halves to one owner per claim (claims.ts's settleViewers): the core's own
// first, then each module's in the order claims are granted. A module whose page half claims a page, a view, an
// address, a table's row content or a calendar kind the core or an earlier module holds, or declares what the console
// cannot take, is left out whole, a stand-in in its place saying which claim and who holds it, and what it judged is
// kept for every other reader of the modules' page halves (viewer/modules.ts's keepModuleViewers). So the rail never
// shows one key twice, and no module can take the core's page.

import type { ReactNode } from "react";
import type { MenuPage, PageSettings } from "../wire.ts";
import { consolePath, stepsOf } from "./address.ts";
import { EVENTS_ASPECT, eventsViews } from "./EventsSection.tsx";
import type { IconDrawing, IconName } from "./icons.tsx";
import { keepModuleViewers, loadedModuleViewers, moduleViewers } from "../modules.ts";
import { settleViewers, type DeclaredPages } from "./claims.ts";
import { pageSettings } from "../pageSettings.ts";
import { idAsName, moduleFailed } from "./ViewFailed.tsx";
import { MODULES_ASPECT } from "./modulesPaths.ts";
import { modulesViews } from "../modulesPage/ModulesSection.tsx";

export { registryProblems, type DeclaredPages } from "./claims.ts";

/** An aspect: an angle on the whole archive, a place in the rail. */
export interface Aspect {
  /** Its slug in the address. */
  key: string;
  label: string;
  /** What it is, in a line, under its name. */
  blurb: string;
  /** Its icon by name, or a drawing of its own (a module's mark). */
  icon: IconName | IconDrawing;
  /** Tabs after its views that open a page elsewhere, in a browser tab of their own. */
  links?: () => AspectLink[];
}

/** A tab that opens a page elsewhere in a browser tab of its own, rather than showing a view. */
export interface AspectLink {
  label: string;
  /** What it opens, in a line. */
  blurb: string;
  /** Its address, worked out when drawn (the page it opens may be configured, as a module's settings may say where). */
  href: () => string;
}

/** A view: what one of an aspect's tabs shows. */
export interface View {
  /** Unique across the registry. */
  key: string;
  /** Its name on its tab. */
  label: string;
  /** The aspects it sits under, by key: one or more. */
  aspects: readonly string[];
  /** Its slug in the address under each of them; unique within an aspect. */
  section: string;
  /** What it shows, in a line. */
  blurb: string;
  /**
   * Where its tab sits among its aspect's tabs: the smaller first, and a view with none after every view that has one, in
   * the registry's order (so a page nobody orders reads as it always did). It is one number for every aspect the view sits
   * under, which is how a module's tab on a core page is placed among the core's own (on Events, one ordered past its Sources' 4 sits after Sources).
   */
  order?: number;
  /**
   * Fills the content area edge to edge with no padding (an embedded page, a map), rather than scrolling inside it.
   * One that is a page to read all the same (a calendar, a table) puts the frame's `console__column` on its root, so
   * its edges are every other tab's (docs/skins.md's "The console's frame").
   */
  fill?: boolean;
  /** Draws it, told which aspect it is shown under. */
  component: (at: { aspect: Aspect }) => ReactNode;
}

/** The core's aspects of his life: Events alone, the home, always on (src/pages.ts) and first in the rail (railOrder); every other page of his life is a module's. */
const CORE_ASPECTS: readonly Aspect[] = [
  {
    key: EVENTS_ASPECT, label: "Events", icon: "events",
    blurb: "The life archive's home: everything it keeps, as metadata, on a calendar; every table the archive keeps, each as it is kept; and where each comes from.",
  },
];

/**
 * The core's pages about the archive itself, not his life: the rail's second group, at its foot above Jump to, under a
 * thin line, always there and in this order, never dragged and never in an order he keeps (railGroups). Modules alone.
 * Always on, as Events is, and held before any module's, so no module can claim one or its address.
 */
const ARCHIVE_ASPECTS: readonly Aspect[] = [
  {
    key: MODULES_ASPECT, label: "Modules", icon: "module",
    blurb: "Every module this archive has, and any that needs you: broken, stopped, or waiting for a restart.",
  },
];
const ARCHIVE_KEYS: ReadonlySet<string> = new Set(ARCHIVE_ASPECTS.map((aspect) => aspect.key));

/**
 * The rail's two groups out of `aspects`, each in the order given: his life's pages (`life`, which he may put in an
 * order of his own: order.ts), and the archive's own (`archive`, ARCHIVE_ASPECTS: at the rail's foot, fixed). Told
 * apart by key, which the core holds as its own (claims.ts), so a module's page is never in the second.
 */
export function railGroups(aspects: readonly Aspect[]): { life: Aspect[]; archive: Aspect[] } {
  return { life: aspects.filter((aspect) => !ARCHIVE_KEYS.has(aspect.key)), archive: aspects.filter((aspect) => ARCHIVE_KEYS.has(aspect.key)) };
}

/** The console's home, what the archive's own address opens: Events, the captain's ("events is almost gonna become like home page for life archive"). */
export const HOME = EVENTS_ASPECT;

/** Each module's pages in the menu as the server told the page (PageSettings' menuPages): none from a server older than the page. */
type MenuPages = Readonly<Record<string, readonly MenuPage[]>>;

/**
 * `aspects` in the rail's default order, which he may change on a desk (order.ts keeps his own on the device): the
 * core's first (Events, the home), then the modules' by the order each module's manifest gives its page (`pages`): the
 * smaller first, a page with none after every page with one, ties (and every page, when the server told none) in the
 * order given, the modules'.
 */
export function railOrder(aspects: readonly Aspect[], pages: MenuPages = pageSettings().menuPages ?? {}): Aspect[] {
  const orders = new Map(Object.values(pages).flatMap((list) => list.flatMap(({ key, order }) => (order === undefined ? [] : [[key, order] as const]))));
  const core = new Set(CORE_ASPECTS.map((aspect) => aspect.key));
  const place = (aspect: Aspect) => (core.has(aspect.key) ? Number.NEGATIVE_INFINITY : (orders.get(aspect.key) ?? Number.POSITIVE_INFINITY));
  // Array.prototype.sort is stable, so pages with the same order (or none) keep the order given.
  return [...aspects].sort((a, b) => (place(a) < place(b) ? -1 : place(a) > place(b) ? 1 : 0));
}

/**
 * What stands in for the module `id`'s page half, which did not load or was left out (`how`), saying why (`why`):
 * moduleFailed at the pages its manifest names (`pages`, as the server told them), so it keeps their place in the rail;
 * a tab on Events for a module that says it has none (the module template's, whose one tab is on Events); and a page at its own
 * id for one whose manifest says nothing of its pages (a private module's, or any module's when the server told none),
 * as before pages were stated.
 */
export function moduleStandIn(id: string, why: string, pages: MenuPages = pageSettings().menuPages ?? {}, how: "failed" | "refused" = "failed") {
  const stated = pages[id];
  if (!stated) return moduleFailed(id, why, [id], [id], how);
  const keys = stated.map((page) => page.key);
  return moduleFailed(id, why, keys, keys.length > 0 ? keys : [EVENTS_ASPECT], how);
}

/** A module's name in a sentence: as its manifest states it, else its id as a name. */
const nameOf = (id: string): string => pageSettings().moduleNames?.[id] ?? idAsName(id);

/**
 * The modules' page halves, loaded before this (viewer/main.tsx), held to one owner per claim, the core's held first:
 * what the console shows of each module on (its page half, or a page standing in for one that did not load or was left
 * out), in the modules' order. Their claims are granted in the order the server granted them (PageSettings' claimOrder:
 * those in the checkout first, then those kept beside it, each by id), so a module kept beside that claims a page or
 * an address one in the checkout holds loses here as it does on the server; in the ids' order when the
 * server told none.
 */
const SETTLED = settleViewers({ aspects: [...CORE_ASPECTS, ...ARCHIVE_ASPECTS], views: [...eventsViews(), ...modulesViews()] }, loadedModuleViewers(), {
  order: pageSettings().claimOrder,
  pages: pageSettings().menuPages,
  nameOf,
  standIn: (id, why, how) => moduleStandIn(id, why, pageSettings().menuPages ?? {}, how),
});
keepModuleViewers(SETTLED.judged);
for (const { refused } of SETTLED.judged) if (refused !== undefined) console.error(refused);
const MODULE_VIEWERS = SETTLED.shown;

/** The module each aspect of the modules belongs to, by the aspect's key; a core aspect is in neither map. */
const MODULE_OF_ASPECT: ReadonlyMap<string, string> = new Map(MODULE_VIEWERS.flatMap(({ id, viewer }) => viewer.aspects.map((aspect) => [aspect.key, id] as const)));
/** The module each view of the modules belongs to, by the view's key. */
const MODULE_OF_VIEW: ReadonlyMap<string, string> = new Map(MODULE_VIEWERS.flatMap(({ id, viewer }) => viewer.views.map((view) => [view.key, id] as const)));

/** The rail: the core's aspects of his life and every loaded module's, in railOrder's, then the archive's own (railGroups tells the two apart). */
export const ASPECTS: readonly Aspect[] = [...railOrder([...CORE_ASPECTS, ...MODULE_VIEWERS.flatMap(({ viewer }) => viewer.aspects)]), ...ARCHIVE_ASPECTS];

/** Every view: the core's, then each loaded module's. */
export const VIEWS: readonly View[] = [...eventsViews(), ...modulesViews(), ...MODULE_VIEWERS.flatMap(({ viewer }) => viewer.views)];

/** Whether the module `id` is on, as the server told the page: one it did not name is off. */
const moduleOn = ({ modules }: PageSettings, id: string | undefined): boolean => id === undefined || modules[id] === true;

/**
 * The aspects this archive has: all but a module's whose module is off (viewer/wire.ts's PageSettings). An unfinished
 * page (src/pages.ts) is one of these: the server says its module is off.
 */
export function aspectsOn(settings: PageSettings, aspects: readonly Aspect[] = ASPECTS): Aspect[] {
  return aspects.filter((aspect) => moduleOn(settings, MODULE_OF_ASPECT.get(aspect.key)));
}

/** The views this archive has: all but a module's whose module is off, wherever they sit (a module's tab on Events too). */
export function viewsOn(settings: PageSettings, views: readonly View[] = VIEWS): View[] {
  return views.filter((view) => moduleOn(settings, MODULE_OF_VIEW.get(view.key)));
}

/** The aspect with `key`, if the console has it. */
export function aspectOf(key: string, aspects: readonly Aspect[] = ASPECTS): Aspect | undefined {
  return aspects.find((aspect) => aspect.key === key);
}

/** The views under the aspect `key`: its page's tabs, by their `order`, then the registry's. */
export function viewsOf(key: string, views: readonly View[] = VIEWS): View[] {
  // Array.prototype.sort is stable, so views with the same order (or none) keep the registry's order.
  const place = (view: View) => view.order ?? Number.POSITIVE_INFINITY;
  return views.filter((view) => view.aspects.includes(key)).sort((a, b) => (place(a) < place(b) ? -1 : place(a) > place(b) ? 1 : 0));
}

/** A place in the console: a view under an aspect. */
export interface Place {
  aspect: Aspect;
  view: View;
}

/** The console's home: HOME at its first view, wherever the rail's order puts it. */
export function homeOf(aspects: readonly Aspect[] = ASPECTS, views: readonly View[] = VIEWS): Place {
  return { aspect: aspectOf(HOME, aspects)!, view: viewsOf(HOME, views)[0] };
}

/**
 * The place an address names: none (undefined, the console opens its home) for the console itself or an aspect it does
 * not know, an aspect's first view for the aspect alone or a section it does not have, else that view.
 */
export function placeOf(pathname: string, aspects: readonly Aspect[] = ASPECTS, views: readonly View[] = VIEWS): Place | undefined {
  const [aspectKey, section] = stepsOf(pathname);
  const aspect = aspectOf(aspectKey, aspects);
  if (!aspect) return undefined;
  const under = viewsOf(aspect.key, views);
  const view = under.find((v) => v.section === section) ?? under[0];
  return view ? { aspect, view } : undefined;
}

/** The address of a place, as the console writes it: an aspect's first view is the aspect's address itself. */
export function pathOf(place: Place, views: readonly View[] = VIEWS): string {
  const first = viewsOf(place.aspect.key, views)[0];
  return consolePath(place.aspect.key, place.view === first ? undefined : place.view.section);
}

/**
 * Each loaded module's pages as its two declarations say them (DeclaredPages), for registryProblems to hold together:
 * a module whose page half did not load has only one, as has one whose manifest says nothing of its pages (a private
 * module's: its viewer.tsx alone says them), and none at all when the server told the page none (an older one).
 */
export function declaredPages(settings: PageSettings = pageSettings()): DeclaredPages[] {
  const told = settings.menuPages;
  if (!told) return [];
  return moduleViewers().flatMap(({ id, viewer }) => (viewer && told[id] ? [{ id, viewer: viewer.aspects.map((aspect) => aspect.key), manifest: told[id].map((page) => page.key) }] : []));
}
