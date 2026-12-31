// The sign-in loop (signIn.ts) as it runs live: the bridge's own Tab, attached over DevTools to a real browser, signing
// in to a made-up website whose pages are shaped as X's were recorded to be (server/fixtures/madeUpSignIn.ts): a
// username alone, then the password on a later screen, with a see-through password box on the first screen and the
// username greyed out beside the password on the second. No imitation of DevTools: what the browser says of a page is
// what the loop reads. Where a login may be typed, and a look with none in hand, are signInBrowserWhere.test.ts's; the
// other shapes signInBrowserShapes.test.ts's, and a PIN's dialog signInBrowserPin.test.ts's: a file a family, each with
// a browser of its own, so that none is long on a busy machine.
//
// The two failures of December 2026 are held here by what they were: "Element is not focusable" (the greyed-out
// username box typed into), and "does not show exactly one username box" (a form not yet drawn).

import { afterAll, beforeAll, describe, expect } from "vitest";
import type { NoHeadlessBrowser } from "../../fixtures/headlessBrowser.ts";
import { inLab, PASSWORD, type SignInLab, signInLab, SOON, TIMES, USERNAME } from "../../fixtures/signInLab.ts";

let lab: SignInLab | NoHeadlessBrowser | undefined;
const page = inLab(() => lab);

beforeAll(async () => {
  lab = await signInLab();
}, 60_000);
afterAll(() => (lab && "close" in lab ? lab.close() : undefined));

