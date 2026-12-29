// Where the Modules page is in the console (modulesPage/ draws it), apart from it so that what only needs its key and
// address reads those alone: the server, which holds the key as the core's own so no module can claim it
// (server/modules/claims.ts), and the shell, which marks its entry when a module needs the owner.

import { consolePath } from "./address.ts";

/** The Modules aspect's key in the registry: a page of the core's, at the foot of the menu. */
export const MODULES_ASPECT = "modules";

/** The Modules page's address in the console. */
export const MODULES_PATH = consolePath(MODULES_ASPECT);
