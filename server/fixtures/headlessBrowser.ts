// A real browser for the tests that must drive one over DevTools (server/siteHost/remote/signInBrowser.test.ts):
// Chrome's headless engine, the one Playwright downloads once into its own cache (docs/browsers.md), started on a
// scratch profile with a DevTools port of its own, as the export browser is started on its profile. Playwright only
// finds, starts and stops it: the test drives it through the port, as the archive's own code does.
//
// A machine without the engine is no failure: `headlessBrowser` then answers why, and the tests that need it are
// skipped saying so (`npx playwright-core install chromium-headless-shell` downloads it).

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

export interface HeadlessBrowser {
  /** Its DevTools port's address: 127.0.0.1:<port>. */
  readonly endpoint: string;
  /** What `expression` comes to in its first tab's page: for a test to look at what the page holds, never to drive it. */
  readonly evaluate: (expression: string) => Promise<unknown>;
  /** Stops it (the process this started, no other) and takes its scratch profile away. */
  readonly close: () => Promise<void>;
}

/** Why there is none. */
export interface NoHeadlessBrowser {
  readonly absent: string;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Chrome's headless engine, started for a test; or why it is not there. */
export async function headlessBrowser(): Promise<HeadlessBrowser | NoHeadlessBrowser> {
  const profile = mkdtempSync(join(tmpdir(), "life-archive-headless-"));
  const tidy = () => rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  let context: Awaited<ReturnType<typeof chromium.launchPersistentContext>>;
  try {
    // Port 0: the browser picks a free one, and writes it into its profile.
    context = await chromium.launchPersistentContext(profile, { headless: true, args: ["--remote-debugging-port=0"] });
  } catch (error) {
    tidy();
    return { absent: `Chrome's headless engine would not start (${(error as Error).message.split("\n")[0]}): it is downloaded once with npx playwright-core install chromium-headless-shell` };
  }
  const close = async () => {
    await context.close().catch(() => {});
    tidy();
  };
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(50);
  const port = existsSync(portFile) ? Number(readFileSync(portFile, "utf8").split("\n")[0]) : Number.NaN;
  if (!Number.isInteger(port) || port <= 0) {
    await close();
    return { absent: "Chrome's headless engine started but opened no DevTools port" };
  }
  return { endpoint: `127.0.0.1:${port}`, evaluate: (expression) => context.pages()[0]!.evaluate(expression), close };
}
