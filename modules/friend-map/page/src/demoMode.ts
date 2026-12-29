// Whether this page is in a demo: built by the life archive's demo's build (the core's docs/demo.md), plain files over
// the answers its server gave on the made-up crowd, read-only, where the page is today's page as the archive's server
// serves it. Its entry there (page/demo/main.tsx) says so, from the SDK's IN_DEMO, before it loads the app; the app the
// archive's server serves (src/main.tsx) is never in one, and neither are the tests, unless they say so to what they
// draw (a component's `demo`).
//
// In a demo the page is simpler and stays out of its visitor's way: two views alone, Orbits and the Spider web, which it
// opens on (views.ts's DEMO_VIEWS); the page's name alone at the top left, no switcher, and the view choice and the
// view's settings in a gear's menu at the bottom left (SettingsMenu.tsx); in the Query bar's box, examples of what to
// say, each with the query it becomes, in place of the model the demo has not (demo/examples.ts); no record of use
// (usage.ts); its own look until its visitor chooses another (demo/defaults.ts), its visitor's choices kept in the
// browser, apart (keptAs), and names off the map as First L. (names.ts).

/**
 * Where the old Demo switch kept demo mode on, per browser, before the demo
 * moved to an address of its own. It means nothing now and is cleared (forgetOldDemoMode), so
 * a browser that left it on opens the real app as the real app.
 */
export const OLD_DEMO_MODE_KEY = "friend-map.demo";

type Storage = Pick<globalThis.Storage, "removeItem">;

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether this page is in a demo: false until its demo entry says so (enterDemo), which it does before the app loads,
 * so every module of the app reads it as it is for the life of the page.
 */
export let demoMode = false;

/**
 * Says whether this page is in a demo: the demo's entry alone calls it, with the SDK's IN_DEMO, before it loads the
 * app (a module of the app loaded before it would read false).
 */
export function enterDemo(inDemo: boolean): void {
  demoMode = inDemo;
}

/** Clears the old Demo switch's choice, if it was ever made in this browser. */
export function forgetOldDemoMode(storage: () => Storage | undefined = browserStorage): void {
  try {
    storage()?.removeItem(OLD_DEMO_MODE_KEY);
  } catch {
    // Nothing kept, so nothing to forget.
  }
}

/**
 * Where a choice you make in the page is kept: apart in a demo, for
 * the ones that hold your own words (the Query bar's query and the
 * words it came from, Hide's tags) and the demo's look, so a demo never shows them and leaves
 * them as they were, should it ever share an address with your own.
 */
export function keptAs(key: string, demo: boolean = demoMode): string {
  return demo ? `${key}@demo` : key;
}
