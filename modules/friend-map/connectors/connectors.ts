// Friend map's connectors: one for each way a chat platform's history comes in (an export, an app's database, a live
// bridge), each with its manifest and the file the core's host runs in a process of its own (sdk/connector.ts), its
// imports applied to the archive (server/write.ts). The host lists them with its own (sdk/server.ts's ModuleConnectors).
// The apps' calls from the phone's call history (call-history-discord and the rest) share call-history's folder, each
// with its own process under call-history/apps/ (call-history/apps.ts).

import { fileURLToPath } from "node:url";
import type { ChatManifest } from "../events.ts";
import { APP_CALLS_MANIFESTS, CALLING_APPS, appCallsId } from "./call-history/apps.ts";
import { manifest as callHistory } from "./call-history/manifest.ts";
import { manifest as discordCallCache } from "./discord-call-cache/manifest.ts";
import { manifest as discordDesktopLog } from "./discord-desktop-log/manifest.ts";
import { manifest as discordPackage } from "./discord-package/manifest.ts";
import { manifest as facebookDyi } from "./facebook-dyi/manifest.ts";
import { manifest as imessageDb } from "./imessage-db/manifest.ts";
import { manifest as instagramDyi } from "./instagram-dyi/manifest.ts";
import { manifest as matrixBridge } from "./matrix-bridge/manifest.ts";
import { manifest as matrixWhatsapp } from "./matrix-whatsapp/manifest.ts";
import { manifest as messengerExport } from "./messenger-export/manifest.ts";
import { manifest as signalExport } from "./signal-export/manifest.ts";
import { manifest as wechatIos } from "./wechat-ios/manifest.ts";
import { manifest as whatsappDb } from "./whatsapp-db/manifest.ts";
import { manifest as xArchive } from "./x-archive/manifest.ts";

/** Every manifest, in their folders' order. */
export const MANIFESTS: readonly ChatManifest[] = [
  callHistory, ...APP_CALLS_MANIFESTS, discordCallCache, discordDesktopLog, discordPackage, facebookDyi, imessageDb, instagramDyi, matrixBridge, matrixWhatsapp, messengerExport, signalExport, wechatIos, whatsappDb, xArchive,
];

/** The file the host runs for each app's calls: call-history/apps/<platform>.ts. */
const APP_MAINS = new Map(CALLING_APPS.map((app) => [appCallsId(app.platform), `./call-history/apps/${app.platform}.ts`]));

/** Each with the main.ts the host runs, its folder's. */
export const CONNECTORS = MANIFESTS.map((manifest) => ({
  manifest,
  main: fileURLToPath(new URL(APP_MAINS.get(manifest.id) ?? `./${manifest.id}/main.ts`, import.meta.url)),
}));
