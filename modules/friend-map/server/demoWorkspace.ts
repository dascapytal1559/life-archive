// Friend map's part of its owner's workspace in a demo built on his Mac (sdk/server.ts's `demo.workspace`;
// docs/demo.md's "This Mac's override"): his saved view settings (page/view-settings.json, viewSettings.ts: the Spider
// web's colour and the rest), copied from his archive's folder into the made-up folder, where the demo's build reads
// them into friend-map's page as the live server serves them (savedSettingsPlugin.ts). Only the saved settings, each
// one of its own values, are copied: never anything else of his.

import { mkdir } from "node:fs/promises";
import { atomicWrite } from "life-archive/sdk/server.ts";
import { pageFolder } from "./page/savedSettingsPlugin.ts";
import { readViewSettings, viewSettingsFile } from "./page/viewSettings.ts";

/** Copies the saved view settings of the archive's folder `archive` into the made-up folder `folder`. */
export async function takeFriendMapWorkspace(archive: string, folder: string): Promise<void> {
  const saved = await readViewSettings(pageFolder(archive));
  await mkdir(pageFolder(folder), { recursive: true });
  await atomicWrite(viewSettingsFile(pageFolder(folder)), `${JSON.stringify(saved, null, 2)}\n`);
}
