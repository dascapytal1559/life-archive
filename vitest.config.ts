import { defineConfig } from "vitest/config";
import { packagesOnce } from "./server/corePackages.ts";
import { coreTest, testModulesFromEnvironment } from "./server/fixtures/testConfig.ts";
import { modulesTestEnv } from "./server/fixtures/testingEnv.ts";
import { testingSettingsFile } from "./server/fixtures/testingSettings.ts";
import { moduleList, pageModules } from "./server/moduleList.ts";
import { requirePinnedNode } from "./server/nodeVersion.ts";
import { heavyTests } from "./tools/tests/heavyTests.ts";
import { timedOutFiles } from "./tools/tests/timedOut.ts";

requirePinnedNode();
testModulesFromEnvironment();

export default defineConfig({
  // The page's list of modules, which the page's files import, made from the server's own list as the server's Vite
  // makes it (server/moduleList.ts); and
  // the heavy tests' plugin (tools/tests/heavyTests.ts): a heavy run waits its turn on the machine-wide heavy-run lock (on by default); and, for the
  // night's run, which files failed on a time limit alone (tools/tests/timedOut.ts).
  plugins: [moduleList(pageModules()), heavyTests(), timedOutFiles()],
  // A test, like a page, gets the root's copy of each of the core's packages, whatever a module's folder holds
  // (server/corePackages.ts): a module's component and the testing library then share one React.
  resolve: { dedupe: packagesOnce() },
  test: {
    // What every test runs on (the made-up addresses and settings, the setup file, the workers and time-outs) is kept
    // in one place, which a module's own test settings read too (server/fixtures/testConfig.ts): the tests, and every
    // process they start, run on the core's made-up settings and each installed module's own section, as one file
    // (server/fixtures/testingSettings.ts), whatever the machine's zone and locale are, in the core's own environment
    // and each installed module's own (server/fixtures/testingEnv.ts).
    ...coreTest(testingSettingsFile(), modulesTestEnv()),
    // The core's tests, each module's, the template's that `npm run modules -- new` copies (templates/), those of the
    // modules this repository ships taken together (shipped/), and the tools' (tools/), a page's among them.
    include: ["server/**/*.test.ts", "src/**/*.test.ts", "viewer/**/*.test.{ts,tsx}", "sdk/**/*.test.ts", "tools/**/*.test.{ts,tsx}", "modules/*/**/*.test.{ts,tsx}", "templates/*/**/*.test.{ts,tsx}", "shipped/**/*.test.{ts,tsx}"],
  },
});
