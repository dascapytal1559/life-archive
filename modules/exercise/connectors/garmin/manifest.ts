import type { ConnectorManifest } from "life-archive/sdk/connector.ts";
import { PERSONAL_API } from "./api.ts";

export const manifest: ConnectorManifest = {
  id: "garmin",
  label: "Garmin Connect workouts",
  platform: "garmin",
  cadence: { everyMs: 3_600_000, settingHours: "pollEveryHours" },
  sourceKind: "live",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  description:
    "The captain's activities from Garmin Connect (his Forerunner's runs and rides, with its wrist heart rate or a chest " +
    "strap paired with it), through Garmin's Personal API with his own key (npm run module -- exercise garmin setup; the key in " +
    "the Keychain, or in a locked volume's sign-ins file), looked at when the server starts and every hour: each activity kept as Garmin gave it, its search " +
    "summary and original FIT file in platform-exports/garmin/<its day>/, and one workout event of each for the module's " +
    "index, saying which sample streams it holds and where each heart-rate sample came from (strap, wrist), never a heart " +
    "rate or a coordinate",
  defaultSource: PERSONAL_API,
};
