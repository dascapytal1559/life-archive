import type { ChatManifest } from "../../events.ts";

export const manifest: ChatManifest = {
  id: "discord-call-cache",
  label: "Discord desktop call cache",
  platform: "discord",
  sourceKind: "app-db",
  capabilities: { history: true, sync: false, send: false },
  needs: ["app-data-access"],
  description: "A one-time read of private call notices already cached by Discord desktop. Only call metadata is imported.",
  obtain: { from: "mac", step: "use Discord desktop's Cache/Cache_Data folder in its application data, after a Discord package import" },
  calls: { lengths: "none", how: "private call participants and elapsed time from the notice to the call's end, when cached; no connected time or server voice history" },
  callsOnly: true,
  encrypted: null,
};
