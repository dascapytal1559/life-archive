// What the Safari lane (check.ts) does in one engine's page, through Playwright as a plain library: a Tab walk, a flow
// of clicks and keys, the faint text axe finds, what a phone's screen shows wrong, and how big an area answers a
// finger for each control on it. Each says what it saw and judges nothing; rules.ts judges. The functions passed to
// `evaluate` run in the page, so they use nothing from outside them.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { BrowserContext, Page } from "playwright-core";
import type { Flow, LanePage } from "./pages.ts";

/** The focused element as the lane names it, or null on nothing (the page itself): its tag, role, written tabindex and name, every digit a "#" so a clock's minute or a count never tells two runs apart. */
export type Focus = string | null;

/** In the page: the focused element, named (see Focus). */
const focusNow = (): string | null => {
  const element = document.activeElement;
  if (element === null || element === document.body || element === document.documentElement) return null;
  const name = (element.getAttribute("aria-label") || element.textContent || element.getAttribute("placeholder") || element.getAttribute("title") || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 40)
    .replace(/\d+/g, "#");
  const role = element.getAttribute("role");
  const tabindex = element.getAttribute("tabindex");
  return `${element.tagName.toLowerCase()}${role ? `[${role}]` : ""}${tabindex !== null ? `{tabindex=${tabindex}}` : ""} "${name}"`;
};

/** Waits until the page's animations have finished (a popup opening, a drawer sliding), for at most `most` ms; a page that never stops moving is let be. */
async function settle(page: Page, most = 1500): Promise<void> {
  await page
    .waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running" || animation.effect?.getComputedTiming().iterations === Infinity), undefined, {
      timeout: most,
      polling: 50,
    })
    .catch(() => undefined);
  await page.waitForTimeout(150);
}

/** What went wrong in a page while it was open: an error it threw that nothing caught, or one it wrote to the console. */
export interface PageTrouble {
  readonly errors: string[];
}

/**
 * Opens `path` of the server at `base` in a new page of `context`, once it has loaded and settled, with what it throws
 * and writes to the console as errors gathered as it goes.
 */
export async function openPage(context: BrowserContext, base: string, path: string): Promise<{ page: Page; trouble: PageTrouble }> {
  const page = await context.newPage();
  const trouble: PageTrouble = { errors: [] };
  page.on("pageerror", (error) => trouble.errors.push(`uncaught: ${String(error.message).split("\n")[0]!.slice(0, 200)}`));
  page.on("console", (message) => {
    if (message.type() === "error") trouble.errors.push(`console: ${message.text().split("\n")[0]!.slice(0, 200)}`);
  });
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page, 3000);
  return { page, trouble };
}

/** The controls a key (Tab, or Alt+Tab: Option-Tab) stops at from the page's start, in order, once each, until it comes round again. */
export async function walk(page: Page, key: "Tab" | "Alt+Tab"): Promise<Focus[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.focus();
  });
  const stops: Focus[] = [];
  const seen = new Set<string>();
  for (let press = 0; press < 400; press++) {
    await page.keyboard.press(key);
    const at = await page.evaluate(() => {
      const element = document.activeElement;
      const box = element?.getBoundingClientRect();
      return box ? `${Math.round(box.x + window.scrollX)},${Math.round(box.y + window.scrollY)}` : "";
    });
    const stop = await page.evaluate(focusNow);
    if (stop === null) {
      if (stops.length > 0) break;
      continue;
    }
    if (seen.has(`${stop}@${at}`)) break;
    seen.add(`${stop}@${at}`);
    stops.push(stop);
  }
  return stops;
}

/** Where a flow left the focus: after each step, the focused control, whether its ring shows, and how many layers are open. */
export interface FlowStepSeen {
  readonly focus: Focus;
  readonly ring: boolean;
  readonly layers: number;
}

export interface FlowSeen {
  readonly steps: FlowStepSeen[];
  /** Whether the focus ended on what the flow's first click pressed. */
  readonly onOpener: boolean;
  /** Why it could not be played (a control not found, say), or undefined. */
  readonly failed?: string;
}

/** Plays `flow` in `page`, opened at its path: each step, then where the focus is. */
export async function playFlow(page: Page, flow: Flow): Promise<FlowSeen> {
  const steps: FlowStepSeen[] = [];
  try {
    for (const [index, step] of flow.steps.entries()) {
      if ("click" in step) {
        const target = page.locator(step.click).first();
        // What the first click presses is marked, so the flow's end can say whether the focus is back on it.
        if (index === 0) await target.evaluate((element) => element.setAttribute("data-lane-opener", ""));
        await target.click({ timeout: 5000 });
      } else {
        await page.keyboard.press(step.key);
      }
      await settle(page);
      const focus = await page.evaluate(focusNow);
      const { ring, layers } = await page.evaluate((layer) => {
        const element = document.activeElement;
        // A layer counts while it is drawn: a pick list's list is left in the page, empty and not drawn, once it closes.
        const selector = ['[role="dialog"], [role="menu"], [role="listbox"], :popover-open', ...(layer ? [layer] : [])].join(", ");
        return {
          ring: element !== null && element !== document.body && element.matches(":focus-visible"),
          layers: [...document.querySelectorAll(selector)].filter((open) => open.checkVisibility()).length,
        };
      }, flow.layer);
      steps.push({ focus, ring, layers });
    }
    const onOpener = await page.evaluate(() => document.activeElement?.hasAttribute("data-lane-opener") === true);
    return { steps, onOpener };
  } catch (error) {
    return { steps, onOpener: false, failed: String((error as Error).message).split("\n")[0]!.slice(0, 160) };
  }
}

