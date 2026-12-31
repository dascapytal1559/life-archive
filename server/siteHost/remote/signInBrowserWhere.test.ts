// The sign-in loop (signIn.ts) as it runs live (signInBrowser.test.ts says how): where a login is typed, by its seal
// (its website, and its pages when the seal lists some; never another site, never a frame), and a look with no login
// in hand, which types nothing. A real browser and made-up pages (server/fixtures/madeUpSignIn.ts).

import { afterAll, beforeAll, describe, expect, onTestFinished } from "vitest";
import type { NoHeadlessBrowser } from "../../fixtures/headlessBrowser.ts";
import { inLab, type SignInLab, signInLab, SOON, TIMES } from "../../fixtures/signInLab.ts";
import { onItsSite } from "./signIn.ts";

let lab: SignInLab | NoHeadlessBrowser | undefined;
const page = inLab(() => lab);

beforeAll(async () => {
  lab = await signInLab();
}, 60_000);
afterAll(() => (lab && "close" in lab ? lab.close() : undefined));

describe("where a login is typed", () => {
  page("approved for the website: with no pages sealed, on any page of its origins", async ({ open, tab, password, site }) => {
    await open(`${site.origin}/account/sign-in?shape=together`);
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", page: `${site.origin}/account/sign-in`, typed: ["username", "password"] });
  });

  page("tightened to the pages its seal lists: nothing is typed on another page of the site", async ({ open, tab, password, received, site }) => {
    await open(`${site.origin}/account/sign-in?shape=together`);
    expect(await tab.login(password({ paths: [/^\/i\/flow\/login$/] }), { ...TIMES, ...SOON })).toMatchObject({ status: "stopped", typed: [], why: `the tab is at a page of ${site.origin} its login is not for` });
    expect(received()).toEqual([]);
  });

  page("tightened to pages, a sign-in whose page renames itself needs each name sealed", async ({ open, tab, password, received }) => {
    await open("shape=two-screens");
    expect(await tab.login(password({ paths: [/^\/i\/flow\/login$/] }), { ...TIMES, ...SOON })).toMatchObject({ status: "stopped", typed: [] });
    expect(received()).toEqual([]);
    await open("shape=two-screens");
    expect(await tab.login(password({ paths: [/^\/i\/flow\/login$/, /^\/i\/jf\/onboarding\/web$/] }), TIMES)).toMatchObject({ status: "accepted", typed: ["username", "password"] });
  });

  page("never on another site, however its page looks: a stop at once", async ({ open, tab, password, received, site }) => {
    const other = site.origin.replace("127.0.0.1", "localhost");
    await open(`${other}/i/flow/login?shape=together`);
    const started = Date.now();
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "stopped", typed: [], why: `the tab is at ${other}, not an address its login is for` });
    expect(Date.now() - started).toBeLessThan(TIMES.firstMs / 2);
    expect(received()).toEqual([]);
  });

  page("a page that moves on to the sign-in page is waited for", async ({ open, tab, password, site }) => {
    await open(`${site.origin}/start?draw=400&then=${encodeURIComponent(site.page("shape=password-only"))}`);
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", page: `${site.origin}/i/flow/login`, typed: ["password"] });
  });

  page("never in a frame", async ({ open, tab, password, received }) => {
    await open("shape=framed");
    const answer = await tab.login(password(), { ...TIMES, ...SOON });
    expect(answer).toMatchObject({ status: "stopped", typed: [], why: "the page shows no sign-in box: no sign-in box a person could use in the page's own document (it holds a frame, where the bridge never reads or types)" });
    expect(answer.shows).toContain('unusable password box "Password" (not shown, in a frame)');
    expect(received()).toEqual([]);
  });
});

