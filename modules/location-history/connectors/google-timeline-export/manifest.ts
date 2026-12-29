import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "google-timeline-export",
  label: "Google Maps Timeline, the iPhone's export",
  platform: "google-timeline",
  sourceKind: "export",
  capabilities: { history: true, sync: false, send: false },
  needs: ["export-file"],
  description:
    "Google Maps' Timeline as the iPhone's Google Maps exports it (Settings, Location & Privacy, Export Timeline data), filed in " +
    "platform-exports/google-timeline/<export date>/: read by its structure whatever the file is called, each file kept as one export " +
    "by its SHA-256 (the same file imported again adds nothing), with its visits, trips and path points as Google inferred them, for the " +
    "location-history module's Location page; an older export keeps the days a newer one no longer reaches (modules/location-history/README.md)",
  obtain: { from: "platform", step: "export it in the iPhone's Google Maps (profile picture, Settings, Location & Privacy, Export Timeline data, Save to Files)" },
};
