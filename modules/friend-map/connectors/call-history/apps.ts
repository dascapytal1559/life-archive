// The apps whose calls the phone's call history keeps beside its own: each app that hands its calls to iOS (CallKit)
// has them in the phone's Recents, and so in CallHistory.storedata, under its own id (ZSERVICE_PROVIDER, the app's
// bundle id), with when, how long, which way, and the handles and name the app gave. Each such app whose chats the
// friend map keeps has a connector of its own here, `call-history-<platform>`, reading the same file as call-history
// does (read.ts) for that app's calls alone, so each call lands on the app's own platform: a Discord server voice
// channel's session, which Discord keeps no record of, a Messenger or Telegram call a week before the app's export.
//
// An app's own records of a call (a call message in a chat export, a Discord call notice) and the phone's copy are
// the same call under two ids: the phone's is marked a copy (CallEvent.copy), and the archive keeps it once
// (server/callCopies.ts). They are off until switched on (`npm run archive -- enable call-history-discord`), once
// the first copy from an encrypted backup has shown how the app names the people on its calls.

import type { ChatManifest, Platform } from "../../events.ts";

export interface CallingApp {
  platform: Platform;
  /** The app's name, as the captain says it. */
  app: string;
  /** Its bundle ids, as ZSERVICE_PROVIDER has them. */
  providers: readonly string[];
}

export const CALLING_APPS: readonly CallingApp[] = [
  { platform: "discord", app: "Discord", providers: ["com.hammerandchisel.discord"] },
  { platform: "instagram", app: "Instagram", providers: ["com.burbn.instagram"] },
  { platform: "messenger", app: "Messenger", providers: ["com.facebook.Messenger"] },
  { platform: "signal", app: "Signal", providers: ["org.whispersystems.signal"] },
  { platform: "telegram", app: "Telegram", providers: ["ph.telegra.Telegraph"] },
  { platform: "wechat", app: "WeChat", providers: ["com.tencent.xin"] },
  { platform: "whatsapp", app: "WhatsApp", providers: ["net.whatsapp.WhatsApp", "net.whatsapp.WhatsAppSMB"] },
  { platform: "x", app: "X", providers: ["com.atebits.Tweetie2"] },
];

/** An app's connector's id: call-history-discord. */
export const appCallsId = (platform: Platform): string => `call-history-${platform}`;

/** The connectors that keep the phone's copies of apps' calls, by id. */
export const APP_CALLS_IDS: ReadonlySet<string> = new Set(CALLING_APPS.map((app) => appCallsId(app.platform)));

/** The app a call went through, by its ZSERVICE_PROVIDER; undefined for Apple's own and apps the friend map keeps no chats of. */
export const callingAppOf = (provider: string): CallingApp | undefined => CALLING_APPS.find((app) => app.providers.includes(provider));

export function appCallsManifest(app: CallingApp): ChatManifest {
  return {
    id: appCallsId(app.platform),
    label: `${app.app} calls, from the phone's call history`,
    platform: app.platform,
    sourceKind: "app-db",
    capabilities: { history: true, sync: false, send: false },
    needs: ["app-data-access"],
    description:
      `${app.app}'s calls as the iPhone's call history keeps them (CallHistory.storedata, ZSERVICE_PROVIDER ${app.providers.join(" or ")}), ` +
      "which only an encrypted iPhone backup holds, taken out of it by npm run module -- friend-map extract-calls; " +
      `a call ${app.app}'s own records hold too is kept once`,
    obtain: {
      from: "iphone-backup",
      step: "npm run module -- friend-map iphone-topup with the phone on the cable (an encrypted backup, then this import; run by hand when asked for: plugging the phone in starts it only where settings.json's iphone.onCable names it), or an encrypted backup in Finder, then npm run module -- friend-map extract-calls",
    },
    calls: {
      lengths: "all",
      how: `every ${app.app} call the phone's Recents kept (as the app handed it to iOS): when, how long it was connected, which way, answered or not, voice or video, and who, as the app named them`,
    },
    encrypted: null,
    callsOnly: true,
  };
}

export const APP_CALLS_MANIFESTS: readonly ChatManifest[] = CALLING_APPS.map(appCallsManifest);
