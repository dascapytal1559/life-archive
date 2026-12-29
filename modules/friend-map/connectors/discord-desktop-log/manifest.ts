import type { ChatManifest } from "../../events.ts";

export const manifest: ChatManifest = {
  id: "discord-desktop-log",
  label: "Discord desktop's log",
  platform: "discord",
  sourceKind: "app-db",
  capabilities: { history: true, sync: false, send: false },
  needs: ["app-data-access"],
  description: "When he was in a voice channel or a call, as Discord desktop's own log on this Mac says: the start, the end and the channel. Nothing else of the log is read into the archive.",
  obtain: { from: "mac", step: "use Discord desktop's logs folder in its application data, read in place; every 15 minutes by itself with the Mac's other imports (docs/data.md)" },
  calls: { lengths: "all", how: "every voice session on this Mac, a server's voice channels among them; who else was there is not said" },
  callsOnly: true,
  encrypted: null,
};
