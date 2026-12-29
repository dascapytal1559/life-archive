// What a page knows of the build it is in. The static demo's build (tools/demo/vite.ts) says it is the demo
// (import.meta.env.LIFE_ARCHIVE_DEMO), and a demo built on this Mac with its owner's workspace (docs/demo.md's "This
// Mac's override", tools/demo/override.ts) says what of his own settings it takes (import.meta.env.LIFE_ARCHIVE_WORKSPACE):
// the rail's order, which the console takes as its own default, and the modules whose own settings it took (friend
// map's look), whose pages then leave the demo's own defaults out. The demo's build says too which day its calendar opens
// on (import.meta.env.LIFE_ARCHIVE_DEMO_OPENS_ON). Anywhere else (the server's own Vite, the tests) none is set: not the
// demo, the registry's own order, and a calendar that opens on today.

/** What of its owner's own settings a demo built on this Mac takes. */
export interface Workspace {
  /** The rail's order: the aspects' keys, as his archive kept them last (server/viewer/railOrder.ts). */
  readonly rail?: readonly string[];
  /** The modules whose own settings it took (sdk/server.ts's `demo.workspace`), by id: their pages take his alone, with none of the demo's own defaults over them. */
  readonly modules?: readonly string[];
}

/** Whether this page is in the static demo, which keeps nothing anywhere but the visitor's browser. */
export const IN_DEMO: boolean = import.meta.env?.LIFE_ARCHIVE_DEMO === true;

/** The day the demo's calendar opens on, YYYY-MM-DD (tools/demo/openingDay.ts), and null anywhere else, where it opens on today. */
export const DEMO_OPENS_ON: string | null = import.meta.env?.LIFE_ARCHIVE_DEMO_OPENS_ON ?? null;

/** This build's workspace: none but in a demo built on this Mac with its owner's. */
export const WORKSPACE: Workspace = import.meta.env?.LIFE_ARCHIVE_WORKSPACE ?? {};
