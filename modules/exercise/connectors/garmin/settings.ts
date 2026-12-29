// The garmin connector's settings, data/connectors/garmin.json in the archive's folder; never a secret (secrets.ts):
//
//   {
//     "enabled": true,                         the server polls Garmin while it is on (the setup switches it on)
//     "trustedHeartRate": [                    set by hand, by the captain: which watch's heart rate the pages trust
//       {"device": "Forerunner 965", "sensor": "Polar H10"}
//     ],
//     "pollEveryHours": 1                      how often the server looks (1 unless said)
//   }
//
// A rule of trustedHeartRate names a watch as the copies name it (the FIT file's product), and `sensor` the external
// heart-rate sensor he pairs with it, for the page. The rule trusts the watch's heart rate whole, whatever each
// sample's sensor (a strap's, the wrist's or not known, activity.ts): his word, 24 Nov 2026, "just log whatever
// comes" (server/workouts.ts's trustRule); a Polar copy of the same activity is still shown over it. `sensor` is his
// word that the external sensor he pairs is the strap it names, and the page names a copy's readings by it. Two settings only the tests set: `source`, the Personal
// API to ask (a made-up one), and `keychain`, a keychain file of their own.

import { join } from "node:path";
import { manifest } from "./manifest.ts";

export { readSettings, updateSettings } from "../polar/settings.ts";

export const SETTINGS_ID = "garmin";

/** How often the server looks at Garmin, unless the settings say (`pollEveryHours`): its manifest's cadence. */
export const POLL_EVERY_HOURS = (manifest.cadence as { everyMs: number }).everyMs / 3_600_000;

/** The settings file in the archive's folder `dataDir`. */
export function settingsFile(dataDir: string): string {
  return join(dataDir, "connectors", `${SETTINGS_ID}.json`);
}

/** How often to poll, in milliseconds, from the settings. */
export function pollEveryMs(config: Record<string, unknown>): number {
  const hours = typeof config.pollEveryHours === "number" && config.pollEveryHours > 0 ? config.pollEveryHours : POLL_EVERY_HOURS;
  return Math.round(hours * 3_600_000);
}
