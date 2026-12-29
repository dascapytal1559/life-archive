// Imported before onSettings.ts by what makes testing data, which is reckoned on the testing settings whatever the
// machine's are: the core's testing-data/settings.json with each installed module's own section (testingSettings.ts),
// which vitest.config.ts names for the tests too. And in each installed module's own test environment (testingEnv.ts:
// its testing-data/env.json), as its tests are: a module whose made-up data is reckoned by a variable of its own (a
// zone its store keeps its days in, say) says so there, once, for its tests and its made-up data alike.

import { modulesTestEnv } from "./testingEnv.ts";
import { testingSettingsFile } from "./testingSettings.ts";

export const TESTING_SETTINGS = testingSettingsFile();

process.env.LIFE_ARCHIVE_SETTINGS = TESTING_SETTINGS;
Object.assign(process.env, modulesTestEnv());
