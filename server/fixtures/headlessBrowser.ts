// A real browser for the tests that must drive one over DevTools (server/siteHost/remote/signInBrowser.test.ts):
// Chrome's headless engine, the one Playwright downloads once into its own cache (docs/browsers.md), started on a
// scratch profile with a DevTools port of its own, as the export browser is started on its profile. Playwright only
// finds, starts and stops it: the test drives it through the port, as the archive's own code does.
//
// A machine without the engine is no failure: `headlessBrowser` then answers why, and the tests that need it are
// skipped saying so (`npx playwright-core install chromium-headless-shell` downloads it).

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { Cdp } from "../siteHost/remote/cdp.ts";

export interface HeadlessBrowser {
  /** Its DevTools port's address: 127.0.0.1:<port>. */
  readonly endpoint: string;
  /** What `expression` comes to in its tab's page, or in the one frame of another site's the page shows: for a test to look at what it holds, never to drive it. */
  readonly evaluate: (expression: string, where?: "page" | "iframe") => Promise<unknown>;
  /** Stops it (the process this started, no other) and takes its scratch profile away. */
  readonly close: () => Promise<void>;
}

/** Why there is none. */
export interface NoHeadlessBrowser {
  readonly absent: string;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Chrome's headless engine, started for a test with one empty tab; or why it is not there. */
export async function headlessBrowser(): Promise<HeadlessBrowser | NoHeadlessBrowser> {
  let browser: Browser;
  try {
    // Port 0: the browser picks a free one, and writes it into its profile. Chrome draws a frame of another site in a
    // process and a DevTools session of its own; its headless engine does only when told to.
    browser = await chromium.launch({ headless: true, args: ["--remote-debugging-port=0", "--site-per-process", "--window-size=1280,720"] });
  } catch (error) {
    return { absent: `Chrome's headless engine would not start (${(error as Error).message.split("\n")[0]}): it is downloaded once with npx playwright-core install chromium-headless-shell` };
  }
  const own = await browser.newBrowserCDPSession();
  const { commandLine } = (await own.send("SystemInfo.getInfo")) as { commandLine: string };
  const portFile = join(/--user-data-dir=(.+?)(?= --|$)/.exec(commandLine)?.[1] ?? "", "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(50);
  const port = existsSync(portFile) ? Number(readFileSync(portFile, "utf8").split("\n")[0]) : Number.NaN;
  if (!Number.isInteger(port) || port <= 0) {
    await browser.close();
    return { absent: "Chrome's headless engine started but opened no DevTools port" };
  }
  const endpoint = `127.0.0.1:${port}`;
  // In the browser's own context, which Playwright leaves alone. It pauses each frame of a tab of its own as the frame
  // starts, and with a second DevTools client at that tab, now and then such a frame never loads.
  await own.send("Target.createTarget", { url: "about:blank" });
  return {
    endpoint,
    evaluate: async (expression, where = "page") => {
      const { webSocketDebuggerUrl } = (await (await fetch(`http://${endpoint}/json/version`)).json()) as { webSocketDebuggerUrl: string };
      const cdp = await Cdp.overSocket(webSocketDebuggerUrl);
      try {
        const { targetInfos } = (await cdp.send("Target.getTargets")) as { targetInfos: ReadonlyArray<{ type: string; targetId: string }> };
        const there = targetInfos.filter((target) => target.type === where);
        if (there.length !== 1) throw new Error(`the browser shows ${there.length} of ${where}, not one`);
        const { sessionId } = (await cdp.send("Target.attachToTarget", { targetId: there[0]!.targetId, flatten: true })) as { sessionId: string };
        const { result, exceptionDetails } = (await cdp.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId)) as { result: { value?: unknown }; exceptionDetails?: { text: string } };
        if (exceptionDetails) throw new Error(`the page could not say: ${exceptionDetails.text}`);
        return result.value;
      } finally {
        cdp.close();
      }
    },
    close: () => browser.close(),
  };
}