// The owner is told which site asks, so what one asks is never put to them as another's (docs/data.md's "A stop on your phone").
describe("whose site a tab is at", () => {
  page("is read by its registered name, so a neighbour on a name many share is another site, and a site's own other hosts are not", async ({ tab }) => {
    const { cdp, sessionId } = tab.devtools();
    // Every address answers with a page of this test's: nothing is asked of the network.
    const off = cdp.on("Fetch.requestPaused", sessionId, ({ requestId }) => void cdp.send("Fetch.fulfillRequest", { requestId, responseCode: 200, body: "" }, sessionId));
    await cdp.send("Fetch.enable", {}, sessionId);
    onTestFinished(async () => {
      await cdp.send("Fetch.disable", {}, sessionId);
      off();
    });
    for (const [origin, address, same] of [
      ["https://login.example.com", "https://verify.example.com/check", true],
      ["https://login.example.com", "https://example.com/", true],
      ["https://login.example.com", "http://login.example.com/", false],
      ["https://login.example.com", "https://login.example.com.elsewhere.example/", false],
      ["https://www.example.com.au", "https://id.example.com.au/", true],
      ["https://www.example.com.au", "https://www.another-example.com.au/", false],
      ["https://example-one.id.au", "https://example-two.id.au/", false],
      ["https://example-one.github.io", "https://example-two.github.io/", false],
      ["https://example-one.github.io", "https://github.io/", false],
      // Others register under s3.amazonaws.com; amazonaws.com, above it, is Amazon's own name, and no customer's.
      ["https://example-one.s3.amazonaws.com", "https://amazonaws.com/", false],
      ["https://example-one.s3.amazonaws.com", "https://example-two.s3.amazonaws.com/", false],
      ["http://10.1.0.5:81", "http://10.1.0.5:82/", true],
      ["http://10.1.0.5", "http://10.2.0.5/", false],
      ["https://login.example.com", "about:blank", false],
    ] as const) {
      // A site's own name is learned at it, as a sign-in begins there.
      await cdp.send("Page.navigate", { url: origin }, sessionId);
      await tab.where();
      await cdp.send("Page.navigate", { url: address }, sessionId);
      const where = await tab.where();
      expect(where.address, address).toBe(address);
      expect(onItsSite({ origins: [origin], domains: tab.registered([origin]) }, where), `${origin}, at ${address}`).toBe(same);
    }
    // Never at its sign-in, so its name was told by nobody: its own host is all that is known of it.
    await cdp.send("Page.navigate", { url: "https://verify.example.net/" }, sessionId);
    const unseen = ["https://login.example.net"];
    expect(onItsSite({ origins: unseen, domains: tab.registered(unseen) }, await tab.where())).toBe(false);
  });
});

describe("a look, with no login in hand", () => {
  page("says what the page asks for, and types nothing", async ({ open, tab, password, received, values, site }) => {
    await open("shape=two-screens");
    const { origins, paths } = password();
    expect(await tab.asks({ origins, paths }, { kind: "password" }, TIMES)).toEqual({
      ready: true,
      asks: "username",
      why: "one usable username box, and no usable password box",
      page: `${site.origin}/i/jf/onboarding/web`,
      shows: 'usable username box "Email or username" in the dialog "Log in to Made-up"; unusable password box "password" (not shown, inert) in the dialog "Log in to Made-up"',
    });
    expect(received()).toEqual([]);
    expect(await values()).toMatchObject({ u: "" });
  });

  page("a page that asks nothing is not ready: no login would be handed over for it", async ({ open, tab, password, site }) => {
    await open(`${site.origin}/home`);
    const { origins, paths } = password();
    expect(await tab.asks({ origins, paths }, { kind: "password" }, { ...TIMES, ...SOON })).toMatchObject({ ready: false, asks: "nothing", why: "the page shows no sign-in box: no sign-in box a person could use" });
  });

  page("a sign-up's page is not a sign-in's", async ({ open, tab, password }) => {
    await open("shape=sign-up");
    const { origins, paths } = password();
    expect(await tab.asks({ origins, paths }, { kind: "password" }, { ...TIMES, ...SOON })).toMatchObject({ ready: false, asks: "unclear", why: "what the page asks for is unclear: the page asks for a new password: a sign-up or a reset, not a sign-in" });
  });
});
