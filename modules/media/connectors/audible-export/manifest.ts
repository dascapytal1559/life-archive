import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "audible-export",
  label: "Audible's listening, from Amazon's data export",
  platform: "audible",
  sourceKind: "export",
  capabilities: { history: true, sync: false, send: false },
  needs: ["export-file"],
  description:
    "The Audible part of Amazon's \"Request your data\" export, filed in platform-exports/audible/<export date>/ as its zip or unpacked: " +
    "each audiobook listened to (by its ASIN) a book-read copy for the media module, begun on the first day it was listened to, with the " +
    "minutes listened, never a note. A first version on columns not yet seen: it reads a listening CSV by the names it assumes, and stops " +
    "saying so when it finds none (modules/media/README.md)",
  obtain: { from: "platform", step: "request your data at amazon.com (Request your data, Audible), then confirm the email; it comes in days to weeks" },
};
