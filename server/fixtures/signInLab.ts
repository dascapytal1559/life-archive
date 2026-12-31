// The sign-in lab, for the tests that run the sign-in loop as it runs live (server/siteHost/remote/signInBrowser.test.ts
// and the files beside it that it names, a family of shapes each): a real browser (headlessBrowser.ts), the made-up
// website's sign-in pages (madeUpSignIn.ts), and the bridge's own Tab attached over DevTools, as it attaches to the
// export browser. Nothing of anyone's: a scratch profile, made-up pages on this machine, made-up logins.

import { it } from "vitest";
import { Tab } from "../siteHost/remote/browser.ts";
import type { SavedLogin } from "../siteHost/remote/seal.ts";
import type { SignInTimes } from "../siteHost/remote/signIn.ts";
import { headlessBrowser, type NoHeadlessBrowser } from "./headlessBrowser.ts";
import { madeUpSignInSite, type MadeUpSite, type Received } from "./madeUpSignIn.ts";

export const USERNAME = "ada_sample";
export const PASSWORD = "made-up Passw0rd!";
/** A made-up PIN (digits of a number set aside for fiction). */
export const PIN = "491570";

/**
 * The loop's waits for pages that answer in milliseconds: deadlines long enough for a busy machine, since a sign-in that
 * works never waits one out, and short looks. A test of a stop that only a deadline brings adds SOON.
 */
export const TIMES: SignInTimes = { firstMs: 8000, stepMs: 8000, quietMs: 150, everyMs: 25, buttonMs: 200, selfSendMs: 150 };
export const SOON: Pick<SignInTimes, "firstMs" | "stepMs"> = { firstMs: 600, stepMs: 600 };

export interface SignInLab {
  readonly site: MadeUpSite;
  readonly tab: Tab;
  /** The browser's DevTools port. */
  readonly port: number;
  /** The tab opened at the site's sign-in page of `query`, or at the address `query` is; what the site was sent before is forgotten. */
  readonly open: (query: string) => Promise<void>;
  /** What the site was sent since the page was opened. */
  readonly received: () => Received[];
  /** What each box of the page, or of the one frame of another site's it shows, holds now, by its id, else its name, else its label. */
  readonly values: (where?: "page" | "iframe") => Promise<Record<string, string>>;
  /** Whether the mouse is over a box in the one frame of another site's the page shows. Chrome sends a click into a frame only once it has drawn it in its place, later than the frame's own page is there to be read: until then the frame takes the focus and none of its boxes does. */
  readonly overFramedBox: () => Promise<boolean>;
  /** A password's login for the site: sealed for any page of it unless `more` lists some. */
  readonly password: (more?: Partial<SavedLogin>) => SavedLogin;
  /** A PIN's login for the site's restore dialog. */
  readonly pin: (more?: Partial<SavedLogin>) => SavedLogin;
  readonly close: () => Promise<void>;
}

/** The lab, started; or why this machine has none (no headless engine downloaded). */
export async function signInLab(): Promise<SignInLab | NoHeadlessBrowser> {
  const browser = await headlessBrowser();
  if ("absent" in browser) return browser;
  const site = await madeUpSignInSite();
  const tab = await Tab.attach(browser.endpoint, null, null);
  return {
    site,
    tab,
    port: Number(browser.endpoint.split(":")[1]),
    open: async (query) => {
      const said = await tab.navigate(/^https?:/.test(query) ? query : site.page(query));
      if (said.refusal) throw new Error(`the made-up page did not open: ${said.refusal}`);
      site.received();
    },
    received: site.received,
    values: (where) => browser.evaluate(`Object.fromEntries([...document.querySelectorAll("input")].map((box) => [box.id || box.name || box.getAttribute("aria-label"), box.value]))`, where) as Promise<Record<string, string>>,
    overFramedBox: () => browser.evaluate(`document.querySelector("input:hover") !== null`, "iframe") as Promise<boolean>,
    password: (more = {}) => ({ kind: "password", origins: [site.origin], paths: [], dialog: null, username: USERNAME, secret: PASSWORD, ...more }),
    pin: (more = {}) => ({ kind: "pin", origins: [site.origin], paths: [], dialog: /^Enter your PIN to restore your chats$/, username: null, secret: PIN, ...more }),
    close: async () => {
      tab.detach();
      await site.close();
      await browser.close();
    },
  };
}

/**
 * `it`, for a test that needs the lab `lab()` gives: on a machine with no headless engine the test is skipped, saying
 * how to get one, never failed.
 */
export const inLab = (lab: () => SignInLab | NoHeadlessBrowser | undefined) => (name: string, run: (lab: SignInLab) => Promise<void>) =>
  it(name, async ({ skip }) => {
    const here = lab();
    if (!here || "absent" in here) return skip(here?.absent ?? "the lab did not start");
    await run(here);
  });
