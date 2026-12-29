// Every view of the map as the page draws it (src/views.ts lists them by slug, path and title), each a chunk of code
// of its own, fetched the first time the view is opened (lazyView): a first load carries the view it opens on and no
// other, and the first switch to another waits for that view's code alone. The view the page opens on is fetched before
// the first screen (src/main.tsx, by demoAt and Demo.load), so the first screen waits on no placeholder. No view's
// code is imported here; Demos.tsx draws whichever the address names.

import { createElement, lazy, type ComponentType } from "react";
import { DEFAULT_VIEW, viewAt, viewsFor } from "../views.ts";
import type { Demo, ViewProps } from "./view.tsx";

/**
 * A view whose code is fetched by `load` the first time it is drawn, or asked for ahead (Demo.load): until it has
 * arrived it suspends, behind the page's Suspense, and from then on it is drawn at once, with no wait at all (React's
 * lazy alone holds even a view already fetched behind its placeholder for a moment, and then for its minimum showing). A
 * fetch that fails is kept, and the view drawn goes on failing, to the page's ViewFailed, until it is asked for again
 * (Demo.load, as the page's entry does after the handshake, the page as it goes to the view, and ViewFailed's Retry),
 * which fetches afresh: a failure never fetches again by itself, nor by being drawn.
 */
export function lazyView(load: () => Promise<ComponentType<ViewProps>>): Pick<Demo, "View" | "load"> {
  let loaded: ComponentType<ViewProps> | null = null;
  // The latest fetch, kept when it fails: a placeholder drawn after it takes its failure, and fetches nothing.
  let attempt: Promise<ComponentType<ViewProps>> | null = null;
  let failed = false;
  const fetchCode = () =>
    (attempt = load().then(
      (view) => (loaded = view),
      (error: unknown) => {
        failed = true;
        throw error;
      },
    ));
  const waiting = () => lazy(() => (attempt ?? fetchCode()).then((view) => ({ default: view })));
  let Waiting = waiting();
  // Once the code is here, the view itself; never the lazy one again, which has then never been shown (it only waited).
  const View = (props: ViewProps) => createElement(loaded ?? Waiting, props);
  const ask = () => {
    if (failed) (failed = false), (Waiting = waiting()), fetchCode();
    return (attempt ?? fetchCode()).then(() => undefined);
  };
  return { View, load: ask };
}

/** Orbits 2D, the flat sky (Orbits.tsx), hidden from the switcher but at its address. */
export const orbits: Demo = { slug: "orbits", title: "Orbits", keepsSize: true, ...lazyView(() => import("./Orbits.tsx").then((m) => m.OrbitsView)) };

/** Orbits, the same sky as a solar system (Orbits3D.tsx), in WebGL. */
export const orbits3d: Demo = { slug: "orbits-3d", title: "Orbits", ...lazyView(() => import("./Orbits3D.tsx").then((m) => m.Orbits3DMap)) };

/** The same map, round the sun in friend circles. */
export const circles: Demo = { slug: "circles", title: "Circles", keepsSize: true, ...lazyView(() => import("./Orbits.tsx").then((m) => m.CirclesView)) };

/** The same map as a spider's web (webLook.ts). */
export const web: Demo = { slug: "web", title: "Spider web", keepsSize: true, ...lazyView(() => import("./Orbits.tsx").then((m) => m.WebView)) };

/** The same closeness as a cyberspace city. */
const city: Demo = { slug: "city", title: "City", ...lazyView(() => import("./City.tsx").then((m) => m.City)) };

/** Messages, calls or hangouts over time, in the river's look. */
const timeRiver: Demo = { slug: "time-river", title: "Time river", ...lazyView(() => import("./TimeRiver.tsx").then((m) => m.TimeRiver)) };

/** Frozen: kept as it is. */
const river: Demo = {
  slug: "river",
  title: "The river",
  line: "Time runs left to right. Each person is a stream as wide as how much you talked that month, so friendships swell, overlap and fade.",
  ...lazyView(() => import("./River.tsx").then((m) => m.River)),
};

/** Frozen: kept as it is. */
const reciprocity: Demo = {
  slug: "reciprocity",
  title: "Reciprocity",
  line: "Everyone on a beam from “you carry it” to “they carry it”: each circle filled by who writes more, ringed by who reaches out first after a quiet fortnight.",
  ...lazyView(() => import("./Reciprocity.tsx").then((m) => m.Reciprocity)),
};

/** Every view. */
const DEMOS: readonly Demo[] = [orbits, orbits3d, circles, web, city, timeRiver, river, reciprocity];

/** Orbits, Orbits 3D, Circles and the Spider web: one sky, each with Methodology (which explains its marks); the City has everything else of the main view's. */
export const MAIN: readonly Demo[] = [orbits, orbits3d, circles, web];

/**
 * The view the page draws at `path` (its address under the page's mount): the one it names among those the page offers
 * (in a demo, its two), else the one the page opens on. Asked after the backend's handshake, which says what it offers.
 */
export function demoAt(path: string, inDemo: boolean): Demo {
  const slug = viewAt(path, viewsFor({ demo: inDemo }))?.slug;
  return DEMOS.find((d) => d.slug === slug) ?? DEMOS.find((d) => d.slug === DEFAULT_VIEW)!;
}
