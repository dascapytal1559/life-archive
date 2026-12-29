// The Safari lane's run (check.ts starts it over the made-up archive): every walk, flow, count and phone page of
// pages.ts in Chrome's engine and, on macOS, Safari's, the two engines side by side on each page so a minute's clock
// never tells them apart; what each saw, for rules.ts to judge.

import type { Browser, BrowserContext, BrowserContextOptions } from "playwright-core";
import { devices } from "playwright-core";
import { laneWithout, type Lane } from "./pages.ts";
import { faintText, openPage, phoneLayout, phoneMenu, playFlow, tapAreas, walk, type FaintSeen, type FlowSeen, type Focus } from "./probe.ts";
import type { LanePhone, LaneSeen } from "./rules.ts";

/**
 * The instant the lane's made-up archive is made and shown at (the testing data, the server and both engines' pages):
 * the day browser-checks.json was recorded, so what the made-up week holds, and so the kinds of faint text the
 * calendar's cards bring, never move with the day the lane runs on.
 */
export const LANE_CLOCK = "2026-11-20T12:00:00+11:00";

/** A desk's window, as the report's walks were counted at. */
const DESK = { width: 1440, height: 900 };

/** The phone the pages read on a phone are opened as: an iPhone's screen, its touch and its Safari. */
export const PHONE_DEVICE = "iPhone 15";

export interface LaneBrowsers {
  readonly chromium: Browser;
  /** Safari's engine; none where it is not run (not on macOS). */
  readonly webkit?: Browser;
}

/** A context of `browser` in the archive's zone `timeZone`, its clock started at LANE_CLOCK and running on, as the server's is. */
async function contextAt(browser: Browser, timeZone: string, options: BrowserContextOptions): Promise<BrowserContext> {
  const context = await browser.newContext({ ...options, timezoneId: timeZone });
  await context.clock.install({ time: LANE_CLOCK });
  return context;
}

/**
 * Runs the lane against the server at `base` (its archive in the zone `timeZone`), saying each part as it starts with
 * `log`: the whole lane, unless `lane` gives it without the pages of the modules that are not in the checkout
 * (pages.ts's laneWithout), which are then never opened.
 */
export async function runLane(base: string, browsers: LaneBrowsers, timeZone: string, log: (line: string) => void, lane: Lane = laneWithout([])): Promise<LaneSeen> {
  const { contrasted: CONTRASTED, walked: WALKED, flows: FLOWS, phone: PHONE } = lane;
  const chrome = await contextAt(browsers.chromium, timeZone, { viewport: DESK });
  const safari = browsers.webkit ? await contextAt(browsers.webkit, timeZone, { viewport: DESK }) : undefined;
  const errors: Record<string, string[]> = {};
  const noted = (where: string, found: readonly string[]) => {
    for (const error of found) if (!(errors[where] ??= []).includes(error)) errors[where]!.push(error);
  };

  /** Opens `path` in one engine's context, does `work` there, notes its errors, and closes it. */
  const inPage = async <T>(context: BrowserContext, engine: string, page: string, path: string, work: (opened: Awaited<ReturnType<typeof openPage>>["page"]) => Promise<T>): Promise<T> => {
    const opened = await openPage(context, base, path);
    try {
      return await work(opened.page);
    } finally {
      noted(`${page}, ${engine}`, opened.trouble.errors);
      await opened.page.close();
    }
  };

  log(`Counting the text below the standard contrast on ${CONTRASTED.length} pages, in Chrome's engine.`);
  const faint: Record<string, FaintSeen> = {};
  for (const page of CONTRASTED) faint[page.name] = await inPage(chrome, "chromium", page.name, page.path, faintText);

  log(`Walking ${WALKED.length} pages with Tab${safari ? ", and in Safari's engine with Tab and Option-Tab" : ""}.`);
  const walks: Array<LaneSeen["walks"][number]> = [];
  for (const page of WALKED) {
    const [chromeTab, safariTab, safariOptionTab] = await Promise.all([
      inPage(chrome, "chromium", page.name, page.path, (opened) => walk(opened, "Tab")),
      safari ? inPage(safari, "webkit", page.name, page.path, (opened) => walk(opened, "Tab")) : undefined,
      safari ? inPage(safari, "webkit", page.name, page.path, (opened) => walk(opened, "Alt+Tab")) : undefined,
    ]);
    walks.push({ page: page.name, chromeTab, ...(safariTab ? { safariTab: safariTab as Focus[] } : {}), ...(safariOptionTab ? { safariOptionTab: safariOptionTab as Focus[] } : {}) });
  }

  log(`Playing ${FLOWS.length} flows${safari ? " in both engines" : ""}.`);
  const flows: Array<LaneSeen["flows"][number]> = [];
  for (const flow of FLOWS) {
    const [chromium, webkit] = await Promise.all([
      inPage(chrome, "chromium", flow.name, flow.path, (opened) => playFlow(opened, flow)),
      safari ? inPage(safari, "webkit", flow.name, flow.path, (opened) => playFlow(opened, flow)) : undefined,
    ]);
    flows.push({ name: flow.name, closes: flow.closes === true, chromium, ...(webkit ? { webkit: webkit as FlowSeen } : {}) });
  }

  let phone: Array<LanePhone> | undefined;
  if (browsers.webkit) {
    log(`Opening ${PHONE.length} pages as an ${PHONE_DEVICE} would, by touch, in Safari's engine.`);
    const device = await contextAt(browsers.webkit, timeZone, { ...devices[PHONE_DEVICE] });
    phone = [];
    for (const page of PHONE) {
      const opened = await openPage(device, base, page.path);
      const seen = await phoneLayout(opened.page);
      const menu = await phoneMenu(opened.page, page.pageList !== false);
      await opened.page.close();
      // The tap areas on a page of their own: measuring brings each control into sight, and the page list lies open over the first.
      const again = await openPage(device, base, page.path);
      const taps = await tapAreas(again.page);
      await again.page.close();
      phone.push({ page: page.name, seen, menu, taps, errors: [...new Set([...opened.trouble.errors, ...again.trouble.errors])] });
    }
    await device.close();
  }

  await chrome.close();
  await safari?.close();
  return { walks, flows, faintText: faint, ...(phone ? { phone } : {}), errors };
}
