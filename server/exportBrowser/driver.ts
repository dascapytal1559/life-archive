// One new tab of the export browser driven by label and role, for a module's job that fills a form on a site (the gift
// cards module's balance checker, modules/gift-cards/jobs/balance-check/). Playwright connects straight at the browser's
// DevTools port, which an agents' session never does (tick.ts uses the agents' door), so the job holds the browser
// (hold.ts) meanwhile and checks before each typing step that no other program is connected to it.
// What it never does: read a box's value, take a screenshot, or answer a puzzle; what it types it types once.
//
// A plain native helper (docs/effect.md, "Which side of the rule"): one connection, closed however the job ends.

import type { BrowserContext, CDPSession, Frame, Page } from "playwright-core";
import { whereOf } from "../siteHost/remote/browser.ts";
import type { Where } from "../siteHost/remote/signIn.ts";

/** Where reCAPTCHA's box stands on the page. */
export type RobotBox = "none" | "unticked" | "ticked" | "puzzle";

/** A tab of the export browser, as a job drives it. */
export interface PageDriver {
  /** The tab's DevTools target, by which a stop shows it to its owner (ownerStop.ts). */
  readonly targetId: string;
  /** The address the tab is at, its origin and path alone: a query or fragment may hold tokens. */
  readonly place: () => string;
  /** Where the tab is, for a stop to know whose site that is (ownerStop.ts). */
  readonly where: () => Promise<Where>;
  /** The tab sent to `url`, and its load waited for. */
  readonly open: (url: string, loadMs: number) => Promise<void>;
  /** The labels of the text boxes and the names of the buttons the page shows now. */
  readonly shown: () => Promise<{ readonly boxes: readonly string[]; readonly buttons: readonly string[] }>;
  /** `text` typed, key by key, into the one shown text box whose label is `label` (exactly, ignoring case). */
  readonly type: (label: string, text: string) => Promise<void>;
  /** The one shown button called `name` (exactly, ignoring case) pressed. */
  readonly press: (name: string) => Promise<void>;
  /** What the page says, as a person reads it. */
  readonly text: () => Promise<string>;
  readonly robotBox: () => Promise<RobotBox>;
  /** The tab and its window put in front of the owner. */
  readonly front: () => Promise<void>;
  /** The tab closed and the connection let go. */
  readonly close: () => Promise<void>;
}

/** A page's address without its query or fragment. */
const placeOf = (page: Page): string => {
  const { origin, pathname } = new URL(page.url());
  return origin === "null" ? page.url().split(/[?#]/)[0]! : `${origin}${pathname}`;
};

const exact = (label: string) => new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");

async function robotFrames(page: Page, kind: "anchor" | "bframe"): Promise<Frame[]> {
  const shown: Frame[] = [];
  for (const frame of page.frames()) {
    if (!new RegExp(`/recaptcha/(api2|enterprise)/${kind}\\?`).test(frame.url())) continue;
    if (await frame.frameElement().then((element) => element.isVisible()).catch(() => false)) shown.push(frame);
  }
  return shown;
}

/** A new tab in the browser at 127.0.0.1:`port`. Rejects, closing nothing it did not open, when the browser does not answer. */
export async function drivePage(port: number, connectMs: number): Promise<PageDriver> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true, timeout: connectMs });
  let page: Page | null = null;
  let session: CDPSession;
  let targetId: string;
  try {
    const context: BrowserContext = browser.contexts()[0] ?? (await browser.newContext());
    page = await context.newPage();
    // A window behind the owner's own is kept believing it has the focus, or reCAPTCHA's box never answers a click.
    session = await context.newCDPSession(page);
    await session.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    ({ targetInfo: { targetId } } = (await session.send("Target.getTargetInfo")) as { targetInfo: { targetId: string } });
  } catch (error) {
    await browser.close().catch(() => {});
    throw error;
  }
  const tab = page;
  const one = async (role: "textbox" | "button", name: string) => {
    const found = tab.getByRole(role, { name: exact(name) });
    const count = await found.count();
    if (count !== 1) throw new Error(`the page shows ${count} ${role === "textbox" ? "text boxes" : "buttons"} called "${name}", not one`);
    return found;
  };
  return {
    targetId,
    place: () => placeOf(tab),
    where: () => whereOf((method) => session.send(method)),
    open: async (url, loadMs) => {
      await tab.goto(url, { waitUntil: "domcontentloaded", timeout: loadMs });
    },
    shown: async () => {
      const names = async (role: "textbox" | "button") => {
        const out: string[] = [];
        for (const one of await tab.getByRole(role).all()) {
          if (!(await one.isVisible().catch(() => false))) continue;
          const name = (await one.getAttribute("aria-label").catch(() => null)) ?? (await one.innerText().catch(() => "")) ?? "";
          const label = name || (await one.evaluate((node) => (node as HTMLInputElement).labels?.[0]?.innerText ?? "").catch(() => ""));
          out.push(label.trim());
        }
        return out;
      };
      return { boxes: await names("textbox"), buttons: await names("button") };
    },
    type: async (label, text) => {
      const box = await one("textbox", label);
      if (!(await box.isVisible())) throw new Error(`the box "${label}" is not shown`);
      await box.click();
      await box.pressSequentially(text, { delay: 60 });
    },
    press: async (name) => {
      const button = await one("button", name);
      if (!(await button.isVisible())) throw new Error(`the button "${name}" is not shown`);
      await button.click();
    },
    text: async () => tab.locator("body").innerText({ timeout: 10_000 }).catch(() => ""),
    robotBox: async () => {
      if ((await robotFrames(tab, "bframe")).length > 0) return "puzzle";
      for (const frame of await robotFrames(tab, "anchor")) {
        const box = frame.locator("#recaptcha-anchor");
        if (await box.isVisible()) return (await box.getAttribute("aria-checked")) === "true" ? "ticked" : "unticked";
      }
      return "none";
    },
    front: async () => {
      const session = await tab.context().newCDPSession(tab);
      const { windowId } = (await session.send("Browser.getWindowForTarget")) as { windowId: number };
      await session.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
      await tab.bringToFront();
    },
    close: async () => {
      await tab.close({ runBeforeUnload: false }).catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}
