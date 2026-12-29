// Imported early by each entry point, before anything that reads the clock as it loads (a module's Intl formatter is
// built when the module is), so the whole process runs on the archive's time zone, locale and phone country
// (settings.ts). A settings file that cannot be used, or the archive's folder's old name set, stops it here, saying why:
// in a run launchd started of one of the archive's agents, as a scheduled run's refusal is said (jobs.ts's refuseAtLoad).
// onSettings.test.ts holds every entry point to it.

import { setClock } from "../src/time.ts";
import { ArchiveNameRetired } from "./dataHome.ts";
import { refuseAtLoad } from "./jobs.ts";
import { setPhoneCountry } from "./phoneCountry.ts";
import { settings, SettingsProblem } from "./settings.ts";

try {
  const { timeZone, locale, phoneCountry } = settings();
  setClock({ timeZone, locale });
  setPhoneCountry(phoneCountry);
} catch (error) {
  if (!(error instanceof SettingsProblem || error instanceof ArchiveNameRetired)) throw error;
  refuseAtLoad(error);
  if (error instanceof ArchiveNameRetired) throw error;
  console.error(error.message);
  process.exit(1);
}
