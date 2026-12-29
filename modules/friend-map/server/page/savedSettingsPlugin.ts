// Serves your saved view settings (viewSettings.ts) into every page,
// as JSON in <script type="application/json" id="friend-map-saved-settings">
// in its head, which the page reads as it opens (the page's src/savedStore.ts):
// the app's settings come from it. The page's head tags (sdk/server.ts's
// `page.head`), which the core writes into each page it serves of
// friend-map's, read afresh each time. Only the saved settings, each one of
// its own values, ever go in: never anything else from the data folder. The
// demo build (tools/demo/vite.ts) asks for them once the same way, from the
// made-up folder's page folder.

import { join } from "node:path";
import { MODULE_PAGES } from "life-archive/sdk/wire.ts";
import { SAVED_SETTINGS_ID, savedSettingsJson } from "../../page/src/savedSettings.ts";
import { readViewSettings } from "./viewSettings.ts";

/**
 * Where friend-map's page is served (the core serves it in the server's process, sdk/server.ts's `page`): under the
 * archive's own /life-archive/, beside the console (/life-archive), so it is reached only as part of the archive.
 */
export const PAGE_PATH = `${MODULE_PAGES}/friend-map`;

/**
 * The page's own folder in the archive's folder `folder`, friend-map's data/ before it was a module: its settings
 * (settings.json), the view settings it saves (view-settings.json), how its views are used (usage.jsonl) and the
 * captain's photo (me/).
 */
export const pageFolder = (folder: string): string => join(folder, "modules", "friend-map", "page");

/** The page's head tags: the saved set, read from `dataDir` (the page's folder), as the script the page reads. */
export async function savedSettingsHead(dataDir: string) {
  const saved = await readViewSettings(dataDir);
  return [{ tag: "script", attrs: { type: "application/json", id: SAVED_SETTINGS_ID }, children: savedSettingsJson(saved) }];
}
