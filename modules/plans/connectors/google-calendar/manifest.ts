import type { ConnectorManifest } from "life-archive/sdk/connector.ts";
import { CALENDAR_API } from "./api.ts";

export const manifest: ConnectorManifest = {
  id: "google-calendar",
  label: "Google Calendar, read-only",
  platform: "google-calendar",
  cadence: { everyMs: 15 * 60_000 },
  sourceKind: "live",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  description:
    "Every calendar he owns in each Google account signed in to (npm run module -- plans connect; each sign-in kept in the Keychain, or in a locked volume's sign-ins file), " +
    "through the Calendar API with the read-only scope (a sign-in also allows adding events, which the plans module's plans_event_add does, never this connector): each event kept as a plan (what, where, when, his answer, how many others), " +
    "never as something that happened, and never its description or who the others are; looked at when the server starts and every " +
    "15 minutes, each calendar's changes since its last read. An import by hand reads every calendar whole",
  defaultSource: CALENDAR_API,
};