/** axe-core's own script, to put into a page. */
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

/**
 * The page's text below the standard contrast (axe's color-contrast rule): how many pieces, and their kinds, each
 * "<tag>.<first class> <colour> on <background> <size> <weight>". The pieces follow how many rows the made-up week
 * happens to hold; the kinds follow only how the page is drawn.
 */
export interface FaintSeen {
  readonly pieces: number;
  readonly kinds: string[];
}

/** Finds the page's faint text (see FaintSeen). */
export async function faintText(page: Page): Promise<FaintSeen> {
  await page.evaluate(AXE);
  return page.evaluate(async () => {
    type Node = { target: string[]; any: Array<{ data?: { fgColor?: string; bgColor?: string; fontSize?: string; fontWeight?: string } }> };
    const axe = (window as unknown as { axe: { run: (context: Document, options: object) => Promise<{ violations: Array<{ nodes: Node[] }> }> } }).axe;
    const result = await axe.run(document, { runOnly: ["color-contrast"], resultTypes: ["violations"] });
    const nodes = result.violations.flatMap((violation) => violation.nodes);
    const kinds = new Set<string>();
    for (const node of nodes) {
      const element = document.querySelector(node.target[0] ?? "");
      const data = node.any[0]?.data ?? {};
      const className = typeof element?.className === "string" ? (element.className.trim().split(/\s+/)[0] ?? "") : "";
      kinds.add(`${element?.tagName.toLowerCase() ?? "?"}.${className} ${data.fgColor} on ${data.bgColor} ${data.fontSize} ${data.fontWeight}`);
    }
    return { pieces: nodes.length, kinds: [...kinds].sort() };
  });
}

/** What a phone's screen shows wrong on a page: how far it scrolls sideways, and what sticks out past its edges where nothing scrolls. */
export interface PhoneSeen {
  /** How many pixels wider than the screen the page is (0 when it fits). */
  readonly overflow: number;
  /** The elements drawn past the screen's left or right edge that no scrolling box of theirs holds, named (at most ten). */
  readonly outside: string[];
}

/** Measures a page opened at a phone's size (see PhoneSeen). */
export async function phoneLayout(page: Page): Promise<PhoneSeen> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const overflow = Math.max(0, document.documentElement.scrollWidth - width);
    /**
     * Whether a box of its own scrolls sideways and fits the screen, so what is past the screen's edge is reached by
     * scrolling it (a table's columns, a strip of tabs). A box that clips it instead (overflow hidden) cuts it off: that
     * is a break, unless what clips it is off the screen too.
     */
    const held = (element: Element): boolean => {
      for (let up = element.parentElement; up !== null && up !== document.body; up = up.parentElement) {
        const scrolls = /auto|scroll/.test(getComputedStyle(up).overflowX);
        if (!scrolls) continue;
        const box = up.getBoundingClientRect();
        return box.left >= -1 && box.right <= width + 1;
      }
      return false;
    };
    const outside: string[] = [];
    for (const element of document.body.querySelectorAll("*")) {
      const box = element.getBoundingClientRect();
      // Nothing to see: an empty box, or text kept for a screen reader alone (one pixel, clipped).
      if (box.width <= 1 || box.height <= 1) continue;
      if (box.right <= width + 1 && box.left >= -1) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.position === "fixed" || element.closest('[aria-hidden="true"], [hidden], [inert]')) continue;
      if (held(element)) continue;
      const name = `${element.tagName.toLowerCase()}${element.className && typeof element.className === "string" ? `.${element.className.trim().split(/\s+/)[0]}` : ""}`;
      if (!outside.includes(name)) outside.push(name);
      if (outside.length >= 10) break;
    }
    return { overflow, outside };
  });
}

/** What a tap on the console's page button at a phone's foot (the rail as a dropdown) gave: whether the list opened, and its screen measured as a page's is. */
export interface PhoneMenuSeen {
  readonly opened: boolean;
  readonly seen: PhoneSeen;
  /** Why the tap could not be made, or undefined. */
  readonly failed?: string;
}

/**
 * Taps the console's page button and measures what opened. A page that should have one (`pageList`) and has none is
 * seen as a list that did not open; one that should not (friend-map's own page) and has none answers null.
 */
