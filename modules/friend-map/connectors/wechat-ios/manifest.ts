import type { ChatManifest } from "../../events.ts";

export const manifest: ChatManifest = {
  id: "wechat-ios",
  label: "WeChat, from an iPhone backup",
  platform: "wechat",
  sourceKind: "app-db",
  capabilities: { history: true, sync: false, send: false },
  needs: ["app-data-access"],
  description:
    "WeChat's own databases as the iPhone app keeps them (WCDB_Contact.sqlite, MM.sqlite, message_<n>.sqlite and the chats' " +
    "Img, Video, Audio and OpenData folders), taken out of an iPhone backup by npm run module -- friend-map extract-wechat",
  obtain: {
    from: "iphone-backup",
    step: "npm run module -- friend-map iphone-topup with the phone on the cable (a backup, then this import; run by hand when asked for: plugging the phone in starts it only where settings.json's iphone.onCable names it), or a backup in Finder, then npm run module -- friend-map extract-wechat",
  },
  calls: {
    lengths: "some",
    how: "call records with how long each was connected, all but those WeChat compressed, which only its dictionary reads",
  },
  encrypted: "WeChat is not end-to-end encrypted; the Mac app encrypts its databases on disk, so the iPhone backup's are read",
};
