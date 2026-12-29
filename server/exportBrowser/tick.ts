// reCAPTCHA's "I'm not a robot" box, ticked for an agents' session (docs/data.md's "The agents' browser"):
// chrome-devtools-axi cannot see the box inside its frame, so Playwright clicks it, once. For an
// agents' session it connects through the agents' door, not DevTools' own port (a job that holds the browser, as the
// gift cards' balance checker does, drives it at that port instead), so a sign-in's fence (fence.ts) cuts and holds it as it does the agent's own tools. A
// puzzle is the owner's: nothing here answers one, and nothing here hides that a program clicked.
//
// A plain native helper (docs/effect.md, "Which side of the rule"): one connection, closed however the tick ends.

import type { Frame, Locator, Page } from "playwright-core";

/** How long the box is given to show on the page, before there is said to be none. */
const FIND_MS = 10_000;
/** How long a click is given to end in a tick or a puzzle. */
const ANSWER_MS = 30_000;
/** How often the page is looked at while either is waited for. */
const LOOK_MS = 200;

interface Box {
  readonly page: Page;
  readonly box: Locator;
  readonly ticked: boolean;
}

/** A page's address without its query or fragment, which may hold tokens. */
const placeOf = (page: Page): string => {
  const { origin, pathname } = new URL(page.url());
  return origin === "null" ? page.url().split(/[?#]/)[0]! : `${origin}${pathname}`;
};

/** The page's frames of reCAPTCHA's `kind` (its box's "anchor", its puzzle's "bframe") that the page shows. */
async function shownFrames(page: Page, kind: "anchor" | "bframe"): Promise<Frame[]> {
  const shown: Frame[] = [];
  for (const frame of page.frames()) {
    if (!new RegExp(`/recaptcha/(api2|enterprise)/${kind}\\?`).test(frame.url())) continue;
    // A frame may leave the page between being listed and looked at.
    if (await frame.frameElement().then((element) => element.isVisible()).catch(() => false)) shown.push(frame);
  }
  return shown;
}

/** The boxes on `pages` now. An invisible reCAPTCHA has its frame and no box, so it is none. */
async function boxesOn(pages: readonly Page[]): Promise<Box[]> {
  const boxes: Box[] = [];
  for (const page of pages) {
    for (const frame of await shownFrames(page, "anchor")) {
      const box = frame.locator("#recaptcha-anchor");
      if (await box.isVisible()) boxes.push({ page, box, ticked: (await box.getAttribute("aria-checked")) === "true" });
    }
  }
  return boxes;
}

/** `look` asked until it answers something, or `ms` have passed (null). */
async function waitFor<T>(look: () => Promise<T | null>, ms: number): Promise<T | null> {
  const until = Date.now() + ms;
  for (;;) {
    const found = await look();
    if (found !== null || Date.now() >= until) return found;
    await new Promise((done) => setTimeout(done, LOOK_MS));
  }
}

const puzzle = (page: Page) =>
  new Error(`a puzzle is up at ${placeOf(page)}: it is the owner's to solve. Never answer it: leave the tab on it and ask him.`);

export interface TickOptions {
  /** Part of the address of the tab to look at, for when more than one tab has a box. */
  readonly address?: string;
  /** How long a connection waits to be let through the door (shut while a sign-in is typed). */
  readonly connectMs: number;
}

/**
 * The one unticked box of the browser behind the door at 127.0.0.1:`door` ticked: what happened, in words. Throws, in
 * words for the agent, when there is no box, when tabs have to be told apart, when a puzzle comes up, and when the box
 * does not tick.
 */
export async function tickBox(door: number, options: TickOptions): Promise<string> {
  const { chromium } = await import("playwright-core");
  // noDefaults: Playwright would otherwise take over the browser's downloads folder for as long as it is connected.
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${door}`, { noDefaults: true, timeout: options.connectMs });
  try {
    const wanted = options.address ?? "";
    const pages = () => browser.contexts().flatMap((context) => context.pages()).filter((page) => page.url().includes(wanted));
    const boxes = await waitFor(async () => {
      const found = await boxesOn(pages());
      return found.length > 0 ? found : null;
    }, FIND_MS);
    if (!boxes) {
      throw new Error(`no "I'm not a robot" box (reCAPTCHA's) is shown ${wanted ? `in a tab whose address holds ${wanted}` : "in any tab"}`);
    }
    const unticked = boxes.filter((one) => !one.ticked);
    if (unticked.length === 0) return `the box at ${placeOf(boxes[0]!.page)} is ticked already`;
    const tabs = [...new Set(unticked.map((one) => one.page))];
    if (tabs.length > 1) {
      throw new Error(`more than one tab has an unticked box (${tabs.map(placeOf).join(", ")}): name one by part of its address (tick <part>)`);
    }
    const { page, box } = unticked[0]!;
    const puzzled = async () => (await shownFrames(page, "bframe")).length > 0;
    if (await puzzled()) throw puzzle(page);
    await box.click({ timeout: ANSWER_MS });
    const answer = await waitFor(async () => {
      if ((await box.getAttribute("aria-checked")) === "true") return "ticked";
      return (await puzzled()) ? "puzzle" : null;
    }, ANSWER_MS);
    if (answer === "puzzle") throw puzzle(page);
    if (answer === null) throw new Error(`the box at ${placeOf(page)} was clicked and did not tick within ${ANSWER_MS / 1000} seconds: look at the tab`);
    return `ticked the "I'm not a robot" box at ${placeOf(page)}`;
  } finally {
    await browser.close();
  }
}
