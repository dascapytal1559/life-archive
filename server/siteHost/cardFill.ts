// The card fill, this machine's half (docs/site-host.md's "The card fill"): a one-time card typed into the checkout tab
// where the owner's agent filled the cart, by the bridge's own checks (remote/cardFill.ts). A module hands it the card it
// holds in memory (the purchases module's, from Link) and where the purchase was approved for; the answer says which
// boxes were filled, never with what.
//
// The browser is the export browser alone, while an agent's session holds it (exportBrowser/agents.ts; docs/data.md's
// "The agents' browser"), reached at its DevTools on loopback. The owner's own everyday Chrome is never looked in: he
// does not let it be remotely debugged, and each try at it would raise a prompt on his screen. The tab is the one open
// at the address the agent names, on the purchase's own origin; the fill is refused when no session holds the browser
// or it has no such tab, and lets the tab go as it found it.
//
// The fill has deadlines (CARD_FILL_DEADLINES): the browser lets the connection in within a while, and answers each
// request within a few seconds (a frozen tab does not). Past either, the connection ends and nothing more is sent, so
// the fill is refused rather than left waiting (purchases_pay holds the purchases' one lock while it fills), never
// typing on after it gave up; a box typed before is cleared, or the refusal names it.

import { Data } from "effect";
import { archiveFolder } from "../dataHome.ts";
import { liveSession } from "../exportBrowser/agents.ts";
import { answering, type ExportBrowser, exportBrowser } from "../exportBrowser/browser.ts";
import { Tab } from "./remote/browser.ts";
import { type CardFilled, type CardRule, type OneTimeCard, RefusedOnceTyped } from "./remote/cardFill.ts";
import { type CdpDeadlines, Refused } from "./remote/cdp.ts";

export type { CardBox, CardFilled, CardRule, OneTimeCard } from "./remote/cardFill.ts";

/** How long the fill waits for the browser (cdp.ts's CdpDeadlines): to let the connection in, and to answer each request. */
export const CARD_FILL_DEADLINES = { openMs: 30_000, answerMs: 10_000 } as const satisfies CdpDeadlines;

/**
 * Why a card was not typed, said as it is: every box it typed before it was refused is cleared when this is answered, or
 * it says which box could not be. `typed` says whether any of the card reached a box of the page before the refusal.
 */
export class CardFillRefused extends Data.TaggedError("CardFillRefused")<{ readonly message: string; readonly typed: boolean }> {}

/**
 * The DevTools address of the browser to look for the checkout in: the export browser (the archive's, unless a test's),
 * only while an agent's session holds it, since the browser a job holds is that job's alone. Refused when none does, or
 * when its DevTools does not answer.
 */
export async function checkoutBrowser(browser: ExportBrowser = exportBrowser(archiveFolder())): Promise<string> {
  const session = await liveSession(browser);
  if (!session) throw new CardFillRefused({ message: "no agent's session holds the export browser, the one browser a card is typed in: take it (npm run export-browser -- take --for <agent>), open the checkout there, and give its address", typed: false });
  const socket = await answering(browser);
  if (!socket) throw new CardFillRefused({ message: `${session.for}'s session holds the export browser, but its DevTools does not answer`, typed: false });
  return socket;
}

/**
 * The tab to fill, of `pages` (of the browser `where` names): the one open at `address` exactly, else the one open at
 * its origin and path; refused when none is, more than one is, or it is not on one of the purchase's origins.
 */
export function chooseCheckout(pages: ReadonlyArray<{ targetId: string; url: string }>, address: string, origins: readonly string[], where = "the export browser"): string {
  let wanted: URL;
  try {
    wanted = new URL(address);
  } catch {
    throw new Refused(`${address.slice(0, 100)} is no address`);
  }
  if (!origins.includes(wanted.origin)) throw new Refused(`${wanted.origin} is not the checkout the purchase was approved for`);
  const exact = pages.filter((page) => page.url === address);
  const place = (url: string) => {
    try {
      const at = new URL(url);
      return at.origin + at.pathname;
    } catch {
      return "";
    }
  };
  const near = exact.length > 0 ? exact : pages.filter((page) => place(page.url) === wanted.origin + wanted.pathname);
  if (near.length === 0) throw new Refused(`no tab of ${where} is open at ${wanted.origin + wanted.pathname}`);
  if (near.length > 1) throw new Refused(`${near.length} tabs of ${where} are open at ${wanted.origin + wanted.pathname}: close all but the checkout`);
  return near[0]!.targetId;
}

/**
 * `card` typed into the tab open at `address` of the export browser (checkoutBrowser; the browser at the DevTools address
 * `socket`, when one is given), only where `rule` allows (remote/cardFill.ts), within CARD_FILL_DEADLINES (see the top):
 * the boxes filled, or CardFillRefused saying why, every box it typed cleared first (or which could not be). Nothing is
 * sent: his agent places the order.
 */
export async function fillCard(card: OneTimeCard, address: string, rule: CardRule, socket?: string): Promise<CardFilled> {
  let tab: Tab | null = null;
  try {
    tab = await Tab.chosenTab(socket ?? (await checkoutBrowser()), (pages) => chooseCheckout(pages, address, rule.origins, socket ? "the browser" : undefined), CARD_FILL_DEADLINES);
    return await tab.fillCard(card, rule);
  } catch (error) {
    if (error instanceof Refused) throw new CardFillRefused({ message: error.message, typed: error instanceof RefusedOnceTyped });
    throw error;
  } finally {
    tab?.detach();
  }
}
