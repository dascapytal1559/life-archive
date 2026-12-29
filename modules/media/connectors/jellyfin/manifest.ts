import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "jellyfin",
  label: "Jellyfin plays, from its activity log",
  platform: "jellyfin",
  // The captain's rule for what this Mac can already read: every 15 minutes.
  cadence: { everyMs: 15 * 60_000, settingHours: "pollEveryHours" },
  sourceKind: "live",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  // No usual place: the source is the owner's own Jellyfin server, which `npm run module -- media jellyfin` names in
  // the connector's settings (read.ts).
  description:
    "The films the captain played on his Jellyfin server, from its activity log (every play's start and stop since the server was set up), " +
    "through its API with an API key of the archive's own (JELLYFIN_API_KEY, in .env.local), for his Jellyfin user alone: each play long " +
    "enough to be a viewing a film-watch copy for the media module (the film's title, year and TMDB id, the day and the time it began), so a " +
    "film he logged by hand or on Letterboxd takes the time Jellyfin played it, and one he did not is a viewing of its own; looked at when the " +
    "server starts and every 15 minutes once set up (npm run module -- media jellyfin <server> <user>)",
};
