// The seam's tests (viewer/ui/, the shared controls) in real browsers: `npm run test:browsers`, and the night's run of
// everything (tools/tests/run.ts). The same files the day runs on jsdom, here in Chrome's engine and Safari's, with keys
// and a pointer the browser itself sends (seamInput.ts), over the console skin (seamSetup.ts). How to read a failure,
// and what a test must not lean on to run in both: docs/browsers.md, "The seam's tests in real browsers".

import { join } from "node:path";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { packagesOnce } from "../../../server/corePackages.ts";
import { REPO } from "../../../server/dataHome.ts";
import { heavyTests } from "../../../tools/tests/heavyTests.ts";

const beside = (file: string) => join(import.meta.dirname, file);

export default defineConfig({
  root: REPO,
  plugins: [heavyTests()],
  resolve: { dedupe: packagesOnce(), alias: { "@testing-library/user-event": beside("seamInput.ts") } },
  // Packages found only once a test imports them are prepared then, and the page reloads under the tests running in it:
  // so each file is read for them before the first one runs.
  optimizeDeps: { entries: ["viewer/ui/**/*.{ts,tsx}", "shipped/tools/browser/seam*.ts"] },
  test: {
    include: ["viewer/ui/**/*.test.{ts,tsx}"],
    // Draws a dialog where there is no page at all (Node), which a browser never is.
    exclude: ["viewer/ui/dialog.server.test.tsx"],
    setupFiles: [beside("seamSetup.ts")],
    testTimeout: 15_000,
    maxWorkers: 2,
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      viewport: { width: 1280, height: 900 },
      provider: playwright({ actionTimeout: 3000 }),
      // Safari's engine on a Mac alone, as the Safari check beside this: Linux's build of it is not the Safari he uses.
      instances: [{ browser: "chromium" }, ...(process.platform === "darwin" ? [{ browser: "webkit" as const }] : [])],
    },
  },
});
