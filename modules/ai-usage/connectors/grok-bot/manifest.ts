import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "grok-bot",
  label: "Grok Bot conversations",
  platform: "grok-bot",
  cadence: { as: "files-change" },
  sourceKind: "app-db",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  keepsCopies: true,
  description:
    "The captain's conversations with his Grok Bot bots, from the desktop app's cache on this Mac (its last 200 entries of " +
    "each bot's chat), each entry copied into the archive (its llm/grok-bot folder) as it comes and read there, live within " +
    "seconds of a change: the chat window, each call's transcript and the bot's backstage talk with the call, for the " +
    "event index, never their text",
  defaultSource: "~/Library/Application Support/Grok Bot/sand-client-persistence",
};
