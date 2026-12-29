import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "eight-sleep-export",
  label: "Eight Sleep's data export",
  platform: "eight-sleep",
  sourceKind: "export",
  capabilities: { history: true, sync: false, send: false },
  needs: ["export-file"],
  description:
    "Eight Sleep's data export (asked of Eight Sleep, sent by email as a zip), filed in platform-exports/eight-sleep/<export date>/ as " +
    "its zip or unpacked: each session of sleep_nights.ndjson a night for the sleep module, keyed on its start, with when he went to bed, fell " +
    "asleep, woke and got up, its stages, its vitals and its signals; the export's billing, marketing and support records are not read",
  obtain: { from: "platform", step: "ask Eight Sleep for a copy of your data: a zip of the whole account comes by email, eight_sleep_data.zip" },
};
