// Imported early by each entry point, before anything that reads the clock as it loads (a module's Intl formatter is
// built when the module is), so the whole process runs on the archive's time zone, locale and phone country
// (settings.ts). A settings file that cannot be used, or the archive's folder's old name set, stops it here, saying why:
// in a run launchd started of one of the archive's agents, as a scheduled run's refusal is said (jobs.ts's refuseAtLoad).
// onSettings.test.ts holds every entry point to it.
//
// An archive on a locked volume (dataHome.ts's archiveVolume) stops it here too, before the settings are read as a
// folder with none. With it open, the process's temporary files and Codex's home, and those of every program it
// starts, go on the volume (volume/onVolume.ts).

import { setClock } from "../src/time.ts";
import { isFolderRefusal } from "./dataHome.ts";
import { refuseAtLoad } from "./jobs.ts";
import { setPhoneCountry } from "./phoneCountry.ts";
import { settings, SettingsProblem } from "./settings.ts";
import { workOnVolume } from "./volume/onVolume.ts";

try {
  workOnVolume();
  const { timeZone, locale, phoneCountry } = settings();
  setClock({ timeZone, locale });
  setPhoneCountry(phoneCountry);
} catch (error) {
  const problem = error instanceof SettingsProblem ? error : null;
  if (problem === null && !isFolderRefusal(error)) throw error;
  refuseAtLoad(error);
  if (problem === null) throw error;
  console.error(problem.message);
  process.exit(1);
}
