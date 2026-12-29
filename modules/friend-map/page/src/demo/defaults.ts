// A demo's own defaults (demoMode.ts), where they are not the app's: the look the captain chose for friend-map's
// public demo before it came to the life archive, which its demo keeps. Each holds until its visitor chooses
// otherwise. A demo built on this Mac with its owner's Friend Map look (docs/demo.md, the override section: its build
// names friend-map among the modules in import.meta.env.LIFE_ARCHIVE_WORKSPACE, the core's viewer/workspace.ts) has
// none: his saved settings, built in (server/demoWorkspace.ts), stand alone, as in his own app.

import type { SavedSettings } from "../savedSettings.ts";

/** Whether this demo was built with its owner's own Friend Map look. */
export const OWN_LOOK: boolean = import.meta.env?.LIFE_ARCHIVE_WORKSPACE?.modules?.includes("friend-map") === true;

/**
 * The demo's saved settings (savedSettings.ts) over yours: how far down the ranking names fade (nameFade.ts); none with
 * your own look. Its faintest name is the app's (NAME_FLOOR): the demo's own 0.4 was too faint to read.
 */
export const demoSaved = (ownLook: boolean): SavedSettings => (ownLook ? {} : { "name-fade.bottom": "50" });

/** Saved settings the demo starts at in place of yours. */
export const DEMO_SAVED: SavedSettings = demoSaved(OWN_LOOK);

/** Orbits' (the solar system's) Name padding in the demo until its visitor moves it (namePadding.ts): 10; none with your own look, which keeps the app's. */
export const demoOrbitsNamePadding = (ownLook: boolean): number | null => (ownLook ? null : 10);

/** Orbits' Name padding the demo starts at in place of the app's, if any. */
export const DEMO_ORBITS_NAME_PADDING: number | null = demoOrbitsNamePadding(OWN_LOOK);
