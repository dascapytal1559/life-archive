// The made-up modules' page halves the console's registry is tested over (registry.test.ts loads them in place of
// viewer/modules.ts's, so the registry's own code makes its rail and tabs of them), and their pages as their manifests
// state them, as the server tells the page (PageSettings' menuPages). The core declares no module's page, so these
// stand in for the real ones the registry must not need (npm run core-alone), each made to exercise something the
// registry does for a module:
//
//   orchard     a page of one view, filling the area (so it has no tabs), first by its manifest's order
//   garden      a page of two views, second by its manifest's order
//   shed        no page of its own (its manifest says it has none): a tab on Events placed between the core's own
//               (order 2), and a tab on the garden's page
//   beehive     no page either: a tab on Events after every other (order 5)
//   meadow      a page whose manifest says nothing of its pages (a private module's), so it is placed after every
//               ordered one and its two declarations are not held together; two views, its second filling the area
//
// The registry as this repository ships it, with the real modules, is shipped/viewer/console/registry.test.ts's.

import type { ModuleViewer } from "../modules.ts";
import type { MenuPage } from "../wire.ts";
import type { Aspect, View } from "./registry.ts";

const page = (key: string, label: string, extra: Partial<Aspect> = {}): Aspect => ({ key, label, blurb: `The ${key}.`, icon: "events", ...extra });
const tab = (key: string, label: string, aspects: string[], section: string, extra: Partial<View> = {}): View => ({ key, label, aspects, section, blurb: `The ${key}.`, component: () => null, ...extra });

/** The orchard's one view: its page filled with it, so the page has no tabs. */
export const ORCHARD_VIEW = tab("orchard", "orchard", ["orchard"], "orchard", { fill: true });

/** The garden's own views, its Beds first. */
export const GARDEN_VIEWS: readonly View[] = [tab("garden-beds", "Beds", ["garden"], "beds"), tab("garden-paths", "Paths", ["garden"], "paths")];

/** The shed's tab on Events, second there by its order. */
export const SHED_TOOLS = tab("shed-tools", "Tools", ["events"], "tools", { order: 2 });

/** The shed's tab on the garden's page. */
export const SHED_POTS = tab("shed-pots", "Pots", ["garden"], "pots");

/** The beehive's tab on Events, last there by its order. */
export const BEEHIVE_HONEY = tab("events-honey", "Honey", ["events"], "honey", { order: 5 });

/** The meadow's own views, its Grass filling the area. */
export const MEADOW_VIEWS: readonly View[] = [tab("meadow-flowers", "Flowers", ["meadow"], "flowers"), tab("meadow-grass", "Grass", ["meadow"], "grass", { fill: true })];

/** The made-up modules' page halves, loaded, in their ids' order as viewer/modules.ts gives them. */
export const MADE_UP_MODULES: readonly ModuleViewer[] = [
  { id: "beehive", viewer: { aspects: [], views: [BEEHIVE_HONEY] } },
  { id: "garden", viewer: { aspects: [page("garden", "Garden")], views: GARDEN_VIEWS } },
  { id: "meadow", viewer: { aspects: [page("meadow", "Meadow")], views: MEADOW_VIEWS } },
  { id: "orchard", viewer: { aspects: [page("orchard", "Orchard")], views: [ORCHARD_VIEW] } },
  { id: "shed", viewer: { aspects: [], views: [SHED_TOOLS, SHED_POTS] } },
];

/** Their pages as their manifests state them, as the server tells the page: the meadow's says nothing of its pages. */
export const MADE_UP_PAGES: Readonly<Record<string, readonly MenuPage[]>> = {
  beehive: [],
  garden: [{ key: "garden", order: 2 }],
  orchard: [{ key: "orchard", order: 1 }],
  shed: [],
};
