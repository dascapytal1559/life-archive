import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "letterboxd-rss",
  label: "Letterboxd diary, from the profile's feed",
  platform: "letterboxd",
  cadence: { everyMs: 3 * 3_600_000, settingHours: "pollEveryHours" },
  sourceKind: "live",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  // The site its feed is on: the host starts a live connector, and runs an import by hand, only with a source. The
  // feed itself is the profile's settings' (read.ts's feedOf).
  defaultSource: "https://letterboxd.com/",
  description:
    "The captain's Letterboxd diary from his public profile's feed (letterboxd.com/<username>/rss/, the latest 50 entries; no sign-in), " +
    "looked at when the server starts and every 3 hours once his username is set (npm run module -- media letterboxd <username>): each diary " +
    "entry a film-watch copy for the media module (the film's title, year and TMDB id, the day, rating, rewatch and like, and how long its " +
    "review is, never its words), so a viewing logged in the archive is no longer pending once its copy is there",
};