export async function phoneMenu(page: Page, pageList: boolean): Promise<PhoneMenuSeen | null> {
  const button = page.locator("button.console__page").first();
  if ((await button.count()) === 0) return pageList ? { opened: false, seen: { overflow: 0, outside: [] }, failed: "no page button" } : null;
  try {
    await button.tap({ timeout: 5000 });
  } catch (error) {
    return { opened: false, seen: { overflow: 0, outside: [] }, failed: String((error as Error).message).split("\n")[0]!.slice(0, 160) };
  }
  await settle(page);
  const opened = await page.evaluate(() => document.querySelector('[role="dialog"]') !== null);
  return { opened, seen: await phoneLayout(page) };
}

/** How a control stands under the seam's touch sheet (viewer/ui/touch.css): which of the two sizes its area takes, or that it holds no area of the sheet's. */
export type TapTier = "common" | "common, close up and down" | "rare" | "unmarked";

/** A control a finger presses on a phone's page, and the area that answers a tap for it. */
export interface TapSeen {
  /** What it is: its tag and its first class, or its part where it has no class ("button.cal-face", "a[tab]"). */
  readonly what: string;
  /**
   * Its tier, as the page's own sheets say it: common or rare where it holds an area of the seam's (its `--touch-size`
   * is the skin's `--c-touch` or `--c-touch-small`), a common one "close up and down" where its sheet says a reach that
   * way (`--touch-block` or either of its sides: room there is scarce), and unmarked where it holds none.
   */
  readonly tier: TapTier;
  /** How wide and how tall its tier asks its area to be, in px, by the page's own tokens; an unmarked control is asked the small size. */
  readonly asksWide: number;
  readonly asksTall: number;
  /** How wide and how tall the area is that answers for it, walked a pixel at a time through a point of it, and no further than twice the common size. */
  readonly wide: number;
  readonly tall: number;
}

/**
 * Measures the tap area of every control on a page opened at a phone's size and by touch (see TapSeen): each button,
 * link, field and label of a field that is drawn, can act, and is not inside another. A link in a sentence is left
 * out (it is as tall as its line, WCAG 2.2's own exception), and so is a control nothing answers for where it stands
 * (under a bar, in a drawer off the screen). Each is brought into sight first, so the page ends scrolled: measure a
 * page of its own.
 */
export async function tapAreas(page: Page): Promise<TapSeen[]> {
  return page.evaluate(() => {
    const PRESSED = 'button, a[href], summary, label, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="radio"]';
    const px = (value: string): number => Number.parseFloat(value) || 0;
    const root = getComputedStyle(document.documentElement);
    // The skin's two sizes; a page with neither (none of this project's) is held to Apple's.
    const COMMON = px(root.getPropertyValue("--c-touch")) || 44;
    const SMALL = px(root.getPropertyValue("--c-touch-small")) || 28;
    const FAR = COMMON * 2;
    const taps: TapSeen[] = [];
    for (const element of document.body.querySelectorAll<HTMLElement>(PRESSED)) {
      if (!element.isConnected || element.parentElement?.closest(PRESSED)) continue;
      if (element.matches(':disabled, [aria-disabled="true"], [data-disabled]') || element.closest('[aria-hidden="true"], [hidden], [inert]')) continue;
      if (element instanceof HTMLLabelElement && element.control === null) continue;
      if (!element.checkVisibility({ visibilityProperty: true })) continue;
      const style = getComputedStyle(element);
      // A link in a sentence: as tall as its line of text.
      if (element.tagName === "A" && style.display === "inline" && [...(element.parentElement?.childNodes ?? [])].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue;
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      const box = element.getBoundingClientRect();
      // Nothing to press: an empty box, or a field kept for a screen reader alone (one pixel, clipped).
      if (box.width <= 1 || box.height <= 1) continue;
      const mine = (x: number, y: number): boolean => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && (hit === element || element.contains(hit));
      };
      const from = [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]].map(([x, y]) => [box.left + box.width * x!, box.top + box.height * y!] as const).find(([x, y]) => mine(x, y));
      if (from === undefined) continue;
      const [x, y] = from;
      const reach = (stepX: number, stepY: number): number => {
        let far = 0;
        while (far < FAR && mine(x + stepX * (far + 1), y + stepY * (far + 1))) far++;
        return far;
      };
      const size = px(style.getPropertyValue("--touch-size"));
      const close = ["--touch-block", "--touch-block-start", "--touch-block-end"].some((name) => style.getPropertyValue(name).trim() !== "");
      const tier: TapTier = size === 0 ? "unmarked" : size === SMALL ? "rare" : close ? "common, close up and down" : "common";
      const className = typeof element.className === "string" ? (element.className.trim().split(/\s+/)[0] ?? "") : "";
      const part = element.getAttribute("data-part");
      taps.push({
        what: `${element.tagName.toLowerCase()}${className ? `.${className}` : part ? `[${part}]` : ""}`,
        tier,
        asksWide: tier === "common" || tier === "common, close up and down" ? COMMON : SMALL,
        asksTall: tier === "common" ? COMMON : SMALL,
        wide: Math.min(FAR, reach(-1, 0) + 1 + reach(1, 0)),
        tall: Math.min(FAR, reach(0, -1) + 1 + reach(0, 1)),
      });
    }
    return taps;
  });
}
