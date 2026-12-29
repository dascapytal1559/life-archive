// The core's own pages in the console, by key, apart from the pages themselves so that what only needs their keys reads
// them alone: the server, which answers the console's page at their addresses and holds them as the core's own so no
// module can claim one (server/archive/server.ts's consoleAnswers, server/modules/claims.ts), and the demo's site.

import { EVENTS_ASPECT } from "./eventsPaths.ts";
import { MODULES_ASPECT } from "./modulesPaths.ts";

/** Events, the console's home, and Modules. */
export const CORE_PAGES: readonly string[] = [EVENTS_ASPECT, MODULES_ASPECT];