describe("a username first, then the password on a later screen", () => {
  page("types the username, waits for the password screen, types the password once, and is accepted when the page moves on", async ({ open, tab, password, received, site }) => {
    await open("shape=two-screens");
    const said: string[] = [];
    const answer = await tab.login(password(), { ...TIMES, say: (line) => said.push(line) });
    // The address is the one the page gave itself as it drew, as X does.
    expect(answer).toEqual({ status: "accepted", page: `${site.origin}/i/jf/onboarding/web`, after: `${site.origin}/home`, typed: ["username", "password"], typedOn: [`${site.origin}/i/jf/onboarding/web`], why: "the page took the password and moved on" });
    expect(received()).toEqual([{ what: "username", value: USERNAME }, { what: "password", value: PASSWORD }]);
    // The greyed-out username box beside the password was never typed into: the password alone was, on that screen.
    expect(said).toEqual(['the page asks for a username: typed into "Email or username" and sent', 'the page asks for a password: typed into "Password" and sent']);
  });

  page("waits for a form drawn late and a site slow to answer, instead of reading a page not yet there", async ({ open, tab, password, received }) => {
    await open("shape=two-screens&draw=700&check=500");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", typed: ["username", "password"] });
    expect(received().map((one) => one.what)).toEqual(["username", "password"]);
  });

  page("a site that says it is signing in, its boxes left on, is waited for to its next screen: never taken for a refusal, nothing sent twice", async ({ open, tab, password, received }) => {
    // "Signing in…" stays for many looks (check=400) before each next screen.
    await open("shape=two-screens&progress=1&check=400");
    expect(await tab.login(password(), { ...TIMES, alerts: "page" })).toMatchObject({ status: "accepted", typed: ["username", "password"] });
    expect(received()).toEqual([{ what: "username", value: USERNAME }, { what: "password", value: PASSWORD }]);
  });

  page("answers a second username screen, into two boxes at most", async ({ open, tab, password, received }) => {
    await open("shape=two-screens&again=1");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", typed: ["username", "username", "password"] });
    expect(received().map((one) => one.what)).toEqual(["username", "username", "password"]);
  });

  page("stops at a second screen that takes an email address alone when the saved username is not one", async ({ open, tab, password, received }) => {
    await open("shape=two-screens&again=email");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "stopped", typed: ["username"], why: "the page asks for an email address, and the saved username is not one" });
    expect(received()).toEqual([{ what: "username", value: USERNAME }]);
  });

  page("a username the site refuses: a stop that says the username was typed, with the page's words and never the username", async ({ open, tab, password, received }) => {
    // The refusal gives back the same form at once (check=0), faster than a look: only the page's words say it answered,
    // and the page changing no more after them is the stop (a short deadline).
    await open("shape=two-screens&reject=1&check=0");
    const answer = await tab.login(password(), { ...TIMES, stepMs: SOON.stepMs, alerts: "page" });
    expect(answer).toMatchObject({ status: "stopped", typed: ["username"], why: "the page asks again for the username it was given (not accepted?)" });
    expect(answer.shows).toContain('it says "Sorry, we could not find the account (the username)."');
    expect(JSON.stringify(answer)).not.toContain(USERNAME);
    expect(received()).toEqual([{ what: "username", value: USERNAME }]);
  });

  page("a wrong password is typed once, never again: a stop with the page's words, the box left empty", async ({ open, tab, password, received, values }) => {
    await open("shape=two-screens&wrong=1");
    const answer = await tab.login(password(), { ...TIMES, alerts: "page" });
    expect(answer).toMatchObject({ status: "stopped", typed: ["username", "password"], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice" });
    expect(answer.shows).toContain('usable password box "Password"');
    expect(answer.shows).toContain('unusable username box "Username" (takes no focus, switched off)');
    expect(answer.shows).toContain('it says "Wrong password."');
    expect(JSON.stringify(answer)).not.toContain(PASSWORD);
    expect(received().filter((one) => one.what === "password")).toHaveLength(1);
    expect((await values()).pw).toBe("");
  });

  page("an alert outside the sign-in's own form is not read unless the page is one its owner named", async ({ open, tab, password }) => {
    await open("shape=two-screens&wrong=1");
    const answer = await tab.login(password(), TIMES);
    expect(answer.status).toBe("stopped");
    expect(answer.shows).not.toContain("Wrong password.");
  });

  page("a code asked for after the username is the owner's to give: nothing more is typed", async ({ open, tab, password, received }) => {
    await open("shape=two-screens&code=after-username");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "stopped", owners: "code", typed: ["username"], why: 'the page asks for a code, which this login does not hold (a code box ("Verification code")): the owner\'s to give' });
    expect(received()).toEqual([{ what: "username", value: USERNAME }]);
  });

  page("a code asked for after the password says the password was taken", async ({ open, tab, password, received }) => {
    await open("shape=two-screens&code=after-password");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "stopped", owners: "code", typed: ["username", "password"], why: 'the page took the password and now asks for a code, which this login does not hold (a code box ("Verification code")): the owner\'s to give' });
    expect(received().map((one) => one.what)).toEqual(["username", "password"]);
  });

  page("a page that does not change after the password was sent is a stop, the password taken out of its box", async ({ open, tab, password, received, values }) => {
    // The form holds a tick box the browser requires, so it sends nothing.
    await open("shape=two-screens&block=1");
    expect(await tab.login(password(), { ...TIMES, stepMs: SOON.stepMs })).toMatchObject({ status: "stopped", typed: ["username", "password"], why: "the page did not change after the password was sent" });
    expect(received()).toEqual([{ what: "username", value: USERNAME }]);
    expect((await values()).pw).toBe("");
  });

  page("the page moved on to has boxes of its own, which ask nothing of a sign-in", async ({ open, tab, password }) => {
    await open("shape=two-screens&home=boxes");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", typed: ["username", "password"] });
  });

  page("a login with no username stops at the username screen, typing nothing", async ({ open, tab, password, received }) => {
    await open("shape=two-screens");
    expect(await tab.login(password({ username: null }), TIMES)).toMatchObject({ status: "stopped", typed: [], why: "the page asks for a username, and this login holds none" });
    expect(received()).toEqual([]);
  });

  page("a password box that loses the focus as it is typed into is cleared, and nothing is sent or typed anywhere else", async ({ open, tab, password, received, values }) => {
    await open("shape=password-only&steal=1");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "stopped", typed: ["password"], why: "the focus left its box before it was sent, and what was typed was cleared" });
    expect(received()).toEqual([]);
    expect(await values()).toMatchObject({ pw: "", notes: "" });
  });

  page("a page that moves the focus on a key gets none before the password, which goes into its own box alone", async ({ open, tab, password, received }) => {
    await open("shape=password-only&steal=keydown");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", typed: ["password"] });
    expect(received()).toEqual([{ what: "password", value: PASSWORD }]);
  });
});
