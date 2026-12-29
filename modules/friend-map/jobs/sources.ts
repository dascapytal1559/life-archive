// What the Events page's Sources tab says of friend map's scheduled jobs on this Mac (sdk/server.ts's `sources`): the
// two that import into its connectors (this Mac's calls and Messages, every 15 minutes; WhatsApp's calls from the Mac
// app), and the export rounds, the site host's and this Mac's, which ask for the platforms' exports and import them as
// they come: each platform's by the host the friend map's settings give it (cuaExports/hosting.ts).

import type { ExportFeed, JobFeed } from "life-archive/sdk/server.ts";
import { LAUNCHD_LABEL as WHATSAPP_CALLS_LABEL, STATE_FOLDER as WHATSAPP_CALLS_STATE } from "../connectors/whatsapp-db/macCallsJob.ts";
import { hosting } from "./cuaExports/hosting.ts";
import { EXPORT_PLATFORMS, type ExportHost, type Hosting } from "./cuaExports/plan.ts";
import { readState } from "./cuaExports/round.ts";
import { MAC_LABEL, MAC_STATE } from "./macExports/host.ts";
import { SITE_HOST_LABEL, SITE_HOST_STATE } from "./siteHostExports/host.ts";
import { LAUNCHD_LABEL as MAC_IMPORTS_LABEL, SOURCES as MAC_IMPORT_SOURCES, STATE_FOLDER as MAC_IMPORTS_STATE } from "./macImports/round.ts";

export const FRIEND_MAP_JOBS: readonly JobFeed[] = [
  {
    label: MAC_IMPORTS_LABEL,
    connectors: MAC_IMPORT_SOURCES.map((source) => source.connector),
    note: null,
    install: "npm run module -- friend-map mac-imports install",
    state: `${MAC_IMPORTS_STATE}/state.json`,
  },
  {
    label: WHATSAPP_CALLS_LABEL,
    connectors: ["whatsapp-db"],
    note: "its calls only, from the Mac app; the rest by hand from an iPhone backup",
    install: "npm run module -- friend-map whatsapp-mac-calls install",
    state: `${WHATSAPP_CALLS_STATE}/state.json`,
  },
];

/** The export rounds' feeds, each saying which platforms its host makes by `hostingNow` (the settings' hosting, read at each ask). */
export function exportFeeds(hostingNow: () => Hosting = hosting): ExportFeed[] {
  const makes = (host: ExportHost) => (connector: string): boolean => EXPORT_PLATFORMS.some((p) => p.connector === connector && hostingNow().hosts[p.id] === host);
  return [
  {
    label: SITE_HOST_LABEL,
    host: "the site host",
    connectors: EXPORT_PLATFORMS.map(({ connector, everyDays }) => ({ connector, everyDays })),
    makes: makes("site-host"),
    install: "npm run module -- friend-map site-host-exports install",
    enable: "npm run module -- friend-map site-host-exports setup --enable",
    schedule: (folder) => readState(folder, SITE_HOST_STATE).then((state) => state.schedule ?? null),
  },
  {
    label: MAC_LABEL,
    host: "this Mac",
    connectors: EXPORT_PLATFORMS.map(({ connector, everyDays }) => ({ connector, everyDays })),
    makes: makes("mac"),
    install: "npm run module -- friend-map mac-exports install",
    enable: "npm run module -- friend-map mac-exports setup --enable",
    schedule: (folder) => readState(folder, MAC_STATE).then((state) => state.schedule ?? null),
  },
  ];
}

export const FRIEND_MAP_EXPORTS: readonly ExportFeed[] = exportFeeds();
