import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "letterboxd-export",
  label: "Letterboxd's account export",
  platform: "letterboxd",
  sourceKind: "export",
  capabilities: { history: true, sync: false, send: false },
  needs: ["export-file"],
  description:
    "Letterboxd's account export (letterboxd.com, Settings, Data, Export your data), filed in platform-exports/letterboxd/<export date>/ as " +
    "its zip or unpacked: each diary entry of diary.csv a film-watch copy for the media module, keyed on its Letterboxd URI, with how long " +
    "its review is (reviews.csv), never the review's words; the history the profile's feed (the latest 50) cannot reach",
  obtain: { from: "platform", step: "export your data at letterboxd.com (Settings, Data, Export your data: the whole account)" },
};
